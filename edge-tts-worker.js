/**
 * LOTUS Edge-TTS Cloudflare Worker (Zero-Cost, 4 Neural Voices/Language, Edge Cached)
 * Deploy on https://dash.cloudflare.com -> Workers & Pages -> Create Worker -> Paste & Deploy
 * Usage: GET https://<your-worker>.workers.dev/tts?text=Bonjour&voice=fr-FR-DeniseNeural&rate=0%
 */

const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "130.0.2849.68";
const SEC_MS_GEC_VERSION = `1-${CHROMIUM_FULL_VERSION}`;
const WIN_EPOCH = 11644473600;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function escapeXml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function generateSecMsGec() {
  const ticks = Math.floor(Date.now() / 1000) + WIN_EPOCH;
  const rounded = ticks - (ticks % 300);
  const winTicks = BigInt(rounded) * 10000000n;
  const strToHash = `${winTicks.toString()}${TRUSTED_CLIENT_TOKEN}`;
  const buf = new TextEncoder().encode(strToHash);
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function randomHex(len = 32) {
  const bytes = new Uint8Array(len / 2);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, "0")).join("");
}

function findBytes(haystack, needle) {
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) { ok = false; break; }
    }
    if (ok) return i;
  }
  return -1;
}

async function synthesizeEdgeTTS(text, voice, rate) {
  const secMsGec = await generateSecMsGec();
  const connId = randomHex(32);
  const wsUrl =
    `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
    `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}` +
    `&Sec-MS-GEC=${secMsGec}` +
    `&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}` +
    `&ConnectionId=${connId}`;

  const resp = await fetch(wsUrl, {
    headers: {
      "Upgrade": "websocket",
      "Origin": "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
      "User-Agent": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
      "Accept-Encoding": "gzip, deflate, br",
      "Accept-Language": "en-US,en;q=0.9"
    }
  });

  const ws = resp.webSocket;
  if (!ws) throw new Error(`Edge-TTS WebSocket upgrade failed (${resp.status})`);
  ws.accept();

  const reqId = randomHex(32);
  const ts = new Date().toUTCString();
  const langMatch = String(voice).match(/^([a-z]{2}-[A-Z]{2})/);
  const xmlLang = langMatch ? langMatch[1] : "fr-FR";

  const configMsg =
    `X-Timestamp:${ts}\r\n` +
    `Content-Type:application/json; charset=utf-8\r\n` +
    `Path:speech.config\r\n\r\n` +
    JSON.stringify({
      context: {
        synthesis: {
          audio: {
            metadataoptions: { sentenceBoundaryEnabled: "false", wordBoundaryEnabled: "false" },
            outputFormat: "audio-24khz-48kbitrate-mono-mp3"
          }
        }
      }
    });

  const ssml =
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${xmlLang}'>` +
    `<voice name='${escapeXml(voice)}'>` +
    `<prosody pitch='+0Hz' rate='${escapeXml(rate)}' volume='+0%'>${escapeXml(text)}</prosody>` +
    `</voice></speak>`;

  const ssmlMsg =
    `X-RequestId:${reqId}\r\n` +
    `Content-Type:application/ssml+xml\r\n` +
    `X-Timestamp:${ts}Z\r\n` +
    `Path:ssml\r\n\r\n` +
    ssml;

  const chunks = [];
  const pathAudioMarker = new TextEncoder().encode("Path:audio\r\n");

  const audioBytes = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { ws.close(); } catch (_) {}
      reject(new Error("Edge-TTS timeout"));
    }, 15000);

    ws.addEventListener("message", event => {
      if (typeof event.data === "string") {
        if (event.data.includes("Path:turn.end")) {
          clearTimeout(timer);
          try { ws.close(); } catch (_) {}
          const total = chunks.reduce((s, c) => s + c.length, 0);
          const merged = new Uint8Array(total);
          let off = 0;
          for (const c of chunks) { merged.set(c, off); off += c.length; }
          resolve(merged);
        }
      } else {
        const bytes = new Uint8Array(event.data);
        const headerLen = (bytes[0] << 8) | bytes[1];
        const headerBytes = bytes.subarray(2, 2 + headerLen);
        if (findBytes(headerBytes, pathAudioMarker) !== -1) {
          chunks.push(bytes.subarray(2 + headerLen));
        }
      }
    });

    ws.addEventListener("error", err => {
      clearTimeout(timer);
      reject(new Error("Edge-TTS WebSocket error"));
    });

    ws.send(configMsg);
    ws.send(ssmlMsg);
  });

  return audioBytes;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, service: "LOTUS Edge-TTS Worker" }), {
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }
    if (url.pathname !== "/tts") {
      return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
    }

    const text = (url.searchParams.get("text") || "").trim().slice(0, 800);
    const voice = (url.searchParams.get("voice") || "fr-FR-DeniseNeural").trim();
    const rate = (url.searchParams.get("rate") || "+0%").trim();
    if (!text) {
      return new Response("Missing text", { status: 400, headers: CORS_HEADERS });
    }

    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    const cached = await cache.match(cacheKey);
    if (cached) return cached;

    try {
      const mp3 = await synthesizeEdgeTTS(text, voice, rate);
      const response = new Response(mp3, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "audio/mpeg",
          "Cache-Control": "public, max-age=2592000"
        }
      });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      return response;
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e && e.message || e) }), {
        status: 502,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }
  }
};
