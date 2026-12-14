// The language picker: a clear "Language" button in the sidebar (and in the phone menu and Settings) that opens
// one dialog listing every interface language in its own script, with its name in the current language beneath.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, Modal } from './ui.jsx';
import { getLang, setLang, LANGUAGE_LIST, LOCALE_TAGS } from '../i18n.js';
import './language-picker.css';

const OPEN_EVENT = 'qc:language';

/** Open the language dialog from anywhere in the signed-in app. */
export function openLanguagePicker() { window.dispatchEvent(new Event(OPEN_EVENT)); }

/** The current language's entry ({ code, native, english, … }). */
export function currentLanguage() {
  const code = getLang();
  return LANGUAGE_LIST.find((l) => l.code === code) || LANGUAGE_LIST[0];
}

// A language's name as people reading the current interface language would write it ("तमिल" for Tamil in Hindi).
function nameIn(displayNames, lang) {
  try {
    const name = displayNames?.of(lang.code);
    if (name && name.toLowerCase() !== lang.code) return name;
  } catch { /* this browser doesn't know that language */ }
  return lang.english;
}

const fold = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

function Globe({ size = 17 }) {
  return (
    <svg className="lang-globe" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9M12 3c-2.6 2.6-3.9 5.6-3.9 9s1.3 6.4 3.9 9" />
    </svg>
  );
}

/** The button that shows the current language. `variant`: 'sidebar' | 'row' (phone menu) | 'field' (Settings). */
export function LanguageButton({ variant = 'sidebar', onBeforeOpen }) {
  const lang = currentLanguage();
  return (
    <button type="button" className={`lang-button lang-button-${variant}`} aria-haspopup="dialog"
      onClick={() => { onBeforeOpen?.(); openLanguagePicker(); }}>
      <Globe size={variant === 'sidebar' ? 17 : 18} />
      <span className="lang-button-label">Language</span>
      <span className="lang-button-current" lang={LOCALE_TAGS[lang.code]} data-no-tr>{lang.native}</span>
      <Icon name="chevron" size={13} />
    </button>
  );
}

/** Mount once in the app: listens for openLanguagePicker() and shows the dialog. */
export function LanguagePickerHost() {
  const [open, setOpen] = useState(false);
  const opener = useRef(null);
  useEffect(() => {
    const show = () => { opener.current = document.activeElement; setOpen(true); };
    window.addEventListener(OPEN_EVENT, show);
    return () => window.removeEventListener(OPEN_EVENT, show);
  }, []);
  if (!open) return null;
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => { if (opener.current?.isConnected) opener.current.focus({ preventScroll: true }); });
  };
  return <LanguageDialog onClose={close} />;
}

function LanguageDialog({ onClose }) {
  const current = getLang();
  const [query, setQuery] = useState('');
  const [switching, setSwitching] = useState(null);
  const list = useRef(null);
  const displayNames = useMemo(() => {
    try { return new Intl.DisplayNames([LOCALE_TAGS[current] || 'en', 'en'], { type: 'language' }); } catch { return null; }
  }, [current]);
  const rows = useMemo(() => LANGUAGE_LIST.map((l) => ({ ...l, local: nameIn(displayNames, l) })), [displayNames]);
  const q = fold(query.trim());
  const shown = q ? rows.filter((l) => [l.native, l.english, l.local, l.code].some((s) => fold(s).includes(q))) : rows;
  const groups = [
    ['india', 'Languages of India'],
    ['world', 'More languages'],
  ].map(([id, title]) => [title, shown.filter((l) => l.group === id)]).filter(([, ls]) => ls.length);

  const choose = (code) => {
    if (code === current) { onClose(); return; }
    setSwitching(code);
    setLang(code); // saves the choice and reloads the app in that language
  };
  // Arrow keys move between languages, like a list
  const onKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const items = [...(list.current?.querySelectorAll('button.lang-option') || [])];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    const rtl = getComputedStyle(list.current).direction === 'rtl';
    const forward = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
    let next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : at < 0 ? 0 : at + (forward ? 1 : -1);
    next = Math.max(0, Math.min(items.length - 1, next));
    e.preventDefault();
    items[next].focus();
  };
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  return (
    <Modal title="Choose your language" onClose={onClose} className="lang-dialog" trapFocus>
      <p className="lang-intro">Agram’s menus and buttons change to your language. What people write stays as they wrote it.</p>
      <label className="lang-search">
        <Icon name="search" size={15} />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a language"
          aria-label="Find a language" autoFocus={!touch} autoComplete="off" spellCheck={false}
          onKeyDown={(e) => { if (e.key === 'Enter' && shown.length === 1) choose(shown[0].code); if (e.key === 'ArrowDown') { e.preventDefault(); list.current?.querySelector('button.lang-option')?.focus(); } }} />
      </label>
      <div className="lang-groups" ref={list} onKeyDown={onKeyDown}>
        {groups.map(([title, ls]) => (
          <section key={title} className="lang-group" aria-label={title}>
            <h3>{title}</h3>
            <div className="lang-grid" role="radiogroup" aria-label={title}>
              {ls.map((l) => (
                <button key={l.code} type="button" role="radio" aria-checked={l.code === current} className="lang-option"
                  disabled={!!switching} onClick={() => choose(l.code)}>
                  <span className="lang-option-native" lang={LOCALE_TAGS[l.code]} data-no-tr>{l.native}</span>
                  <span className="lang-option-local" data-no-tr>{l.local === l.native ? l.english : l.local}</span>
                  {l.partial && <span className="lang-option-note">Main screens</span>}
                  {l.code === current ? <Icon name="check" size={16} className="lang-option-check" />
                    : switching === l.code && <span className="lang-option-wait" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </section>
        ))}
        {!shown.length && <p className="lang-none">{`No language matches “${query.trim()}”.`}</p>}
      </div>
      <p className="lang-foot">Everyone in a team picks their own language. Dates and voice typing follow it too.</p>
    </Modal>
  );
}
