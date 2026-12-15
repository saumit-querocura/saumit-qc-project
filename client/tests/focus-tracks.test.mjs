import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FOCUS_TRACKS, FOCUS_MOODS, FOCUS_LICENSE, trackUrl } from '../src/focus-tracks.js';
import extra from '../src/locales/focus-music.js';

const root = new URL('..', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

test('Focus radio has many tracks, each with a licence, a source and a mood', () => {
  assert.ok(FOCUS_TRACKS.length >= 30, `only ${FOCUS_TRACKS.length} tracks`);
  assert.equal(new Set(FOCUS_TRACKS.map((t) => t.id)).size, FOCUS_TRACKS.length);
  assert.deepEqual(FOCUS_TRACKS.slice(0, 3).map((t) => t.title), ['Cloud Watching', 'Hot Chocolate', 'Comfy']);
  for (const t of FOCUS_TRACKS) {
    assert.equal(t.license, 'CC BY 4.0', t.title);
    assert.ok(FOCUS_MOODS.includes(t.mood), `${t.title} mood`);
    assert.ok(t.title && t.album, t.id);
    assert.match(t.zone, /^https:\/\/(freegamemusic\.com\/zones\/|commons\.wikimedia\.org\/wiki\/File:Purrple_Cat)/, t.title);
    if (!t.bundled) assert.match(t.original, /^https:\/\/purrplecat-audio\.pages\.dev\/audio\/[a-z0-9-]+\/\d\d-[a-z0-9-]+\.mp3$/, t.title);
    if (t.local) assert.ok(fs.existsSync(new URL(`public/audio/${t.file}`, root)), `${t.file} is missing`);
  }
  for (const mood of FOCUS_MOODS) assert.ok(FOCUS_TRACKS.filter((t) => t.mood === mood).length >= 4, mood);
});

test('the credits list every track with its source and licence', () => {
  const credits = read('public/audio/ATTRIBUTION.md');
  assert.ok(credits.includes(FOCUS_LICENSE.url));
  assert.ok(credits.includes('https://freegamemusic.com/use/'));
  for (const t of FOCUS_TRACKS) {
    const row = credits.split('\n').find((line) => line.startsWith(`| ${t.title} |`));
    assert.ok(row, `${t.title} is not credited`);
    assert.ok(row.includes(t.original) && row.includes('CC BY 4.0'), t.title);
  }
});

test('tracks play from the app, the Agram server or the artist’s host', () => {
  const env = { baseURI: 'https://agram.example/app', serverUrl: 'https://cloud.agram.example', fromFile: false };
  const [bundled] = FOCUS_TRACKS;
  assert.equal(trackUrl(bundled, env), 'https://agram.example/audio/cloud-watching.mp3');
  assert.equal(trackUrl(bundled, { ...env, baseURI: 'file:///C:/Agram/renderer/index.html', fromFile: true }), 'file:///C:/Agram/renderer/audio/cloud-watching.mp3');
  const extraTrack = { ...FOCUS_TRACKS[5], local: true, src: `audio/${FOCUS_TRACKS[5].file}` };
  assert.equal(trackUrl(extraTrack, { ...env, fromFile: true }), `https://cloud.agram.example/audio/${extraTrack.file}`);
  const streamed = { ...FOCUS_TRACKS[5], local: false, src: FOCUS_TRACKS[5].original };
  assert.equal(trackUrl(streamed, env), streamed.original);
  // The web app's content policy has to let the browser play the streamed tracks
  if (FOCUS_TRACKS.some((t) => !t.local)) assert.match(read('../server/src/index.js'), /media-src 'self' blob: data: https:\/\/purrplecat-audio\.pages\.dev/);
});

test('the track list is translated in every language with machine dictionaries, except Manipuri and Sikkimese', () => {
  const ui = read('src/components/FocusMusic.jsx');
  const keys = ['All tracks', 'Choose a track', 'Close track list', 'Mood', 'All moods', 'That track couldn’t load, so another one is playing.', ...FOCUS_MOODS];
  for (const key of keys.slice(0, 6)) assert.ok(ui.includes(key), `${key} is not in the player`);
  const codes = ['hi', 'pt', 'as', 'bn', 'gu', 'kn', 'mr', 'ml', 'or', 'ta', 'te', 'es', 'fr', 'de', 'el', 'it', 'id', 'fil', 'vi'];
  assert.deepEqual(Object.keys(extra).sort(), [...codes].sort());
  for (const code of codes) {
    // Filipino uses the English word for “mood”
    for (const key of keys) assert.ok(extra[code].d[key]?.trim() && (extra[code].d[key] !== key || (code === 'fil' && key === 'Mood')), `${code}: ${key}`);
    assert.deepEqual(extra[code].t.map(([en]) => en), ['{0} tracks']);
    assert.ok(extra[code].t[0][1].includes('{0}'), code);
  }
});
