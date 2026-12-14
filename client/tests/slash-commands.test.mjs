import test from 'node:test';
import assert from 'node:assert/strict';
import { splitCommand, escapedText, slashQuery, commandFor, rankCommands, groupCommands, argHint, pollView, cardLink, safeUrl } from '../src/slash-commands.js';

const COMMANDS = [
  { name: 'task', aliases: ['t', 'todo'], summary: 'Create a task', usage: '/task title [@person] [when] [!priority] [#project]', group: 'Tasks' },
  { name: 'remind', aliases: ['reminder', 'r'], summary: 'Remind yourself or someone', usage: '/remind [me|@person] what when', group: 'Tasks' },
  { name: 'mytasks', aliases: ['tasks', 'today', 'agenda'], summary: 'See your open tasks', usage: '/mytasks', group: 'Tasks' },
  { name: 'poll', aliases: ['vote', 'survey'], summary: 'Ask the chat a quick question', usage: '/poll "Question?" option, option', group: 'Chat' },
  { name: 'deploy', aliases: [], summary: 'Ship a service', usage: '/deploy [service]', group: 'Apps', source: { type: 'app', name: 'Deploy Bot' } },
];

test('commands and messages that start with a slash are told apart', () => {
  assert.deepEqual(splitCommand('/task Fix login'), { name: 'task', rest: 'Fix login' });
  assert.equal(splitCommand('/usr/bin is a folder'), null);
  assert.equal(splitCommand('//task'), null);
  assert.equal(escapedText('//shrug is a command'), '/shrug is a command');
  assert.equal(escapedText('/shrug'), null);
});

test('the menu opens only while the command name is being typed', () => {
  assert.equal(slashQuery('/'), '');
  assert.equal(slashQuery('/rem'), 'rem');
  assert.equal(slashQuery('/remind me'), null);
  assert.equal(slashQuery('hello /x'), null);
  assert.equal(slashQuery('/remind me', 4), 'rem', 'the caret decides');
});

test('a typed command is found by its name or an alias', () => {
  assert.equal(commandFor('/todo Buy milk', COMMANDS).name, 'task');
  assert.equal(commandFor('/vote Tea? yes, no', COMMANDS).name, 'poll');
  assert.equal(commandFor('/nothing', COMMANDS), null);
});

test('ranking: exact and prefix first, aliases, letters in order, words in the summary, and habits', () => {
  assert.equal(rankCommands(COMMANDS, 'rem')[0].name, 'remind');
  assert.equal(rankCommands(COMMANDS, 'vote')[0].name, 'poll');
  assert.equal(rankCommands(COMMANDS, 'mtk')[0].name, 'mytasks');
  assert.equal(rankCommands(COMMANDS, 'ship')[0].name, 'deploy', 'summary words match too');
  assert.equal(rankCommands(COMMANDS, 'zzz').length, 0);
  assert.equal(rankCommands(COMMANDS, 't')[0].name, 'task');
  assert.deepEqual(rankCommands(COMMANDS, '', ['poll', 'remind']).slice(0, 2).map((c) => c.name), ['poll', 'remind']);
  const groups = groupCommands(rankCommands(COMMANDS, '', ['poll']), ['poll']);
  assert.equal(groups[0].group, 'Recent');
  assert.deepEqual(groups.map((g) => g.group), ['Recent', 'Tasks', 'Apps']);
});

test('the hint shows what is left to type', () => {
  assert.equal(argHint(COMMANDS[0], ''), 'title [@person] [when] [!priority] [#project]');
  assert.equal(argHint(COMMANDS[0], 'Fix login'), '[when] [!priority] [#project]');
  assert.equal(argHint(COMMANDS[2], ''), '');
});

test('poll totals, shares, the leader and my vote', () => {
  const v = pollView({ options: [{ label: 'Pizza', votes: [1, 2] }, { label: 'Thai', votes: [3] }, { label: 'Dosa', votes: [] }], multi: false }, 3);
  assert.equal(v.total, 3);
  assert.equal(v.voters, 3);
  assert.deepEqual(v.options.map((o) => o.share), [67, 33, 0]);
  assert.equal(v.options[0].leading, true);
  assert.equal(v.options[1].mine, true);
});

test('card links and addresses are checked before use', () => {
  assert.deepEqual(cardLink('task:12'), { kind: 'task', id: 12 });
  assert.equal(cardLink('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://example.com/x'), 'https://example.com/x');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('http://example.com'), null);
});
