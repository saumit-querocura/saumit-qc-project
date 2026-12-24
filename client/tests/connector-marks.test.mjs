import test from 'node:test';
import assert from 'node:assert/strict';
import { BRANDS } from '../src/components/brandIcons.js';
import { brandMark, connectorIdFor, GLYPHS, isLight, isVeryDark, LOOKS, lookFor, tileColor, verifiedConnectorId } from '../src/components/connector-marks.js';
import { directionOf, sectionKey } from '../src/section-transition.js';

test('every connector look has a brand mark or an Agram glyph', () => {
  for (const [id, look] of Object.entries(LOOKS)) {
    if (look.brand) assert.ok(brandMark(look.brand)?.path, `${id} has its brand mark`);
    else assert.ok(GLYPHS[look.glyph] && /^#[0-9a-f]{6}$/i.test(look.color), `${id} has a glyph and a colour`);
  }
});

test('brands that withdrew their marks from Simple Icons get a glyph, not a logo', () => {
  for (const id of ['chatgpt', 'vscode', 'outlook', 'slack-hooks', 'slack', 'teams']) assert.equal(LOOKS[id].brand, undefined, id);
  for (const key of ['openai', 'visualstudiocode', 'microsoftoutlook', 'slack']) assert.equal(BRANDS[key], undefined, key);
});

test('names and addresses apps use are recognised', () => {
  assert.equal(connectorIdFor('Claude'), 'claude');
  assert.equal(connectorIdFor('claude-code (agram)'), 'claude-code');
  assert.equal(connectorIdFor('Visual Studio Code'), 'vscode');
  assert.equal(connectorIdFor('GitHub Copilot'), 'copilot');
  assert.equal(connectorIdFor('Sentry alerts'), 'sentry');
  assert.equal(connectorIdFor('Workflow · Weekly report'), 'workflow');
  assert.equal(connectorIdFor('Build hook', 'https://hooks.zapier.com/hooks/catch/1/abc'), 'zapier');
  assert.equal(connectorIdFor('', 'https://hook.eu1.make.com/xyz'), 'make');
  assert.equal(connectorIdFor('Something else'), null);
  assert.equal(lookFor({ name: 'Something else', fallback: 'webhooks' }), LOOKS.webhooks);
});

test('the approval screen shows a brand only when the app returns to that brand', () => {
  assert.equal(verifiedConnectorId('Claude', 'claude.ai'), 'claude');
  assert.equal(verifiedConnectorId('Claude', 'evil.example'), 'mcp');
  assert.equal(verifiedConnectorId('ChatGPT', 'chatgpt.com'), 'chatgpt');
  assert.equal(verifiedConnectorId('ChatGPT', 'localhost:3000'), 'mcp');
  assert.equal(verifiedConnectorId('Unknown app', 'claude.ai'), 'mcp');
});

test('tile colours pick a readable mark', () => {
  assert.equal(tileColor(LOOKS.github), '#181717');
  assert.ok(isVeryDark('#181717'));
  assert.ok(isLight('#85EA2D'));
  assert.ok(!isLight('#5865F2'));
});

test('section transitions only run between pages, in the direction of the menu', () => {
  assert.equal(sectionKey({ view: 'messages', id: 4 }), sectionKey({ view: 'messages', id: 9 }));
  assert.notEqual(sectionKey({ view: 'project', id: 1 }), sectionKey({ view: 'project', id: 2 }));
  assert.equal(directionOf({ view: 'home' }, { view: 'messages' }), 'forward');
  assert.equal(directionOf({ view: 'integrations' }, { view: 'inbox' }), 'back');
  assert.equal(directionOf({ view: 'home' }, { view: 'nowhere' }), 'fade');
});
