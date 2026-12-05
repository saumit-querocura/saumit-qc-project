import { useEffect, useState } from 'react';
import { getServerUrl } from '../api.js';
import { Icon, Modal } from '../components/ui.jsx';
import './chat-wallpaper.css';

const DEFAULT_WALLPAPER = 'agram-orbit';
const OPTIONS = [
  { id: DEFAULT_WALLPAPER, label: 'Agram Orbit', type: 'Default · follows light and dark' },
  { id: 'plain', label: 'Plain', type: 'No pattern' },
  { id: 'desk', label: 'Office hours', type: 'Work' },
  { id: 'study', label: 'Study notes', type: 'Learning' },
  { id: 'creative', label: 'Creative spark', type: 'Making' },
  { id: 'night', label: 'Night sky', type: 'After hours' },
  { id: 'grid', label: 'Soft grid', type: 'Subtle' },
  { id: 'dots', label: 'Quiet dots', type: 'Subtle' },
  { id: 'sage', label: 'Sage sketch', type: 'Sage green' },
  { id: 'teal', label: 'Deep teal', type: 'Dark teal' },
];
const known = value => OPTIONS.some(option => option.id === value) ? value : DEFAULT_WALLPAPER;

// Chat IDs and account IDs are server-local. Include the server and workspace
// scope so another signed-in person, workspace or self-hosted server stays plain.
export function useChatWallpaper(accountId, workspace, chatId) {
  const key = `qc.chatWallpaper.v1:${JSON.stringify([getServerUrl(), accountId, workspace, chatId])}`;
  const read = () => {
    try { return known(localStorage.getItem(key)); } catch { return DEFAULT_WALLPAPER; }
  };
  const [choice, setChoice] = useState(() => ({ key, value: read() }));
  useEffect(() => {
    const sync = event => {
      if (event.key === key || event.key === null) setChoice({ key, value: read() });
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);
  const save = value => {
    value = known(value);
    let persisted = true;
    try {
      if (value === DEFAULT_WALLPAPER) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch { persisted = false; }
    setChoice({ key, value });
    return persisted;
  };
  return [choice.key === key ? choice.value : read(), save];
}

export function ChatWallpaperPicker({ value, onApply, onClose }) {
  const [draft, setDraft] = useState(value);
  return <Modal title="Chat wallpaper" className="wallpaper-dialog" onClose={onClose} trapFocus
    footer={<>
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button type="button" className="btn primary" onClick={() => onApply(draft)}>{draft === 'plain' ? 'Use plain background' : 'Apply wallpaper'}</button>
    </>}>
    <p className="hint wp-instructions">Choose a wallpaper for this chat on this device. It won’t change anyone else’s view.</p>
    <p className="hint wp-contrast-note">High contrast hides patterns while leaving your choice saved.</p>
    <div className="wp-preview wp-canvas" data-wallpaper={draft} aria-hidden="true">
      <span className="wp-preview-label">Preview</span>
      <span className="wp-sample">Ready when you are.</span>
      <span className="wp-sample mine">See you there!</span>
    </div>
    <fieldset className="wp-options">
      <legend className="sr-only">Choose a background</legend>
      {OPTIONS.map(option => <label key={option.id} className="wp-option">
        <input type="radio" className="sr-only" name="chat-wallpaper" value={option.id} checked={draft === option.id}
          onChange={() => setDraft(option.id)} autoFocus={value === option.id} aria-label={option.label} />
        <span className="wp-thumb wp-canvas" data-wallpaper={option.id} aria-hidden="true"/>
        <span className="wp-copy"><b>{option.label}</b><small>{option.type}</small></span>
        {draft === option.id && <span className="wp-check" aria-hidden="true"><Icon name="check" size={13}/></span>}
      </label>)}
    </fieldset>
  </Modal>;
}
