// On-device speech recognition (Whisper, via ONNX Runtime WebAssembly). Audio never leaves this device.
// The model (~80 MB) downloads once from Hugging Face and is then kept in the browser's cache.
//
// Whisper is given a short hint ("Hey Agram. Priya, Rohan, Udantika…") before each utterance, so it spells
// the wake words and teammates' names the way they're written here instead of guessing ("Utantica").
import { AutoProcessor, AutoTokenizer, WhisperForConditionalGeneration, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = new URL('../ort/', import.meta.url).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

const MODEL = 'onnx-community/whisper-base';
let parts = null, loading = null, hint = 'Hey Agram.';

function load() {
  const progress_callback = (p) => { if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total }); };
  loading ||= Promise.all([
    AutoProcessor.from_pretrained(MODEL, { progress_callback }),
    AutoTokenizer.from_pretrained(MODEL, { progress_callback }),
    WhisperForConditionalGeneration.from_pretrained(MODEL, { dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, device: 'wasm', progress_callback }),
  ]).then(([processor, tokenizer, model]) => {
    const id = (t) => tokenizer.model.tokens_to_ids.get(t);
    parts = { processor, tokenizer, model, prev: id('<|startofprev|>'), lang: (l) => id(`<|${l}|>`), start: id('<|startoftranscript|>'), transcribe: id('<|transcribe|>'), plain: id('<|notimestamps|>') };
    self.postMessage({ type: 'ready' });
    return parts;
  }).catch((e) => { loading = null; self.postMessage({ type: 'error', message: String(e?.message || e) }); throw e; });
  return loading;
}

async function hear(audio, language) {
  const p = parts || await load();
  const inputs = await p.processor(audio);
  const head = [p.start, p.lang(language) ?? p.lang('en'), p.transcribe, p.plain];
  const promptIds = hint ? p.tokenizer.encode(` ${hint}`, { add_special_tokens: false }).slice(-120) : [];
  const init = promptIds.length ? [p.prev, ...promptIds, ...head] : head;
  const out = await p.model.generate({ ...inputs, decoder_input_ids: [init], max_new_tokens: 96 });
  const ids = Array.from(out.tolist()[0]).map(Number).slice(init.length);
  return p.tokenizer.decode(ids, { skip_special_tokens: true }).trim();
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') { load().catch(() => {}); return; }
  if (data.type === 'hint') { hint = String(data.text || '').slice(0, 400); return; }
  if (data.type === 'hear') {
    try { self.postMessage({ type: 'heard', id: data.id, text: await hear(data.audio, data.language || 'en') }); }
    catch (e) { self.postMessage({ type: 'heard', id: data.id, text: '', error: String(e?.message || e) }); }
  }
};
