// The Follings' tickles, cheers and day-aware greetings, and the motion behind them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cheerFolling, momentGreeting, talkToFolling, tickleAside, tickleFolling } from '../src/components/follings-conversation.js';
import { greetingTargets } from '../src/components/folling-physics.js';

const CAST = ['orbit', 'sprig', 'pip', 'stack', 'comet'];

test('greetings notice festivals, holidays, days off and the hour, in that order', () => {
  assert.match(momentGreeting('pip', { hour: 11, off: 'Diwali' }), /Diwali/);
  assert.match(momentGreeting('comet', { hour: 11, off: 'Holi' }), /Holi/);
  assert.match(momentGreeting('orbit', { hour: 11, off: 'Eid al-Fitr' }), /Eid Mubarak/);
  assert.equal(momentGreeting('stack', { hour: 11, off: 'Republic Day' }), 'Happy Republic Day. I’ve bookmarked today as a good one.');
  assert.match(momentGreeting('sprig', { hour: 23, off: 'Sunday' }), /Sunday off/, 'a day off beats the hour');
  assert.match(momentGreeting('stack', { hour: 23, off: null }), /closed my book/);
  assert.match(momentGreeting('sprig', { hour: 7, off: null }), /Good morning/);
  assert.match(momentGreeting('pip', { hour: 14, off: null }), /glass of water/);
  assert.equal(momentGreeting('orbit', { hour: 11, off: null }), null, 'an ordinary late morning keeps the usual hello');
  assert.equal(momentGreeting('orbit', null), null);
  for (const c of CAST) for (const off of ['Diwali', 'Holi', 'Eid ul-Adha', 'Pongal', 'Saturday', null]) for (const hour of [3, 8, 14, 18]) {
    const words = momentGreeting(c, { hour, off });
    assert.ok(words === null || (words.length > 10 && !words.includes('{')), `${c} ${off} ${hour}: ${words}`);
  }
});

test('the first hello of a visit uses the moment; later hellos and topics do not', () => {
  assert.match(talkToFolling('comet', null, 0, { hour: 11, off: 'Diwali' }).words, /Diwali/);
  assert.doesNotMatch(talkToFolling('comet', null, 1, { hour: 11, off: 'Diwali' }).words, /Diwali/);
  assert.doesNotMatch(talkToFolling('comet', 'laugh', 0, { hour: 11, off: 'Diwali' }).words, /Diwali/);
  assert.ok(talkToFolling('comet').words.length > 10, 'still works without a moment');
});

test('tickles escalate, then stay on the last giggle; a friend always reacts', () => {
  for (const c of CAST) {
    const lines = [0, 1, 2, 3].map((round) => tickleFolling(c, round).words);
    assert.equal(new Set(lines.slice(0, 3)).size, 3, c);
    assert.equal(lines[3], lines[2]);
    const reply = tickleFolling(c, 0);
    assert.notEqual(reply.peer, c);
    const aside = tickleAside(reply);
    assert.equal(aside.character, reply.peer);
    assert.ok(aside.words.length > 10);
  }
});

test('every Folling has cheers that take turns', () => {
  for (const c of CAST) {
    assert.notEqual(cheerFolling(c, 0).words, cheerFolling(c, 1).words, c);
    assert.equal(cheerFolling(c, 6).words, cheerFolling(c, 0).words, `${c} cycles back`);
  }
});

test('tickle and cheer motion stay small, settle, and end', () => {
  for (const c of CAST) {
    for (const kind of ['tickle', 'cheer']) {
      const samples = Array.from({ length: 200 }, (_, i) => greetingTargets(c, i / 120, kind));
      const live = samples.filter(Boolean);
      assert.ok(live.length > 20, `${c} ${kind} moves`);
      for (const t of live) {
        assert.ok(t.height <= 0 && t.height > -14, `${c} ${kind} height ${t.height}`);
        assert.ok(Math.abs(t.lean) < 12, `${c} ${kind} lean ${t.lean}`);
        assert.ok(Math.abs(t.squash) <= .15, `${c} ${kind} squash ${t.squash}`); // the same range as their hello landing
      }
      assert.equal(greetingTargets(c, 1.2, kind), null, `${c} ${kind} ends`);
    }
  }
  assert.ok(Array.from({ length: 80 }, (_, i) => greetingTargets('stack', i / 120, 'cheer')).filter(Boolean).every((t) => t.height === 0), 'Brackit nods, he does not jump');
  assert.equal(greetingTargets('orbit', .14, true).height, 0, 'the old boolean aside still works');
});
