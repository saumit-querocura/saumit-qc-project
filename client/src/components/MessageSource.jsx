import { Icon } from './ui.jsx';
import './message-source.css';

// A message and the draft it seeds have different audiences. Don't populate
// shared fields from a DM or group chat unless the creator chooses to copy it.
export function messageSource(message, author, restricted) {
  const body = message.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1').trim();
  const headline = body.split(/\r?\n/)[0];
  return { headline, description: `From ${author} in Messages:\n\n${body}`, restricted };
}

const FOUND = { 'due date': 'due date', date: 'date', time: 'time', owner: 'owner', guests: 'guests', urgency: 'urgency', repeat: 'repeat', labels: 'labels' };
const listOf = (items) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export function MessageSourceNotice({ source, onCopy, found = [] }) {
  const read = found.map((f) => FOUND[f]).filter(Boolean);
  return <div className="msg-source-note">
    <Icon name="chat" size={16} />
    <div>
      <strong>{read.length ? `Read from the message: title, ${listOf(read)}` : 'Read from the message'}</strong>
      <p>{source.restricted
        ? 'From a private chat: only the short title was filled in. The full message stays in the chat unless you copy it.'
        : 'Check the details below. The original message stays in the chat.'}</p>
      {source.restricted && onCopy && <button className="btn sm" type="button" onClick={onCopy}>Copy the full message into details</button>}
    </div>
  </div>;
}
