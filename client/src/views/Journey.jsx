import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { ACHIEVEMENTS, chime, unlockedIds } from '../achievements.js';
import { celebrate } from '../celebrate.js';
import { Icon, Modal } from '../components/ui.jsx';
import { useStore } from '../store.jsx';
import './journey.css';

const ICONS = {
  ...Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, a.icon])),
  quickdraw: '⚡', ahead: '⏩', precision: '🎯', clutch: '🪄', deadline_master: '🗓️',
  momentum: '🌊', legacy: '🏔️', streak30: '🔥', in_zone: '🎧', flow_state: '🌙',
  helping_hand: '🤲', missing_piece: '🧩', phoenix: '🪽',
};
const XP_LABELS = {
  task_complete: 'Finished a task', on_time: 'Finished on time', streak: 'Workday streak',
  unblock: 'Unblocked a teammate', daily_plan: 'Cleared a daily plan',
  focus_session: 'Focus session', achievement: 'Badge unlocked', weekly_quest: 'Weekly quest',
};
const number = new Intl.NumberFormat();
const date = (iso, zone) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', ...(zone ? { timeZone: zone } : {}) }).format(new Date(iso));

function WeeklyQuest({ weekly, busy, onPick, onClaim, setRoute }) {
  const selected = weekly.quests.find(q => q.id === weekly.selected_id);
  const ready = selected?.progress >= selected?.target;
  return (
    <section className="j-section j-quest-section" aria-labelledby="journey-weekly">
      <div className="j-section-head">
        <div><p className="j-kicker">A little extra momentum</p><h3 id="journey-weekly">Weekly Quest</h3></div>
        <span className="j-pill">+{weekly.bonus_xp} XP</span>
      </div>
      <p className="j-caption">Choose a quest that fits your week. Your work this week already counts.</p>
      <div className="j-quest-grid">
        {weekly.quests.map(q => (
          <button type="button" className="j-quest" key={q.id} aria-pressed={q.id === weekly.selected_id}
            aria-label={q.title} aria-describedby={`quest-${q.id}-description quest-${q.id}-progress`} disabled={busy || !!weekly.claimed_id} onClick={() => onPick(q.id)}>
            <span className="j-quest-top"><span aria-hidden="true">{q.icon}</span>{q.id === weekly.selected_id && <span className="j-quest-state">{weekly.claimed_id ? 'Claimed' : 'Selected'}</span>}</span>
            <b>{q.title}</b><small id={`quest-${q.id}-description`}>{q.description}</small>
            <span className="j-quest-meter" aria-hidden="true"><i style={{ width: `${q.progress/q.target*100}%` }} /></span>
            <span className="j-progress-label" id={`quest-${q.id}-progress`}>{q.progress} / {q.target} · {q.progress >= q.target ? 'Complete' : 'In progress'}</span>
          </button>
        ))}
      </div>
      <div className="j-quest-footer">
        <span>Resets {date(weekly.resets_at, weekly.timezone)} · {weekly.timezone}</span>
        {weekly.claimed_id ? <strong role="status">✓ Bonus claimed</strong> : selected ? ready
          ? <button type="button" className="btn primary sm" disabled={busy} onClick={() => onClaim(selected.id)}>Claim {weekly.bonus_xp} XP</button>
          : <button type="button" className="btn sm" onClick={() => setRoute({ view: selected.route })}>Go to My Day <Icon name="chevron" size={13} /></button>
          : <small>One bonus per week</small>}
      </div>
    </section>
  );
}

function BadgeBook({ badges }) {
  const [filter, setFilter] = useState('all');
  const [detail, setDetail] = useState(null);
  const opener = useRef(null);
  const closeDetail = () => {
    setDetail(null);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const filtered = badges.filter(b => filter === 'all' || (filter === 'earned' ? b.unlocked_at : !b.unlocked_at));
  const active = badges.find(b => b.id === detail);
  const unlocked = badges.filter(b => b.unlocked_at).length;
  return (
    <section className="j-section" aria-labelledby="journey-badge-book">
      <div className="j-section-head">
        <div><p className="j-kicker">Your milestones</p><h3 id="journey-badge-book">Badge Book</h3></div>
        <span className="j-pill">{unlocked} / {badges.length} earned</span>
      </div>
      <div className="j-filters" role="group" aria-label="Filter badges">
        {[['all','All badges'],['earned','Earned badges'],['locked','Locked badges']].map(([id,label]) =>
          <button type="button" key={id} className="btn sm ghost" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
      </div>
      {!filtered.length && <p className="j-caption">No badges here yet. Every bit of progress counts.</p>}
      <div className="j-badge-grid">
        {filtered.map(b => (
          <button type="button" className="j-badge" data-earned={!!b.unlocked_at} key={b.id} onClick={(e) => { opener.current = e.currentTarget; setDetail(b.id); }} aria-label={`${b.title}, ${b.unlocked_at ? 'earned' : 'locked'}`}>
            <span className="j-badge-icon" aria-hidden="true">{ICONS[b.id] || '✦'}</span>
            <b>{b.title}</b>
            <small>{b.local_only ? 'On this device' : b.unlocked_at ? 'Earned' : 'Locked'}</small>
          </button>
        ))}
      </div>
      {active && <Modal title={active.title} onClose={closeDetail} footer={<button className="btn primary" autoFocus onClick={closeDetail}>Back to badges</button>}>
        <div className="j-badge-detail">
          <span className="j-badge-icon" aria-hidden="true">{ICONS[active.id] || '✦'}</span>
          <div>
            <p>{active.description}</p>
            {active.local_only ? <small>Earned on this device. It doesn’t count toward workspace XP.</small> : <small>
              {active.rarity && <span className="j-rarity">{active.rarity}</span>}{active.xp ? ` · ${active.xp} XP` : ''}
              {active.unlocked_at ? ` · Earned ${date(active.unlocked_at)}` : ' · Not earned yet'}
            </small>}
            {!active.local_only && active.progress && <div className="j-detail-progress">
              <progress value={active.progress.value} max={active.progress.target} aria-label="Badge progress" />
              <span>{active.progress.value} / {active.progress.target}</span>
            </div>}
          </div>
        </div>
      </Modal>}
    </section>
  );
}

export default function Journey() {
  const { me, team, toast, subscribe, setRoute } = useStore();
  const [journey, setJourney] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const generation = useRef(0);
  const mutating = useRef(false);
  const mounted = useRef(false);
  const load = useCallback(async () => {
    if (mutating.current) return;
    const v = ++generation.current;
    try {
      const data = await api('/journey/me');
      if (mounted.current && v === generation.current) { setJourney(data); setLoadError(false); }
    } catch { if (mounted.current && v === generation.current) setLoadError(true); }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    let delayed;
    const queue = () => { clearTimeout(delayed); delayed = setTimeout(load, 400); };
    const off = subscribe((event) => { if (['activity','task:updated'].includes(event.type)) queue(); });
    const iv = setInterval(load, 30000);
    return () => { mounted.current = false; generation.current++; clearInterval(iv); clearTimeout(delayed); off(); };
  }, [load, subscribe]);

  const changeQuest = async (questId, claim = false) => {
    if (!journey?.weekly || mutating.current) return;
    mutating.current = true;
    generation.current++;
    setBusy(true);
    let refresh = false;
    try {
      const next = await api(`/journey/me/quest${claim ? '/claim' : ''}`, {
        method: claim ? 'POST' : 'PUT', body: { quest_id: questId, week_of: journey.weekly.week_of },
      });
      if (!mounted.current) return;
      setJourney(next);
      if (next.awarded) {
        celebrate();
        chime('achievement');
        toast(`Weekly quest complete · +${next.weekly.bonus_xp} XP${next.level > journey.level ? ` · Level ${next.level}!` : ''}`, 'success');
      }
    } catch (err) {
      if (mounted.current) { toast(err.message || 'Could not save your quest. Try again.', 'error'); refresh = true; }
    } finally {
      mutating.current = false;
      if (mounted.current) { setBusy(false); if (refresh) load(); }
    }
  };

  const local = unlockedIds(me.id);
  const localById = Object.fromEntries(ACHIEVEMENTS.map(a => [a.id, { id: a.id, title: a.title, description: a.text, unlocked_at: local[a.id] || null, local_only: !!local[a.id] }]));
  const badges = journey ? journey.achievements.map(a => a.unlocked_at || !local[a.id] ? a : { ...a, unlocked_at: local[a.id], local_only: true }) : Object.values(localById);
  const earned = journey?.achievements.filter(a => a.unlocked_at).length;
  const questLabels = Object.fromEntries((journey?.weekly?.quests || []).map(q => [q.id, q.title]));
  return (
    <div className="journey-page">
      {journey ? <section className="j-hero" aria-labelledby="journey-title">
        <div>
          <p className="j-kicker">Your journey · Level {journey.level}</p>
          <h2 id="journey-title">{journey.rank}</h2>
          <p className="j-caption">Meaningful work adds up, one step at a time.</p>
        </div>
        <div className="j-level">
          <div><strong>{number.format(journey.xp)} XP</strong><span>{number.format(journey.to_next)} to Level {journey.level+1}</span></div>
          <progress max="100" value={journey.progress_pct} aria-label="Progress to next level" />
          <small>{earned} badges earned · {journey.streak} workday streak</small>
        </div>
      </section> : <section className="j-section"><h2>Your journey</h2><p className="j-caption" role="status">{loadError ? 'Workspace XP is unavailable right now.' : 'Loading workspace XP…'}</p>{loadError && <button className="btn sm" onClick={load}>Try again</button>}</section>}
      {journey?.weekly && <WeeklyQuest weekly={journey.weekly} busy={busy} onPick={id => changeQuest(id)} onClaim={id => changeQuest(id, true)} setRoute={setRoute} />}
      <div className="j-lower">
        <BadgeBook badges={badges} />
        <section className="j-section" aria-labelledby="journey-recent">
          <div className="j-section-head"><div><p className="j-kicker">How it adds up</p><h3 id="journey-recent">Recent XP</h3></div></div>
          {journey?.recent?.length ? <ul className="j-recent">{journey.recent.map((row, i) =>
            <li key={`${row.created_at}-${i}`}><div><b>{row.kind === 'weekly_quest' ? questLabels[row.detail?.quest_id] || 'Weekly quest' : row.kind === 'achievement' ? badges.find(b => b.id === row.detail?.achievement_id)?.title || 'Badge unlocked' : XP_LABELS[row.kind] || 'Progress earned'}</b><small>{date(row.created_at, team.timezone)}</small></div><span>+{row.amount} XP</span></li>)}</ul>
            : <p className="j-caption">XP from tasks, badges and quests will appear here.</p>}
        </section>
      </div>
    </div>
  );
}
