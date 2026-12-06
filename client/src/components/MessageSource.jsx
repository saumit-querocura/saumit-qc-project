import { Icon } from './ui.jsx';
import './message-source.css';

// A message and the draft it seeds have different audiences. Don't populate
// shared fields from a DM or group chat unless the creator chooses to copy it.
export function messageSource(message, author, restricted) {
  const body = message.body.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1').trim();
  const headline = body.split(/\r?\n/)[0];
  return { headline, description: `From ${author} in Messages:\n\n${body}`, restricted };
}

export function MessageSourceNotice({ source, onCopy }) {
  return <div className="msg-source-note">
    <Icon name="chat" size={16} />
    <div>
      <strong>From a chat message</strong>
      <p>{source.restricted
        ? 'This is a private chat. Only add text you’re comfortable sharing in this workspace.'
        : 'Review the copied text before sharing. The original message stays in the chat.'}</p>
      {source.restricted && onCopy && <button className="btn sm" type="button" onClick={onCopy}>Copy message into draft</button>}
    </div>
  </div>;
}
