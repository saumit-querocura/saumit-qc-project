// End-to-end encrypted notebook pages. The page is encrypted here in the browser with a key made from a
// passphrase (PBKDF2-SHA256, 310,000 rounds → AES-256-GCM). The server, its backups and its admins only
// ever see the sealed copy; without the passphrase nobody (X-factor included) can read the page.
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64Big = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const ITERATIONS = 310_000;

export async function deriveKey(passphrase, saltB64, iter = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** A new key for a page being locked. */
export async function newLock(passphrase, hint = '') {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  return { key: await deriveKey(passphrase, salt), salt, iter: ITERATIONS, hint: hint.trim().slice(0, 100) };
}
/** Seal a page (TipTap JSON) with an unlocked key. Returns what the server stores. */
export async function seal(lock, doc) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock.key, enc.encode(JSON.stringify({ doc })));
  return { v: 1, salt: lock.salt, iv: b64(iv), data: b64Big(data), iter: lock.iter, hint: lock.hint || '' };
}
/** Open a sealed page. Throws if the passphrase (key) is wrong. */
export async function open(key, sealed) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv) }, key, unb64(sealed.data));
  return JSON.parse(dec.decode(plain)).doc;
}
/** Pages unlocked in this window (forgotten when the app closes, or with "Lock now"). */
export const unlocked = new Map();
