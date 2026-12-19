// Session builders never mutate the shared language packs.
function mix(items, random = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function uniqueBy(items, key) {
  const seen = new Set();
  return items.filter(item => {
    const value = key(item);
    if (seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function exerciseKey(q) {
  return JSON.stringify([q.type, q.prompt, q.audio_text, q.correct_answer ?? q.answer])
    .normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
}

function prepareQuestion(q) {
  if (q.type === 'fill') {
    // Some grammar stems embed the alternatives in the question itself.
    const prompt = q.prompt.replace(/([_]{2,})\s*[（(][^()（）]*[/／][^()（）]*[）)]/gu,'$1');
    if (q.id === 'q_A1_254') return {...q, prompt:"Le dimanche, je fais les ____ au supermarché.",
      options:[], answer:"courses", explanation:"faire les courses 表示购买日用品。"};
    return {...q, prompt, options:[]};
  }
  if (!Array.isArray(q.options)) return {...q};
  // Repeated tokens are essential in sentence assembly.
  const tokens = ['sentence_reorder', 'sentenceBuild','translate_to_fr','translate_to_target','translate_to_it'].includes(q.type);
  return {...q, options: mix(tokens ? q.options : new Set(q.options))};
}

function studyPath(units, lang) {
  return uniqueBy(units, u => {
    const lines = u.immersion_content?.script_segments?.map(s => s[lang]);
    const examples = u.vocabulary?.map(v => [v[({fr:'french',it:'italian',es:'spanish',de:'german',ja:'japanese'})[lang]], v['example_' + lang]]);
    const answers = u.micro_lessons?.flatMap(l => (l.exercises || []).map(q => q.correct_answer));
    if (lines?.every(Boolean) && lines.length) return JSON.stringify(lines);
    if (!examples?.length || !answers?.length) return u.unit_id;
    return JSON.stringify([examples, answers, u.grammar_focus]);
  });
}

function lessonPractice(core, extra, step, level) {
  const beginner = ['Pre-A1','A1','N5'].includes(level);
  const groups = [['vocab_match'], ['listen_select','fill_blank','translate_to_zh'], ['sentence_reorder','translate_to_zh','conjugation']];
  const preferred = groups[step - 1] || [];
  const pool = mix(extra);
  const ordered = [...pool.filter(q => preferred.includes(q.type)), ...pool];
  const base = uniqueBy(core, exerciseKey);
  const limit = (step ? 3 : 7) + (beginner ? 0 : 2);
  return uniqueBy([...base, ...ordered], exerciseKey).slice(0, base.length + limit);
}

// Short exchanges give beginners an immediately usable first conversation.
const introductions = {
  fr: ["Bonjour, moi, c’est Léa. Et toi ?", "Salut, je m’appelle Paul.", "Enchantée, Paul !", "Enchanté !"],
  de: ["Hallo, ich bin Lea. Und du?", "Hi, ich heiße Paul.", "Freut mich, Paul!", "Mich auch!"],
  it: ["Ciao, sono Lea. E tu?", "Ciao, mi chiamo Paolo.", "Piacere, Paolo!", "Piacere mio!"],
  es: ["Hola, soy Ana. ¿Y tú?", "Hola, me llamo Pablo.", "¡Encantada, Pablo!", "¡Igualmente!"],
  ja: ["はじめまして。ゆいです。お名前は？", "はじめまして。けんです。", "けんさん、よろしくお願いします。", "こちらこそ、よろしくお願いします。"]
};

function firstConversation(lang) {
  const [a,b] = ({fr:['Léa','Paul'], de:['Lea','Paul'], it:['Lea','Paolo'], es:['Ana','Pablo'], ja:['ゆい','けん']})[lang];
  const zh = ['你好，我是' + a + '。你呢？', '你好，我叫' + b + '。', b + '，很高兴认识你！', '我也是！'];
  return introductions[lang].map((line,i) => ({
    speaker: i % 2 ? b : a, gender: i % 2 ? 'male' : 'female', [lang]: line, zh: zh[i]
  }));
}

// Build a written gap only when the exact word occurs once in the example.
// Don't replace substrings inside longer words or guess inflected spellings.
function contextGap(v, unit, lang, level) {
  if (!v.exampleSentence || !v.term || !v.exampleTranslation) return null;
  const target = v.term.toLowerCase();
  const line = v.exampleSentence.toLowerCase();
  const at = line.indexOf(target);
  if (at < 0 || at !== line.lastIndexOf(target)) return null;
  const end = at + target.length;
  if (lang !== 'ja' && /[\p{L}\p{M}]/u.test((line[at-1] || '') + (line[end] || ''))) return null;
  const prompt = v.exampleSentence.slice(0, at) + '____' + v.exampleSentence.slice(end);
  if (!/\p{L}/u.test(prompt)) return null;
  return {
    exercise_id: ['gap',lang,v.unitId,v.id || target].join('_'),
    type:'fill_blank', error_category:'vocabulary',
    prompt, zh_hint:v.exampleTranslation,
    audio_text:v.exampleSentence, correct_answer:v.exampleSentence.slice(at,end),
    explanation:v.exampleSentence + ' · ' + v.exampleTranslation,
    _lang:lang, _cefr:level
  };
}

function updateUnitProgress(prev, lesson, accuracy) {
  const steps = {...prev?.lessonScores};
  if (lesson) steps[lesson.index] = accuracy;
  const scores = Object.values(steps);
  const complete = !lesson || scores.length >= lesson.count;
  const score = lesson ? scores.reduce((a,b) => a+b, 0) / scores.length : accuracy;
  return {
    lessonScores: complete ? {} : steps,
    completedCount: (prev?.completedCount || 0) + Number(complete),
    bestAccuracy: Math.max(prev?.bestAccuracy || 0, complete ? score : 0),
    lastStudiedTs: Date.now()
  };
}

function fillCue(q) {
  const gloss = (q.explanation || '').match(/(?:意为|意思是|表示)\s*[“「『]([^”」』]+)[”」』]|[（(]([一-龥][^）)]{1,50})[）)]/u);
  const meaningHint = gloss && (gloss[1] || gloss[2]);
  const zh = fillTranslations[q.id] || fillTranslations[q.target_knowledge_id] ||
    (q.type === 'fill' && !/[一-龥]/.test(q.prompt) && /[一-龥]/.test(meaningHint || '') ? meaningHint : q.zh_hint) || '';
  const prompt = q.prompt.replace(/^(选择|选出)/, '写出').replace(/（填入正确助词或语法表达）$/, '');
  const goal = prompt.match(/目标义：(.+)）$/);
  if (goal) return {zh:goal[1], line:''};
  const meaning = prompt.match(/与「(.+?)」匹配.*?例句语义：(.+)）$/);
  if (meaning) return {zh:meaning[1], line:meaning[2]};
  const translation = prompt.match(/（([^（）]+)）$/);
  if (translation && /_{2,}/.test(prompt) && /[一-龥]/.test(translation[1]) && !zh) {
    return {zh:translation[1], line:prompt.slice(0,translation.index)};
  }
  if (!zh || !/[一-龥]/.test(zh)) return {zh:prompt, line:''};
  return {zh, line:prompt};
}

function fillMatches(input, q) {
  const clean = value => String(value ?? '').normalize('NFKC').trim().toLowerCase()
    .replace(/[’‘`]/g,"'").replace(/\s+/g,' ').replace(/[。.!！?？]+$/u,'');
  const value = clean(input);
  return !!value && [q.correct_answer ?? q.answer ?? q.correctAnswer, ...(q.accepted_answers || q.acceptedAnswers || [])]
    .some(answer => clean(answer) === value);
}
