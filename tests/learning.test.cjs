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

load('study.js');

test('continue the most recently started unit, including a lesson with zero score', () => {
  const path = [1,2,3,4].map(unit_id => ({unit_id,micro_lessons:[{lesson_index:1},{lesson_index:2}]}));
  const records = {
    de_1:{completedCount:1},
    de_3:{lessonScores:{1:1}, lastStudiedTs:1},
    de_4:{lessonScores:{1:0}, lastStudiedTs:2}
  };
  const plan = ctx.studyPlan(path,'de_',records);
  assert.equal(plan.count,1);
  assert.equal(plan.next.unit_id,4);
  assert.equal(plan.lesson.lesson_index,2);
  assert.equal(ctx.studyPlan(path,'ja_',records).next.unit_id,1);
  assert.equal(ctx.studyPlan(path.slice(0,1),'de_',records).next,undefined);
});

test('restore accepts older progress and rejects corrupted unfinished queues', () => {
  const backup = {unitProgress:{}};
  assert.ok(ctx.validBackup(backup));
  const s = {kind:'queue',lang:'fr',phase:'quiz',queue:[{}],index:0,preVocab:[],builtTokens:[],dictationInput:''};
  backup.unfinished = {fr:s};
  assert.ok(ctx.validBackup(backup));
  s.index = 1;
  assert.ok(!ctx.validBackup(backup));
  assert.ok(!ctx.validBackup({unitProgress:{},practiceLog:{fr:-1}}));
  assert.ok(!ctx.validBackup({unitProgress:{},errorBank:{item:null}}));
});

test('dictation ignores punctuation but preserves meaningful spelling distinctions', () => {
  assert.ok(ctx.matchesDictation("L’école !",["l'école"]));
  assert.ok(ctx.matchesDictation("はい。",["はい"]));
  assert.ok(!ctx.matchesDictation('si',['sí']));
  assert.ok(!ctx.matchesDictation('は',['ば']));
});

test('five languages have two sound contrasts each', () => {
  for (const lang of ['de','es','fr','it','ja']) {
    assert.equal(ctx.soundLesson(lang).match(/data-sound=/g).length,4);
  }
});

test('review cards prefer the oldest due words and exclude unstudied units', () => {
  ctx.getStructuredMetaForLang = () => ({keyPrefix:'fr_'});
  ctx.getAllDetailedUnits = () => [{unit_id:1,vocabulary:['one','two']},{unit_id:2,vocabulary:['three']}];
  ctx.normalizeVocabItem = (id,lang,u) => ({id,unitId:u.unit_id,term:id,meaning:id});
  ctx.state = {unitProgress:{fr_1:{lastStudiedTs:1}},flashcardRecords:{one:{nextReviewTs:2},two:{nextReviewTs:1}}};
  const deck = ctx.reviewWords('fr');
  assert.equal(deck.all.length,2);
  assert.equal(deck.due.map(v=>v.id).join(), 'two,one');
});

test('daily review excludes unseen lessons within a started unit', () => {
  const units = [1,2,3].map(unit_id => ({unit_id,micro_lessons:[{lesson_index:1},{lesson_index:2}]}));
  assert.equal(ctx.reviewScope(units,'fr_',{})[0].micro_lessons.length,1);
  const scope = ctx.reviewScope(units,'fr_',{fr_1:{completedCount:1},fr_2:{lessonScores:{2:0}}});
  assert.equal(scope.length,2);
  assert.equal(scope[0].micro_lessons.length,2);
  assert.equal(scope[1].micro_lessons.length,1);
  assert.equal(scope[1].micro_lessons[0].lesson_index,2);
  assert.equal(units[1].micro_lessons.length,2);
});

load('gloss.js');

function glossHits(lang, text, keys) {
  const dict = Object.create(null);
  const prefixes = new Set();
  for (const term of keys) {
    const key = ctx.glossKey(term);
    dict[key] = true;
    ctx.addGlossPrefixes(prefixes, key, lang);
  }
  const parts = ctx.segmentGloss(text,lang,dict,prefixes);
  assert.equal(parts.map(p => p.text).join(''),text);
  return Array.from(parts.filter(p => p.clickable), p => p.text);
}

test('choose the longest expression, preserving apostrophes, accents and spaces', () => {
  const text = '« S’il  vous plaît, un pain au chocolat ! »';
  assert.deepEqual(glossHits('fr', text, ["s'il vous plaît","pain au","pain au chocolat"]),
    ['S’il  vous plaît','un','pain au chocolat']);
  assert.deepEqual(glossHits('fr', 'À tout à l’heure.', ["à tout à l'heure"]), ['À tout à l’heure']);
});

test('word boundaries prevent merging across punctuation or partial words', () => {
  assert.deepEqual(glossHits('es','¡Por favor! Por, favor. Por favoritos.',['por favor']),
    ['Por favor','Por','favor','Por','favoritos']);
  assert.deepEqual(glossHits('it',"Vado a casa!",['a casa']),['Vado','a casa']);
  assert.deepEqual(glossHits('de','Guten Tag, wie geht’s?',["wie geht's","guten Tag"]),['Guten Tag','wie geht’s']);
});

test('unspaced Japanese finds full forms and leaves unknown characters intact', () => {
  assert.deepEqual(glossHits('ja','本当にありがとうございます。よろしくお願いします！',
    ['ありがとう','ありがとうございます','よろしくお願いします']),['ありがとうございます','よろしくお願いします']);
});

test('German shared compound endings stay inside the expression', () => {
  assert.deepEqual(glossHits('de','Hieb- und stichfest.', ['hieb- und stichfest']),['Hieb- und stichfest']);
});

test('multiword bank entries and long Japanese terms stay clickable as a whole', () => {
  for (const lang of ['fr','it','de','ja','es']) {
    const bankCtx = vm.createContext({window:{}});
    vm.runInContext(fs.readFileSync('data/'+lang+'_vbank.js','utf8'),bankCtx);
    const bank = Object.values(bankCtx.window)[0];
    const dict = Object.create(null);
    const prefixes = new Set();
    for (const entry of Object.values(bank.by_level).flat()) {
      const key = ctx.glossKey(entry.w);
      dict[key] = entry;
      ctx.addGlossPrefixes(prefixes,key,lang);
    }
    // Exclude labels with alternatives, placeholders or explanatory punctuation.
    const pattern = lang === 'ja' ? /^[\p{L}々ー]{4,}$/u : /^[\p{L}'-]+( [\p{L}'-]+)+$/u;
    const keys = Object.keys(dict).filter(key => pattern.test(key));
    assert.ok(keys.length > 100);
    for (const key of keys) {
      const parts = ctx.segmentGloss(key,lang,dict,prefixes);
      assert.ok(parts.length === 1 && parts[0].clickable && parts[0].text === key, key);
    }
  }
});
