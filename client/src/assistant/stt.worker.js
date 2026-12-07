// On-device speech recognition (Whisper, via ONNX Runtime WebAssembly). Audio never leaves this device.
// The model (~80 MB) downloads once from Hugging Face and is then kept in the browser's cache.
import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.wasmPaths = new URL('../ort/', import.meta.url).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

const MODEL = 'onnx-community/whisper-base';
let asr = null;
let loading = null;

function load() {
  loading ||= pipeline('automatic-speech-recognition', MODEL, {
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
    device: 'wasm',
    progress_callback: (p) => { if (p.status === 'progress' && p.total) self.postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total }); },
  }).then((p) => { asr = p; self.postMessage({ type: 'ready' }); return p; })
    .catch((e) => { loading = null; self.postMessage({ type: 'error', message: String(e?.message || e) }); throw e; });
  return loading;
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') { load().catch(() => {}); return; }
  if (data.type === 'hear') {
    try {
      const p = asr || await load();
      const out = await p(data.audio, { language: data.language || 'en', task: 'transcribe' });
      self.postMessage({ type: 'heard', id: data.id, text: String(out?.text || '').trim() });
    } catch (e) { self.postMessage({ type: 'heard', id: data.id, text: '', error: String(e?.message || e) }); }
  }
};
