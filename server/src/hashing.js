// A small pool of worker threads for password hashing (bcrypt is deliberately slow: ~70 ms per check).
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import bcrypt from 'bcryptjs';

const SIZE = Math.max(1, Math.min(Number(process.env.QC_HASH_WORKERS || 0) || Math.min(4, os.cpus().length - 1 || 1), 8));
const workers = [];
const pending = new Map();
let seq = 0, next = 0, broken = false;

function spawn(i) {
  const w = new Worker(new URL('./hash-worker.js', import.meta.url));
  w.unref();
  w.on('message', ({ id, result, error }) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.reject(new Error(error)); else p.resolve(result);
  });
  // If workers can't run (e.g. inside a packaged app), finish waiting requests here and stop using them
  const fail = () => {
    broken = true;
    workers[i] = null;
    for (const [id, p] of pending) { pending.delete(id); p.resolve(direct(p.msg)); }
  };
  w.on('error', fail);
  w.on('exit', (code) => { if (code !== 0) fail(); });
  workers[i] = w;
}
try { for (let i = 0; i < SIZE; i++) spawn(i); } catch { broken = true; }

const direct = (msg) => (msg.op === 'hash' ? bcrypt.hashSync(msg.password, 10) : bcrypt.compareSync(msg.password, msg.hash || ''));
function run(msg) {
  // Fallback (workers unavailable): do it here, still correct, just not parallel
  if (broken) return Promise.resolve(direct(msg));
  const i = next++ % SIZE;
  if (!workers[i]) { try { spawn(i); } catch { broken = true; return Promise.resolve(direct(msg)); } }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, msg });
    // Safety net: never wait more than 10 s for a worker
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve(direct(msg)); } }, 10e3).unref();
    workers[i].postMessage({ ...msg, id });
  });
}

export const hashPassword = (password) => run({ op: 'hash', password: String(password) });
export const verifyPassword = (password, hash) => run({ op: 'verify', password: String(password || ''), hash });
// Checked when the email has no account, so a wrong email takes as long as a wrong password
export const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8DPLKXt1FYB.J3ly.u5t4dC5hDf5bW';
export function stopHashing() { workers.forEach((w) => w?.terminate()); }
