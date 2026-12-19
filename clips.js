// Shared by the offline renderer and the browser.
function clipId(lang,text,gender,slot=0) {
  const voice=(gender==='male'?'M':'F')+(slot%2+1);
  let a=2166136261,b=5381;
  for (const c of lang+voice+text) {
    a=Math.imul(a^c.codePointAt(0),16777619);
    b=Math.imul(b,33)^c.codePointAt(0);
  }
  const key=[a,b].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
  return {key,voice,shard:a&3};
}
