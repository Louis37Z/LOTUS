// One model, independent voice styles. The worker owns the large ONNX sessions.
const studio = (() => {
  let worker, current, serial = 0;
  let loaded = false, loadingTimer, message = '首次约 290 MB，建议使用 Wi-Fi';
  function update(text) {
    message = text;
    const el = document.getElementById('model-status');
    if (el && state.voiceEngine === 'studio') el.textContent = text;
  }
  const clips = new Map();
  function cancel() {
    if (!current) return;
    clearTimeout(current.timer);
    current.reject(new Error('Playback cancelled'));
    current = null;
  }
  function fail() {
    clearTimeout(loadingTimer);
    loaded = false;
    update('本地加载失败，暂用备用语音。重新选择可重试。');
    worker?.terminate();
    worker = null;
    if (current) {
      clearTimeout(current.timer);
      current.reject(new Error('Local synthesis unavailable'));
      current = null;
    }
  }
  function synthesize(text, lang, gender, slot, speed) {
    const voice = (gender === 'male' ? 'M' : 'F') + (slot % 5 + 1);
    const key = JSON.stringify([lang, voice, text, speed]);
    if (clips.has(key)) return Promise.resolve(clips.get(key));
    if (current?.key === key) return current.promise;
    cancel();
    const promise = new Promise((resolve,reject) => {
      current = {id:++serial, key, resolve, reject, timer:setTimeout(fail, 15000)};
      worker.postMessage({id:serial, text, lang, voice, speed});
    });
    current.promise = promise;
    return promise;
  }
  function warm() {
    if (worker) return;
    update('首次约 290 MB · 正在加载，暂用备用语音');
    try {
      if (!worker) {
        worker = new Worker('./speech-worker.js', {type:'module'});
        worker.onerror = fail;
        worker.onmessage = ({data}) => {
          if (data.ready) {
            clearTimeout(loadingTimer);
            loaded = true;
            update('本地模型已就绪 · 五语共用');
            return;
          }
          if (data.error && !loaded) return fail();
          if (data.step) {
            update('加载中 ' + data.step + '/' + data.total + ' · 暂用备用语音');
            return;
          }
          if (!current || data.id !== current.id) return;
          if (data.error) return fail();
          clearTimeout(current.timer);
          const url = URL.createObjectURL(new Blob([data.buffer], {type:'audio/wav'}));
          if (clips.size >= 32) {
            const oldest = clips.keys().next().value;
            URL.revokeObjectURL(clips.get(oldest));
            clips.delete(oldest);
          }
          clips.set(current.key, url);
          current.resolve(url);
          current = null;
        };
      }
      loadingTimer = setTimeout(fail,240000);
      worker.postMessage({warm:true});
    } catch { fail(); }
  }
  return {synthesize, cancel, warm, ready:()=>loaded, status:()=>message};
})();

// A character keeps the same pace and pause length on replay.
const deliveryStyles = [
  {name:'沉稳', pace:0.94, pause:355, pitch:-0.03},
  {name:'爽快', pace:1.07, pause:160, pitch:0.02},
  {name:'温和', pace:0.98, pause:285, pitch:0.03},
  {name:'干练', pace:1.03, pause:205, pitch:-0.01}
];

function characterStyle(name, cast) {
  let index = Array.from(name).reduce((n,ch) => n + ch.codePointAt(0), 0) % deliveryStyles.length;
  const used = new Set(Object.values(cast).map(p => p.style));
  if (used.size < deliveryStyles.length) {
    while (used.has(deliveryStyles[index])) index = (index + 1) % deliveryStyles.length;
  }
  return deliveryStyles[index];
}

// Only same-origin or blob audio can safely enter Web Audio. Cross-origin
// elements without CORS would become silent when attached to a source node.
const radio = (() => {
  let ctx, source, dry, wet;
  function unlock() {
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      ctx ??= new Context();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch (_) { /* Keep ordinary audio available. */ }
  }
  function enable(on) {
    if (!source) return;
    dry.gain.setTargetAtTime(on ? 0 : 1,ctx.currentTime,0.015);
    wet.gain.setTargetAtTime(on ? 1.18 : 0,ctx.currentTime,0.015);
  }
  function release() {
    source?.disconnect();
    source = null;
  }
  function attach(audio, on) {
    release();
    if (!ctx || ctx.state !== 'running') return false;
    try {
      if (!dry) {
        dry = ctx.createGain();
        wet = ctx.createGain();
        dry.connect(ctx.destination);
        wet.connect(ctx.destination);
      }
      const high = ctx.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.value = 130;
      const low = ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 5900;
      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2400;
      presence.gain.value = 3;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -23;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.006;
      compressor.release.value = 0.18;
      high.connect(presence).connect(low).connect(compressor).connect(wet);
      source = ctx.createMediaElementSource(audio);
      source.connect(dry);
      source.connect(high);
      enable(on);
      return true;
    } catch (_) {
      return false;
    }
  }
  return {unlock,enable,release,attach};
})();
