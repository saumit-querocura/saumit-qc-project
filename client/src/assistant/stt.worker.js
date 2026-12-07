// On-device speech recognition (Whisper, via ONNX Runtime WebAssembly). Audio never leaves this device.
//
// Two models, for speed:
//  - "wake": Whisper tiny (~40 MB). Listens for "Hey Agram" with a tiny hint and stops after a few words,
//    so waking is quick even on modest laptops.
//  - "main": Whisper base (~80 MB), or small (~250 MB) for best accuracy. Hears the request itself, with a
//    hint naming the team ("Hey Agram. Udantika Dhar, Venkatesh Rao…") so Indian names come out spelled right.
// Always English: the model is told the language up front, so it never switches to Hindi or translates.
// Output is capped to what the length of the audio could hold, and repeated phrases are blocked, so it
// can't get stuck repeating itself (which was also what made it slow).
// Models download once from Hugging Face and stay in the browser cache. Several CPU cores are used when the
// page is cross-origin isolated.
import { AutoProcessor, AutoTokenizer, WhisperForConditionalGeneration, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = new URL('../ort/', import.meta.url).href;
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
env.backends.onnx.wasm.proxy = false;

const MODELS = { wake: 'onnx-community/whisper-tiny', base: 'onnx-community/whisper-base', small: 'onnx-community/whisper-small' };
const loaded = {};
let hint = 'Hey Agram.', mainSize = 'base';

function load(which) {
  const id = MODELS[which];
  const progress_callback = (p) => { if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', which, file: p.file, loaded: p.loaded, total: p.total }); };
  loaded[id] ||= Promise.all([
    AutoProcessor.from_pretrained(id, { progress_callback }),
    AutoTokenizer.from_pretrained(id, { progress_callback }),
    WhisperForConditionalGeneration.from_pretrained(id, { dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, device: 'wasm', progress_callback }),
  ]).then(([processor, tokenizer, model]) => {
    const tid = (t) => tokenizer.model.tokens_to_ids.get(t);
    const m = { processor, tokenizer, model, prev: tid('<|startofprev|>'), lang: (l) => tid(`<|${l}|>`), start: tid('<|startoftranscript|>'), transcribe: tid('<|transcribe|>'), plain: tid('<|notimestamps|>') };
    self.postMessage({ type: 'ready', which });
    return m;
  }).catch((e) => { delete loaded[id]; self.postMessage({ type: 'error', which, message: String(e?.message || e) }); throw e; });
  return loaded[id];
}

async function hear(m, audio, { prompt, maxTokens }) {
  const inputs = await m.processor(audio);
  const head = [m.start, m.lang('en'), m.transcribe, m.plain];
  const promptIds = prompt ? m.tokenizer.encode(` ${prompt}`, { add_special_tokens: false }).slice(-120) : [];
  const init = promptIds.length ? [m.prev, ...promptIds, ...head] : head;
  // People say about 2–3 words a second; ~5 tokens a second of audio is plenty, and a hard stop for loops.
  const seconds = audio.length / 16000;
  const cap = Math.max(8, Math.min(maxTokens, Math.ceil(seconds * 5) + 6));
  const out = await m.model.generate({ ...inputs, decoder_input_ids: [init], max_new_tokens: cap, no_repeat_ngram_size: 4, repetition_penalty: 1.1 });
  const ids = Array.from(out.tolist()[0]).map(Number).slice(init.length);
  return m.tokenizer.decode(ids, { skip_special_tokens: true }).trim();
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') { load('wake').catch(() => {}); load(mainSize).catch(() => {}); return; }
  if (data.type === 'config') {
    if (data.hint != null) hint = String(data.hint).slice(0, 500);
    if (data.size && MODELS[data.size] && data.size !== mainSize) { mainSize = data.size; load(mainSize).catch(() => {}); }
    return;
  }
  if (data.type === 'hear') {
    const t0 = performance.now();
    try {
      const wake = data.kind === 'wake';
      const m = await load(wake ? 'wake' : mainSize);
      // The wake check only needs the first few words; the request gets the team's names as a hint.
      const text = await hear(m, data.audio, wake
        ? { prompt: 'Hey Agram.', maxTokens: 10 }
        : { prompt: hint, maxTokens: 90 });
      self.postMessage({ type: 'heard', id: data.id, text, ms: Math.round(performance.now() - t0), threads: env.backends.onnx.wasm.numThreads });
    } catch (e) { self.postMessage({ type: 'heard', id: data.id, text: '', error: String(e?.message || e) }); }
  }
};
