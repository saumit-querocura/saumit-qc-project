// Fills an EMPTY database with demo data so you can try the app.
//   npm run seed            (uses ./data, or QC_DATA_DIR)
// Demo accounts all use the password: querocura123
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db, accounts, inTeam, teamDb, newInviteCode, serverTimeZone } from './db.js';

if (accounts.prepare('SELECT COUNT(*) c FROM users').get().c > 0) {
  console.log('Database already has accounts; seed skipped.');
  process.exit(0);
}
const teamId = Number(accounts.prepare('INSERT INTO teams (uid, name, invite_code, brand, timezone) VALUES (?, ?, ?, ?, ?)')
  .run(crypto.randomUUID(), 'QueroCura Main Team', newInviteCode(), JSON.stringify({ preset: 'querocura' }), serverTimeZone()).lastInsertRowid);
teamDb(teamId);
inTeam(teamId, () => {

const hash = bcrypt.hashSync('querocura123', 10);
const people = [
  ['Saumit Admin', 'admin@querocura.com', 'admin', 'Operations lead', '#0e8f83'],
  ['Maria Silva', 'maria@querocura.com', 'manager', 'Care coordinator', '#7c6fdb'],
  ['Rahul Mehta', 'rahul@querocura.com', 'member', 'Full-stack developer', '#2f8fd1'],
  ['Ana Costa', 'ana@querocura.com', 'member', 'Patient success', '#f0765a'],
  ['Leo Martins', 'leo@querocura.com', 'member', 'Designer', '#e0a52c'],
];
const uid = people.map(([name, email, role, title, color]) => {
  const id = Number(accounts.prepare('INSERT INTO users (name, email, password_hash, color) VALUES (?, ?, ?, ?)').run(name, email, hash, color).lastInsertRowid);
  accounts.prepare('INSERT INTO memberships (team_id, user_id) VALUES (?, ?)').run(teamId, id);
  db.prepare("INSERT INTO users (id, name, email, password_hash, role, title, color) VALUES (?, ?, ?, '', ?, ?, ?)").run(id, name, email, role, title, color);
  return id;
});

const proj = [
  ['Patient onboarding', 'Smooth first week for every new patient', '#0e8f83'],
  ['Website & app', 'querocura.com and the patient app', '#2f8fd1'],
  ['Clinic partnerships', 'New partner clinics and contracts', '#7c6fdb'],
].map(([n, d, c]) => Number(db.prepare('INSERT INTO projects (name, description, color, owner_id) VALUES (?, ?, ?, ?)').run(n, d, c, uid[0]).lastInsertRowid));

const lab = [['urgent-care', '#f0765a'], ['frontend', '#2f8fd1'], ['ops', '#0e8f83'], ['design', '#e0a52c'], ['research', '#7c6fdb']]
  .map(([n, c]) => Number(db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').run(n, c).lastInsertRowid));

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
const tasks = [
  // title, project, status, priority, assignees, labels, due, est, created_days_ago
  ['Write welcome email sequence for new patients', 0, 'in_progress', 'high', [1, 3], [2], day(2), 4, 6],
  ['Set up intake form with medical history fields', 0, 'review', 'urgent', [2], [1], day(0), 6, 9],
  ['Call back new sign-ups from last week', 0, 'todo', 'medium', [3], [2], day(1), 2, 2],
  ['Create onboarding checklist for care team', 0, 'done', 'medium', [1], [2], day(-3), 3, 12],
  ['Redesign pricing section on querocura.com', 1, 'in_progress', 'high', [4, 2], [1, 3], day(4), 8, 5],
  ['Fix mobile menu overlap on blog page', 1, 'todo', 'urgent', [2], [1], day(-1), 1.5, 3],
  ['Add Portuguese translation to FAQ', 1, 'backlog', 'low', [], [1], null, 5, 4],
  ['Dark mode for patient app', 1, 'backlog', 'medium', [4], [3, 1], day(20), 12, 1],
  ['Draft partnership proposal for São Paulo clinic', 2, 'todo', 'high', [1], [4], day(5), 5, 2],
  ['Compare insurance coverage across partner clinics', 2, 'in_progress', 'medium', [0, 1], [4], day(7), 6, 8],
  ['Sign NDA with Clínica Bem Estar', 2, 'done', 'high', [0], [], day(-2), 1, 10],
  ['Weekly team sync notes', null, 'todo', 'low', [0], [2], day(3), 0.5, 1],
  ['Review Q4 patient satisfaction survey results', null, 'review', 'medium', [1, 3], [4], day(1), 3, 7],
  ['Order new headsets for support team', null, 'done', 'low', [0], [2], day(-5), 0.5, 13],
];
const ins = db.prepare(`INSERT INTO tasks (title, project_id, status, priority, creator_id, due_date, estimate_hours, position, created_at, updated_at, completed_at, recurrence)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const ids = tasks.map(([title, p, status, priority, assignees, labels, due, est, created], i) => {
  const c = ago(created);
  const id = Number(ins.run(title, p === null ? null : proj[p], status, priority, uid[i % 2], due, est, (i + 1) * 1024, c, c, status === 'done' ? ago([0.2, 1, 2, 3][i % 4]) : null,
    title.startsWith('Weekly') ? 'weekly' : null).lastInsertRowid);
  // One assignment waits for acceptance so the accept/decline flow is visible in the demo
  const state = title.startsWith('Draft partnership') ? 'pending' : 'accepted';
  assignees.forEach((a) => db.prepare('INSERT INTO task_assignees (task_id, user_id, assigned_by, state) VALUES (?, ?, ?, ?)').run(id, uid[a], uid[0], uid[a] === uid[0] ? 'accepted' : state));
  labels.forEach((l) => db.prepare('INSERT INTO task_labels (task_id, label_id) VALUES (?, ?)').run(id, lab[l]));
  db.prepare('INSERT INTO activity (task_id, user_id, type, data, created_at) VALUES (?, ?, ?, ?, ?)').run(id, uid[i % 2], 'created', JSON.stringify({ title }), c);
  return id;
});

// checklist, subtasks, dependency, comments, time
['Welcome email', 'Day 2: how to book', 'Day 5: meet your care team', 'Day 7: feedback request'].forEach((t, i) =>
  db.prepare('INSERT INTO checklist_items (task_id, text, done, position) VALUES (?, ?, ?, ?)').run(ids[0], t, i < 2 ? 1 : 0, i));
['Hero copy', 'Plan comparison table', 'Mobile layout'].forEach((t, i) =>
  db.prepare('INSERT INTO tasks (title, parent_id, project_id, status, priority, creator_id, position) VALUES (?, ?, ?, ?, ?, ?, ?)').run(t, ids[4], proj[1], i === 0 ? 'done' : 'todo', 'medium', uid[4], i));
db.prepare('INSERT INTO task_dependencies (task_id, blocked_by_id) VALUES (?, ?)').run(ids[2], ids[1]);
db.prepare('INSERT INTO comments (task_id, user_id, body, created_at) VALUES (?, ?, ?, ?)').run(ids[1], uid[1], `@[Rahul Mehta](${uid[2]}) can we add an allergies field before we ship?`, ago(1));
db.prepare('INSERT INTO comments (task_id, user_id, body, created_at) VALUES (?, ?, ?, ?)').run(ids[1], uid[2], 'Done, it is in the review build now.', ago(0.5));
db.prepare('INSERT INTO time_entries (task_id, user_id, started_at, ended_at) VALUES (?, ?, ?, ?)').run(ids[4], uid[4], ago(1.2), ago(1.1));
db.prepare('INSERT INTO time_entries (task_id, user_id, started_at, ended_at) VALUES (?, ?, ?, ?)').run(ids[1], uid[2], ago(2.3), ago(2.15));
db.prepare("INSERT INTO notifications (user_id, actor_id, task_id, type, message) VALUES (?, ?, ?, 'assigned', ?)").run(uid[0], uid[1], ids[9], 'Maria Silva assigned you “Compare insurance coverage across partner clinics”');

console.log('Demo data created.');
console.log('Sign in as admin@querocura.com / querocura123 (or maria@, rahul@, ana@, leo@)');
console.log(`Team invite code: ${accounts.prepare('SELECT invite_code FROM teams WHERE id = ?').get(teamId).invite_code}`);
});
