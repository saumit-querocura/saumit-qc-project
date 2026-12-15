// Slash commands in a chat: the menu that opens when you type "/", the line under the box that says what will
// happen before you send, and the cards commands post (tasks, polls, events, lists and apps' cards with buttons).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { Avatar, AvatarStack, Icon } from './ui.jsx';
import { argHint, cardLink, commandFor, groupCommands, pollView, rankCommands, safeUrl, splitCommand } from '../slash-commands.js';
import './slash-commands.css';

const ICONS = { checklist: 'checklist', bell: 'bell', check: 'check', user: 'user', calendar: 'calendar', list: 'list', sun: 'sun', poll: 'insights', notebook: 'book', search: 'search', smile: 'sparkle', phone: 'phone', video: 'video', help: 'help', app: 'bolt' };
const glyph = (name) => ICONS[name] || 'bolt';

/** The commands this person can use in this team (reloaded when the team changes or an admin changes them). */
export function useSlashCommands(teamId) {
  const [state, setState] = useState({ commands: [], recent: [] });
  const load = useCallback(() => api('/commands').then((d) => setState({ commands: d.commands || [], recent: d.recent || [] })).catch(() => {}), []);
  useEffect(() => { load(); }, [load, teamId]);
  useEffect(() => {
    const again = () => load();
    window.addEventListener('agram:commands-changed', again);
    return () => window.removeEventListener('agram:commands-changed', again);
  }, [load]);
  return { ...state, reload: load };
}

/** The "/" menu. Keyboard: ↑ ↓ move, Tab or Enter picks, Esc closes. The parent owns the highlighted row. */
export function SlashMenu({ commands, recent, query, active, onPick, onHover }) {
  const ranked = useMemo(() => rankCommands(commands, query, recent), [commands, query, recent]);
  const groups = useMemo(() => groupCommands(ranked, recent, query), [ranked, recent, query]);
  const flat = groups.flatMap((g) => g.items);
  const list = useRef(null);
  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  if (!flat.length) return <div className="slash-pop slash-empty" role="status">No command called /{query}. Type /help to see them all.</div>;
  let i = -1;
  return (
    <div className="slash-pop" role="listbox" aria-label="Slash commands" ref={list}>
      {groups.map((g) => (
        <div key={g.group} className="slash-group" role="group" aria-label={g.group}>
          <div className="slash-group-name">{g.group}</div>
          {g.items.map((c) => {
            i++;
            const at = i;
            const on = at === active;
            return (
              <button key={c.name} type="button" role="option" aria-selected={on} data-active={on} className={`slash-row ${on ? 'on' : ''}`}
                onPointerDown={(e) => e.preventDefault()} onMouseMove={() => onHover(at)} onClick={() => onPick(c)}>
                <span className="slash-ico"><Icon name={glyph(c.icon)} size={15} /></span>
                <span className="slash-main">
                  <span className="slash-name">/{c.name}{c.source?.type === 'app' && <em className="slash-app">{c.source.name}</em>}</span>
                  <span className="slash-sum">{c.summary}</span>
                  {on && <span className="slash-usage" data-no-tr>{c.usage}</span>}
                </span>
              </button>
            );
          })}
        </div>
      ))}
      <div className="slash-foot"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Tab</kbd> complete · <kbd>Enter</kbd> run · <kbd>//</kbd> sends a plain slash</div>
    </div>
  );
}
export const menuItems = (commands, query, recent) => groupCommands(rankCommands(commands, query, recent), recent, query).flatMap((g) => g.items);

/** The line under the box: what the command will do, read from what is typed so far (asked for as you type). */
export function useCommandPreview(conversationId, text, commands) {
  const [preview, setPreview] = useState(null);
  const seq = useRef(0);
  const command = commandFor(text, commands);
  const cmd = splitCommand(text);
  useEffect(() => {
    if (!cmd || /^\/[^\s]*$/.test(text.trimEnd()) && !text.endsWith(' ')) { setPreview(null); return; }
    const n = ++seq.current;
    const t = setTimeout(() => {
      api('/commands/preview', { method: 'POST', body: { conversation_id: conversationId, text } })
        .then((p) => { if (n === seq.current) setPreview(p); }).catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [conversationId, text]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cmd) return null;
  return { command, hint: command ? argHint(command, cmd.rest) : '', ...(preview || {}) };
}

export function CommandPreview({ preview }) {
  if (!preview || (!preview.summary && !preview.hint)) return null;
  const tone = preview.unknown || preview.refused ? 'bad' : preview.problems?.length ? 'warn' : preview.ready ? 'ok' : 'wait';
  return (
    <div className={`slash-preview ${tone}`} role="status" aria-live="polite">
      <Icon name={tone === 'ok' ? 'check' : tone === 'bad' ? 'close' : 'sparkle'} size={13} />
      <span>{preview.problems?.length ? preview.problems[0] : preview.summary}</span>
      {preview.hint && !preview.ready && <span className="slash-hint" data-no-tr>{preview.hint}</span>}
      {preview.ready && <kbd>Enter</kbd>}
    </div>
  );
}

// ---- cards -------------------------------------------------------------------------------------------
function useCardLinks() {
  const { setOpenTaskId, setRoute } = useStore();
  return (link) => {
    const l = cardLink(link);
    if (!l) return;
    if (l.kind === 'task') setOpenTaskId(l.id);
    else if (l.kind === 'page') setRoute({ view: 'notebooks', page: l.id });
    else if (l.kind === 'event') setRoute({ view: 'events', id: l.id });
    else if (l.kind === 'chat') setRoute({ view: 'messages', id: l.id });
  };
}

function ActionButton({ a, busy, onPress, onFill, picked }) {
  const open = useCardLinks();
  const url = safeUrl(a.url);
  const cls = `btn sm ${a.style === 'primary' ? 'primary' : a.style === 'danger' ? 'danger' : ''} ${picked ? 'picked' : ''}`;
  if (url) return <a className={cls} href={url} target="_blank" rel="noreferrer noopener">{a.label} <Icon name="external" size={12} /></a>;
  return (
    <button type="button" className={cls} disabled={busy || a.disabled} onClick={() => {
      if (a.link) return open(a.link);
      if (a.fill) return onFill?.(a.fill);
      if (a.confirm && !window.confirm(`${a.confirm.title || 'Are you sure?'}${a.confirm.text ? `\n\n${a.confirm.text}` : ''}`)) return;
      onPress(a);
    }}>{busy ? '…' : a.label}</button>
  );
}

function Fields({ fields }) {
  if (!fields?.length) return null;
  return <dl className="cc-fields">{fields.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>;
}

function PollBody({ card, me, busy, press }) {
  const v = pollView(card.poll, me.id);
  const voted = v.options.some((o) => o.mine);
  const reveal = voted || v.closed;
  return (
    <div className="cc-poll">
      {v.options.map((o) => (
        <button key={o.index} type="button" className={`cc-opt ${o.mine ? 'mine' : ''} ${reveal && o.leading ? 'lead' : ''}`} disabled={busy || v.closed}
          aria-pressed={o.mine} onClick={() => press({ id: 'vote' }, o.index)}>
          {reveal && <span className="cc-bar" style={{ width: `${o.share}%` }} />}
          <span className="cc-opt-label">{o.mine && <Icon name="check" size={13} />} {o.label}</span>
          {reveal && <span className="cc-opt-count">{o.count ? <AvatarStack ids={o.votes} size={18} max={3} /> : null}{o.share}%</span>}
        </button>
      ))}
      <div className="cc-poll-foot">
        <span>{v.voters} {v.voters === 1 ? 'vote' : 'votes'}{v.multi ? ' · pick any' : ''}{v.closed ? ' · closed' : !voted ? ' · vote to see results' : ''}</span>
        {(card.poll.by === me.id) && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => press({ id: v.closed ? 'reopen' : 'close' })}>{v.closed ? 'Reopen poll' : 'Close poll'}</button>}
      </div>
    </div>
  );
}

/** A card in a chat message or a private reply. press(action, value) does the work; the card shows the result. */
export function CommandCard({ card, onPress, onFill, compact = false }) {
  const { me, tasks } = useStore();
  const [busy, setBusy] = useState(null);
  const [doneItems, setDoneItems] = useState({});
  const press = async (a, value) => {
    setBusy(a.id + (value ?? ''));
    try {
      const out = await onPress(a, value ?? a.value);
      if (out?.done) setDoneItems((d) => ({ ...d, [out.done]: 'done' }));
      if (out?.planned) setDoneItems((d) => ({ ...d, [out.planned]: 'planned' }));
    } finally { setBusy(null); }
  };
  if (!card) return null;
  // A task card stays true when the task changes anywhere in Agram
  const live = card.kind === 'task' ? tasks[card.ref?.task_id] : null;
  const status = live?.status || card.status;
  const title = live?.title || card.title;
  const isDone = card.kind === 'task' && status === 'done';
  const actions = (card.actions || []).map((a) => (card.kind === 'task' && live ? (a.id === 'done' && isDone ? { ...a, id: 'reopen', label: 'Reopen', style: 'default' } : a.id === 'reopen' && !isDone ? { ...a, id: 'done', label: 'Mark done', style: 'primary' } : a) : a));
  const myReply = card.kind === 'event' ? card.state?.responses?.[me.id] : null;
  return (
    <div className={`cmd-card k-${card.kind} ${isDone ? 'is-done' : ''} ${compact ? 'compact' : ''}`} style={card.color ? { '--cc-accent': card.color } : undefined}>
      {card.title && <div className="cc-head">
        <span className="cc-kind"><Icon name={card.kind === 'task' ? (isDone ? 'check' : 'checklist') : card.kind === 'poll' ? 'insights' : card.kind === 'event' ? 'calendar' : card.kind === 'list' ? 'list' : card.kind === 'help' ? 'help' : 'bolt'} size={14} /></span>
        <b className="cc-title">{title}</b>
        {card.kind === 'task' && <span className={`cc-status st-${status}`}>{status === 'in_progress' ? 'In progress' : status === 'done' ? 'Done' : status === 'review' ? 'In review' : 'To do'}</span>}
      </div>}
      {card.text && <p className="cc-text">{card.text}</p>}
      {card.kind === 'poll' && card.poll ? <PollBody card={card} me={me} busy={!!busy} press={press} /> : <Fields fields={card.fields} />}
      {card.items?.length > 0 && (
        <ul className="cc-items">
          {card.items.map((it, i) => {
            const state = doneItems[it.ref?.task_id] || (it.ref?.task_id && tasks[it.ref.task_id]?.status === 'done' ? 'done' : null);
            return (
              <li key={i} className={state === 'done' ? 'done' : ''}>
                <span className="cc-item-main"><b>{it.title}</b>{it.meta && <small>{state === 'planned' ? 'In My Day' : it.meta}</small>}</span>
                <span className="cc-item-actions">{(it.actions || []).filter((a) => !(state === 'done' && a.id === 'task_done') && !(state && a.id === 'plan_today')).map((a) => <ActionButton key={a.id} a={a} busy={busy === a.id + (a.value ?? '')} onPress={(x) => press(x)} onFill={onFill} />)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {actions.length > 0 && card.kind !== 'poll' && (
        <div className="cc-actions">{actions.map((a) => <ActionButton key={a.id} a={a} busy={busy === a.id + (a.value ?? '')} onPress={(x) => press(x)} onFill={onFill}
          picked={(a.id === 'rsvp_yes' && myReply === 'accepted') || (a.id === 'rsvp_no' && myReply === 'declined')} />)}</div>
      )}
      {card.footer && <div className="cc-foot">{card.footer}</div>}
    </div>
  );
}

/** A reply only this person sees, under the chat's messages until they dismiss it. */
export function EphemeralNote({ note, onDismiss, onPress, onFill, onSendText }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div className={`slash-eph tone-${note.tone || 'info'}`} ref={ref} role="status">
      <div className="slash-eph-head">
        <span className="slash-eph-who"><Avatar user={{ name: note.from || 'Agram' }} size={18} /> {note.from || 'Agram'}</span>
        <span className="slash-eph-only"><Icon name="lock" size={11} /> Only visible to you</span>
        <button type="button" className="btn ghost sm" onClick={onDismiss} aria-label="Dismiss">Dismiss</button>
      </div>
      {note.text && (!note.card || note.card.title !== note.text) && <p className="slash-eph-text">{note.text}</p>}
      {note.usage && <code className="slash-eph-usage" data-no-tr>{note.usage}</code>}
      {note.card && <CommandCard card={note.card} compact onFill={onFill} onPress={(a, value) => (a.id === 'send_text' ? onSendText?.() : onPress(a, value))} />}
    </div>
  );
}
