// White-label theming: a team's logo, colours, font and name re-skin the whole app for its members.
import { useEffect, useState } from 'react';
import { setProductAlias } from './i18n.js';

export const DEFAULT_LOGO = './logo.png';
export const PRODUCT = 'Agram';

export const PRESETS = [
  // The default look ("querocura" is its saved name from before the rename, so existing teams get Agram's colours)
  { key: 'querocura', name: 'Agram', primary: '#136963', secondary: '#86c8b2', sidebar: '#122927' },
  { key: 'teal', name: 'Teal', primary: '#0e8f83', secondary: '#7ee0d4', sidebar: '#173b38' },
  { key: 'ocean', name: 'Ocean', primary: '#1f6fd1', secondary: '#8cc4ff', sidebar: '#0d1b2e' },
  { key: 'forest', name: 'Forest', primary: '#2f7d4f', secondary: '#9ee0b2', sidebar: '#0f1f16' },
  { key: 'sunset', name: 'Sunset', primary: '#e0573a', secondary: '#ffc2a8', sidebar: '#2a1210' },
  { key: 'royal', name: 'Copper', primary: '#a45d3e', secondary: '#e7b89d', sidebar: '#32221b' },
  { key: 'rose', name: 'Rose', primary: '#c43d74', secondary: '#ffb3d0', sidebar: '#2a0f1c' },
  { key: 'graphite', name: 'Graphite', primary: '#3b4250', secondary: '#c7ccd6', sidebar: '#16181d' },
  { key: 'light', name: 'Daylight', primary: '#136963', secondary: '#9bd9c9', sidebar: '#f3f5ef' },
];

export const FONTS = {
  modern: { label: 'Modern', font: "'Manrope', system-ui, -apple-system, 'Segoe UI', sans-serif", display: "'Space Grotesk', 'Manrope', system-ui, sans-serif" },
  friendly: { label: 'Friendly', font: "'Nunito', system-ui, -apple-system, 'Segoe UI', sans-serif", display: "'Nunito', system-ui, sans-serif" },
  classic: { label: 'Classic', font: "'Manrope', system-ui, -apple-system, 'Segoe UI', sans-serif", display: "'Lora', Georgia, serif" },
  system: { label: 'Windows', font: "'Segoe UI', system-ui, -apple-system, sans-serif", display: "'Segoe UI Semibold', 'Segoe UI', system-ui, sans-serif" },
};
export const CORNERS = { rounded: { label: 'Rounded', r: 16, sm: 8 }, soft: { label: 'Soft', r: 10, sm: 6 }, sharp: { label: 'Sharp', r: 4, sm: 3 } };

// ---- colour maths ------------------------------------------------------------
const toRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => toHex(toRgb(a).map((v, i) => v + (toRgb(b)[i] - v) * t));
const lum = (hex) => {
  const [r, g, b] = toRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const rgbList = (hex) => toRgb(hex).join(', ');
/** Darken a colour until text in `on` reads well on it (WCAG AA for UI text). */
function readable(color, on = '#ffffff', target = 4.5) {
  let c = color;
  for (let i = 0; i < 12 && contrast(c, on) < target; i++) c = mix(c, lum(on) > 0.5 ? '#000000' : '#ffffff', 0.12);
  return c;
}

/** Fill in any colour the admin didn't choose, derived from the main colour. */
export function resolveBrand(brand = {}) {
  const preset = PRESETS.find((p) => p.key === brand.preset) || PRESETS[0];
  const primary = brand.primary || preset.primary;
  const sidebar = brand.sidebar || (brand.primary ? mix(primary, '#05040f', 0.86) : preset.sidebar);
  const secondary = brand.secondary || (brand.primary ? mix(primary, '#ffffff', 0.55) : preset.secondary);
  return { ...brand, primary, secondary, sidebar, font: FONTS[brand.font] ? brand.font : 'modern', corners: CORNERS[brand.corners] ? brand.corners : 'rounded' };
}

export const appName = (brand) => brand?.app_name || PRODUCT;
export const logoOf = (brand, dark) => (dark && brand?.logo_dark) || brand?.logo || DEFAULT_LOGO;
/** The product name to show: the team's own name for the app when it hides Agram. */
export const productName = (brand) => (brand?.hide_xfactor && brand?.app_name) || PRODUCT;

const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';
/** True while the app is in dark mode (follows the theme switch and the system setting). */
export function useDark() {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const o = new MutationObserver(() => setDark(isDark()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => o.disconnect();
  }, []);
  return dark;
}

/** The CSS that turns the app into the team's app. */
export function brandCss(input) {
  const b = resolveBrand(input);
  const lightSidebar = lum(b.sidebar) > 0.45;
  // "Ink" is the deep brand colour used for the welcome card, focus mode and dark surfaces.
  // With a dark sidebar it is the sidebar colour; with a light sidebar it is a deep shade of the main colour.
  const ink = lightSidebar ? mix(b.primary, '#05040f', 0.84) : b.sidebar;
  const accent = readable(b.primary, '#ffffff', 5); // text and white-on-colour buttons; a margin so it also reads on tinted backgrounds
  const accentDark = mix(b.primary, '#ffffff', 0.32);
  const sbText = lightSidebar ? '#2b2f3a' : '#cfcde0';
  const sbMuted = lightSidebar ? '#6b7080' : mix(b.sidebar, '#ffffff', 0.5);
  const onMint = contrast(b.secondary, '#ffffff') > contrast(b.secondary, '#10131a') ? '#ffffff' : (lum(ink) < 0.05 ? ink : '#10131a');
  const f = FONTS[b.font];
  const c = CORNERS[b.corners];
  // Dark mode surfaces carry a hint of the team's colour too
  const base = mix(ink, '#101016', 0.5);
  return `
:root {
  --teal: ${b.primary}; --teal-dark: ${mix(b.primary, '#000000', 0.22)}; --teal-rgb: ${rgbList(b.primary)};
  --mint: ${b.secondary}; --mint-2: ${mix(b.secondary, b.primary, 0.25)}; --mint-rgb: ${rgbList(b.secondary)};
  --on-mint: ${onMint}; --hero-glow: rgba(${rgbList(b.primary)}, 0.38); --hero-hi: ${mix(b.secondary, '#ffffff', 0.35)};
  --navy: ${ink}; --navy-2: ${mix(ink, '#ffffff', 0.06)}; --navy-3: ${mix(ink, '#ffffff', 0.12)};
  --navy-top: ${mix(ink, b.primary, 0.1)}; --navy-bottom: ${mix(ink, '#000000', 0.25)};
  --accent: ${accent}; --accent-text: #ffffff; --accent-soft: ${mix(b.primary, '#ffffff', 0.9)}; --focus: rgba(${rgbList(b.primary)}, 0.35);
  --st-done: ${b.primary};
  --sidebar-bg: ${b.sidebar}; --sidebar-text: ${sbText}; --sidebar-muted: ${sbMuted};
  --sidebar-hover: ${lightSidebar ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.06)'}; --sidebar-active: rgba(${rgbList(b.primary)}, ${lightSidebar ? 0.12 : 0.22});
  --font: ${f.font}; --display: ${f.display};
  --radius: ${c.r}px; --radius-sm: ${c.sm}px;
}
:root[data-theme='dark'] {
  --bg: ${mix(base, '#000000', 0.55)}; --surface: ${mix(base, '#000000', 0.22)}; --surface-2: ${mix(base, '#000000', 0.08)}; --sunken: ${mix(base, '#000000', 0.42)};
  --line: ${mix(base, '#ffffff', 0.07)}; --line-strong: ${mix(base, '#ffffff', 0.13)};
  --accent: ${accentDark}; --accent-text: ${contrast(accentDark, '#ffffff') >= 3 ? '#ffffff' : mix(b.primary, '#000000', 0.8)};
  --accent-soft: rgba(${rgbList(b.primary)}, 0.16); --focus: rgba(${rgbList(accentDark)}, 0.4);
  --sidebar-bg: ${lightSidebar ? mix(ink, '#000000', 0.3) : mix(b.sidebar, '#000000', 0.35)};
  --sidebar-top-dark: ${mix(lightSidebar ? ink : b.sidebar, b.primary, 0.08)};
  ${lightSidebar ? '--sidebar-text: #cfcde0; --sidebar-muted: #8f8cab; --sidebar-hover: rgba(255, 255, 255, 0.06);' : ''}
}
${lightSidebar ? `:root:not([data-theme='dark']) .sidebar { background: linear-gradient(180deg, ${mix(b.sidebar, '#ffffff', 0.5)} 0%, ${b.sidebar} 55%, ${mix(b.sidebar, '#000000', 0.03)} 100%); border-right: 1px solid rgba(0, 0, 0, 0.07); }
:root:not([data-theme='dark']) .sidebar .brand-name, :root:not([data-theme='dark']) .sidebar .nav-item.active, :root:not([data-theme='dark']) .sidebar .nav-item:hover,
:root:not([data-theme='dark']) .sidebar-foot .who b, :root:not([data-theme='dark']) .nav-section button:hover { color: #16181d; }
:root:not([data-theme='dark']) .sidebar .nav-item .count { background: rgba(0, 0, 0, 0.07); }
:root[data-theme='dark'] .sidebar { background: var(--sidebar-bg); }` : ''}
`;
}

/** Apply the open team's look (and its name and icon in the window title) while it is shown. */
export function useTeamBrand(team) {
  const key = JSON.stringify(team?.brand || null);
  useEffect(() => {
    const brand = team?.brand || {};
    let el = document.getElementById('team-brand');
    if (!el) { el = document.createElement('style'); el.id = 'team-brand'; document.head.appendChild(el); }
    el.textContent = team ? brandCss(brand) : '';
    document.documentElement.toggleAttribute('data-branded', !!(brand.primary || brand.preset));
    document.documentElement.toggleAttribute('data-custom-brand', !!brand.primary); // their own colours: no Agram gradient
    document.title = team ? `${appName(brand)} · ${team.name}` : PRODUCT;
    setProductAlias(team && brand.hide_xfactor && brand.app_name ? brand.app_name : null);
    const icon = document.querySelector("link[rel~='icon']");
    if (icon) icon.href = brand.logo || './logo.png';
    return undefined;
  }, [key, team?.name]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Resize an uploaded logo in the browser (keeps transparency) so it stays small and crisp. */
export function resizeLogo(file, max = 256) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG, WebP or SVG image'));
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width || max, img.height || max));
      const w = Math.max(1, Math.round((img.width || max) * scale)), h = Math.max(1, Math.round((img.height || max) * scale));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      cv.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(img.src);
      resolve(cv.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('That image could not be read'));
    img.src = URL.createObjectURL(file);
  });
}
