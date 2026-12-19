const fs=require('node:fs'), vm=require('node:vm');
const page=fs.readFileSync('index.html','utf8');
const study=fs.readFileSync('study.js','utf8');
const ctx={characterStyle:()=>null,DIALOGUE_AVATARS:{}};
function part(source,start,end) {
  const i=source.indexOf(start),j=source.indexOf(end,i);
  if(i<0||j<0) throw Error(start);
  return source.slice(i,j);
}
vm.runInNewContext([
  fs.readFileSync('clips.js','utf8'),
  part(page,'const FEMALE_SPEAKERS','// Ordered by quality'),
  part(page,'function inferSpeakerGender','const CourseDB'),
  part(page,'function cleanTextForTTS','function splitTTSChunks'),
  part(study,'const soundPairs','function soundLesson')+'this.pairs=soundPairs;',
  part(page,'const CONJ_BANK =','\n')+'this.conj=CONJ_BANK;'
].join('\n'),ctx);
global.window={};
require('../data/qb_media');
require('../data/media_packs');
for(const lang of process.argv.slice(2)) {
  require('../data/'+lang+'_'+(lang==='it'?880:800));
  require('../data/'+lang+'_qbank');
  require('../data/'+lang+'_vbank');
  const prefix="LOTUS_BUILTIN_"+(lang==="fr"?"":lang.toUpperCase()+"_");
  const table=new Map();
  function add(raw,profile={}) {
    const text=ctx.cleanTextForTTS(raw,lang);
    if(!text) return;
    const {key,voice,shard}=ctx.clipId(lang,text,profile.gender,profile.slotIdx);
    const old=table.get(key);
    if(old&&(old.text!==text||old.voice!==voice)) throw Error('Collision');
    table.set(key,{key,lang,voice,shard,text});
  }
  for(const [,a,,b] of ctx.pairs[lang]) {add(a);add(b);}
  for(const u of window['LOTUS_BUILTIN_'+lang.toUpperCase()].units) {
    for(const v of u.vocabulary||[]) {
      add(v.french||v.german||v.italian||v.spanish||v.japanese||v.term);
      add(v['example_'+lang]||v.exampleSentence);
    }
    for(const l of u.micro_lessons||[]) for(const e of l.exercises||[]) add(e.audio_text||e.audioText);
    const lines=u.immersion_content?.script_segments||[];
    const cast=ctx.assignDialogueCast(lines);
    for(const line of lines) add(line[lang]||line.text,cast[line.speaker]);
  }
  for(const v of ctx.conj[lang]||[]) for(const t of v.tenses)
    for(const [pr,f] of t.rows) {add(pr.split('/')[0]+' '+f);add(f);}
  for(const source of [window.LOTUS_BUILTIN_MEDIA,window.LOTUS_BUILTIN_QBMEDIA])
    for(const r of source[lang].readings) for(const p of r.paragraphs||[r]) add(p.text);
  for(const v of Object.values(window[prefix+'VBANK'].by_level).flat()) {add(v.w);add(v.e);}
  for(const q of Object.values(window[prefix+'QBANK'].by_level).flat())
    add(/_{2,}/.test(q.prompt)?q.prompt.replace(/_{2,}/g,q.answer):q.answer);
  console.error(lang,table.size);
  for(const entry of table.values()) console.log(JSON.stringify(entry));
}
