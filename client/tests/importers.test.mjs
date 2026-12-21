import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, detectSource, parseDate, mapStatus, mapPriority, rowsFromCsv, rowsFromTrelloJson } from '../src/importers.mjs';


const csv = (text) => { const [head, ...body] = parseCsv(text); return { head, body }; };

test('dates in every shape these tools write', () => {
  assert.equal(parseDate('2025-03-15'), '2025-03-15');
  assert.equal(parseDate('2025-03-15T06:30:00.000Z'), '2025-03-15');
  assert.equal(parseDate('15/03/2025'), '2025-03-15');
  assert.equal(parseDate('03/15/2025'), '2025-03-15', 'a number over 12 settles the order');
  assert.equal(parseDate('03/04/2025'), '2025-04-03', 'day first by default');
  assert.equal(parseDate('03/04/2025', { monthFirst: true }), '2025-03-04');
  assert.equal(parseDate('15/Mar/25 10:00 AM'), '2025-03-15');
  assert.equal(parseDate('March 15, 2025'), '2025-03-15');
  assert.equal(parseDate('Friday, March 15th 2025'), '2025-03-15');
  assert.equal(parseDate('1741996800000'), '2025-03-15');
  assert.equal(parseDate('31/02/2025'), null);
  assert.equal(parseDate('every monday'), null);
  assert.equal(parseDate(''), null);
});

test('status and priority words map to Agram’s', () => {
  for (const [w, s] of [['Done', 'done'], ['Closed', 'done'], ['complete', 'done'], ['In Progress', 'in_progress'], ['Working on it', 'in_progress'], ['Stuck', 'in_progress'],
    ['In Review', 'review'], ['QA', 'review'], ['To Do', 'todo'], ['Not Started', 'todo'], ['Backlog', 'backlog'], ['Doing', 'in_progress'], ['Random list', null]]) assert.equal(mapStatus(w), s, w);
  assert.equal(mapPriority('Highest'), 'urgent');
  assert.equal(mapPriority('High'), 'high');
  assert.equal(mapPriority('normal'), 'medium');
  assert.equal(mapPriority('Lowest'), 'low');
  assert.equal(mapPriority('1', 'todoist'), 'urgent');
  assert.equal(mapPriority('4', 'todoist'), 'low');
  assert.equal(mapPriority('0', 'linear'), null);
  assert.equal(mapPriority('2', 'linear'), 'high');
});

test('Asana: completed tasks are done, sections give the status, emails find people', () => {
  const { head, body } = csv('Task ID,Created At,Completed At,Last Modified,Name,Section/Column,Assignee,Assignee Email,Start Date,Due Date,Tags,Notes,Projects,Parent task\n'
    + '1,2025-01-02,,2025-01-03,Write launch post,In Progress,Asha Rao,asha@x.in,2025-03-01,2025-03-15,"marketing,blog",Draft first,Launch,\n'
    + '2,2025-01-02,2025-01-09,2025-01-09,Pick a date,Done,,,,2025-02-01,,,Launch,\n'
    + '3,2025-01-02,,,Check images,To do,,,,,,,Launch,Write launch post\n');
  assert.equal(detectSource(head), 'asana');
  const { rows, skipped } = rowsFromCsv('asana', head, body);
  assert.equal(skipped, 0);
  assert.deepEqual(rows[0], { title: 'Write launch post', description: 'Draft first', assignee: 'asha@x.in', due: '2025-03-15', start: '2025-03-01', status: 'in_progress', project: 'Launch', labels: 'marketing,blog' });
  assert.equal(rows[1].status, 'done');
  assert.match(rows[2].description, /Part of “Write launch post”/);
});

test('Jira: repeated Labels columns, priorities, key kept, estimate in hours', () => {
  const { head, body } = csv('Summary,Issue key,Issue id,Issue Type,Status,Priority,Assignee,Reporter,Created,Due date,Labels,Labels,Description,Original Estimate,Project name\n'
    + 'Login fails on Safari,WEB-12,10012,Bug,In Review,Highest,Ravi Kumar,Asha,01/Mar/25 9:00 AM,15/Mar/25 12:00 AM,frontend,safari,Steps: open the page,7200,Website\n');
  assert.equal(detectSource(head), 'jira');
  const [r] = rowsFromCsv('jira', head, body).rows;
  assert.deepEqual(r, { title: 'Login fails on Safari', description: 'Steps: open the page\n\nJira: WEB-12', assignee: 'Ravi Kumar', due: '2025-03-15', status: 'review', priority: 'urgent', project: 'Website', labels: 'frontend, safari', estimate: '2' });
});

test('Trello CSV and JSON: lists give status, archived cards stay behind, checklists come along', () => {
  const { head, body } = csv('Card ID,Card Name,Card URL,Card Description,Labels,Members,Due Date,Due Complete,Attachment Count,List ID,List Name,Board ID,Board Name,Archived\n'
    + 'a,Book venue,u,Call two places,"Events (green), Urgent (red)",Asha Rao,2025-03-10T06:30:00.000Z,false,0,l1,Doing,b,Offsite,false\n'
    + 'b,Old idea,u,,,,,false,0,l2,Ideas,b,Offsite,true\n');
  assert.equal(detectSource(head), 'trello');
  const { rows, skipped } = rowsFromCsv('trello', head, body);
  assert.equal(skipped, 1);
  assert.deepEqual(rows[0], { title: 'Book venue', description: 'Call two places', assignee: 'Asha Rao', due: '2025-03-10', status: 'in_progress', project: 'Offsite', labels: 'Events, Urgent' });
  const board = {
    name: 'Offsite', lists: [{ id: 'l1', name: 'Done' }, { id: 'l2', name: 'Old', closed: true }], labels: [{ id: 'x', name: 'Events' }], members: [{ id: 'm', fullName: 'Asha Rao' }],
    checklists: [{ id: 'c', name: 'Bring', checkItems: [{ name: 'Badges', state: 'complete', pos: 1 }, { name: 'Snacks', state: 'incomplete', pos: 2 }] }],
    cards: [{ name: 'Print badges', desc: 'For 40 people', idList: 'l1', idLabels: ['x'], idMembers: ['m'], idChecklists: ['c'], due: '2025-03-12T00:00:00.000Z' }, { name: 'In old list', idList: 'l2' }, { name: 'Archived', idList: 'l1', closed: true }],
  };
  const j = rowsFromTrelloJson(board);
  assert.equal(j.skipped, 2);
  assert.deepEqual(j.rows[0], { title: 'Print badges', description: 'For 40 people\n\nBring:\n- [x] Badges\n- [ ] Snacks', assignee: 'Asha Rao', due: '2025-03-12', status: 'done', project: 'Offsite', labels: 'Events' });
  assert.equal(rowsFromTrelloJson({ hello: 1 }), null);
});

test('ClickUp, Todoist, Linear and monday.com exports', () => {
  let { head, body } = csv('Task ID,Task Name,Task Content,Status,Date Created,Due Date,Due Date Text,Start Date,Start Date Text,Assignees,Priority,Tags,List Name,Time Estimated\n'
    + 'x1,Plan sprint,Agenda,in progress,1741000000000,1741996800000,"Saturday, March 15th 2025",,,"[Asha Rao, Ravi]",urgent,"[ops]",Sprint 4,5400000\n');
  assert.equal(detectSource(head), 'clickup');
  assert.deepEqual(rowsFromCsv('clickup', head, body).rows[0], { title: 'Plan sprint', description: 'Agenda', assignee: 'Asha Rao, Ravi', due: '2025-03-15', status: 'in_progress', priority: 'urgent', project: 'Sprint 4', labels: 'ops', estimate: '1.5' });

  ({ head, body } = csv('TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE\n'
    + 'section,Errands,,,,,,,,\ntask,Buy stamps @home,,1,1,Asha,,2025-03-15,en,\nnote,Post office closes at 5,,,,,,,,\ntask,Call bank,,4,1,Asha,,every monday,en,\n'));
  assert.equal(detectSource(head), 'todoist');
  const t = rowsFromCsv('todoist', head, body).rows;
  assert.deepEqual(t[0], { title: 'Buy stamps', description: 'Post office closes at 5', due: '2025-03-15', priority: 'urgent', labels: 'home, Errands' });
  assert.deepEqual(t[1], { title: 'Call bank', priority: 'low', labels: 'Errands' }, 'a repeating date is left out rather than guessed');

  ({ head, body } = csv('ID,Team,Title,Description,Status,Estimate,Priority,Project,Assignee,Labels,Cycle,Due Date\nENG-7,Eng,Fix sync,,Todo,3,2,App,Ravi,bug,,2025-03-20\n'));
  assert.equal(detectSource(head), 'linear');
  assert.deepEqual(rowsFromCsv('linear', head, body).rows[0], { title: 'Fix sync', description: 'Linear: ENG-7', assignee: 'Ravi', due: '2025-03-20', status: 'todo', priority: 'high', project: 'App', labels: 'bug', estimate: '3' });

  ({ head, body } = csv('Name,Person,Status,Date,Timeline,Priority\nThis week,,,,,\nShoot video,Asha Rao,Working on it,2025-03-18,2025-03-10 - 2025-03-18,High\n'));
  assert.equal(detectSource(head), 'monday');
  const m = rowsFromCsv('monday', head, body);
  assert.equal(m.skipped, 0, 'a group heading row is not a task and not an error');
  assert.deepEqual(m.rows, [{ title: 'Shoot video', assignee: 'Asha Rao', due: '2025-03-18', start: '2025-03-10', status: 'in_progress', priority: 'high' }]);
});

test('an ordinary spreadsheet is not mistaken for a tool export', () => {
  assert.equal(detectSource(['Title', 'Assignee', 'Due date', 'Status']), null);
  assert.equal(detectSource(['Name', 'Status', 'Due']), null);
});
