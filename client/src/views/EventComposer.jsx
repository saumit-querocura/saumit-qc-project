import { createPortal } from 'react-dom';
import { useLayoutEffect, useRef } from 'react';
import { MessageSourceNotice } from '../components/MessageSource.jsx';
import { Icon } from '../components/ui.jsx';
import { toTeamInstant } from '../smart-schedule.js';
import './event-composer.css';

const REMINDERS = [[1440, '1 day before'], [240, '4 hours before'], [60, '1 hour before'], [30, '30 minutes before'], [15, '15 minutes before'], [5, '5 minutes before'], [0, 'At start']];
const PRESETS = [15, 30, 45, 60, 90];
const durationLabel = (mins) => [mins >= 60 && Math.floor(mins / 60) + 'h', mins % 60 && mins % 60 + 'm'].filter(Boolean).join(' ');
const instantOf = (wall, timeZone) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall || '')
  ? toTeamInstant(wall.slice(0, 10), wall.slice(11), timeZone)
  : null;
function formatWallTime(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function EventComposer({ event, canEdit, timeZone, people, me, smartText, updateSmartText, conflicts,
  close, save, remove, respond, update, busy, saveError, messageSource, onCopyMessage }) {
  const heading = useRef(null);
  useLayoutEffect(() => {
    const trigger = document.activeElement;
    heading.current?.focus();
    return () => {
      if (trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected) trigger.focus({ preventScroll: true });
      else document.querySelector('.events-schedule-trigger')?.focus({ preventScroll: true });
    };
  }, []);
  // Escape closes the form even when focus has slipped outside it, unless something else is open on top
  const escape = useRef(null);
  escape.current = () => { if (!busy) close(); };
  useLayoutEffect(() => { // listening from the moment the form is on screen
    const onEscape = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.target.closest?.('[role=dialog]')) return;
      if (document.querySelector('[data-agram-modal]')) return;
      e.preventDefault();
      escape.current();
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, []);
  const title = event.id ? canEdit ? 'Edit event' : 'Event details' : messageSource ? 'Schedule event from message' : 'Schedule event';
  const start = instantOf(event.starts_at, timeZone);
  const end = instantOf(event.ends_at, timeZone);
  const goodTime = start && end && end > start && event.ends_at > event.starts_at;
  const duration = goodTime ? Math.round((end - start) / 60000) : null;
  const reminders = event.reminder_minutes || [];
  const attendees = event.attendee_ids || [];
  const teammates = people.filter((u) => u.active && u.id !== me.id);
  const invitees = attendees.map(id => people.find(person => person.id === id)?.name || 'Former teammate');
  const peopleSummary = !invitees.length ? 'No guests yet'
    : invitees.slice(0, 2).join(', ') + (invitees.length > 2 ? ` +${invitees.length - 2}` : '');
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (!busy) close(); return; }
    if (e.key !== 'Tab') return;
    const controls = Array.from(e.currentTarget.querySelectorAll('button, input, textarea, summary'))
      .filter(el => !el.matches(':disabled') && el.tabIndex !== -1 && el.getClientRects().length > 0);
    if (!controls.length) return;
    if (e.shiftKey && [heading.current, controls[0]].includes(document.activeElement)) { e.preventDefault(); controls.at(-1).focus(); }
    else if (!e.shiftKey && controls.at(-1) === document.activeElement) { e.preventDefault(); controls[0].focus(); }
  };
  function applyDuration(minutes) {
    if (!start || busy) return;
    const wall = formatWallTime(new Date(start.getTime() + minutes * 60000), timeZone);
    if (wall > event.starts_at) update({ ends_at: wall });
  }
  function toggle(key, list, value, checked) {
    update({ [key]: checked ? [...list, value] : list.filter((entry) => entry !== value) });
  }
  return createPortal(<div className="events-modal-back event-composer-back" onClick={() => !busy && close()}>
    <div className="events-modal event-composer" role="dialog" aria-modal="true" aria-labelledby="event-composer-title" onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()}>
      <form className="event-compose-form" aria-label={title} aria-busy={busy} onSubmit={save}>
        <header className="event-compose-head">
          <span className="event-compose-mark"><Icon name="calendar" size={25} /></span>
          <div><p>Team calendar</p><h2 id="event-composer-title" ref={heading} tabIndex={-1}>{title}</h2></div>
          <button type="button" className="event-compose-dismiss" aria-label="Close event editor" disabled={busy} onClick={close}><Icon name="close" size={18} /></button>
        </header>
        <div className="event-compose-body">
          <fieldset className="events-fields" disabled={!canEdit || busy}>
            {messageSource && <MessageSourceNotice source={messageSource} found={messageSource.smart?.found} onCopy={onCopyMessage} />}
            <label className="event-compose-field event-compose-title-field">Title<input required maxLength={200} placeholder="Add an event title" value={event.title} onChange={(e) => update({ title: e.target.value })} /></label>
            <fieldset className="event-compose-panel">
              <legend><Icon name="clock" size={16} /> Date & time</legend>
              <div className="event-compose-time">
                <label className="event-compose-field">Starts<input required type="datetime-local" value={event.starts_at} onChange={(e) => update({ starts_at: e.target.value })} /></label>
                <label className="event-compose-field">Ends<input required type="datetime-local" value={event.ends_at} onChange={(e) => update({ ends_at: e.target.value })} /></label>
              </div>
              <div className="event-compose-time-meta"><span>Time zone: <strong>{timeZone}</strong></span>{duration != null && <strong className="event-compose-duration" role="status">{durationLabel(duration)} event</strong>}</div>
              {canEdit && <div className="event-compose-presets" role="group" aria-label="Set duration">
                <span>Quick duration</span>
                {PRESETS.map((mins) => <button type="button" key={mins} disabled={!start || formatWallTime(new Date(start.getTime() + mins * 60000), timeZone) <= event.starts_at} aria-label={`Set duration to ${mins} minutes`} aria-pressed={duration === mins} onClick={() => applyDuration(mins)}>{durationLabel(mins)}</button>)}
              </div>}
            </fieldset>
            {!event.id && <details className="event-compose-options event-compose-natural" open={Boolean(smartText) || undefined}>
              <summary><Icon name="sparkle" size={17} /><span><strong>Use a scheduling phrase</strong><small>Fill the title and time from a sentence</small></span><Icon name="down" size={15} /></summary>
              <div className="event-compose-options-body event-compose-smart">
                <label htmlFor="event-smart-draft">Describe it naturally</label>
                <input id="event-smart-draft" aria-describedby="event-smart-hint" value={smartText} placeholder="Team sync tomorrow from 3pm to 4pm" onChange={(e) => updateSmartText(e.target.value)} />
                <p id="event-smart-hint" className="event-compose-note">{smartText && !goodTime ? 'Include a start time, or enter the dates and times above.' : 'Review the result before saving. A start time alone sets a one-hour event.'}</p>
              </div>
            </details>}
            {conflicts.length > 0 && <div className="events-warning" role="status"><b>Time clash:</b> {conflicts.slice(0, 3).map((c) => c.label).join(', ')}{conflicts.length > 3 ? ` and ${conflicts.length - 3} more` : ''}. You can still save this event.</div>}
            <details className="event-compose-options" open={!canEdit || undefined}>
              <summary><Icon name="file" size={17} /><span><strong>Location & details</strong><small>{event.location || (event.description ? 'Notes added' : 'Add a place, meeting link or notes')}</small></span><Icon name="down" size={15} /></summary>
              <div className="event-compose-options-body">
                <label className="event-compose-field">Location or link<input maxLength={300} placeholder="Meeting room or video link" value={event.location} onChange={(e) => update({ location: e.target.value })} /></label>
                <label className="event-compose-field">Details<textarea rows={3} maxLength={4000} placeholder="Agenda or notes for attendees" value={event.description} onChange={(e) => update({ description: e.target.value })} /></label>
              </div>
            </details>
            <details className="event-compose-options" open={Boolean(messageSource) || !canEdit || undefined}>
              <summary><Icon name="team" size={17} /><span><strong>People & reminders</strong><small>{peopleSummary} · {reminders.length} {reminders.length === 1 ? 'reminder' : 'reminders'}</small></span><Icon name="down" size={15} /></summary>
              <div className="event-compose-options-body">
                {canEdit && <fieldset className="event-compose-panel"><legend>Invite teammates</legend>
                  {teammates.length ? <div className="event-compose-checks">{teammates.map((u) => <label key={u.id}><input type="checkbox" checked={attendees.includes(u.id)} onChange={(e) => toggle('attendee_ids', attendees, u.id, e.target.checked)} />{u.name}</label>)}</div> : <p className="event-compose-note">No other teammates are available to invite.</p>}
                </fieldset>}
                <fieldset className="event-compose-panel"><legend>Remind everyone</legend><div className="event-compose-checks">{REMINDERS.map(([minutes, label]) => <label key={minutes}><input type="checkbox" checked={reminders.includes(minutes)} onChange={(e) => toggle('reminder_minutes', reminders, minutes, e.target.checked)} />{label}</label>)}</div></fieldset>
              </div>
            </details>
          </fieldset>
          {event.id && (event.attendee_statuses?.length > 0 || attendees.includes(me.id)) && <section className="event-compose-invitations" aria-label="Invitations">
            <strong>Invitation responses</strong>
            <ul>{event.attendee_statuses?.map((a) => <li key={a.user_id}><span>{people.find((u) => u.id === a.user_id)?.name || 'Teammate'}</span><b>{a.status}</b></li>)}</ul>
            {attendees.includes(me.id) && <div className="events-actions"><button type="button" className="btn" disabled={busy} onClick={() => respond('accepted')}>Accept</button><button type="button" className="btn" disabled={busy} onClick={() => respond('declined')}>Decline</button></div>}
          </section>}
        </div>
        <footer className="events-actions event-compose-footer">
          {saveError && <p className="event-compose-error" role="alert">{saveError}</p>}
          {event.id && canEdit && <button type="button" className="btn event-compose-delete" disabled={busy} onClick={remove}><Icon name="trash" size={16} /> Delete</button>}
          <span className="event-compose-spacer" />
          <button type="button" className="btn event-compose-cancel" disabled={busy} onClick={close}>{canEdit ? 'Cancel' : 'Close'}</button>
          {canEdit && <button className="btn primary event-compose-save" disabled={busy}>{busy ? 'Saving…' : 'Save event'}</button>}
        </footer>
      </form>
    </div>
  </div>, document.body);
}
