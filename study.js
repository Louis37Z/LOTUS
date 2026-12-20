// Unit progress is keyed by the original course ID, including imported units.
function studyPlan(path, prefix, records) {
  const progress = unit => records[prefix + unit.unit_id];
  const pending = path.filter(unit => !progress(unit)?.completedCount);
  const started = pending.filter(unit => Object.keys(progress(unit)?.lessonScores || {}).length);
  started.sort((a,b) => progress(b).lastStudiedTs - progress(a).lastStudiedTs);
  const next = started[0] || pending[0];
  const lesson = next?.micro_lessons?.find(l => progress(next)?.lessonScores?.[l.lesson_index] == null);
  return {next, lesson, count:path.length - pending.length};
}

function reviewWords(lang) {
  const prefix = getStructuredMetaForLang(lang)?.keyPrefix;
  const records = state.flashcardRecords;
  const units = getAllDetailedUnits(lang).filter(u => u.vocabulary?.length);
  const studied = units.filter(u => state.unitProgress[prefix + u.unit_id]?.lastStudiedTs);
  const words = (studied.length ? studied : units.slice(0,1)).flatMap(unit =>
    (unit.vocabulary || []).map(word => normalizeVocabItem(word,lang,unit)));
  const recent = word => state.unitProgress[prefix + word.unitId]?.lastStudiedTs || 0;
  words.sort((a,b) => recent(b) - recent(a));
  const all = uniqueBy(words, v => JSON.stringify([v.term.toLowerCase(),v.meaning]));
  const due = all.filter(v => records[v.id]?.nextReviewTs <= Date.now());
  due.sort((a,b) => records[a.id].nextReviewTs - records[b.id].nextReviewTs);
  return {all, due};
}

function rateCard(id, remembered) {
  if (!id) return;
  const prev = state.flashcardRecords[id];
  const snap = computeSRS(prev, SM2_RATINGS[remembered ? 2 : 0]);
  state.flashcardRecords[id] = {...snap, reviewCount:(prev?.reviewCount || 0)+1, lastReviewedTs:Date.now()};
}

function countPractice(lang) {
  const key = getTodayKey(lang);
  state.practiceLog[key] = (state.practiceLog[key] || 0) + 1;
}

function studyWeek(lang) {
  const days = [];
  const date = new Date();
  date.setDate(date.getDate()-6);
  for (let i=0; i<7; i++) {
    const key = getTodayKey(lang, date);
    const count = (state.practiceLog[key] || 0) + (state.vbankDailyLog[key] || 0) + (state.qbankDailyLog[key] || 0);
    days.push({label:i===6 ? '今' : '日一二三四五六'[date.getDay()],count});
    date.setDate(date.getDate()+1);
  }
  return days;
}

function homePanel(lang, plan, total) {
  const {lesson, count} = plan;
  const paused = state.unfinished[lang];
  const next = paused ? getDetailedUnit(lang,paused.unitId) : plan.next;
  const position = paused?.phase === 'vocab' ? '词卡 ' + (paused.vocabIdx+1) + '/' + paused.preVocab.length :
    paused ? '练习 ' + (paused.index+1) + '/' + paused.queue.length : '';
  const week = studyWeek(lang);
  const due = reviewWords(lang).due.length;
  const errors = Object.values(state.errorBank).filter(e => !e.resolved && e.lang===lang).length;
  const title = next ? cleanUnitTitle(next.title) : '主线学习完成';
  const first = next?.unit_id === 1 && lesson?.lesson_index === 1;
  const goal = paused ? paused.title + ' · ' + position : first ? '听懂问候，试着用自己的名字回应。' :
    next?.immersion_content ? '听一遍对话，换个角色接话，再检查理解。' :
    lesson?.title || next?.grammar_focus || '用闪卡和情景练习回顾学过的表达。';
  return `<section class="journey">
    <div class="relative">
      <div class="text-xs font-semibold">${next ? escapeHtml(next.cefr_level) + '　·　第 ' + next.unit_id + ' 单元' : '课程总览'}</div>
      <h2 class="text-xl font-bold mt-2">${escapeHtml(title)}</h2>
      <p class="text-sm">${escapeHtml(goal)}</p>
      <button id="continue-path" class="mt-4 rounded-xl px-4 py-2.5 text-sm font-bold">${paused ? '接着学' : !next ? '复习词卡' : first ? '开始第一课' : lesson ? '继续第 ' + lesson.lesson_index + ' 课时' : '进入对话'}　→</button>
    </div>
    <div class="journey-progress"><progress aria-label="主线进度" max="${total}" value="${count}"></progress><span>${count} / ${total} 单元</span></div>
  </section>
  <div class="study-week card">
    <div><strong>近 7 天学了 ${week.filter(d=>d.count).length} 天</strong><small>今天练习 ${week[6].count} 次</small></div>
    <div class="week-days">${week.map(day=>`<span class="${day.count ? 'studied' : ''}" aria-label="${day.label}，练习 ${day.count} 次">${day.label}</span>`).join('')}</div>
  </div>
  <div class="quick-study">
    <button id="btn-daily-warmup" class="card"><strong>每日热身</strong><small>${errors ? errors+' 道错题待练' : '最多六题'}</small></button>
    <button id="study-cards" class="card"><strong>复习闪卡</strong><small>${due ? due+' 词到期' : '回忆与拼写'}</small></button>
    <button id="role-practice" class="card"><strong>情景接话</strong><small>换角色练习</small></button>
  </div>`;
}

// The learner can take either side of a conversation, including the pre-recorded introduction.
function openRolePractice(lang, unit, role) {
  const lines = unit ? unit.immersion_content.script_segments : firstConversation(lang);
  const speakers = [...new Set(lines.map(line => line.speaker))];
  const actor = role || speakers[1] || speakers[0];
  const cast = assignDialogueCast(lines);
  if (!state.session) unitAudio.begin(unit || lines);
  unitAudio.dialogue(lines,lang,cast);
  const body = openSheet(unit?.immersion_content.scene_title || '初次见面', `
    <div class="flex gap-2 flex-wrap">${speakers.map((name,i)=>`<button data-role="${i}" aria-pressed="${name===actor}" class="rounded-xl px-3 py-2 text-sm ${name===actor?'accent-bg':'card-sub'}">扮演 ${escapeHtml(name)}</button>`).join('')}</div>
    <p class="text-xs" style="color:var(--muted)">先听对方说，再按中文提示开口。点开自己的台词核对。</p>
    ${lines.map((line,i)=>{
      const mine = line.speaker===actor;
      const play = `<div class="flex items-start gap-2 py-2 font-semibold">
        <button type="button" class="shrink-0 accent-text" aria-label="播放整句" data-turn="${i}">${SVG.speaker}</button>
        <div>${renderClickableSentence(line[lang],lang)}</div>
      </div>`;
      return `<div class="p-3 text-sm ${mine?'accent-soft rounded-xl ml-6':'card-sub mr-6'}">
        <div class="text-xs font-semibold">${mine?'你 · ':''}${escapeHtml(line.speaker)}</div>
        ${mine ? `<details><summary class="pt-2 cursor-pointer">${escapeHtml(line.zh || '说出你的回应')}</summary>${play}</details>` :
          `${play}<details><summary class="text-xs cursor-pointer">查看译文</summary>${escapeHtml(line.zh)}</details>`}
      </div>`;
    }).join('')}`, '<button id="role-finish" class="w-full py-3 accent-bg rounded-xl font-semibold">完成一轮</button>');
  body.querySelectorAll('[data-role]').forEach(btn=>btn.onclick=()=>{
    stopAllTTS();
    openRolePractice(lang,unit,speakers[btn.dataset.role]);
  });
  body.querySelectorAll('[data-turn]').forEach(btn=>btn.onclick=()=>{
    const line = lines[btn.dataset.turn];
    const profile = cast[line.speaker];
    speakText(line[lang],lang,false,profile.gender,null,profile.slotIdx,profile.style);
  });
  document.getElementById('role-finish').onclick=()=>{
    countPractice(lang);
    saveState();
    closeSheet();
    if (!state.session) renderAll();
    showToast('已记录本轮口语练习');
  };
}

function validBackup(value) {
  const record = obj => !!obj && typeof obj === 'object' && !Array.isArray(obj);
  if (!record(value) || !record(value.unitProgress)) return false;
  const maps = ['unitProgress','errorBank','flashcardRecords','qbankRecords','vbankRecords','mediaProgress'];
  for (const key of maps) {
    if (key in value && (!record(value[key]) || !Object.values(value[key]).every(record))) return false;
  }
  for (const key of ['practiceLog','qbankDailyLog','vbankDailyLog']) {
    if (key in value && (!record(value[key]) || !Object.values(value[key]).every(n => Number.isInteger(n) && n >= 0))) return false;
  }
  if ('unfinished' in value && (!record(value.unfinished) || !Object.entries(value.unfinished).every(([lang,s]) =>
    s?.kind === 'queue' && s.lang === lang && Array.isArray(s.queue) && Number.isInteger(s.index) && !!s.queue[s.index] && s.queue.every(record) &&
    Array.isArray(s.preVocab) && Array.isArray(s.builtTokens) && typeof s.dictationInput === "string" &&
    (s.phase === "quiz" || (s.phase === "vocab" && record(s.preVocab[s.vocabIdx])))))) return false;
  return Object.values(value.errorBank || {}).every(e => record(e.exercise) && typeof e.lang === 'string');
}

// Share in-flight downloads. A navigation replaces the status node and cancels its render.
const packRequests = new Map();
function requestPack(file, main, install, render) {
  main.innerHTML = '<div role="status" class="card p-4 text-sm">正在加载学习内容…</div>';
  const status = main.firstElementChild;
  if (!packRequests.has(file)) {
    const request = new Promise((resolve,reject) => {
      const script = document.createElement("script");
      script.src = "./data/" + file + ".js";
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    }).then(install);
    packRequests.set(file,request);
  }
  packRequests.get(file).then(() => {
    if (status.isConnected) render();
  }, () => {
    packRequests.delete(file);
    if (!status.isConnected) return;
    status.innerHTML = '学习内容加载失败　<button class="accent-text">重试</button>';
    status.querySelector("button").onclick = render;
  });
}

function requestExamPack(lang, media, main) {
  const file = media ? "qb_media" : lang + "_qbank";
  const globalKey = media ? "LOTUS_BUILTIN_QBMEDIA" : lang === "fr" ?
    "LOTUS_BUILTIN_QBANK" : "LOTUS_BUILTIN_" + lang.toUpperCase() + "_QBANK";
  requestPack(file,main,() => {
    const pack = window[globalKey];
    if (media && pack?.[lang]) Object.assign(state.qbMediaByLang,pack);
    else if (!media && pack?.by_level && pack.total) state.qbankByLang[lang] = pack;
    else throw new Error("Invalid exam data");
  },renderQBank);
}

function matchesDictation(input, answers) {
  const clean = text => String(text ?? '').normalize('NFKC').toLowerCase()
    .replace(/[.,!?;:"¿¡。、！？「」（）()]/gu,'').replace(/[’‘]/gu,"'").replace(/\s+/gu,' ').trim();
  const typed = clean(input);
  return !!typed && answers.some(answer => clean(answer) === typed);
}

const soundPairs = {
  fr: [
    ['先发“衣”，舌头不动，嘴唇收圆发 tu。再把舌头向后缩，听 tout 的区别。','tu','你','tout','全部'],
    ['读 bon 时让气流从鼻腔出来，结尾不用补一个 n。','beau','漂亮的','bon','好的']
  ],
  de: [
    ['读 schön 时试着发 e，再保持舌位把嘴唇收圆。','schon','已经','schön','美丽的'],
    ['听元音的长短。bieten 的 ie 拉长，bitten 的 i 短促、放松。','bieten','提供','bitten','请求']
  ],
  it: [
    ['读 palla 时，舌尖抵住上齿龈的时间长一点，再放开。','pala','铲子','palla','球'],
    ['c 在 a 前像 k，在 e 前像英语 cheese 开头的音。','casa','家','cena','晚餐']
  ],
  es: [
    ['第一个词舌尖轻触上齿龈一次，第二个词让气流带动舌尖颤动。','pero','但是','perro','狗'],
    ['听重音移到最后一节时，意思怎么变化。先拍重音，再跟读。','hablo','我说','habló','他或她说过']
  ],
  ja: [
    ['边拍手边读。后一个词把「ば」的元音多留一拍，一共五拍。','おばさん','阿姨','おばあさん','奶奶'],
    ['小「っ」占一拍。读第二个词时先停住气流一拍，再发「て」。','きて','来（请求）','きって','邮票']
  ]
};

function soundLesson(lang) {
  if (!soundPairs[lang]) return '';
  return `<details class="card p-3 text-sm">
    <summary class="font-semibold">发音入门 · 听一听，哪里不一样？</summary>
    ${soundPairs[lang].map(([tip,a,az,b,bz]) => `<p class="mt-3">${tip}</p>
      <div class="flex gap-2 mt-2">${[[a,az],[b,bz]].map(([word,zh]) =>
        `<button class="flex-1 card-sub p-2 accent-text" data-sound="${word}">▶ ${word}<br><small>${zh}</small></button>`).join('')}</div>`).join('')}
  </details>`;
}

// Only use the current learner's covered material, even within a partially studied unit.
function reviewScope(units, prefix, records) {
  const covered = [];
  for (const unit of units) {
    const progress = records[prefix + unit.unit_id];
    if (progress?.completedCount) covered.push(unit);
    else if (progress?.lessonScores) {
      const lessons = (unit.micro_lessons || []).filter(l => progress.lessonScores[l.lesson_index] != null);
      if (lessons.length) covered.push({...unit,micro_lessons:lessons});
    }
  }
  if (covered.length || !units.length) return covered;
  const first = units[0];
  return [{...first,micro_lessons:first.micro_lessons?.slice(0,1)}];
}
