import test from 'node:test';
import assert from 'node:assert/strict';
import postcss from 'postcss';
import motionSetting, { scopeSelector } from '../scripts/motion-setting-css.mjs';

// Motion follows Settings → Less motion, not the device: the build turns reduced-motion media blocks into rules
// scoped to data-reduce-motion on <html>, without changing any rule's specificity.
const run = async (css) => (await postcss([motionSetting()]).process(css, { from: undefined })).css.replace(/\s+/g, ' ').trim();

test('a "reduce" block becomes rules for Less motion', async () => {
  const out = await run('@media (prefers-reduced-motion: reduce) { .card:hover, * { transform: none } }');
  assert.equal(out, ':where(:root[data-reduce-motion]) .card:hover, :where(:root[data-reduce-motion]) * { transform: none }');
});

test('a "no-preference" block keeps its other conditions and runs unless Less motion is on', async () => {
  const out = await run('@media (max-width: 820px) and (prefers-reduced-motion:no-preference) and (forced-colors: none) { .b { animation: x 1s } }');
  assert.equal(out, '@media (max-width: 820px) and (forced-colors: none) { :where(:root:not([data-reduce-motion])) .b { animation: x 1s } }');
});

test('selectors on the page itself and view transitions keep pointing at <html>', () => {
  assert.equal(scopeSelector(":root[data-theme='dark'] .x", true), ":root:where([data-reduce-motion])[data-theme='dark'] .x");
  assert.equal(scopeSelector('html body', false), 'html:where(:not([data-reduce-motion])) body');
  assert.equal(scopeSelector('::view-transition-old(*)', true), ':where(:root[data-reduce-motion])::view-transition-old(*)');
});

test('keyframes and other media queries are left alone', async () => {
  assert.equal(await run('@media (prefers-reduced-motion: reduce) { @keyframes k { from { opacity: 0 } } }'), '@keyframes k { from { opacity: 0 } }');
  assert.equal(await run('@media (min-width: 9px) { .d { x: 1 } }'), '@media (min-width: 9px) { .d { x: 1 } }');
});

test('nested rules are scoped once, through the rule around them', async () => {
  const out = await run('@media (prefers-reduced-motion: no-preference) { :root:not([data-simple]) { .x { animation: a 1s } } }');
  assert.equal(out, ':root:where(:not([data-reduce-motion])):not([data-simple]) { .x { animation: a 1s } }');
});
