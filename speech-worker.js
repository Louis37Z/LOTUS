import {loadTextToSpeech, loadVoiceStyle, writeWavFile} from './vendor/supertonic.js';

const root = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323';
const styles = new Map();
let model;
let pending;
let running = false;

// Only the newest request should run after a user skips a line.
self.onmessage = async ({data}) => {
  pending = data;
  if (running) return;
  running = true;
  while (pending) {
    const {id, text, lang, voice, speed, warm} = pending;
    pending = null;
    try {
      model ??= (await loadTextToSpeech(root + '/onnx', {executionProviders:['wasm']},
        (_, step, total) => postMessage({step, total}))).textToSpeech;
      if (warm) { postMessage({ready:true}); continue; }
      if (pending) continue;
      if (!styles.has(voice)) styles.set(voice, await loadVoiceStyle([root + '/voice_styles/' + voice + '.json']));
      const {wav, duration} = await model.call(text, lang, styles.get(voice), 6, speed);
      const buffer = writeWavFile(wav.slice(0, Math.ceil(duration[0] * model.sampleRate)), model.sampleRate);
      postMessage({id, buffer}, [buffer]);
    } catch (err) {
      postMessage({id, error: String(err)});
    }
  }
  running = false;
};
