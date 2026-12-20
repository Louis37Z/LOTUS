// Shared by the offline renderer and the browser.
function clipId(lang,text,gender,slot=0) {
  const voice=(gender==='male'?'M':'F')+(slot%2+1);
  let a=2166136261,b=5381;
  for (const c of lang+voice+text) {
    a=Math.imul(a^c.codePointAt(0),16777619);
    b=Math.imul(b,33)^c.codePointAt(0);
  }
  const key=[a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
  return {key,voice,shard:a&(lang==='fr'?15:3)};
}

function questionSpeech(q) {
  if (/_{2,}/.test(q.prompt)) return q.prompt.replace(/_{2,}/g,q.answer);
  const term=q.prompt.match(/「([^」]+)」.*(?:释义|意思|含义|中文|意味)/);
  return term?.[1] || q.answer;
}

function cleanTextForTTS(text, langCode) {
  let t = String(text || "").trim();
  if (langCode === "ja") {
    t = t.replace(/[（(][^）)]*[）)]/g, "");
  } else {
    t = t.replace(/\s*\/\s*/g, ", ");
  }
  return t.replace(/\s+/g, " ").trim();
}
