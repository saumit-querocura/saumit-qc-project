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
