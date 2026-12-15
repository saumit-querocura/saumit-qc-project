// What happens to the message box text as people type in English letters. Pure functions, so they can be tested
// without a browser: find the word being typed, convert it when a space or punctuation follows, undo with Backspace.

const SEPARATOR = /[\s.,!?;:)\]}"'।॥၊་།]/u;
const WORD_END = /[A-Za-z0-9']+$/;

/**
 * The English-letter word right before the caret, if it's one to convert: not an @mention, /command, #tag,
 * link, email, code in backticks, or an all-capitals word like "PDF". Returns { start, end, word } or null.
 */
export function wordAt(value, caret, { digits = false } = {}) {
  const before = value.slice(0, caret);
  const m = before.match(WORD_END);
  if (!m) return null;
  let word = m[0];
  let start = caret - word.length;
  // a leading apostrophe is quoting, not part of the word (except in Tibetan Wylie, where callers pass it)
  while (word.startsWith("'") && word.length > 1) { word = word.slice(1); start++; }
  if (/^'+$/.test(word)) return null;
  if (/[A-Za-z0-9]/.test(value[caret] || '')) return null;
  if (!digits && /\d/.test(word)) return null;
  if (!/[A-Za-z]/.test(word)) return null;
  const prevChar = value[start - 1] || '';
  if (/[@/#\\:._\-=+&%$~*<>[{|]/.test(prevChar) || /[\p{L}\p{M}]/u.test(prevChar)) return null;
  const chunkStart = value.lastIndexOf(' ', start - 1) + 1;
  const chunk = value.slice(Math.max(chunkStart, value.lastIndexOf('\n', start - 1) + 1), caret);
  if (/:\/\/|www\.|@|^\//.test(chunk)) return null;
  if (((before.match(/`/g) || []).length % 2) === 1) return null;
  if (word.length >= 2 && word === word.toUpperCase() && /[A-Z]/.test(word)) return null;
  return { start, end: start + word.length, word };
}

/**
 * Called after each change to the box. If exactly one separator was just typed after a word, convert that word.
 * `convert(word)` returns { text, list } (text is null to leave the word alone).
 * Returns null (nothing to do) or { value, caret, conversion: { start, end, roman, text, list, sep } }.
 */
export function afterInput(prev, value, caret, convert, opts = {}) {
  if (caret < 1 || value.length !== prev.length + 1) return null;
  const sep = value[caret - 1];
  if (!SEPARATOR.test(sep)) return null;
  if (value.slice(0, caret - 1) + value.slice(caret) !== prev) return null;
  const hit = wordAt(value, caret - 1, opts);
  if (!hit) return null;
  const out = convert(hit.word, hit.start);
  if (!out || !out.text || out.text === hit.word) return null;
  const tail = value.slice(hit.end);
  const next = value.slice(0, hit.start) + out.text + (opts.sepFor ? opts.sepFor(sep) : sep) + tail.slice(1);
  const end = hit.start + out.text.length;
  const sepOut = opts.sepFor ? opts.sepFor(sep) : sep;
  return { value: next, caret: end + sepOut.length, conversion: { start: hit.start, end, roman: hit.word, text: out.text, list: out.list || [], sep: sepOut } };
}

/**
 * Backspace right after a conversion takes the word back to the letters that were typed (like undoing autocorrect).
 * Returns null or { value, caret }.
 */
export function undoAfterBackspace(prev, value, caret, conversion) {
  if (!conversion) return null;
  const { start, end, roman, text, sep } = conversion;
  if (prev.slice(start, end) !== text || prev.slice(end, end + sep.length) !== sep) return null;
  if (value !== prev.slice(0, end) + prev.slice(end + sep.length) || caret !== end) return null;
  return { value: prev.slice(0, start) + roman + prev.slice(end + sep.length), caret: start + roman.length };
}

/** Replace text[start, end) with `insert`, and say where the caret goes. */
export function replaceRange(value, start, end, insert) {
  return { value: value.slice(0, start) + insert + value.slice(end), caret: start + insert.length };
}

/** Before sending: convert the last word if it's still in English letters. Returns the text to send. */
export function finishText(value, convert, opts = {}) {
  const trimmed = value.replace(/\s+$/, '');
  const hit = wordAt(trimmed, trimmed.length, opts);
  if (!hit) return value;
  const out = convert(hit.word, hit.start);
  if (!out || !out.text || out.text === hit.word) return value;
  return trimmed.slice(0, hit.start) + out.text + value.slice(hit.end);
}

/**
 * A word changed when "." ":" "'" or "/" followed it, but the next key was a letter or "/" with no space:
 * it was a link, email or file name ("https://", "google.com", "don't"), so put back what was typed.
 */
export function undoIfJoined(prev, value, caret, conversion) {
  if (!conversion || !/^[.:'/]$/.test(conversion.sep)) return null;
  const { start, end, roman, text, sep } = conversion;
  if (value.length !== prev.length + 1 || caret !== end + sep.length + 1) return null;
  if (prev.slice(start, end) !== text || prev.slice(end, end + sep.length) !== sep) return null;
  const typed = value[caret - 1];
  if (!/[A-Za-z0-9/@]/.test(typed) || value.slice(0, caret - 1) + value.slice(caret) !== prev) return null;
  const next = prev.slice(0, start) + roman + sep + typed + prev.slice(end + sep.length);
  return { value: next, caret: start + roman.length + sep.length + 1 };
}
