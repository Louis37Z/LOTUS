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
  let ctx, source, dry, wet, high;
  function unlock() {
    try {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      ctx ??= new Context();
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch (_) { /* Keep ordinary audio available. */ }
  }
  function enable(on) {
    if (!source) return;
    dry.gain.setTargetAtTime(on ? 0 : 1,ctx.currentTime,0.015);
    wet.gain.setTargetAtTime(on ? 1.18 : 0,ctx.currentTime,0.015);
  }
  function release() {
    source?.disconnect();
  }
  function attach(audio, on) {
    release();
    if (!ctx || ctx.state !== 'running') return false;
    try {
      if (source) {
        source.connect(dry);
        source.connect(high);
        enable(on);
        return true;
      }
      if (!dry) {
        dry = ctx.createGain();
        wet = ctx.createGain();
        dry.connect(ctx.destination);
        wet.connect(ctx.destination);
      }
      high = ctx.createBiquadFilter();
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
  return {unlock,enable,release,attach,bound:()=>Boolean(source),reset:()=>{release();source=null;}};
})();
