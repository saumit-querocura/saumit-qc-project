import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../store.jsx';
import { initials, PRIORITY, STATUS, STATUSES, PRIORITIES, SWATCHES, todayStr } from '../lib.js';

const paths = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8a7 7 0 0 1 14 0',
  board: 'M4 4h5v16H4zM10.5 4h5v10h-5zM17 4h3v7h-3z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  calendar: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 2v4M16 2v4',
  inbox: 'M4 13h4l2 3h4l2-3h4M5 5h14l1 8v6H4v-6z',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-6 9a6 6 0 0 1 12 0M16 4.5a3.5 3.5 0 0 1 0 6.5M21 20a6 6 0 0 0-3.5-5.5',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3-4.3-4.3',
  close: 'M6 6l12 12M18 6 6 18',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.5a1.5 1.5 0 1 0 0-.01',
  phone: 'M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  micoff: 'M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.5 5.3M19 11a7 7 0 0 1-.6 2.8M12 18v3',
  video: 'M3 7h12v10H3zM15 10l6-3v10l-6-3',
  videooff: 'M3 3l18 18M15 11V7H8M3 7v10h12v-2M15 10l6-3v10l-4-2',
  screen: 'M3 4h18v12H3zM8 20h8M12 16v4',
  chat: 'M4 5h16v11H9l-5 4z',
  paperclip: 'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7',
  send: 'M4 12l16-8-6 16-2-7z',
  transfer: 'M4 8h13l-3-3M20 16H7l3 3',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-13v5l3 2',
  play: 'M7 5v14l11-7z',
  stop: 'M7 7h10v10H7z',
  comment: 'M4 5h16v11H8l-4 4z',
  checklist: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  repeat: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3',
  chevron: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  left: 'M15 6l-6 6 6 6',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM7.5 7.5h.01',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  sub: 'M6 4v10a3 3 0 0 0 3 3h9M14 13l4 4-4 4',
  adduser: 'M15 19a6 6 0 0 0-12 0M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M16 11h6',
  expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
  shrink: 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5zM4 21.5A2.5 2.5 0 0 1 6.5 19H20v3H6.5M8 7h8M8 11h6',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  reply: 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  timeline: 'M3 6h8M7 12h10M5 18h7M14 6h7M19 12h2M14 18h4',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
};

export function Icon({ name, size = 16, stroke = 2, style, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={style} className={className} aria-hidden="true">
      <path d={paths[name] || ''} />
    </svg>
  );
}

/** White or dark initials, whichever reads better on the person's colour. */
function initialsColor(bg) {
  if (!/^#[0-9a-f]{6}$/i.test(bg || '')) return undefined;
  const ch = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  return 1.05 / (L + 0.05) >= 4.5 ? '#ffffff' : '#14121f';
}

export function Avatar({ user, size = 26, showPresence }) {
  const { online } = useStore();
  if (!user) return <span className="avatar" style={{ width: size, height: size, background: 'var(--line-strong)', fontSize: size * 0.4 }}>?</span>;
  return (
    <span className={`avatar ${user.avatar ? 'photo' : ''}`} title={user.name} role="img" aria-label={user.name} style={{ width: size, height: size, background: user.color, color: initialsColor(user.color), fontSize: size * 0.4, opacity: user.active === false ? 0.45 : 1 }}>
      {user.avatar ? <img src={user.avatar} alt="" /> : initials(user.name)}
      {showPresence && online.includes(user.id) && <i className="presence" />}
    </span>
  );
}

export function AvatarStack({ ids, size = 24, max = 3 }) {
  const { users } = useStore();
  const shown = ids.slice(0, max);
  return (
    <span className="avatar-stack">
      {shown.map((id) => <Avatar key={id} user={users[id]} size={size} />)}
      {ids.length > max && <span className="avatar" style={{ width: size, height: size, background: 'var(--ink)', fontSize: size * 0.38 }}>+{ids.length - max}</span>}
    </span>
  );
}

export function PriorityBadge({ priority, showLabel = true }) {
  const p = PRIORITY[priority];
  if (!p) return null;
  const level = 4 - p.rank;
  return (
    <span className="prio" title={`${p.label} priority`}>
      {priority === 'urgent' ? (
        <Icon name="bolt" size={13} style={{ color: p.color }} stroke={2.4} />
      ) : (
        <span className="prio-bars">{[1, 2, 3].map((i) => <i key={i} style={{ height: 3 + i * 2.6, background: i <= level ? p.color : undefined }} />)}</span>
      )}
      {showLabel && p.label}
    </span>
  );
}

export function StatusPill({ status }) {
  const s = STATUS[status];
  return <span className="status-pill" style={{ '--c': s.color }}><i />{s.label}</span>;
}

export function LabelChip({ label }) {
  if (!label) return null;
  return <span className="chip label" style={{ '--c': label.color }}>{label.name}</span>;
}

export function useOutside(ref, onOut, active = true) {
  useEffect(() => {
    if (!active) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onOut(); };
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onOut(); } };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k, true);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k, true); };
  }, [ref, onOut, active]);
}

/** Generic searchable picker (single or multi). */
export function Picker({ options, value, onChange, multi, renderButton, placeholder = 'Search…', align, onCreate, createLabel }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hl, setHl] = useState(0);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  const filtered = useMemo(() => options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())), [options, q]);
  const selected = multi ? value || [] : [value];
  const toggle = (o) => {
    if (multi) onChange(selected.includes(o.value) ? selected.filter((v) => v !== o.value) : [...selected, o.value]);
    else { onChange(o.value); setOpen(false); }
  };
  const canCreate = onCreate && q.trim() && !options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase());
  return (
    <div className="picker-wrap" ref={ref}>
      <div onClick={() => { setOpen((o) => !o); setQ(''); setHl(0); }}>{renderButton()}</div>
      {open && (
        <div className={`popover ${align === 'right' ? 'right' : ''}`}>
          {options.length > 6 || onCreate ? (
            <input
              autoFocus className="input sm" style={{ width: '100%' }} placeholder={placeholder} value={q}
              onChange={(e) => { setQ(e.target.value); setHl(0); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(h + 1, filtered.length - 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)); }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtered[hl]) toggle(filtered[hl]);
                  else if (canCreate) { onCreate(q.trim()); setQ(''); }
                }
              }}
            />
          ) : null}
          <div className="opts">
            {filtered.map((o, i) => (
              <button key={String(o.value)} className={`opt ${i === hl ? 'hl' : ''}`} onMouseEnter={() => setHl(i)} onClick={() => toggle(o)}>
                {o.icon}
                <span>{o.label}</span>
                {o.hint && <small className="hint">{o.hint}</small>}
                {selected.includes(o.value) && <Icon name="check" className="tick" size={15} />}
              </button>
            ))}
            {canCreate && (
              <button className="opt" onClick={() => { onCreate(q.trim()); setQ(''); }}>
                <Icon name="plus" size={14} /> {createLabel || 'Create'} “{q.trim()}”
              </button>
            )}
            {!filtered.length && !canCreate && <div className="hint" style={{ padding: 8 }}>No matches</div>}
          </div>
        </div>
      )}
    </div>
  );
}

/** People for assignment pickers, each with their current workload so work is shared fairly. */
export function useUserOptions() {
  const { userList, me, taskList } = useStore();
  return useMemo(() => {
    const today = todayStr();
    const load = {};
    for (const t of taskList) if (t.status !== 'done') for (const u of t.assignee_ids) {
      const w = (load[u] ||= { open: 0, overdue: 0 });
      w.open++;
      if (t.due_date && t.due_date < today) w.overdue++;
    }
    const active = userList.filter((u) => u.active);
    const least = active.filter((u) => u.id !== me?.id).sort((a, b) => (load[a.id]?.open || 0) - (load[b.id]?.open || 0))[0];
    return active.map((u) => {
      const w = load[u.id] || { open: 0, overdue: 0 };
      return {
        value: u.id,
        label: u.name + (u.id === me?.id ? ' (you)' : ''),
        icon: <Avatar user={u} size={22} showPresence />,
        hint: <span className="load-hint">{w.open} open{w.overdue ? <b> · {w.overdue} overdue</b> : ''}{least && u.id === least.id && active.length > 2 ? <em>least busy</em> : null}</span>,
      };
    });
  }, [userList, me, taskList]);
}

export const statusOptions = STATUSES.map((s) => ({ value: s.id, label: s.label, icon: <i className="dot" style={{ background: s.color, borderRadius: '50%' }} /> }));
export const priorityOptions = PRIORITIES.map((p) => ({ value: p.id, label: p.label, icon: <PriorityBadge priority={p.id} showLabel={false} /> }));

export function Swatches({ value, onChange }) {
  return (
    <div className="swatches">
      {SWATCHES.map((c) => <button key={c} type="button" className={value === c ? 'on' : ''} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />)}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide, className = "", closeRef, trapFocus }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (trapFocus && dialog.current && !dialog.current.contains(document.activeElement)) {
      dialog.current.querySelector('.modal-h button')?.focus({preventScroll:true});
    }
  }, [trapFocus]);
  useEffect(() => {
    const k = e => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.repeat) return;
      const top = [...document.querySelectorAll('[data-agram-modal]')].at(-1);
      if (top !== dialog.current) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  // Rendered at the top of the page so no panel, animation or scroll area can cover or clip it.
  return createPortal(
    <div className={`modal-wrap ${className}`}>
      <div className="scrim" onClick={() => onClose()} />
      <div className="modal" ref={dialog} data-agram-modal style={wide ? { width: 'min(720px, calc(100vw - 32px))' } : null} role="dialog" aria-modal="true" aria-label={title}
        onKeyDown={trapFocus ? (e) => {
          if (e.key !== 'Tab') return;
          if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
          const controls = [...e.currentTarget.querySelectorAll('button, a[href], input, select, textarea, [tabindex], [contenteditable="true"]')]
            .filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert],[hidden]') &&
              el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
          if (!controls.length) return;
          if (e.shiftKey && document.activeElement === controls[0]) { e.preventDefault(); controls.at(-1).focus(); }
          else if (!e.shiftKey && document.activeElement === controls.at(-1)) { e.preventDefault(); controls[0].focus(); }
        } : undefined}>
        <div className="modal-h"><h2 className="h3">{title}</h2><button className="icon-btn" ref={closeRef} onClick={() => onClose()} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-b">{children}</div>
        {footer && <div className="modal-f">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** A number that counts up to its value (once, when it first shows or changes). */
export function CountUp({ value, ms = 700 }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (typeof value !== 'number' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setN(value); return undefined; }
    const from = n, start = performance.now();
    let raf;
    const step = (t) => { const k = Math.min(1, (t - start) / ms); setN(Math.round(from + (value - from) * (1 - (1 - k) ** 3))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{n}</>;
}

export function Check({ on, onClick, round, size = 17, title, label }) {
  return (
    <button type="button" title={title} aria-label={label || title || (round ? (on ? 'Mark as not done' : 'Mark as done') : on ? 'Untick' : 'Tick')} className={`check ${on ? 'on' : ''} ${round ? 'round' : ''}`} style={{ width: size, height: size }} onClick={(e) => { e.stopPropagation(); onClick?.(e); }} aria-pressed={!!on}>
      {!!on && <svg className="tick" width={size - 5} height={size - 5} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
    </button>
  );
}

export function Toasts() {
  const { toasts, setToasts } = useStore();
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} style={{ '--life': `${t.kind === 'error' ? 6 : 4}s` }}>
          <span>{t.message}</span>
          <i className="toast-life" aria-hidden="true" />
          {t.action && <button onClick={() => { t.action.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

/** A small "⋯" menu. items: [{ label, icon, run, danger }] */
export function MoreMenu({ items, label }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useOutside(ref, () => setOpen(false), open);
  if (!items.length) return null;
  return (
    <div className="picker-wrap" ref={ref}>
      <button className="icon-btn" onClick={() => setOpen(!open)} title="More" aria-haspopup="menu" aria-expanded={open}>{label || <Icon name="more" size={18} stroke={3} />}</button>
      {open && (
        <div className="popover right" role="menu">
          {items.map((it) => (
            <button key={it.label} className="opt" role="menuitem" style={it.danger ? { color: 'var(--coral)' } : null} onClick={() => { setOpen(false); it.run(); }}>
              <Icon name={it.icon} size={14} /> <span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

