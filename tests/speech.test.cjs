const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture(fetch) {
  const ctx=vm.createContext({fetch,setTimeout,clearTimeout,AbortController,
    cleanTextForTTS:t=>t,bundledLine:()=>'',state:{selectedLang:'fr'}});
  for (const f of ['clips.js','unit-audio.js']) vm.runInContext(fs.readFileSync(f,'utf8'),ctx);
  return {audio:vm.runInContext('unitAudio',ctx),ctx};
}

test('a session preloads without exposing text and shares downloads with manual playback',async()=>{
  const urls=[];
  const {audio}=fixture(async(url,opts)=>{
    assert.equal(opts.cache,'no-store');
    urls.push(url);
    return new Response(new Uint8Array(500));
  });
  audio.session({lang:'fr',kind:'vbank',items:[{w:'bonjour',e:'Bonjour !'},{w:'bonjour'}]});
  const url=audio.location('bonjour','fr');
  const [a,b]=await Promise.all([audio.get(url),audio.get(url)]);
  assert.equal(a,b);
  assert.equal(urls.length,2);
  assert.ok(!url.includes('bonjour'));
  assert.notEqual(url,audio.location('bonjour','fr','male'));
  assert.notEqual(url,audio.location('bonjour','fr','female',1));
  audio.end();
  assert.equal(audio.count,0);
  await audio.get(url);
  assert.equal(urls.length,3);
});

test('leaving cancels downloads and prevents queued items from restarting',async()=>{
  const signals=[];
  const {audio}=fixture((url,{signal})=>new Promise((_,reject)=>{
    signals.push(signal);
    signal.addEventListener('abort',()=>reject(Error('Cancelled')));
  }));
  audio.deck(Array.from({length:20},(_,i)=>({term:String(i)})),'de');
  assert.equal(signals.length,4);
  audio.end();
  await new Promise(r=>setImmediate(r));
  assert.equal(signals.length,4);
  assert.ok(signals.every(s=>s.aborted));
  assert.equal(audio.count,0);
});

test('incomplete audio can be retried, and Spanish meaning questions speak the term',async()=>{
  let n=0;
  const {ctx,audio}=fixture(async()=>new Response(new Uint8Array(++n*200)));
  await assert.rejects(audio.get('test',400));
  assert.equal((await audio.get('test',400)).size,400);
  assert.equal(ctx.questionSpeech({prompt:'「desolación」 的准确中文释义是？',answer:'荒凉；悲恸'}),'desolación');
  assert.equal(ctx.questionSpeech({prompt:'Je ____ ici.',answer:'suis'}),'Je suis ici.');
});
