const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ctx = vm.createContext({window:{}});
function load(path) {
  vm.runInContext(fs.readFileSync(path, 'utf8'), ctx);
}
load('learning.js');

test('randomization keeps repeated tokens, removes duplicate choices and preserves source', () => {
  const options = ['va','ça','va'];
  const build = ctx.prepareQuestion({type:'translate_to_fr',options});
  assert.equal(build.options.length,3);
  assert.equal(ctx.prepareQuestion({type:'listen_select',options}).options.length,2);
  assert.equal(ctx.mix(options,()=>0).join(), 'ça,va,va');
  assert.deepEqual(options,['va','ça','va']);
});

test('a repeated lesson cannot finish a unit', () => {
  let record;
  for(const index of [2,2,1]) record = ctx.updateUnitProgress(record,{index,count:3},1);
  assert.equal(record.completedCount,0);
  record = ctx.updateUnitProgress(record,{index:3,count:3},0.4);
  assert.equal(record.completedCount,1);
  assert.ok(Math.abs(record.bestAccuracy - 0.8) < 1e-6);
  assert.equal(ctx.updateUnitProgress(record,null,1).completedCount,2);
});

test('the same vocabulary with new examples stays in the path', () => {
  const unit = {unit_id:1,vocabulary:[{french:'salut',example_fr:'Salut !'}],
    micro_lessons:[{exercises:[{correct_answer:'salut'}]}]};
  const next = {...unit, unit_id:2,vocabulary:[{french:'salut',example_fr:'Salut, Marc !'}]};
  assert.equal(ctx.studyPath([unit,{...unit,unit_id:3},next],'fr').length,2);
});

for (const lang of ['fr','it','de','ja','es']) test(lang + ' course integrity', () => {
  load('data/'+lang+(lang==='it'?'_880.js':'_800.js'));
  const units = ctx.window['LOTUS_BUILTIN_'+lang.toUpperCase()].units;
  const path = ctx.studyPath(units,lang);
  assert.deepEqual(new Set(path.map(u=>u.cefr_level)),new Set(units.map(u=>u.cefr_level)));
  assert.equal(path.length,ctx.studyPath(path,lang).length);
  const lines = ctx.firstConversation(lang);
  assert.equal(new Set(lines.map(s=>s.speaker)).size,2);
  lines.forEach((s,i)=>assert.ok(s[lang] && fs.statSync('audio/'+lang+i+'.mp3').size>1000));
  let gaps = 0;
  for (const u of units) {
    const vocabulary = (u.vocabulary || []).map(v=>({
      term:v.french||v.german||v.spanish||v.italian||v.japanese,
      meaning:v.chinese,exampleSentence:v['example_'+lang],exampleTranslation:v.example_zh
    }));
    for (const v of vocabulary) {
      const q = ctx.contextGap(v,vocabulary,lang,u.cefr_level);
      if (!q) continue;
      gaps++;
      assert.equal(q.zh_hint,v.exampleTranslation); assert.equal(q.options,undefined);
      assert.ok(q.prompt.replace('____',q.correct_answer).endsWith(v.exampleSentence));
    }
    for(const ex of u.micro_lessons?.flatMap(l=>l.exercises)||u.immersion_content?.comprehension_questions||[]) {
      if(['vocab_match','listen_select','translate_to_zh','imm_fill_blank','fill_blank'].includes(ex.type) && ex.options?.length)
        assert.ok(ctx.prepareQuestion(ex).options.includes(ex.correct_answer),ex.exercise_id);
    }
  }
  assert.ok(gaps>0);
  console.log(lang,path.length,'units,',gaps,'context questions available');
});

load('data/fill_zh.js');
test('typed gaps preserve accents, kana voicing, and accepted alternatives', () => {
  assert.ok(ctx.fillMatches('  L’école ',{answer:"l'école"}));
  assert.ok(ctx.fillMatches(' alternate ',{answer:'word',accepted_answers:['alternate']}));
  assert.ok(!ctx.fillMatches('は',{answer:'ば'}));
  assert.ok(!ctx.fillMatches('ou',{answer:'où'}));
  assert.ok(!ctx.fillMatches('  ',{answer:'word'}));
});

test('all five banks supply Chinese cues and no fill options', () => {
  for (const lang of ['fr','it','de','ja','es']) {
    load('data/'+lang+'_qbank.js');
    const bank = Object.values(ctx.window).find(x=>x.language===lang && x.by_level);
    const fills = Object.values(bank.by_level).flat().filter(q=>q.type==='fill');
    assert.ok(fills.length);
    for(const raw of fills) {
      const q = ctx.prepareQuestion(raw);
      assert.equal(q.options.length,0);
      assert.match(ctx.fillCue(q).zh, /[一-龥]/,q.id);
      assert.ok(ctx.fillMatches(q.answer,q));
    }
  }
});

test('different characters get contrasting delivery even with the same voice gender', () => {
  load('speech.js');
  const style = ctx.characterStyle('a',{});
  const other = ctx.characterStyle('e',{a:{style}});
  assert.notEqual(style.pace,other.pace);
  assert.notEqual(style.pause,other.pause);
});
