// Keep one media element across turns so mobile playback permission carries over.
let player, resumeMedia, cancelAttempt, lastSource = '';
const voiceLabels = {edge:'自动 · Edge 优先', studio:'Supertonic 3', native:'系统语音', online_formant:'在线语音'};
function voiceStatus(label, playing=false) {
  if (playing) lastSource = label;
  for (const el of document.querySelectorAll('[data-voice-status]')) el.textContent = label;
}

function playMedia(url, rate, label, token, done, fail, filter=false, release=null) {
  if (token !== speakSessionToken) return;
  // A MediaElementSource can only be bound once. Filtered broadcasts own their element.
  filter = filter && state.session?.kind === "broadcast";
  const audio = filter ? new Audio() : (player ??= new Audio());
  activeAudio = audio;
  let settled = false, position = 0, idle = 0;
  const timer = setInterval(() => {
    if (ttsPaused) return;
    if (audio.ended) return finish(done);
    idle = audio.currentTime === position ? idle + 1 : 0;
    position = audio.currentTime;
    if (idle >= 10) finish(fail);
  },500);
  function finish(next) {
    if (settled) return;
    settled = true;
    clearInterval(timer);
    audio.onplaying = audio.onended = audio.onerror = audio.onloadedmetadata = null;
    audio.pause();
    if (filter) radio.release();
    release?.();
    activeAudio = resumeMedia = cancelAttempt = null;
    ttsResumeFn = null;
    if (next && token === speakSessionToken) next();
  }
  cancelAttempt = () => finish(null);
  audio.onended = () => finish(done);
  audio.onerror = () => finish(fail);
  audio.onplaying = () => voiceStatus(label,true);
  audio.onloadedmetadata = () => { audio.playbackRate = rate; };
  audio.src = url;
  audio.playbackRate = rate;
  if (filter) {
    state.session.noRadio = !radio.attach(audio,state.session.radioOn);
    if (state.session.noRadio) radioUnavailable();
  } else radioUnavailable();
  const play = () => {
    if (settled || token !== speakSessionToken) return;
    audio.play().catch(error => {
      if (settled || ttsPaused) return;
      if (error.name === 'NotAllowedError') {
        ttsPaused = true;
        ttsResumeFn = play;
        voiceStatus('点击继续播放');
        syncTTSPauseUI();
      } else finish(fail);
    });
  };
  resumeMedia = play;
  if (ttsPaused) ttsResumeFn = play;
  else play();
}

function playSystem(text,lang,gender,slot,rate,token,done,fail) {
  const pair = resolveGenderVoicePair(lang);
  const base = gender === 'male' ? pair.male : pair.female;
  const spare = pair.all.filter(v => v !== pair.male && v !== pair.female);
  const voice = (slot && spare[(slot-1)*2+Number(gender==='male')]) || base || pair.all[0];
  if (!voice || !window.speechSynthesis) return fail();
  const utter = new SpeechSynthesisUtterance(text);
  utter.voice = voice;
  utter.lang = voice.lang;
  utter.rate = rate;
  utter.pitch = (pair.male === pair.female ? (gender==='male' ? .91 : 1.08) : 1) + (delivery?.pitch || 0);
  let settled = false, remaining = 6;
  const timer = setInterval(() => {
    if (!ttsPaused && --remaining <= 0) finish(fail);
  },1000);
  function finish(next) {
    if (settled) return;
    settled = true;
    clearInterval(timer);
    cancelAttempt = activeUtter = null;
    utter.onend = utter.onerror = utter.onstart = null;
    if (next !== done) speechSynthesis.cancel();
    if (token === speakSessionToken) next?.();
  }
  cancelAttempt = () => finish(null);
  activeUtter = utter;
  utter.onstart = () => {
    remaining = 10 + Math.ceil(text.length * .65 / rate);
    voiceStatus('系统 · ' + voice.name,true);
  };
  utter.onend = () => finish(done);
  utter.onerror = () => finish(fail);
  radioUnavailable();
  try {
    speechSynthesis.speak(utter);
    if (speechSynthesis.paused) speechSynthesis.resume();
  } catch { finish(fail); }
}

function bundledLine(text,lang,gender,slot) {
  const i = introductions[lang]?.indexOf(text) ?? -1;
  return i >= 0 && !slot && gender === (i%2 ? 'male':'female') ? './audio/'+lang+i+'.mp3' : '';
}

function playSpeech(text,lang,slow,gender,done,slot,token,lines,cast,start) {
  const chunks = splitTTSChunks(text,lang==='ja'?110:170);
  const rate = getTargetPlaybackSpeed(lang,gender,slow);
  let index = 0;
  function next() {
    if (token !== speakSessionToken) return;
    if (index === chunks.length) return done();
    const chunk = chunks[index++];
    const mode = state.voiceEngine;
    const attempts = [];
    const media = (url,speed,label,filter=false) => {
      if (token !== speakSessionToken) return;
      playMedia(url,speed,label,token,next,retry,filter);
      if (mode === 'studio' && studio.ready()) bufferSpeech(lang,slow,chunks.slice(index),gender,slot,rate,lines,cast,start);
    };
    const bundled = bundledLine(chunk,lang,gender,slot);
    if (bundled) attempts.push(() => media(bundled,rate,'内置示范',true));
    if (mode === 'studio' && studio.ready()) attempts.push(async () => {
      const url = await studio.synthesize(chunk,lang,gender,slot,rate);
      media(url,1,'Supertonic 3 · '+(gender==='male'?'M':'F')+(slot%5+1),true);
    });
    if (canUseEdgeTTS()) attempts.push(async () => {
      const name = getEdgeVoiceName(lang,gender,slot);
      const url = await fetchEdgeAudioUrl(chunk,name,rate);
      media(url,1,'Edge · '+name.split('-')[2].replace(/Multilingual|Neural/g,''),true);
    });
    const system = () => playSystem(chunk,lang,gender,slot,rate,token,next,retry);
    const online = () => {
      const name = getOnlineRealVoiceName(lang,gender,slot);
      media(onlineUrl(chunk,lang,gender,slot),rate,'在线 · '+name);
    };
    if (mode === 'native') attempts.push(system);
    else {
      attempts.push(...(mode === 'online_formant' ? [online,system] : [system,online]));
      attempts.push(() => media('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl='+lang+'&q='+encodeURIComponent(chunk),rate,'Google 备用'));
    }
    async function retry() {
      if (token !== speakSessionToken) return;
      if (ttsPaused) { ttsResumeFn = retry; return; }
      if (!attempts.length) {
        ttsPaused = true;
        ttsResumeFn = () => { index--; next(); };
        voiceStatus('未播放 · 点击继续重试');
        syncTTSPauseUI();
        showToast(mode==='native'?'请检查系统语音包或切换到自动模式':'语音暂不可用，点击继续重试本句');
        return;
      }
      const loading = setTimeout(() => {
        if (token === speakSessionToken && !ttsPaused && !activeAudio && !activeUtter) voiceStatus('正在缓冲…');
      },250);
      try { await attempts.shift()(); } catch { retry(); } finally { clearTimeout(loading); }
    }
    retry();
    if (mode !== 'studio' && (mode !== 'native' || bundled)) bufferSpeech(lang,slow,chunks.slice(index),gender,slot,rate,lines,cast,start);
  }
  const s = state.session;
  if (s?.kind==='broadcast' && s.recordingReady && lang===s.lang &&
      text===cleanTextForTTS(s.segs[s.activeSegIdx]?.text,lang)) {
    return radioLibrary.play(s,s.activeSegIdx,rate,token,done,next);
  }
  next();
}

// Cache only successful Edge responses. A blocked or full cache must never block playback.
let speechStore;
async function readClip(endpoint) {
  try {
    speechStore ??= caches.open('lotus-speech-v1');
    const store = await speechStore;
    const response = await store.match(endpoint);
    return response && await response.blob();
  } catch { return null; }
}

async function saveClip(endpoint,blob) {
  if (!speechStore || blob.size > 1024*1024) return;
  try {
    const store = await speechStore;
    await store.put(endpoint,new Response(blob));
    const keys = await store.keys();
    if (keys.length > 160) await Promise.all(keys.slice(0,keys.length-144).map(k=>store.delete(k)));
  } catch { /* Memory cache remains available. */ }
}

function onlineUrl(text,lang,gender,slot) {
  const name = getOnlineRealVoiceName(lang,gender,slot);
  return 'https://api.streamelements.com/kappa/v2/speech?voice='+encodeURIComponent(name)+'&text='+encodeURIComponent(text);
}

const warmAudio = new Map();
function warmMedia(url) {
  if (warmAudio.has(url)) return;
  if (warmAudio.size >= 8) warmAudio.delete(warmAudio.keys().next().value);
  const audio = new Audio();
  audio.preload = 'auto';
  audio.onerror = () => warmAudio.delete(url);
  warmAudio.set(url,audio);
  audio.src = url;
}

// Bound lookahead by chunks, not paragraphs. Only one local inference can run at a time.
function bufferSpeech(lang,slow,chunks,gender,slot,rate,lines=[],cast={},start=0) {
  const mode = state.voiceEngine;
  if (navigator.connection?.saveData && !chunks.length) return;
  let left = mode === 'studio' || navigator.connection?.saveData ? 1 : 3;
  function queue(parts,g,s,speed) {
    for (const text of parts) {
      if (left <= 0) break;
      left--;
      const bundled = bundledLine(text,lang,g,s);
      if (bundled) warmMedia(bundled);
      else if (mode === 'studio' && studio.ready()) studio.synthesize(text,lang,g,s,speed).catch(()=>{});
      else if (canUseEdgeTTS() && Date.now() >= edgeRetryAt && edgePending.size < 5) fetchEdgeAudioUrl(text,getEdgeVoiceName(lang,g,s),speed).catch(()=>{});
      else if (mode === 'online_formant' || (mode === 'edge' && Date.now() < edgeRetryAt && !resolveGenderVoicePair(lang).all.length)) warmMedia(onlineUrl(text,lang,g,s));
    }
  }
  queue(chunks,gender,slot,rate);
  for (let i=start; left>0 && i<lines.length; i++) {
    const line = lines[i];
    const p = cast[line.speaker] || {gender:line.gender || (line.speaker ? inferSpeakerGender(line.speaker,i) : null)};
    const text = cleanTextForTTS(line[lang] || line.text,lang);
    if (text) queue(splitTTSChunks(text,lang==='ja'?110:170),p.gender,p.slotIdx||0,
      getTargetPlaybackSpeed(lang,p.gender,slow,p.style||null));
  }
}

// Wait until a learner asks for audio before prefetching adjacent study material.
// Reuse the same speaker and normal rate as the individual playback buttons.
function studyLookahead(lang) {
  const s = state.session;
  let lines = [], cast = {}, start = 0;
  if (s?.lang === lang) {
    if (s.kind === 'broadcast' && s.recordings) return {lines,cast,start};
    if (s.kind === 'immersion' || s.kind === 'broadcast') {
      lines = s.segs || s.unit.immersion_content.script_segments;
      cast = s.cast;
      start = Math.max(0,s.activeSegIdx+1);
    } else if (s.kind === 'reading') {
      lines = (s.item.paragraphs || [s.item]).map(p=>({text:p.text,gender:'female'}));
      start = Math.max(0,s.activeParaIdx+1);
    } else if (s.kind === 'queue' && s.phase === 'vocab') {
      lines = [s.preVocab[s.vocabIdx]?.exampleSentence,
        ...s.preVocab.slice(s.vocabIdx+1,s.vocabIdx+3).map(v=>v.term)].map(text=>({text}));
    } else if (s.kind === 'queue') {
      lines = s.queue.slice(s.index+1,s.index+3).map(q=>({text:q.audio_text||q.audioText}));
    } else if (s.kind === 'vbank') {
      lines = s.items.slice(s.idx+1,s.idx+3).map(v=>({text:v.w}));
    } else if (s.kind === 'qbank') {
      lines = s.items.slice(s.idx+1,s.idx+3).map(q=>({text:/_{2,}/.test(q.prompt) ? q.prompt.replace(/_{2,}/g,q.answer) : q.answer}));
    }
  } else if (!s && state.activeTab === 'flashcards' && state.selectedLang === lang) {
    lines = state.fcDeck.slice(state.fcIndex+1,state.fcIndex+3).map(v=>({text:v.term}));
  }
  return {lines,cast,start};
}

// Prime the opening turns of bundled material while the learner reads the scene.
// Don't upload imported text on open or download ahead in data-saver mode.
function primeScene() {
  const s = state.session;
  if (!s || !canUseEdgeTTS() || Date.now() < edgeRetryAt || navigator.connection?.saveData) return;
  if (s.kind === 'immersion') {
    if (!window['LOTUS_BUILTIN_'+s.lang.toUpperCase()]?.units?.includes(s.unit)) return;
  } else {
    const type = 'readings';
    if (![window.LOTUS_BUILTIN_MEDIA,window.LOTUS_BUILTIN_QBMEDIA].some(pack =>
        pack?.[s.lang]?.[type]?.includes(s.item))) return;
  }
  const {lines,cast,start} = studyLookahead(s.lang);
  bufferSpeech(s.lang,false,[],null,0,1,lines,cast,start);
}
