// Each published program has one manifest and one complete MP3 per speaker turn.
const radioLibrary = (() => {
  const pending = new Map();
  let cache;
  const starters = new Set(['fr_bcast_A1_1','de_bcast_A1_1','it_bcast_A1_1','ja_yuri_bcast_N5','es_qb_A1_b1']);

  function locationFor(s) {
    const id = s.item.id;
    if (!/^[a-zA-Z0-9_]+$/.test(id)) return null;
    const path = s.lang+'/'+id+'/';
    if (starters.has(id)) return './audio/radio/'+path;
    const shard = [...id].reduce((n,c)=>n+c.charCodeAt(0),0)%2;
    return 'https://raw.githubusercontent.com/Louis37Z/LOTUS/radio-v1-'+s.lang+'-'+shard+'/library/'+path;
  }

  async function read(url,size) {
    try {
      cache ??= caches.open('lotus-radio-v1');
      const hit = await (await cache).match(url);
      if (hit) {
        const blob = await hit.blob();
        if (!size || blob.size===size) return blob;
      }
    } catch { /* Private browsing can disable storage. */ }
    const ctrl = new AbortController();
    const timeout = setTimeout(()=>ctrl.abort(),size ? 12000 : 2400);
    try {
      const res = await fetch(url,{signal:ctrl.signal,referrerPolicy:'no-referrer'});
      if (!res.ok) throw new Error('Recording unavailable');
      const blob = await res.blob();
      if (size && blob.size !== size) throw new Error('Incomplete recording');
      return blob;
    } finally { clearTimeout(timeout); }
  }

  async function store(url,blob) {
    try {
      cache ??= caches.open('lotus-radio-v1');
      const db = await cache;
      await db.put(url,new Response(blob));
      const keys = await db.keys();
      if (keys.length>180) await Promise.all(keys.slice(0,keys.length-160).map(k=>db.delete(k)));
    } catch { /* Playback also works without persistence. */ }
  }

  function status(s,label) {
    s.recordingStatus = label;
    if (s!==state.session) return;
    const node = document.getElementById('bc-source');
    if (node) node.textContent = label;
    const button = document.getElementById('bc-download');
    if (!button) return;
    button.hidden = !s.recordings;
    button.disabled = s.saving || s.saved;
    button.textContent = s.saved ? '已缓存整篇' : s.saving ? '缓存中…' : '缓存整篇';
  }

  function clip(s,i) {
    const entry = s.recordings[i];
    if (entry.blob) return Promise.resolve(entry.blob);
    const url = s.recordingBase+i+'.mp3?bytes='+entry.size;
    if (!pending.has(url)) pending.set(url,read(url,entry.size).then(blob=>{
      const audio = blob.slice(0,blob.size,'audio/mpeg');
      store(url,audio);
      return audio;
    }).finally(()=>pending.delete(url)));
    return pending.get(url).then(blob=>{
      entry.blob = blob;
      const n = s.recordings.filter(e=>e.blob).length;
      status(s,n===s.recordings.length?'整篇录音已就绪':'预生成录音 · 已就绪 '+n+'/'+s.recordings.length);
      return blob;
    });
  }

  function ahead(s,i) {
    if (navigator.connection?.saveData || state.session!==s) return;
    for (let j=i;j<Math.min(i+2,s.recordings.length);j++) clip(s,j).catch(()=>{});
  }

  // A matching local index saves the extra round trip before the first MP3.
  async function catalogEntry(s) {
    const info = window.LOTUS_RADIO_CATALOG?.[s.item.id];
    if (!info || starters.has(s.item.id) || !window.crypto?.subtle) return null;
    const input = JSON.stringify(s.segs.map(line=>[line.speaker,line.text]));
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
    const hash = Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    if (hash!==info[0]) return null;
    return new Blob([JSON.stringify(info[1].map(([size,voice],i)=>({
      size,voice,speaker:s.segs[i].speaker,text:s.segs[i].text
    })))]);
  }

  async function prepare(s) {
    s.recordingBase = locationFor(s);
    try {
      if (!s.recordingBase) throw new Error('Unknown program');
      const url = s.recordingBase+'index.json';
      const manifest = await catalogEntry(s) || await read(url);
      const entries = JSON.parse(await manifest.text());
      if (!Array.isArray(entries) || entries.length!==s.segs.length ||
        !entries.every((e,i)=>e.text===s.segs[i].text && e.speaker===s.segs[i].speaker &&
        Number.isSafeInteger(e.size) && e.size>100)) throw new Error('Different edition');
      s.manifest = manifest;
      store(url,manifest);
      s.recordings = entries;
      status(s,'预生成录音 · 准备中');
      ahead(s,0);
      cache?.then(async db=>{
        const hits = await Promise.all(entries.map((e,i)=>db.match(s.recordingBase+i+'.mp3?bytes='+e.size)));
        if (hits.every(Boolean)) {
          s.saved = true;
          status(s,s.recordingStatus);
        }
      }).catch(()=>{});
      return true;
    } catch {
      if (s.recordingBase) cache?.then(db=>db.delete(s.recordingBase+'index.json')).catch(()=>{});
      status(s,'本期录音暂不可用 · 实时朗读');
      return false;
    }
  }

  async function download(s) {
    if (s.saving || !s.recordings) return;
    s.saving = true;
    status(s,s.recordingStatus);
    let index = 0;
    async function worker() {
      while (index < s.recordings.length) {
        const i = index++;
        const blob = await clip(s,i);
        const db = await cache;
        const url = s.recordingBase+i+'.mp3?bytes='+blob.size;
        if (!await db.match(url)) await db.put(url,new Response(blob));
      }
    }
    try {
      await (cache ??= caches.open('lotus-radio-v1'));
      const results = await Promise.allSettled([worker(),worker()]);
      if (results.some(r=>r.status==='rejected')) throw new Error('Partial download');
      await (await cache).put(s.recordingBase+'index.json',new Response(s.manifest));
      s.saved = true;
    } catch {
      if (s===state.session) showToast('整篇缓存未完成，请检查网络或浏览器存储空间后重试');
    } finally {
      s.saving = false;
      status(s,s.recordingStatus);
    }
  }

  async function play(s,i,rate,token,done,live) {
    const ready = await s.recordingReady;
    if (token!==speakSessionToken || s!==state.session) return;
    if (!ready) return live();
    if (ttsPaused) { ttsResumeFn = () => play(s,i,rate,token,done,live); return; }
    const retry = () => {
      if (token!==speakSessionToken) return;
      const entry = s.recordings[i];
      delete entry.blob;
      cache?.then(db=>db.delete(s.recordingBase+i+'.mp3?bytes='+entry.size)).catch(()=>{});
      s.saved = false;
      status(s,'录音中断 · 请点继续');
      ttsPaused = true;
      ttsResumeFn = () => play(s,i,rate,token,done,live);
      voiceStatus('下载中断 · 继续重试');
      syncTTSPauseUI();
    };
    try {
      if (!s.recordings[i].blob) voiceStatus('正在下载第 '+(i+1)+' 段');
      const blob = await clip(s,i);
      if (token!==speakSessionToken || s!==state.session) return;
      ahead(s,i+1);
      const url = URL.createObjectURL(blob);
      const release = () => URL.revokeObjectURL(url);
      playMedia(url,rate,'广播录音 · '+s.recordings[i].voice,token,done,retry,true,release);
    } catch { retry(); }
  }
  return {prepare,play,download,status};
})();
