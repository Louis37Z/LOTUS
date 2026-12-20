// Keep one media element across turns so mobile playback permission carries over.
let player, radioPlayer, resumeMedia, cancelAttempt, lastSource = '';
function voiceStatus(label, playing=false) {
  if (playing) lastSource = label;
  for (const el of document.querySelectorAll('[data-voice-status]')) el.textContent = label;
}

function playMedia(url, rate, label, token, done, fail, filter=false, release=null) {
  if (token !== speakSessionToken) return;
  // Keep a dedicated element for the Web Audio graph across all broadcast turns.
  filter = filter && state.session?.kind === "broadcast";
  const audio = filter ? (radioPlayer ??= new Audio()) : (player ??= new Audio());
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
    if (release) { audio.removeAttribute("src"); audio.load(); release(); }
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
    if (state.session.noRadio) {
      radioUnavailable();
      // A previously connected element cannot produce sound with a suspended context.
      if (radio.bound()) {
        radioPlayer=null;
        radio.reset();
        return finish(fail);
      }
    }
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

async function playSpeech(text,lang,slow,gender,done,slot,token,repair=false) {
  const rate=getTargetPlaybackSpeed(lang,gender,slow);
  const s=state.session;
  if (s?.kind==='broadcast' && s.recordingReady && lang===s.lang &&
      text===cleanTextForTTS(s.segs[s.activeSegIdx]?.text,lang)) {
    return radioLibrary.play(s,s.activeSegIdx,rate,token,done);
  }
  const path=unitAudio.location(text,lang,gender,slot);
  const retry=()=>{
    if (token!==speakSessionToken) return;
    ttsPaused=true;
    ttsResumeFn=()=>playSpeech(text,lang,slow,gender,done,slot,token);
    voiceStatus('录音暂不可用 · 继续重试');
    syncTTSPauseUI();
  };
  const failed=()=>{
    if (token!==speakSessionToken) return;
    unitAudio.drop(path);
    if (!repair) return playSpeech(text,lang,slow,gender,done,slot,token,true);
    retry();
  };
  try {
    voiceStatus('正在准备录音…');
    const blob=await unitAudio.get(path,undefined,repair);
    if (token!==speakSessionToken) return;
    const url=URL.createObjectURL(blob);
    const label=path.startsWith('./')?'内置示范':'云端录音 · '+clipId(lang,text,gender,slot).voice;
    playMedia(url,rate,label,token,done,failed,false,()=>URL.revokeObjectURL(url));
  } catch(error) {
    if (token!==speakSessionToken) return;
    retry();
    if (!error.missing || !resolveGenderVoicePair(lang).all.length) return;
    // Imported lessons and ad-hoc words may have no published clip.
    const device=document.getElementById('tts-device');
    device.hidden=false;
    device.onclick=()=>{
      if (token!==speakSessionToken) return;
      ttsResumeFn=null;
      ttsPaused=false;
      syncTTSPauseUI();
      playSystem(text,lang,gender,slot,rate,token,done,retry);
    };
  }
}
