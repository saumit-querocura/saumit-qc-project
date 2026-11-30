import { createPortal } from 'react-dom';
import { useState } from 'react';
import { useStore } from '../store.jsx';
import { Icon, Modal } from './ui.jsx';

const SHORTCUTS = [
  ['General', [['Ctrl K', 'Search tasks, people, projects and actions'], ['N', 'New task'], ['?', 'Show keyboard shortcuts'], ['Esc', 'Close the open panel']]],
  ['Go to', [['G then H', 'Home'], ['G then Y', 'My Day'], ['G then M', 'My work'], ['G then E', 'Delegated'], ['G then I', 'Inbox'], ['G then A', 'Team board'], ['G then R', 'Digest'], ['G then D', 'Insights'], ['G then T', 'People'], ['G then S', 'Settings']]],
  ['In a task', [['F', 'Focus mode on the open task'], ['Ctrl Enter', 'Send comment / save description'], ['@', 'Mention a teammate in a comment']]],
  ['Quick add', [['@name', 'Assign'], ['#label', 'Add a label'], ['!high  !urgent', 'Priority'], ['^fri  ^3d', 'Due date'], ['+project', 'Project'], ['~2h', 'Estimate']]],
];

export function ShortcutsSheet({ onClose }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} wide>
      <div className="shortcuts">
        {SHORTCUTS.map(([group, rows]) => (
          <section key={group}>
            <h4>{group}</h4>
            {rows.map(([k, d]) => <div key={k} className="sc-row"><span>{d}</span><span className="keys">{k.split(/\s+then\s+|\s{2}/).map((x, i) => <kbd key={i}>{x}</kbd>)}</span></div>)}
          </section>
        ))}
      </div>
    </Modal>
  );
}

const STEPS = [
  { icon: 'home', tone: 'mint', title: 'Welcome to X-factor', text: 'Home shows what to do next, your daily goal and your streak. Move 3 tasks forward a day (tick a step, update progress or finish one) and watch the ring fill up.' },
  { icon: 'user', tone: 'violet', title: 'Hand work to anyone', text: 'Assign a task to a teammate; they accept it or explain why not. Everything you delegate is tracked under Delegated, and a nudge is one click away.' },
  { icon: 'bolt', tone: 'amber', title: 'Focus mode', text: 'Open a task and press Focus (or F) for a calm full-screen timer. Time is tracked on the task automatically.' },
  { icon: 'inbox', tone: 'coral', title: 'Never miss a thing', text: 'You get a notification when you are assigned, mentioned or nudged. Press ? any time to see keyboard shortcuts.' },
];

/** One-time welcome for each person on each device. */
export function WelcomeTour() {
  const { me } = useStore();
  const key = `qc.welcomed.${me.id}`;
  const [step, setStep] = useState(() => { try { return localStorage.getItem(key) ? -1 : 0; } catch { return -1; } });
  if (step < 0) return null;
  const finish = () => { try { localStorage.setItem(key, '1'); } catch { /* ignore */ } setStep(-1); };
  const s = STEPS[step];
  return (
    createPortal(
    <div className="modal-wrap">
      <div className="scrim" onClick={finish} />
      <div className="modal tour" role="dialog" aria-label="Welcome">
        <div className={`tour-art ${s.tone}`}><span><Icon name={s.icon} size={40} stroke={1.8} /></span></div>
        <div className="tour-body">
          <small>{step === 0 ? `Hi ${me.name.split(' ')[0]}!` : `${step + 1} of ${STEPS.length}`}</small>
          <h2>{s.title}</h2>
          <p>{s.text}</p>
        </div>
        <div className="tour-foot">
          <div className="dots">{STEPS.map((_, i) => <i key={i} className={i === step ? 'on' : ''} />)}</div>
          <button className="btn ghost" onClick={finish}>Skip</button>
          {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>Back</button>}
          <button className="btn primary" autoFocus onClick={() => (step === STEPS.length - 1 ? finish() : setStep(step + 1))}>{step === STEPS.length - 1 ? "Let's go" : 'Next'}</button>
        </div>
      </div>
    </div>,
    document.body,
    )
  );
}
