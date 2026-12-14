// One logo tile for a connector, used everywhere connectors appear. Give it a gallery connector (`c`), or a
// `name` and/or `url` to recognise (an AI app's own name, a hook's name or address).
import { brandMark, GLYPHS, isLight, isVeryDark, lookFor, tileColor } from './connector-marks.js';
import './connector-logo.css';

export function ConnectorLogo({ c, id, name, url, fallback, size = 44, className = '', title }) {
  const look = c ? (c.look || lookFor({ id: c.id, name: c.name, fallback })) : lookFor({ id, name, url, fallback });
  const brand = brandMark(look.brand);
  const color = tileColor(look);
  const mark = Math.round(size * (brand ? 0.52 : 0.58));
  const glyph = !brand && GLYPHS[look.glyph];
  return <span className={`conn-logo ${brand ? 'has-logo' : 'has-glyph'} ${isVeryDark(color) ? 'is-dark' : ''} ${className}`.trim()}
    style={{ '--tile': color, '--ink-on-tile': isLight(color) ? '#16161a' : '#fff', width: size, height: size, '--conn-r': `${Math.max(4, Math.round(size * 0.27))}px` }}
    data-look={look.brand || look.glyph} role={title ? 'img' : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : 'true'} title={title || undefined}>
    {brand ? <svg viewBox="0 0 24 24" width={mark} height={mark} focusable="false"><path d={brand.path} fill="currentColor" /></svg>
      : glyph ? <svg viewBox="0 0 24 24" width={mark} height={mark} focusable="false" className="conn-glyph" dangerouslySetInnerHTML={{ __html: glyph }} />
        : <b>{(c?.mark || name || '?').slice(0, 3)}</b>}
  </span>;
}

export default ConnectorLogo;
