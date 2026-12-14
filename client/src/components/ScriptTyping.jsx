// Typing in another language inside Agram's message boxes. Phones and browsers don't let a website change the
// system keyboard, so Agram does it itself: a switch next to the box (EN ⇄ the keyboard language), English
// letters turned into the language's script as each word ends, a suggestion bar, and Agram's own script keyboard.
// Everything runs on this device; nothing typed here is sent anywhere until the person sends the message.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGE_LIST, getLang } from '../i18n.js';
import { TYPING_LANGUAGES, convertsLetters, hasScriptKeyboard } from '../translit/languages.js';
import { afterInput, finishText, undoAfterBackspace, undoIfJoined, wordAt } from '../translit/compose.js';
import { keyPress, keyboardFor } from '../translit/keyboards.js';
import { loadTransliterator, resetTransliterators } from '../translit/load.js';
import {
  TYPING_EVENT, forgetLearned, learnWord, learnedWords, saveTypingSettings, setTypingOn, typingOn, typingSettings,
} from '../translit/settings.js';
import './script-typing.css';

const englishName = (code) => LANGUAGE_LIST.find((l) => l.code === code)?.english || code;
const nativeName = (code) => LANGUAGE_LIST.find((l) => l.code === code)?.native || code;
/** Languages that have something to offer while typing (conversion, a script keyboard or extra keys). */
export const typingChoices = () => LANGUAGE_LIST.map((l) => l.code)
  .filter((c) => TYPING_LANGUAGES[c] && (convertsLetters(c) || hasScriptKeyboard(c) || TYPING_LANGUAGES[c].keys));

const TIBETAN_SEP = { ' ': '་', '.': '།' };
const TONES = [['̀', 'à'], ['́', 'á'], ['̉', 'ả'], ['̃', 'ã'], ['̣', 'ạ']];

function useTypingSettings() {
  const [state, setState] = useState(() => ({ settings: typingSettings(getLang()), on: typingOn(), version: 0 }));
  useEffect(() => {
    const refresh = () => setState((s) => ({ settings: typingSettings(getLang()), on: typingOn(), version: s.version + 1 }));
    window.addEventListener(TYPING_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(TYPING_EVENT, refresh); window.removeEventListener('storage', refresh); };
  }, []);
  return state;
}

/**
 * Adds keyboard-language typing to a message box.
 *   ref      - the textarea
 *   value    - the box's current text (state)
 *   onChange - the box's own change handler; it gets { target: textarea } after any conversion
 * Returns { onChange, onKeyDown(next), inputProps, finish(text), toggle, bar, switchButton, active }.
 */
export function useScriptTyping({ ref, value, onChange }) {
  const { settings, on, version } = useTypingSettings();
  const lang = settings.lang;
  const meta = TYPING_LANGUAGES[lang];
  const usable = !!meta && typingChoices().includes(lang);
  const active = usable && on;
  const letters = active && settings.method !== 'keyboard' && convertsLetters(lang);
  const scriptKeys = active && settings.method === 'keyboard' && hasScriptKeyboard(lang);
  const accentKeys = active && !letters && !scriptKeys && !!(meta.keys || meta.kind === 'telex');
  const [tr, setTr] = useState(null);
  const [bar, setBar] = useState(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const prev = useRef(value);
  const conversion = useRef(null);
  const skip = useRef(null);
  const handler = useRef(onChange);
  handler.current = onChange;
  useLayoutEffect(() => { prev.current = value; }, [value]);

  useEffect(() => {
    setTr(null); setBar(null); conversion.current = null;
    if (!letters) return undefined;
    let live = true;
    loadTransliterator(lang).then((t) => { if (live) setTr(t); });
    return () => { live = false; };
  }, [letters, lang, version]);

  const opts = useMemo(() => (meta?.kind === 'tibetan' ? { sepFor: (s) => TIBETAN_SEP[s] ?? s } : {}), [meta]);
  const convert = useCallback((word, start) => {
    if (!tr) return null;
    if (skip.current && skip.current.start === start && skip.current.word === word) return null;
    const r = tr.suggest(word, { limit: 6 });
    if (!r.auto || !r.list.length) return null;
    return { text: r.list[0], list: r.list };
  }, [tr]);

  const showBar = useCallback((el) => {
    if (!letters || !tr || settings.suggestions === false || !el) { setBar(null); return; }
    const v = el.value;
    const caret = el.selectionStart;
    const c = conversion.current;
    if (c && caret === c.end + c.sep.length && v.slice(c.start, c.end) === c.text) { setBar({ mode: 'after', c }); return; }
    const hit = el.selectionStart === el.selectionEnd ? wordAt(v, caret) : null;
    if (!hit || (skip.current && skip.current.start === hit.start && skip.current.word === hit.word)) { setBar(null); return; }
    const r = tr.suggest(hit.word, { limit: 5, complete: true });
    setBar(r.list.length ? { mode: 'word', hit, list: r.list, auto: r.auto } : null);
  }, [letters, tr, settings.suggestions]);

  // Put new text in the box as if the person had typed it, then tell the box's own handler
  const apply = useCallback((next, caret) => {
    const el = ref.current;
    if (!el) return;
    el.value = next;
    el.setSelectionRange(caret, caret);
    prev.current = next;
    handler.current?.({ target: el, currentTarget: el });
    if (document.activeElement !== el) el.focus({ preventScroll: true });
  }, [ref]);

  const change = (e) => {
    const el = e.target;
    if (letters && tr && !e.nativeEvent?.isComposing) {
      const v = el.value;
      const caret = el.selectionStart;
      const joined = undoIfJoined(prev.current, v, caret, conversion.current);
      const undo = joined || undoAfterBackspace(prev.current, v, caret, conversion.current);
      if (undo) {
        skip.current = { start: conversion.current.start, word: conversion.current.roman };
        conversion.current = null;
        el.value = undo.value; el.setSelectionRange(undo.caret, undo.caret);
      } else {
        const out = afterInput(prev.current, v, caret, convert, opts);
        if (out) {
          el.value = out.value; el.setSelectionRange(out.caret, out.caret);
          conversion.current = out.conversion;
          skip.current = null;
        } else if (v !== prev.current) conversion.current = null;
      }
      prev.current = el.value;
      showBar(el);
    }
    handler.current?.(e);
  };

  const toggle = useCallback(() => { if (usable) { setTypingOn(!on); setPanelOpen(true); } }, [usable, on]);

  const keepWord = (hit) => {
    learnWord(lang, hit.word, ''); tr?.learn(hit.word, '');
    skip.current = { start: hit.start, word: hit.word };
    const v = ref.current?.value ?? value;
    const spaced = /\s/.test(v[hit.end] || '') ? v : v.slice(0, hit.end) + ' ' + v.slice(hit.end);
    apply(spaced, hit.end + 1); setBar(null);
  };
  const pickWord = (hit, word) => {
    if (word !== bar?.list?.[0] || !bar?.auto) { learnWord(lang, hit.word, word); tr?.learn(hit.word, word); }
    const v = ref.current?.value ?? value;
    const tail = v.slice(hit.end);
    const sep = /^\s/.test(tail) ? '' : ' ';
    const next = v.slice(0, hit.start) + word + sep + tail;
    conversion.current = { start: hit.start, end: hit.start + word.length, roman: hit.word, text: word, list: bar?.list || [], sep: sep || tail[0] };
    apply(next, hit.start + word.length + 1);
    setBar({ mode: 'after', c: conversion.current });
  };
  const swapConversion = (c, word, keepEnglish) => {
    const v = ref.current?.value ?? value;
    if (v.slice(c.start, c.end) !== c.text) { setBar(null); return; }
    learnWord(lang, c.roman, keepEnglish ? '' : word); tr?.learn(c.roman, keepEnglish ? '' : word);
    const text = keepEnglish ? c.roman : word;
    const next = v.slice(0, c.start) + text + v.slice(c.end);
    const after = c.start + text.length + c.sep.length;
    conversion.current = keepEnglish ? null : { ...c, end: c.start + text.length, text };
    if (keepEnglish) skip.current = { start: c.start, word: c.roman };
    apply(next, after);
    setBar(keepEnglish ? null : { mode: 'after', c: conversion.current });
  };

  const keyDown = (next) => (e) => {
    if (e.key === ' ' && e.ctrlKey && !e.altKey && !e.metaKey && usable) { e.preventDefault(); toggle(); return; }
    if (e.key === 'Escape' && letters && bar && !e.nativeEvent?.isComposing) {
      e.preventDefault();
      if (bar.mode === 'word') { skip.current = { start: bar.hit.start, word: bar.hit.word }; setBar(null); } else swapConversion(bar.c, null, true);
      return;
    }
    next?.(e);
  };

  /** The text to send: the last word converted too, if it's still in English letters. */
  const finish = useCallback((text) => {
    setBar(null); conversion.current = null; skip.current = null;
    return letters && tr ? finishText(text, convert, opts) : text;
  }, [letters, tr, convert, opts]);

  const layout = useMemo(() => (scriptKeys || accentKeys ? keyboardFor(lang) : null), [scriptKeys, accentKeys, lang]);
  const typeKey = (key) => {
    const el = ref.current;
    if (!el) return;
    const v = el.value;
    const startSel = el.selectionStart ?? v.length;
    const endSel = el.selectionEnd ?? startSel;
    const before = v.slice(0, startSel);
    const { remove, insert } = key.kind === 'backspace' ? { remove: startSel === endSel ? 1 : 0, insert: '' } : keyPress(layout, key, before);
    const chars = [...before];
    const kept = chars.slice(0, chars.length - remove).join('') + insert;
    apply(kept + v.slice(endSel), kept.length);
  };

  const name = usable ? englishName(lang) : '';
  const switchButton = usable ? (
    <button type="button" className={`typing-switch ${on ? 'on' : ''}`} aria-pressed={on} onClick={toggle}
      onPointerDown={(e) => e.preventDefault()}
      title={on ? `Typing in ${name}. Switch to English (Ctrl+Space)` : `Typing in English. Switch to ${name} (Ctrl+Space)`}
      aria-label={`Type in ${name}`}>
      <span aria-hidden="true">{on ? meta.letter : 'EN'}</span>
    </button>
  ) : null;

  const lastChar = [...(ref.current?.value ?? value).slice(0, ref.current?.selectionStart ?? value.length)].pop() || '';
  const barUi = active ? (
    <div className="typing-tray" onPointerDown={(e) => { if (e.target.closest('button')) e.preventDefault(); }}>
      {letters && bar?.mode === 'word' && <div className="typing-bar" role="group" aria-label="Word suggestions">
        {bar.list.map((w, i) => <button key={w + i} type="button" className={`typing-chip ${i === 0 && bar.auto ? 'first' : ''}`} onClick={() => pickWord(bar.hit, w)}>{w}</button>)}
        <button type="button" className="typing-chip keep" title="Keep this word in English letters (Esc)" onClick={() => keepWord(bar.hit)}>“{bar.hit.word}”</button>
      </div>}
      {letters && bar?.mode === 'after' && <div className="typing-bar" role="group" aria-label="Change the last word">
        <button type="button" className="typing-chip keep" title="Put back what you typed (Backspace or Esc)" onClick={() => swapConversion(bar.c, null, true)}>↶ {bar.c.roman}</button>
        {bar.c.list.filter((w) => w !== bar.c.text).slice(0, 4).map((w) => <button key={w} type="button" className="typing-chip" onClick={() => swapConversion(bar.c, w, false)}>{w}</button>)}
      </div>}
      {letters && !tr && <div className="typing-bar loading" role="status">{`Getting ${name} words ready…`}</div>}
      {scriptKeys && layout && (panelOpen ? <ScriptKeyboard layout={layout} last={lastChar} onKey={typeKey} lang={lang}
        onHide={() => setPanelOpen(false)} onEnglish={() => setTypingOn(false)} />
        : <div className="typing-bar"><button type="button" className="typing-chip" onClick={() => setPanelOpen(true)}>{`Show the ${nativeName(lang)} keyboard`}</button></div>)}
      {accentKeys && layout && <div className="typing-bar accents" role="group" aria-label={`Accented letters for ${name}`}>
        {layout.accents.map((a) => <button key={a} type="button" className="typing-chip" onClick={() => typeKey({ kind: 'text', text: a })}>{a}</button>)}
        {layout.tones && TONES.map(([mark, shown]) => <button key={mark} type="button" className="typing-chip" title="Add this tone to the last vowel" onClick={() => typeKey({ kind: 'tone', mark })}>{shown}</button>)}
      </div>}
    </div>
  ) : null;

  const inputProps = {};
  if (letters || accentKeys) Object.assign(inputProps, { autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false });
  if (scriptKeys && panelOpen) Object.assign(inputProps, { inputMode: 'none', lang: lang === 'sip' ? 'bo' : lang });
  if (letters) inputProps.lang = 'en';
  return { onChange: change, onKeyDown: keyDown, inputProps, finish, toggle, bar: barUi, switchButton, active, lang };
}

function ScriptKeyboard({ layout, last, onKey, onHide, onEnglish, lang }) {
  const afterConsonant = layout.consonants.includes(last);
  const vowels = layout.vowels.map((v) => ({ ...v, kind: 'vowel', shown: afterConsonant && v.sign ? last + v.sign : v.letter }));
  const space = layout.script === 'tibt' ? '་' : ' ';
  return (
    <div className="script-keyboard" role="group" aria-label={`Keyboard for ${englishName(lang)}`} lang={lang === 'sip' ? 'bo' : lang}>
      {vowels.length > 0 && <div className="sk-row sk-vowels">
        {vowels.map((v) => <button key={v.letter} type="button" className="sk-key" onClick={() => onKey(v)}>{v.shown}</button>)}
      </div>}
      <div className="sk-row sk-consonants">
        {layout.consonants.map((c) => <button key={c} type="button" className="sk-key" onClick={() => onKey({ kind: 'text', text: c })}>{c}</button>)}
      </div>
      <div className="sk-row sk-marks">
        {layout.marks.map((m) => <button key={m} type="button" className="sk-key" onClick={() => onKey(layout.script === 'grek' ? { kind: 'greek-accent', mark: m } : { kind: 'text', text: m })}>{layout.script === 'grek' ? m : `◌${m}`}</button>)}
        {layout.punctuation.map((p) => <button key={p} type="button" className="sk-key" onClick={() => onKey({ kind: 'text', text: p })}>{p}</button>)}
      </div>
      <div className="sk-row sk-bottom">
        <button type="button" className="sk-key sk-wide" title="Type in English" onClick={onEnglish}>{'ABC'}</button>
        <button type="button" className="sk-key sk-space" aria-label="Space" onClick={() => onKey({ kind: 'text', text: space })}>{layout.script === 'tibt' ? '་' : 'space'}</button>
        <button type="button" className="sk-key sk-wide" aria-label="Delete" onClick={() => onKey({ kind: 'backspace' })}>⌫</button>
        <button type="button" className="sk-key sk-wide" aria-label="New line" onClick={() => onKey({ kind: 'text', text: '\n' })}>↵</button>
        <button type="button" className="sk-key sk-wide" aria-label="Hide keyboard" title="Hide keyboard" onClick={onHide}>⌄</button>
      </div>
    </div>
  );
}

/** Settings → Typing & keyboard. */
export function TypingSettings() {
  const { settings, on, version } = useTypingSettings();
  const choices = typingChoices();
  const lang = choices.includes(settings.lang) ? settings.lang : '';
  const meta = TYPING_LANGUAGES[lang];
  const [learned, setLearned] = useState(0);
  const [tryText, setTryText] = useState('');
  const tryRef = useRef(null);
  const tryBox = useScriptTyping({ ref: tryRef, value: tryText, onChange: (e) => setTryText(e.target.value) });
  useEffect(() => { setLearned(lang ? Object.keys(learnedWords(lang)).length : 0); }, [lang, version]);
  const save = (patch) => saveTypingSettings({ ...settings, ...patch });
  const pickLang = (code) => { save({ lang: code }); setTypingOn(!!code); };
  const canLetters = lang && convertsLetters(lang);
  const canKeyboard = lang && (hasScriptKeyboard(lang) || meta?.keys);
  const latin = meta && (meta.kind === 'accents' || meta.kind === 'telex' || meta.kind === 'latin');
  return (
    <div className="typing-settings">
      <label className="field">
        <span>Keyboard language</span>
        <select className="input" value={lang} onChange={(e) => pickLang(e.target.value)}>
          <option value="">English only</option>
          {choices.map((c) => <option key={c} value={c}>{nativeName(c) === englishName(c) ? englishName(c) : `${nativeName(c)} (${englishName(c)})`}</option>)}
        </select>
      </label>
      <p className="muted">Use the switch next to any message box to move between English and this language. On a computer, Ctrl+Space does the same.</p>
      {lang && <>
        <fieldset className="typing-methods">
          <legend>How you type it</legend>
          {canLetters && <label className="typing-method"><input type="radio" name="typing-method" checked={settings.method !== 'keyboard' || !canKeyboard} onChange={() => save({ method: 'letters' })} />
            <span><b>{latin ? 'Smart accents' : 'English letters'}</b><small>{latin ? 'Type without accents and Agram adds them as each word ends.' : `Type how it sounds in English letters and each word turns into ${englishName(lang)} when you press space.`}</small></span></label>}
          {canKeyboard && <label className="typing-method"><input type="radio" name="typing-method" checked={settings.method === 'keyboard' || !canLetters} onChange={() => save({ method: 'keyboard' })} />
            <span><b>{hasScriptKeyboard(lang) ? `Agram’s ${englishName(lang)} keyboard` : 'Accent keys'}</b><small>{hasScriptKeyboard(lang) ? 'Tap letters on Agram’s own keyboard under the message box.' : 'A row of accented letters appears above the message box.'}</small></span></label>}
        </fieldset>
        {canLetters && <label className="toggle-row"><input type="checkbox" checked={settings.suggestions !== false} onChange={(e) => save({ suggestions: e.target.checked })} />
          <span>Show word suggestions while I type</span></label>}
        <div className="field typing-try">
          <span id="typing-try-label">Try it</span>
          <div className="typing-try-box">
            {tryBox.switchButton}
            <textarea ref={tryRef} className="input" rows={2} aria-labelledby="typing-try-label" value={tryText} placeholder={meta?.sample?.join(' ') || ''} {...tryBox.inputProps}
              onChange={tryBox.onChange} onKeyDown={tryBox.onKeyDown()} />
          </div>
          {tryBox.bar}
        </div>
        {!on && <p className="muted">The switch is set to English right now.</p>}
        {meta?.quality === 'basic' && convertsLetters(lang) && <p className="typing-note">{`${englishName(lang)} is newer here: common words work, but some may need a pick from the suggestions. Agram learns from your picks.`}</p>}
        {lang === 'mni' && <p className="typing-note">Manipuri types in Bengali script. Meetei Mayek isn’t available yet.</p>}
        {canLetters && <p className="muted">{`Words you picked or kept in English: ${learned}`}{' '}
          {learned > 0 && <button type="button" className="btn ghost sm" onClick={() => { resetTransliterators(); forgetLearned(lang); }}>Forget them</button>}</p>}
      </>}
      <p className="muted typing-credits">Typing help works on this device and never sends what you type anywhere. Word lists come from Google’s Dakshina dataset and Hermit Dave’s FrequencyWords (CC BY-SA 4.0).</p>
    </div>
  );
}
