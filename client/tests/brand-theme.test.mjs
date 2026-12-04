import test from 'node:test';
import assert from 'node:assert/strict';
import { brandCss, PRESETS } from '../src/brand.js';

test('named team looks color the whole workspace, including focus mode', () => {
  const palettes = ['querocura', 'forest', 'sunset', 'royal'].map((key) => {
    const css = brandCss({ preset: key });
    for (const token of ['--bg', '--surface-2', '--line', '--sidebar-bg', '--studio-teal', '--studio-coral', '--studio-sun', '--studio-mint', '--hero-bg', '--focus-bg', '--focus-surface']) {
      assert.match(css, new RegExp(`${token}:\\s*[^;]+;`), `${key} is missing ${token}`);
    }
    return [css.match(/--hero-bg:\s*([^;]+)/)?.[1], css.match(/--bg:\s*([^;]+)/)?.[1]].join('/');
  });
  assert.equal(new Set(palettes).size, palettes.length);
  assert.equal(PRESETS.find((preset) => preset.key === 'royal')?.name, 'Royal');
});

const ratio = (a, b) => {
  const tone = (hex) => hex.slice(1).match(/../g).map((x, i) => {
    const c = parseInt(x, 16) / 255;
    return (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
  }).reduce((x, y) => x + y);
  const [dark, light] = [tone(a), tone(b)].sort((x, y) => x - y);
  return (light + .05) / (dark + .05);
};

test('text pairs stay legible on normal workspace, call and alarm surfaces', () => {
  const palettes = [...PRESETS.map(({ key: preset }) => ({ preset })), { primary: '#fffae0', secondary: '#222222', sidebar: '#ffcecf' }, { primary: '#161616', secondary: '#bbbb00', sidebar: '#020407' }];
  const tokens = css => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[\da-f]{6})\s*;/gi)].map(([, key, hex]) => [key, hex]));
  for (const input of palettes) {
    const [light, dark] = brandCss(input).split(":root[data-theme='dark']");
    const day = tokens(light);
    for (const look of [day, {...day, ...tokens(dark.split('}')[0])}]) {
      for (const [a,b] of [
        ['--welcome-hi','--welcome-hi-ink'], ['--welcome-hi','--welcome-start'],
        ['--welcome-hi','--welcome-mid'], ['--welcome-hi','--welcome-end'],
        ['--accent', '--accent-text'], ['--accent','--surface-2'], ['--muted','--surface-2'],
        ['--studio-on-highlight','--studio-sun'], ['--stage-hi','--stage-on-hi'],
        ['--stage-muted','--stage-dial'], ['--stage-hi','--stage-dial'],
      ]) {
        assert.ok(ratio(look[a],look[b]) >= 4.5, `${input.preset || input.primary}: ${a} on ${b}`);
      }
    }
  }
});
