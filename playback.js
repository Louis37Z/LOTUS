// Keep one media element across turns so mobile playback permission carries over.
let player, resumeMedia, cancelAttempt, lastSource = '';
const voiceLabels = {edge:'自动 · Edge 优先', studio:'Supertonic 3', native:'系统语音', online_formant:'在线语音'};
function voiceStatus(label, playing=false) {
  if (playing) lastSource = label;
  for (const el of document.querySelectorAll('[data-voice-status]')) el.textContent = label;
}

function playMedia(url, rate, label, token, done, fail, filter=false) {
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

function playSpeech(text,lang,slow,gender,done,slot,token,onStarted) {
  const chunks = splitTTSChunks(text,lang==='ja'?110:170);
  const rate = getTargetPlaybackSpeed(lang,gender,slow);
  let index = 0;
  function next() {
    if (token !== speakSessionToken) return;
    if (index === chunks.length) return done();
    const chunk = chunks[index++];
    const mode = state.voiceEngine;
    const attempts = [];
    const media = (url,speed,label,filter=false) => playMedia(url,speed,label,token,next,retry,filter);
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
      media('https://api.streamelements.com/kappa/v2/speech?voice='+encodeURIComponent(name)+'&text='+encodeURIComponent(chunk),rate,'在线 · '+name);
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
      voiceStatus('准备语音…');
      try { await attempts.shift()(); } catch { retry(); }
    }
    retry();
    if (index === 1) onStarted?.();
  }
  next();
}
