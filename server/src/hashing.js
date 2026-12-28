// A small pool of worker threads for password hashing (bcrypt is deliberately slow: ~70 ms per check).
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import bcrypt from 'bcryptjs';

const SIZE = Math.max(1, Math.min(Number(process.env.QC_HASH_WORKERS || 0) || Math.min(4, os.cpus().length - 1 || 1), 8));
// How slow one password check is (each step up doubles the work for someone guessing). Older, quicker hashes are
// replaced the next time the person signs in (see needsRehash).
export const COST = Math.min(15, Math.max(10, Number(process.env.QC_HASH_COST) || 12));
const MAX_WAITING = 200;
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

const direct = (msg) => (msg.op === 'hash' ? bcrypt.hashSync(msg.password, COST) : bcrypt.compareSync(msg.password, msg.hash || ''));
const busy = () => Object.assign(new Error('Agram is very busy right now. Please try again in a moment.'), { status: 503, expose: true });
function run(msg) {
  // Fallback (workers unavailable): do it here, still correct, just not parallel
  if (broken) return Promise.resolve(direct(msg));
  const i = next++ % SIZE;
  if (!workers[i]) { try { spawn(i); } catch { broken = true; return Promise.resolve(direct(msg)); } }
  if (pending.size >= MAX_WAITING) return Promise.reject(busy());
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, msg });
    // Never wait for ever. The check is not done here instead: under a flood of sign-ins that would stall everyone else.
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(busy()); } }, 20e3).unref();
    workers[i].postMessage({ ...msg, id, cost: COST });
  });
}

export const hashPassword = (password) => run({ op: 'hash', password: String(password) });
export const verifyPassword = (password, hash) => run({ op: 'verify', password: String(password || ''), hash });
// Checked when the email has no account, so a wrong email takes as long as a wrong password
export const DUMMY_HASH = `$2a$${COST}$CwTycUXWue0Thq9StjUM0uJ8DPLKXt1FYB.J3ly.u5t4dC5hDf5bW`;
/** Was this password stored with an older, quicker setting? */
export const needsRehash = (hash) => { try { return bcrypt.getRounds(hash) < COST; } catch { return false; } };
export function stopHashing() { workers.forEach((w) => w?.terminate()); }
