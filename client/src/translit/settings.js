// This device's typing settings: which language the keyboard types, how, and the words this person picked.
// Kept in localStorage only; nothing here is sent to the server.
import { TYPING_LANGUAGES } from './languages.js';

const KEY = 'qc.typing';
const ON = 'qc.typing.on';
const LEARNED = (code) => `qc.typing.learned.${code}`;
export const TYPING_EVENT = 'qc:typing';
const MAX_LEARNED = 600;

const read = (k, fallback) => { try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const announce = () => { try { window.dispatchEvent(new Event(TYPING_EVENT)); } catch { /* not in a browser */ } };

/** { lang: '' | code, method: 'letters' | 'keyboard', suggestions: boolean, chosen: boolean } */
export function typingSettings(interfaceLang = 'en') {
  const saved = read(KEY, null);
  if (saved && (saved.lang === '' || TYPING_LANGUAGES[saved.lang])) return { method: 'letters', suggestions: true, ...saved, chosen: true };
  // Until someone chooses, offer the interface language's own keyboard (switched off until they turn it on)
  const lang = interfaceLang !== 'en' && TYPING_LANGUAGES[interfaceLang] ? interfaceLang : '';
  return { lang, method: 'letters', suggestions: true, chosen: false };
}

export function saveTypingSettings(next) {
  const { chosen, ...rest } = next; // eslint-disable-line no-unused-vars
  write(KEY, rest);
  announce();
}

/** Whether the message boxes are typing in the keyboard language right now (the switch next to the box). */
export const typingOn = () => read(ON, false) === true;
export function setTypingOn(on) { write(ON, !!on); announce(); }

export const learnedWords = (code) => read(LEARNED(code), {});
export function learnWord(code, typed, pick) {
  const all = learnedWords(code);
  const k = String(typed).toLowerCase();
  delete all[k];
  all[k] = pick;
  const keys = Object.keys(all);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_LEARNED))) delete all[old];
  write(LEARNED(code), all);
}
export function forgetLearned(code) {
  try { if (code) localStorage.removeItem(LEARNED(code)); else Object.keys(TYPING_LANGUAGES).forEach((c) => localStorage.removeItem(LEARNED(c))); } catch { /* ignore */ }
  announce();
}
