// White-label theming: a team's logo, colours, font and name re-skin the whole app for its members.
import { useEffect, useLayoutEffect, useState } from 'react';
import { setProductAlias } from './i18n.js';

export const DEFAULT_LOGO = './logo.png';
export const PRODUCT = 'Agram';

export const PRESETS = [
  // The default look ("querocura" is its saved name from before the rename, so existing teams get Agram's colours)
  { key: 'querocura', name: 'Agram', primary: '#087cc4', secondary: '#35d7dd', sidebar: '#071f48' },
  { key: 'teal', name: 'Teal', primary: '#0e8f83', secondary: '#7ee0d4', sidebar: '#173b38' },
  { key: 'ocean', name: 'Ocean', primary: '#1f6fd1', secondary: '#8cc4ff', sidebar: '#0d1b2e' },
  { key: 'forest', name: 'Forest', primary: '#2f7d4f', secondary: '#9ee0b2', sidebar: '#0f1f16' },
  { key: 'sunset', name: 'Sunset', primary: '#e0573a', secondary: '#ffc2a8', sidebar: '#2a1210' },
  { key: 'royal', name: 'Royal', primary: '#3856a8', secondary: '#a9c3f1', sidebar: '#172345' },
  { key: 'copper', name: 'Copper', primary: '#a45d3e', secondary: '#e7b89d', sidebar: '#32221b' },
  { key: 'rose', name: 'Rose', primary: '#c43d74', secondary: '#ffb3d0', sidebar: '#2a0f1c' },
  { key: 'graphite', name: 'Graphite', primary: '#3b4250', secondary: '#c7ccd6', sidebar: '#16181d' },
  { key: 'light', name: 'Daylight', primary: '#087cc4', secondary: '#77ecf0', sidebar: '#eefaff' },
];

export const FONTS = {
  modern: { label: 'Modern', font: "'Manrope', system-ui, -apple-system, 'Segoe UI', sans-serif", display: "'Bricolage Grotesque Variable', 'Manrope', system-ui, sans-serif" },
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
/** Move toward the more legible endpoint until this pair meets its contrast target. */
function readable(color, on = '#ffffff', target = 4.5) {
  let c = color;
  const endpoint = bestInk(on);
  for (let i = 0; i < 20 && contrast(c, on) < target; i++) c = mix(c, endpoint, 0.16);
  return contrast(c, on) >= target ? c : endpoint;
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

const MOODS = {
  querocura: { accent: '#6047d6', highlight: '#35d7dd' },
  forest: { accent: '#bd713e', highlight: '#d4ad4b' },
  sunset: { accent: '#b34950', highlight: '#f2b75d' },
  royal: { accent: '#6c73c7', highlight: '#dbb965' },
};

// Older workspaces saved the three colours instead of a preset key.
export function brandPreset(brand = {}) {
  const b = resolveBrand(brand);
  return PRESETS.find((p) => p.primary === b.primary && p.secondary === b.secondary && p.sidebar === b.sidebar);
}
export const hasTeamPalette = (brand) => !!(brand?.primary || brand?.secondary || brand?.sidebar || brand?.preset);
/** Agram's own look (warm paper, light sidebar): teams that haven't chosen colours, or chose Agram's. */
export const isAgramLook = (brand) => !hasTeamPalette(brand) || brandPreset(brand)?.key === 'querocura';
export const presetHighlight = (preset) => MOODS[preset.key]?.highlight || preset.secondary;
const bestInk = (on) => contrast(on, '#ffffff') >= contrast(on, '#000000') ? '#ffffff' : '#000000';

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
  const look = brandPreset(b)?.key;
  const mood = MOODS[look] || { accent: mix(b.primary, '#e48264', 0.42), highlight: mix(b.secondary, '#e5b64d', 0.55) };
  const lightSidebar = lum(b.sidebar) > 0.45;
  const ink = lightSidebar ? mix(b.primary, '#080914', 0.88) : b.sidebar;
  // Light: a near-white sheet on a quiet neutral canvas, tinted only a breath toward the brand.
  const paper = '#fcfcfb';
  const surface = mix(b.primary, paper, 0.985);
  const canvas = mix(b.primary, '#f1f2f0', 0.965);
  const surfaceLight = mix(b.primary, '#eceeec', 0.94);
  const accent = readable(b.primary, surfaceLight, 5);
  const sbText = readable(mix(b.sidebar, bestInk(b.sidebar), 0.84), b.sidebar);
  const sbMuted = readable(mix(b.sidebar, bestInk(b.sidebar), 0.68), b.sidebar);
  const onMint = bestInk(b.secondary);
  const f = FONTS[b.font];
  const c = CORNERS[b.corners];
  const base = mix(ink, '#11131b', 0.38);
  const surfaceDark = mix(base, '#000000', 0.08);
  const journeyDark = mix(base, b.primary, 0.32);
  const accentDark = readable(mix(b.primary, '#ffffff', 0.49), surfaceDark, 5);
  const stage = readable(mix(ink, b.primary, 0.12), '#ffffff', 9);
  const stagePanel = readable(mix(ink, b.primary, 0.29), '#ffffff', 7);
  const stageDial = readable(mix(ink, b.primary, 0.59), '#ffffff', 5);
  const stageHi = readable(mood.highlight, stageDial, 4.5);
  const welcomeStart = look === 'querocura' ? '#081b43' : stage;
  const welcomeMid = look === 'querocura' ? '#143d82' : readable(mix(ink, b.primary, 0.66), '#ffffff', 6.5);
  const welcomeEnd = look === 'querocura' ? '#3b2d82' : readable(mix(ink, mood.accent, 0.60), '#ffffff', 6.5);
  // Keep the greeting accent readable even where the gradient is brightest.
  const welcomeHi = [welcomeStart, welcomeMid, welcomeEnd].reduce((c, bg) => readable(c, bg, 5), mix(mood.highlight, '#ffffff', 0.26));
  return `
:root {
  --welcome-start: ${welcomeStart}; --welcome-mid: ${welcomeMid}; --welcome-end: ${welcomeEnd};
  --welcome-hi: ${welcomeHi}; --welcome-hi-ink: ${bestInk(welcomeHi)};
  --sidebar-gradient: ${lightSidebar ? 'none' : `linear-gradient(165deg, var(--sidebar-bg), ${look === 'querocura' ? '#102954' : mix(ink, stagePanel, 0.7)} 56%, ${look === 'querocura' ? '#191d48' : mix(ink, '#000000', 0.32)})`};
  --workspace-glow: ${mix(b.secondary, canvas, 0.86)}; --workspace-horizon: ${mix(mood.accent, canvas, 0.93)};
  --stage-bg: ${stage}; --stage-panel: ${stagePanel}; --stage-dial: ${stageDial};
  --stage-hi: ${stageHi}; --stage-on-hi: ${bestInk(stageHi)}; --stage-muted: ${readable(mix(b.secondary, '#ffffff', 0.55), stageDial)};
  --stage-line: ${mix(stagePanel, '#ffffff', 0.36)};
  --studio-ink: ${mix(b.primary, '#0a121a', 0.72)}; --studio-teal: ${b.primary}; --studio-teal-deep: ${readable(b.primary, '#ffffff', 5)};
  --studio-coral: ${mood.accent}; --studio-alert: ${readable(mood.accent, '#ffffff', 4.5)}; --studio-sun: ${mood.highlight};
  --studio-mist: ${mix(b.primary, paper, 0.95)}; --studio-mint: ${mix(b.primary, paper, 0.84)};
  --studio-peach: ${mix(mood.accent, '#ffffff', 0.87)}; --studio-cream: ${mix(mood.highlight, '#ffffff', 0.78)};
  --studio-rule: ${mix(b.primary, '#ffffff', 0.68)}; --studio-elevation: 0 5px 0 ${mix(b.primary, '#ffffff', 0.7)};
  --studio-on-highlight: ${bestInk(mood.highlight)};
  --hero-bg: ${readable(mix(b.sidebar, b.primary, 0.36), '#ffffff', 6)};
  --hero-copy: ${mix(b.secondary, '#ffffff', 0.8)}; --hero-ring: ${mood.highlight}; --hero-petal: ${mood.accent};
  --focus-bg: ${stage};
  --focus-surface: ${stagePanel}; --focus-outline: ${mix(stagePanel, '#ffffff', 0.4)};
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
:root:not([data-contrast]) {
  --bg: ${canvas}; --surface: ${surface}; --surface-2: ${surfaceLight};
  --sunken: ${mix(b.primary, '#e7e9e8', 0.92)}; --line: ${mix(b.primary, '#e2e4e3', 0.93)}; --line-strong: ${mix(b.primary, '#c9cdcc', 0.88)};
  --text: ${mix(b.primary, '#101620', 0.82)}; --ink: ${mix(b.primary, '#172031', 0.72)}; --muted: ${readable(mix(b.primary, '#384555', 0.75), surfaceLight, 5)};
}
:root[data-theme='dark'] {
  --workspace-glow: ${mix(base, b.primary, 0.16)}; --workspace-horizon: ${mix(base, mood.accent, 0.14)};
  --text: #f2f7f3; --ink: ${mix(b.secondary, '#ffffff', 0.72)}; --muted: ${readable(mix(base, '#c4ccd6', 0.86), surfaceDark, 5)};
  --studio-ink: ${mix(b.secondary, '#ffffff', 0.7)}; --studio-teal: ${mix(b.primary, '#ffffff', 0.35)}; --studio-teal-deep: ${readable(mix(b.sidebar, b.primary, 0.25), '#ffffff', 6)};
  --studio-coral: ${mix(mood.accent, '#ffffff', 0.34)}; --studio-alert: ${readable(mood.accent, '#ffffff', 4.5)}; --studio-sun: ${mix(mood.highlight, '#ffffff', 0.2)};
  --studio-mist: ${mix(base, '#000000', 0.55)}; --studio-mint: ${journeyDark};
  --studio-peach: ${mix(base, mood.accent, 0.25)}; --studio-cream: ${mix(base, mood.highlight, 0.26)};
  --studio-on-highlight: ${bestInk(mix(mood.highlight, '#ffffff', 0.2))};
  --studio-rule: ${mix(base, '#ffffff', 0.2)}; --studio-elevation: 0 5px 0 ${mix(base, '#000000', 0.45)};
  --bg: ${mix(base, '#000000', 0.55)}; --surface: ${mix(base, '#000000', 0.22)}; --surface-2: ${surfaceDark}; --sunken: ${mix(base, '#000000', 0.42)};
  --line: ${mix(base, '#ffffff', 0.07)}; --line-strong: ${mix(base, '#ffffff', 0.13)};
  --accent: ${accentDark}; --accent-text: ${bestInk(accentDark)};
  --accent-soft: rgba(${rgbList(b.primary)}, 0.16); --focus: rgba(${rgbList(accentDark)}, 0.4);
  --sidebar-bg: ${lightSidebar ? mix(ink, '#000000', 0.3) : mix(b.sidebar, '#000000', 0.35)};
  --sidebar-top-dark: ${mix(lightSidebar ? ink : b.sidebar, b.primary, 0.08)};
  ${lightSidebar ? '--sidebar-text: #cfcde0; --sidebar-muted: #8f8cab; --sidebar-hover: rgba(255, 255, 255, 0.06);' : ''}
}
${lightSidebar ? `:root:not([data-theme='dark']) .sidebar { background: linear-gradient(180deg, ${mix(b.sidebar, paper, 0.64)} 0%, ${mix(b.sidebar, canvas, 0.72)} 55%, ${mix(b.sidebar, canvas, 0.82)} 100%); border-right: 1px solid rgba(0, 0, 0, 0.07); }
:root:not([data-theme='dark']) .sidebar .brand-name, :root:not([data-theme='dark']) .sidebar .nav-item.active, :root:not([data-theme='dark']) .sidebar .nav-item:hover,
:root:not([data-theme='dark']) .sidebar-foot .who b, :root:not([data-theme='dark']) .nav-section button:hover { color: #16181d; }
:root:not([data-theme='dark']) .sidebar .nav-item .count { background: rgba(0, 0, 0, 0.07); }
:root[data-theme='dark'] .sidebar { background: var(--sidebar-bg); }` : ''}
`;
}

// The window's title starts with the screen that is open, so tabs and the browser's history say which is which
let titleBase = PRODUCT, titlePage = '';
const showTitle = () => { document.title = titlePage ? `${titlePage} · ${titleBase}` : titleBase; };
export function usePageTitle(page) {
  useEffect(() => { titlePage = page || ''; showTitle(); return () => { titlePage = ''; showTitle(); }; }, [page]);
}

/** Apply the open team's look (and its name and icon in the window title) while it is shown. */
export function useTeamBrand(team) {
  const key = JSON.stringify(team?.brand || null);
  useLayoutEffect(() => {
    const brand = team?.brand || {};
    let el = document.getElementById('team-brand');
    if (!el) { el = document.createElement('style'); el.id = 'team-brand'; document.head.appendChild(el); }
    el.textContent = brandCss(brand);
    document.documentElement.toggleAttribute('data-agram-look', isAgramLook(brand));
    document.documentElement.toggleAttribute('data-branded', hasTeamPalette(brand));
    document.documentElement.toggleAttribute('data-custom-brand', !!brand.primary); // their own colours: no Agram gradient
    titleBase = team ? `${appName(brand)} · ${team.name}` : PRODUCT;
    showTitle();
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
