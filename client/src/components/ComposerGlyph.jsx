import { Icon } from './ui.jsx';

export function AttachGlyph() {
  return <Icon name="attach" size={21} className="composer-glyph" />;
}

export function DictateGlyph({ listening = false }) {
  return <Icon name={listening ? 'dictating' : 'mic'} size={21} className="composer-glyph" />;
}
