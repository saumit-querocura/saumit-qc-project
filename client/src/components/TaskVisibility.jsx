// Who can see a task: everyone in the team (the default), only the person who made it, or only them and the
// people assigned. The server enforces this everywhere tasks are read; these pieces only show and choose it.
import './task-visibility.css';
import { Icon } from './ui.jsx';

export const VISIBILITY_OPTIONS = [
  { id: 'team', label: 'Everyone in the team', hint: 'Everyone in this workspace can see it.' },
  { id: 'private', label: 'Only me', hint: 'No one else can see it, admins included.' },
  { id: 'assigned', label: 'Me and the people assigned', hint: 'Only you, the people assigned and whoever assigned them can see it.' },
];
const BY_ID = Object.fromEntries(VISIBILITY_OPTIONS.map((o) => [o.id, o]));

/** A private task can't have other owners: choosing people switches it to "me and the people assigned". */
export function visibilityFor(choice, assigneeIds = [], meId) {
  const v = BY_ID[choice] ? choice : 'team';
  return v === 'private' && assigneeIds.some((u) => u !== meId) ? 'assigned' : v;
}

/** The choice, as a plain select so it works with the keyboard and screen readers. */
export function VisibilityPicker({ value = 'team', onChange, disabled, compact }) {
  const v = BY_ID[value] ? value : 'team';
  return (
    <label className={`visibility-pick ${compact ? 'compact' : ''} ${v !== 'team' ? 'restricted' : ''}`} title={BY_ID[v].hint}>
      <Icon name={v === 'team' ? 'user' : 'lock'} size={13} />
      <select className="select sm" value={v} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label="Who can see this task">
        {VISIBILITY_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** A small lock on cards and rows for tasks that not everyone can see. */
export function VisibilityBadge({ task, showLabel = true }) {
  const v = task?.visibility;
  if (!v || v === 'team') return null;
  const label = v === 'private' ? 'Private' : 'Assigned only';
  return (
    <span className="chip visibility-chip" title={BY_ID[v].hint}>
      <Icon name="lock" size={11} />{showLabel && <> {label}</>}
    </span>
  );
}

/** Who can see it, worded for whoever is looking: only the person who made a task can change this. */
export function visibilityLabel(v, isMaker) {
  if (isMaker || !BY_ID[v] || v === 'team') return (BY_ID[v] || BY_ID.team).label;
  return v === 'private' ? 'Only the person who made it' : 'The person who made it and the people assigned';
}
