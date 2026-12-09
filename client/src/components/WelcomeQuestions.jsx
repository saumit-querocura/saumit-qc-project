// A short, skippable round of questions the first time someone opens Agram after signing up: what to call
// them, how Agram should look, their alarm sound, language and notifications. Every answer can be changed
// later in Settings. Shown once per person on this device, before the guided tour.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import { ACCENTS } from '../accents.js';
import { RINGTONES, previewRingtone, ringtone, setRingtone } from '../ringtones.js';
import { getLang, languages, setLang } from '../i18n.js';
import { hasTeamPalette } from '../brand.js';

const doneKey = (id) => `qc.welcome-questions.${id}`;
const seen = (key) => { try { return !!localStorage.getItem(key); } catch { return true; } };
/** Is this person still to answer? Only people who joined in the last 3 days, who haven't answered or had the tour. */
export const welcomePending = (me) => {
  if (!me?.id || seen(doneKey(me.id)) || seen(`qc.welcomed.${me.id}`)) return false;
  const joined = Date.parse(me.created_at || '');
  return Number.isFinite(joined) && Date.now() - joined < 3 * 86400e3;
};

export default function WelcomeQuestions({ theme, setTheme, accent, setAccent }) {
  const { me, team, updateMe, toast } = useStore();
  const [open, setOpen] = useState(() => welcomePending(me));
  const [step, setStep] = useState(0);
  const [name, setName] = useState(me?.name || '');
  const [title, setTitle] = useState(me?.title || '');
  const [tone, setTone] = useState(ringtone);
  const [lang, setLangState] = useState(getLang);
  const [notify, setNotify] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const card = useRef(null);
  useEffect(() => { card.current?.querySelector('h2')?.focus({ preventScroll: true }); }, [step, open]);
  if (!open || !me) return null;
  const branded = hasTeamPalette(team?.brand);

  const finish = async (skipped = false) => {
    try { localStorage.setItem(doneKey(me.id), skipped ? 'skipped' : 'done'); } catch { /* ignore */ }
    if (!skipped && (name.trim() !== me.name || title.trim() !== (me.title || ''))) {
      await updateMe({ name: name.trim() || me.name, title: title.trim() }).catch(() => {});
    }
    setOpen(false);
    if (!skipped) toast('All set. You can change any of this in Settings.', 'success');
    window.dispatchEvent(new Event('agram:welcome-done'));
  };

  const steps = [
    {
      title: 'Welcome! What should we call you?', text: 'This is how your team sees you on tasks and in chats.',
      body: <div className="wq-fields">
        <label className="field">Your name<input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <label className="field">What you do <span className="hint">(optional)</span><input className="input" value={title} placeholder="e.g. Accounts manager, Student, Designer" onChange={(e) => setTitle(e.target.value)} /></label>
      </div>,
    },
    {
      title: 'How should Agram look?', text: 'Pick light or dark, and a colour you like.',
      body: <div className="wq-look">
        <div className="wq-themes" role="radiogroup" aria-label="Light or dark">
          {[['light', 'Light'], ['dark', 'Dark'], ['system', 'Match my device']].map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={theme === k} className={`wq-theme ${k} ${theme === k ? 'on' : ''}`} onClick={() => setTheme(k)}>
              <span className="wq-theme-preview" aria-hidden="true"><i /><i /><i /></span>{l}
            </button>
          ))}
        </div>
        {!branded && <div className="wq-accents" role="radiogroup" aria-label="Colour">
          {ACCENTS.map(([k, c, l]) => <button key={k} type="button" role="radio" aria-checked={accent === k} className={accent === k ? 'on' : ''} style={{ '--c': c }} onClick={() => setAccent(k)}><i />{l}</button>)}
        </div>}
      </div>,
    },
    {
      title: 'Choose your alarm sound', text: 'It plays when a task alarm or reminder goes off. Tap one to hear it.',
      body: <div className="ringtone-grid wq-tones" role="radiogroup" aria-label="Alarm ringtone">
        {RINGTONES.map((r) => (
          <button key={r.id} type="button" role="radio" aria-checked={tone === r.id} className={`ringtone ${tone === r.id ? 'on' : ''}`}
            onClick={() => { setTone(r.id); setRingtone(r.id); previewRingtone(r.id); }}>
            <span className="ringtone-play" aria-hidden="true"><Icon name="play" size={13} /></span>
            <span><b>{r.name}</b><small>{r.hint}</small></span>
          </button>
        ))}
      </div>,
    },
    {
      title: 'Which language?', text: 'You can switch any time. Everyone in a team can pick their own.',
      body: <div className="wq-langs" role="radiogroup" aria-label="Language">
        {Object.entries(languages).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={lang === k} className={lang === k ? 'on' : ''} data-no-tr onClick={() => { setLangState(k); setLang(k); }}>{l}</button>)}
      </div>,
    },
    {
      title: 'Don’t miss what matters', text: 'Get notified when someone assigns you a task, messages you, or a reminder is due, even when Agram is closed.',
      body: <div className="wq-notify">
        {notify === 'granted' ? <p className="wq-ok"><Icon name="check" size={16} /> Notifications are on.</p>
          : notify === 'denied' ? <p className="hint">Notifications are blocked for Agram in this browser or device. You can allow them later in its settings.</p>
          : notify === 'unsupported' ? <p className="hint">This device doesn’t support notifications here. Agram’s Inbox keeps everything for you.</p>
          : <button type="button" className="btn primary" onClick={async () => { try { setNotify(await Notification.requestPermission()); } catch { setNotify('denied'); } }}><Icon name="bell" size={15} /> Turn on notifications</button>}
      </div>,
    },
  ];
  const s = steps[step];
  const last = step === steps.length - 1;
  return (
    <div className="wq-wrap" role="dialog" aria-modal="true" aria-labelledby="wq-title">
      <div className="wq-card" ref={card}>
        <div className="wq-glow" aria-hidden="true" />
        <div className="wq-top">
          <span className="wq-count">{step + 1} of {steps.length}</span>
          <button type="button" className="btn ghost sm" onClick={() => finish(true)}>Skip for now</button>
        </div>
        <div className="wq-progress" aria-hidden="true"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
        <div className="wq-step" key={step}>
          <h2 id="wq-title" tabIndex={-1}>{s.title}</h2>
          <p>{s.text}</p>
          {s.body}
        </div>
        <div className="wq-actions">
          {step > 0 ? <button type="button" className="btn ghost" onClick={() => setStep(step - 1)}>Back</button> : <span />}
          <button type="button" className="btn primary" disabled={step === 0 && !name.trim()} onClick={() => (last ? finish(false) : setStep(step + 1))}>{last ? 'Start using Agram' : 'Next'}</button>
        </div>
      </div>
    </div>
  );
}
