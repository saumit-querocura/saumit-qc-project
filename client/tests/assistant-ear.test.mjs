import test from 'node:test';
import assert from 'node:assert/strict';
import { createEar } from '../src/assistant/ear.js';

test('wake detection queues at 360 ms of quiet and does not transcribe Agram speaking', async (t) => {
  const sent = [];
  let worker, processor, bufferSize;
  const restore = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  };
  restore('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  restore('Worker', class {
    constructor() { worker = this; }
    postMessage(m) { sent.push(m); }
    terminate() {}
  });
  restore('AudioContext', class {
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor(size) { bufferSize = size; return processor = { connect() {}, disconnect() {} }; }
    close() { return Promise.resolve(); }
  });
  const e = createEar({});
  t.after(() => e.stop());
  await e.start();
  assert.equal(bufferSize, 2048);
  worker.onmessage({ data: { type: 'ready', which: 'wake' } });
  const feed = (n, amplitude) => {
    for (let i = 0; i < n; i++) processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(480).fill(amplitude) } });
  };
  feed(20, 0.12);
  feed(11, 0);
  await Promise.resolve();
  assert.equal(sent.filter((m) => m.type === 'hear').length, 0);
  feed(1, 0);
  await Promise.resolve();
  assert.equal(sent.at(-1).kind, 'wake');
  worker.onmessage({ data: { type: 'heard', id: sent.at(-1).id, text: 'No wake phrase' } });
  await Promise.resolve();
  e.mute(true);
  feed(20, 0.12);
  e.mute(false);
  feed(20, 0);
  await Promise.resolve();
  assert.equal(sent.filter((m) => m.type === 'hear').length, 1);
});
