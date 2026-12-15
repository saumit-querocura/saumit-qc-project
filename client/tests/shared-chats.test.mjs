import test from 'node:test';
import assert from 'node:assert/strict';
import { dayLabel, defaultOption, eventText, filterChats, linkParts, groupMembers, inviteUrl, optionLabel, optionUsable, parseEmails, retentionLabel, sharedTokenFrom, sidesOf, withWhom } from '../src/shared-chat-lib.js';

test('history lengths read naturally', () => {
  assert.equal(retentionLabel(null), 'Always');
  assert.equal(retentionLabel(1), '1 day');
  assert.equal(retentionLabel(7), '7 days');
  assert.equal(retentionLabel(30), '30 days');
  assert.equal(retentionLabel(90), '3 months');
  assert.equal(retentionLabel(365), '1 year');
  assert.equal(retentionLabel(1825), '5 years');
  assert.equal(retentionLabel(400), '400 days');
});

test('who a chat is with leaves out your own side and pending requests', () => {
  const orgs = [
    { id: 1, name: 'Acme', kind: 'team', yours: true },
    { id: 2, name: 'Beta', kind: 'team', yours: false },
    { id: 3, name: 'Gus Hill', kind: 'guest', yours: false },
    { id: 4, name: 'Pending Co', kind: 'team', yours: false, status: 'pending' },
  ];
  assert.equal(withWhom(orgs), 'Beta and 1 guest');
  assert.equal(withWhom([orgs[0], orgs[2]]), 'Gus Hill');
  assert.equal(withWhom([orgs[0]]), 'Only your organisation so far');
  assert.equal(withWhom([...orgs, { id: 5, name: 'Zed', kind: 'guest' }]), 'Beta and 2 guests');
  assert.equal(withWhom(orgs, { includeYours: true }), 'Acme, Beta and 1 guest');
});

test('people are grouped by organisation, yours first then the host', () => {
  const orgs = [
    { id: 2, name: 'Beta', kind: 'team', host: false, yours: false },
    { id: 1, name: 'Acme', kind: 'team', host: true, yours: false },
    { id: 3, name: 'Gus', kind: 'guest', host: false, yours: true },
  ];
  const members = [{ account_id: 10, party_id: 1 }, { account_id: 11, party_id: 2 }, { account_id: 12, party_id: 2 }, { account_id: 13, party_id: 3 }];
  const g = groupMembers(members, orgs);
  assert.deepEqual(g.map((x) => x.name), ['Gus', 'Acme', 'Beta']);
  assert.deepEqual(g[2].people.map((p) => p.account_id), [11, 12]);
});

test('emails are picked out of pasted text', () => {
  const r = parseEmails('Priya <PRIYA@client.com>, sam@agency.io; sam@agency.io\nbroken@ mailto:ok@x.dev');
  assert.deepEqual(r.valid, ['priya@client.com', 'sam@agency.io', 'ok@x.dev']);
  assert.deepEqual(r.invalid, ['broken@']);
  assert.deepEqual(parseEmails('').valid, []);
});

test('joining an invite prefers a team that is already there, then one you can connect', () => {
  const options = [
    { as: 'team', team_id: 1, team_name: 'Side project', outcome: 'request' },
    { as: 'team', team_id: 2, team_name: 'Beta', outcome: 'connect' },
    { as: 'guest', outcome: 'join' },
  ];
  assert.equal(defaultOption(options).team_id, 2);
  assert.equal(defaultOption([...options, { as: 'team', team_id: 3, team_name: 'Gamma', outcome: 'join' }]).team_id, 3);
  assert.equal(defaultOption([{ as: 'guest', outcome: 'join' }]).as, 'guest');
  assert.equal(defaultOption([{ as: 'guest', outcome: 'off' }, { as: 'team', team_id: 1, team_name: 'X', outcome: 'off' }]), null);
  assert.equal(optionUsable({ outcome: 'waiting' }), false);
  assert.match(optionLabel(options[0]).note, /admin of Side project approves/);
  assert.match(optionLabel({ as: 'guest', outcome: 'off' }).note, /doesn’t allow guests/);
});

test('chat history lines say what happened', () => {
  assert.equal(eventText({ action: 'org.joined', org: 'Beta' }), 'Beta joined');
  assert.equal(eventText({ action: 'invite.sent', actor: 'Ada', detail: { to: 'beta.io' } }), 'Ada invited someone at beta.io');
  assert.equal(eventText({ action: 'org.settings', org: 'Acme', detail: { retention_days: 30, allow_files: 0 } }), 'Acme now keeps its history for 30 days and turned files off');
  assert.equal(eventText({ action: 'members.added', actor: 'Ada', detail: { names: ['Ben', 'Cy'] } }), 'Ada added Ben, Cy');
  assert.equal(eventText({ action: 'something.new', actor: 'Ada' }), 'Ada: something new');
});

test('invite links and tokens', () => {
  assert.equal(inviteUrl({ link: 'https://agram.example.com/?shared=abc', token: 'abc' }, 'http://x'), 'https://agram.example.com/?shared=abc');
  assert.equal(inviteUrl({ link: null, token: 'tok_en-123' }, 'https://app.agram.in/'), 'https://app.agram.in/?shared=tok_en-123');
  const token = 'Ab3_-'.repeat(6) + 'xy';
  assert.equal(sharedTokenFrom(`?shared=${token}&team=2`), token);
  assert.equal(sharedTokenFrom('?shared=short'), null);
  assert.equal(sharedTokenFrom('?shared=<script>alert(1)</script>aaaaaaaaaaaaaaaaaaaa'), null);
  assert.equal(sharedTokenFrom(''), null);
});

test('day headings read Today, Yesterday, a weekday, then a date', () => {
  const now = new Date(2026, 11, 14, 12);
  assert.equal(dayLabel(new Date(2026, 11, 14, 8).toISOString(), now), 'Today');
  assert.equal(dayLabel(new Date(2026, 11, 13, 23).toISOString(), now), 'Yesterday');
  assert.equal(dayLabel(new Date(2026, 11, 10, 9).toISOString(), now), 'Thursday');
  assert.equal(dayLabel(new Date(2026, 10, 2, 9).toISOString(), now), '2 November');
  assert.equal(dayLabel(new Date(2025, 10, 2, 9).toISOString(), now), '2 November 2025');
});

test('links in messages become links, without swallowing punctuation; everything else stays text', () => {
  assert.deepEqual(linkParts('See https://acme.com/plan?x=1. Thanks'), [{ text: 'See ' }, { link: 'https://acme.com/plan?x=1' }, { text: '. Thanks' }]);
  assert.deepEqual(linkParts('(http://a.io/b)'), [{ text: '(' }, { link: 'http://a.io/b' }, { text: ')' }]);
  assert.deepEqual(linkParts('javascript:alert(1) and ftp://x'), [{ text: 'javascript:alert(1) and ftp://x' }]);
  assert.deepEqual(linkParts(''), []);
});

test('people in several teams can filter chats by the side they are on, and search', () => {
  const chats = [
    { id: 1, name: 'Launch', unread: 0, last_message_at: '2026-12-10T10:00:00Z', as: { kind: 'team', team_id: 1, name: 'Acme' }, organisations: [{ name: 'Acme' }, { name: 'Beta' }] },
    { id: 2, name: 'Hiring', unread: 2, last_message_at: '2026-12-01T10:00:00Z', as: { kind: 'team', team_id: 2, name: 'Studio' }, organisations: [{ name: 'Studio' }, { name: 'Gamma' }] },
    { id: 3, name: 'Advice', purpose: 'Tax questions', unread: 0, last_message_at: '2026-12-12T10:00:00Z', as: { kind: 'guest' }, organisations: [{ name: 'Delta' }] },
    { id: 4, name: 'Ops', unread: 0, last_message_at: '2026-12-11T10:00:00Z', as: { kind: 'team', team_id: 1, name: 'Acme' }, organisations: [] },
  ];
  assert.deepEqual(sidesOf(chats), [{ key: 'team:1', label: 'Acme' }, { key: 'team:2', label: 'Studio' }, { key: 'guest', label: 'As a guest' }]);
  assert.deepEqual(filterChats(chats).map((c) => c.id), [2, 3, 4, 1], 'unread first, then newest');
  assert.deepEqual(filterChats(chats, { side: 'team:1' }).map((c) => c.id), [4, 1]);
  assert.deepEqual(filterChats(chats, { query: 'beta' }).map((c) => c.id), [1]);
  assert.deepEqual(filterChats(chats, { query: 'TAX' }).map((c) => c.id), [3]);
});

test('invite choices explain trusted and blocked organisations', () => {
  assert.match(optionLabel({ as: 'team', team_name: 'Beta', outcome: 'blocked' }).note, /Beta/);
  assert.equal(optionUsable({ outcome: 'blocked' }), false);
  assert.match(optionLabel({ as: 'team', team_name: 'Beta', outcome: 'connect', trusted: true }).note, /straight away/);
});

test('a new chat is named from the invited organisations when no name is given', async () => {
  const { nameFromInvites } = await import('../src/shared-chat-lib.js');
  assert.equal(nameFromInvites('Acme', []), '');
  assert.equal(nameFromInvites('Acme', ['priya@client-co.com', 'sam@client-co.com']), 'Acme × Client Co');
  assert.equal(nameFromInvites('Acme', ['priya@client-co.com', 'zed@beta.io']), 'Acme × Client Co & Beta');
  assert.equal(nameFromInvites('Acme', ['a@one.com', 'b@two.com', 'c@three.com', 'd@four.com']), 'Acme × One, Two and 2 more');
});
