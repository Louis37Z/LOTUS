// One model, independent voice styles. The worker owns the large ONNX sessions.
const studio = (() => {
  let worker, current, serial = 0;
  const clips = new Map();
  function cancel() {
    if (!current) return;
    clearTimeout(current.timer);
    current.reject(new Error('Playback cancelled'));
    current = null;
  }
  function fail() {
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
    cancel();
    return new Promise((resolve,reject) => {
      if (!worker) {
        worker = new Worker('./speech-worker.js', {type:'module'});
        worker.onerror = fail;
        worker.onmessage = ({data}) => {
          if (data.step) {
            showToast('本地语音加载中 · ' + data.step + '/' + data.total);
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
      current = {id:++serial, key, resolve, reject, timer:setTimeout(fail, 240000)};
      worker.postMessage({id:serial, text, lang, voice, speed});
    });
  }
  return {synthesize, cancel};
})();
