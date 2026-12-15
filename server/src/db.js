import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// ---------------------------------------------------------------------------
// Storage layout
//   accounts.db      people's logins, the list of teams and who is in which team
//   teams/<id>.db    everything belonging to one team (its own file, fully separate)
// Each request runs "inside" one team, so all existing queries on `db` reach only that team's file.
// ---------------------------------------------------------------------------
export const DATA_DIR = process.env.QC_DATA_DIR || path.resolve(process.cwd(), 'data');
const TEAMS_DIR = path.join(DATA_DIR, 'teams');
fs.mkdirSync(TEAMS_DIR, { recursive: true });

const PRAGMAS = 'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;';

export const accounts = new DatabaseSync(path.join(DATA_DIR, 'accounts.db'));
// secure_delete overwrites deleted content with zeros, so removed data cannot be recovered from the file.
accounts.exec(PRAGMAS);
accounts.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  token_version INTEGER NOT NULL DEFAULT 0,
  avatar TEXT,
  color TEXT NOT NULL DEFAULT '#0e8f83',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen TEXT
);
CREATE TABLE IF NOT EXISTS account_appearance (
  account_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL CHECK(theme IN ('light','dark','system'))
);
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  brand TEXT NOT NULL DEFAULT '{}',
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS memberships (
  team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_opened TEXT,
  PRIMARY KEY (team_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
CREATE TABLE IF NOT EXISTS google_identities (
  google_sub TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
);
`);

// When each team next needs a background check (ms since 1970), so no team is opened just to find out
for (const [col, ddl] of [['next_reminder_at', 'INTEGER NOT NULL DEFAULT 0'], ['next_digest_at', 'INTEGER NOT NULL DEFAULT 0']]) {
  if (!accounts.prepare('PRAGMA table_info(teams)').all().some((c) => c.name === col)) accounts.exec(`ALTER TABLE teams ADD COLUMN ${col} ${ddl}`);
}
accounts.exec('CREATE INDEX IF NOT EXISTS idx_teams_next_reminder ON teams(next_reminder_at); CREATE INDEX IF NOT EXISTS idx_teams_next_digest ON teams(next_digest_at);');
// Add an explicit kind without reclassifying any existing workspace.
if (!accounts.prepare('PRAGMA table_info(teams)').all().some((c) => c.name === 'kind')) {
  accounts.exec("ALTER TABLE teams ADD COLUMN kind TEXT NOT NULL DEFAULT 'team' CHECK(kind IN ('team','personal'))");
}
accounts.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_personal_workspace_owner ON teams(created_by) WHERE kind = 'personal';
  CREATE TRIGGER IF NOT EXISTS personal_workspace_member_insert BEFORE INSERT ON memberships
  WHEN EXISTS (SELECT 1 FROM teams WHERE id = NEW.team_id AND kind = 'personal' AND created_by IS NOT NEW.user_id)
  BEGIN SELECT RAISE(ABORT, 'Personal workspace membership is owner-only'); END;
  CREATE TRIGGER IF NOT EXISTS personal_workspace_member_update BEFORE UPDATE OF team_id, user_id ON memberships
  WHEN EXISTS (SELECT 1 FROM teams WHERE id = NEW.team_id AND kind = 'personal' AND created_by IS NOT NEW.user_id)
  BEGIN SELECT RAISE(ABORT, 'Personal workspace membership is owner-only'); END;
`);
export const NEVER = 8.64e15;
export const teamsDue = (col, at = Date.now()) => accounts.prepare(`SELECT id FROM teams WHERE ${col === 'digest' ? 'next_digest_at' : 'next_reminder_at'} <= ? ORDER BY id`).all(at).map((t) => t.id);
export const setTeamNext = (col, teamId, at) => accounts.prepare(`UPDATE teams SET ${col === 'digest' ? 'next_digest_at' : 'next_reminder_at'} = ? WHERE id = ?`).run(Math.round(at), teamId);

export function accountSetting(key, fallback = null) {
  const row = accounts.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}
export function setAccountSetting(key, value) {
  accounts.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

export const serverTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const newInviteCode = () => {
  for (;;) {
    const c = crypto.randomBytes(5).toString('hex').toUpperCase();
    if (!accounts.prepare('SELECT 1 FROM teams WHERE invite_code = ?').get(c)) return c;
  }
};

/** Create the tables a team database needs (and upgrade files made by older versions). */
function initTeamSchema(d) {
  d.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','manager','member')),
    title TEXT DEFAULT '',
    color TEXT NOT NULL DEFAULT '#0e8f83',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    last_seen TEXT
  );

  CREATE TABLE IF NOT EXISTS workload_capacity (
    week_of TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    hours REAL NOT NULL CHECK (hours >= 0 AND hours <= 168),
    PRIMARY KEY (week_of, user_id)
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    color TEXT NOT NULL DEFAULT '#0e8f83',
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE IF NOT EXISTS enterprise_setup (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    revision INTEGER NOT NULL CHECK (revision > 0),
    status TEXT NOT NULL CHECK (status IN ('draft','approved','applied','discarded')),
    source_json TEXT,
    blueprint_json TEXT,
    approval_json TEXT,
    applied_json TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '#7c6fdb'
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('backlog','todo','in_progress','review','done')),
    priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
    creator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    start_date TEXT,
    due_date TEXT,
    estimate_hours REAL,
    recurrence TEXT CHECK (recurrence IN (NULL,'daily','weekly','monthly')),
    position REAL NOT NULL DEFAULT 0,
    completed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
  CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);

  CREATE TABLE IF NOT EXISTS task_assignees (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    assigned_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (task_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS task_labels (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    label_id INTEGER NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
  );

  CREATE TABLE IF NOT EXISTS task_dependencies (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    blocked_by_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, blocked_by_id),
    CHECK (task_id <> blocked_by_id)
  );

  CREATE TABLE IF NOT EXISTS checklist_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );

  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    type TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_activity_task ON activity(task_id);

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    message TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);

  CREATE TABLE IF NOT EXISTS time_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    note TEXT DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_time_user ON time_entries(user_id, ended_at);
  `);

  // ---- migrations (add columns to databases created by earlier versions) -----
  const addColumn = (table, column, ddl) => {
    const cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  // Assignment workflow: pending (waiting for the assignee) → accepted. Declining removes the assignment.
  addColumn('task_assignees', 'state', "state TEXT NOT NULL DEFAULT 'accepted'");
  addColumn('task_assignees', 'responded_at', 'responded_at TEXT');
  // Idempotency key so a retried "create task" request never makes a duplicate.
  addColumn('tasks', 'client_key', 'client_key TEXT');
  addColumn('tasks', 'archived_at', 'archived_at TEXT');
  // Who can see a task: the whole team, only its maker, or its maker and the people assigned (task-access.js).
  addColumn('tasks', 'visibility', "visibility TEXT NOT NULL DEFAULT 'team' CHECK (visibility IN ('team','private','assigned'))");
  d.exec("CREATE INDEX IF NOT EXISTS idx_tasks_visibility ON tasks(visibility) WHERE visibility <> 'team'");
  // Profile photo as a small data URL (resized in the app before upload).
  addColumn('users', 'avatar', 'avatar TEXT');
  // Bumped on password change/reset and deactivation: signs out every existing session.
  addColumn('users', 'token_version', 'token_version INTEGER NOT NULL DEFAULT 0');
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_client_key ON tasks(client_key) WHERE client_key IS NOT NULL');

  // ---- organising & productivity -------------------------------------------
  d.exec(`
  CREATE TABLE IF NOT EXISTS my_day (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    position REAL NOT NULL DEFAULT 0,
    carried INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, task_id, day)
  );
  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    remind_at TEXT NOT NULL,
    note TEXT DEFAULT '',
    sent_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(sent_at, remind_at);
  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    data TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE IF NOT EXISTS saved_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    icon TEXT DEFAULT 'flag',
    config TEXT NOT NULL,
    shared INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  `);
  addColumn('projects', 'notes', "notes TEXT DEFAULT ''");
  // 2.1: progress, messages, calls and documents
  addColumn('tasks', 'progress', 'progress INTEGER');
  addColumn('notifications', 'link', 'link TEXT');
  // Optional times of day: "due by 17:00", or a session that runs 14:00 → 16:30
  addColumn('tasks', 'start_time', 'start_time TEXT');
  addColumn('tasks', 'due_time', 'due_time TEXT');
  // Replies and reactions on task comments
  addColumn('comments', 'parent_id', 'parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE');
  // Notebooks: private, shared with chosen people, or for the whole team
  d.exec(`CREATE TABLE IF NOT EXISTS notebooks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📓',
    cover TEXT NOT NULL DEFAULT 'aurora',
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'people', 'team')),
    team_role TEXT NOT NULL DEFAULT 'edit' CHECK (team_role IN ('edit', 'view')),
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE IF NOT EXISTS notebook_members (
    notebook_id INTEGER NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'edit' CHECK (role IN ('edit', 'view')),
    PRIMARY KEY (notebook_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_nb_members_user ON notebook_members(user_id);
  CREATE TABLE IF NOT EXISTS notebook_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    notebook_id INTEGER NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES notebook_pages(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    icon TEXT,
    cover TEXT,
    content TEXT NOT NULL DEFAULT '{"type":"doc","content":[]}',
    text TEXT NOT NULL DEFAULT '',
    position REAL NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_nb_pages ON notebook_pages(notebook_id, parent_id, position);
  CREATE TABLE IF NOT EXISTS notebook_page_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_id INTEGER NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_nb_versions ON notebook_page_versions(page_id, id);
  -- Links between pages ([[page]] in the writing), for the "Linked from" list under a page
  CREATE TABLE IF NOT EXISTS notebook_page_links (
    from_id INTEGER NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
    PRIMARY KEY (from_id, to_id)
  );
  CREATE INDEX IF NOT EXISTS idx_nb_links_to ON notebook_page_links(to_id);
  CREATE TABLE IF NOT EXISTS notebook_favourites (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    page_id INTEGER NOT NULL REFERENCES notebook_pages(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, page_id)
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS comment_reactions (
    comment_id INTEGER NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (comment_id, user_id, emoji)
  )`);
  d.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('team','direct','group')),
    name TEXT,
    direct_key TEXT UNIQUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    last_message_at TEXT
  );
  CREATE TABLE IF NOT EXISTS conversation_members (
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_id INTEGER NOT NULL DEFAULT 0,
    joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (conversation_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_conv_members_user ON conversation_members(user_id);
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','file','call','system')),
    body TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL DEFAULT '{}',
    client_key TEXT UNIQUE,
    reply_to_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    edited_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, id);
  CREATE TABLE IF NOT EXISTS chat_thread_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    root_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL,
    client_key TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    edited_at TEXT,
    UNIQUE (root_id, user_id, client_key)
  );
  CREATE INDEX IF NOT EXISTS idx_chat_thread_root ON chat_thread_replies(root_id, id);
  CREATE INDEX IF NOT EXISTS idx_chat_thread_author ON chat_thread_replies(root_id, user_id, id);
  CREATE TABLE IF NOT EXISTS chat_thread_reads (
    root_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_id INTEGER NOT NULL,
    PRIMARY KEY(root_id, user_id)
  );
  -- Decision records are personal. Source IDs remain after deletion so the
  -- person's own title and linked task can survive without copying chat content.
  CREATE TABLE IF NOT EXISTS decision_marks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_id INTEGER NOT NULL,
    reply_id INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0,1)),
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE (owner_id, message_id, reply_id)
  );
  CREATE INDEX IF NOT EXISTS idx_decision_owner ON decision_marks(owner_id, id DESC);
  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
    message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT 'application/octet-stream',
    size INTEGER NOT NULL,
    stored TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_attachments_task ON attachments(task_id);
  CREATE TABLE IF NOT EXISTS message_reactions (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id, emoji)
  );
  `);

  addColumn('messages', 'reply_to_id', 'reply_to_id INTEGER');
  addColumn('attachments', 'page_id', 'page_id INTEGER REFERENCES notebook_pages(id) ON DELETE CASCADE');
  addColumn('attachments', 'upload_key', 'upload_key TEXT');
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_task_upload_key ON attachments(task_id, user_id, upload_key) WHERE upload_key IS NOT NULL');
  // Security events admins can review (who changed what, when)
  d.exec(`CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    actor_id INTEGER,
    actor_name TEXT,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '{}',
    ip TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at)`);
  // Locked (end-to-end encrypted) notebook pages; India: work week and holidays per team
  addColumn('notebook_pages', 'locked', 'locked TEXT');
  // Notebook databases: a database page keeps its schema; its rows are pages with property values
  addColumn('notebook_pages', 'kind', "kind TEXT NOT NULL DEFAULT 'page'");
  addColumn('notebook_pages', 'db_schema', 'db_schema TEXT');
  addColumn('notebook_pages', 'row_of', 'row_of INTEGER');
  addColumn('notebook_pages', 'props', "props TEXT NOT NULL DEFAULT '{}'");
  // Reminders before a task's deadline: which ones are on (minutes before: 240, 60, 30, 5) and which were sent.
  // Sent ones are kept per deadline, so moving the deadline brings its reminders back.
  addColumn('tasks', 'due_reminders', "due_reminders TEXT NOT NULL DEFAULT '[]'");
  addColumn('tasks', 'repeat_weeks', "repeat_weeks INTEGER CHECK (repeat_weeks IS NULL OR (typeof(repeat_weeks) = 'integer' AND repeat_weeks BETWEEN 2 AND 52))");
  d.exec(`CREATE TABLE IF NOT EXISTS due_reminders_sent (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    minutes INTEGER NOT NULL,
    due_at TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (task_id, minutes, due_at)
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    starts_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    creator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE IF NOT EXISTS event_attendees (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (event_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_events_time ON events(starts_at, ends_at);`);
  addColumn('events', 'reminder_minutes', "reminder_minutes TEXT NOT NULL DEFAULT '[]'");
  addColumn('event_attendees', 'status', "status TEXT NOT NULL DEFAULT 'pending'");
  d.exec(`CREATE TABLE IF NOT EXISTS calendar_leave (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT 'Out of office',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_calendar_leave_dates ON calendar_leave(starts_on, ends_on);`);
  d.exec(`CREATE TABLE IF NOT EXISTS xp_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    award_key TEXT NOT NULL,
    kind TEXT NOT NULL,
    source_id INTEGER,
    amount INTEGER NOT NULL CHECK (amount > 0),
    detail TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(user_id, award_key)
  );
  CREATE INDEX IF NOT EXISTS idx_xp_user ON xp_events(user_id, created_at);
  CREATE TABLE IF NOT EXISTS achievement_unlocks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id TEXT NOT NULL,
    unlocked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (user_id, achievement_id)
  );`);
  d.exec(`CREATE TABLE IF NOT EXISTS workspace_plan (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    plan TEXT CHECK (plan IN ('teams','teams-pro','business','enterprise'))
  );
  CREATE TABLE IF NOT EXISTS workspace_plan_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    previous_plan TEXT,
    next_plan TEXT,
    changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE IF NOT EXISTS journey_paused_tasks (
    task_id INTEGER PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS journey_paused_focus (
    entry_id INTEGER PRIMARY KEY REFERENCES time_entries(id) ON DELETE CASCADE
  );`);
  d.exec(`CREATE TABLE IF NOT EXISTS task_workflow_rules (
    status TEXT NOT NULL PRIMARY KEY CHECK (status IN ('backlog','todo','in_progress','review','done')),
    enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
    label_id INTEGER REFERENCES labels(id) ON DELETE SET NULL,
    priority TEXT CHECK (priority IN ('low','medium','high','urgent'))
  )`);
  // Workflows: "when this happens, do these steps". trigger and steps are JSON; runs keep a readable log.
  d.exec(`CREATE TABLE IF NOT EXISTS workflows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    emoji TEXT,
    enabled INTEGER NOT NULL DEFAULT 0,
    trigger TEXT NOT NULL,
    steps TEXT NOT NULL DEFAULT '[]',
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    template TEXT,
    next_run_at TEXT,
    run_count INTEGER NOT NULL DEFAULT 0,
    last_run_at TEXT,
    last_status TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE IF NOT EXISTS workflow_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workflow_id INTEGER NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    cause TEXT NOT NULL DEFAULT '',
    context TEXT NOT NULL DEFAULT '{}',
    log TEXT NOT NULL DEFAULT '[]',
    step_index INTEGER NOT NULL DEFAULT 0,
    resume_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    finished_at TEXT
  );
  CREATE INDEX IF NOT EXISTS workflow_runs_by_flow ON workflow_runs (workflow_id, id);
  CREATE INDEX IF NOT EXISTS workflow_runs_waiting ON workflow_runs (resume_at) WHERE status = 'waiting';
  CREATE TABLE IF NOT EXISTS workflow_task_state (
    task_id INTEGER PRIMARY KEY,
    status TEXT,
    assignees TEXT NOT NULL DEFAULT ''
  );`);
  d.exec(`CREATE TABLE IF NOT EXISTS event_reminders_sent (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    minutes INTEGER NOT NULL,
    starts_at TEXT NOT NULL,
    sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (event_id, minutes, starts_at)
  )`);
}

// ---- one open database per team, and the "current team" for this request ---
const pool = new Map();
const als = new AsyncLocalStorage();
export const teamDbPath = (teamId) => path.join(TEAMS_DIR, `${Number(teamId)}.db`);
// With thousands of teams, keep only the most recently used databases open; the rest reopen on demand.
const MAX_OPEN = Number(process.env.QC_OPEN_TEAMS || 500);
// Bump whenever initTeamSchema changes, or existing team files skip the change (test/schema-version.test.js checks).
// Version 14 adds task attachment retry keys. Older v12 files can also be missing messages.reply_to_id.
// Version 20 adds tasks.visibility, notebook page links, notebook databases and workflows.
export const SCHEMA_VERSION = 20;
export function teamDb(teamId) {
  const id = Number(teamId);
  let d = pool.get(id);
  if (d) { pool.delete(id); pool.set(id, d); return d; } // most recently used goes to the end
  d = new DatabaseSync(teamDbPath(id));
  d.exec(PRAGMAS);
  d.exec('PRAGMA cache_size = -512'); // 512 KB page cache per open team (500 open teams ≈ 350 MB in all)
  // Set up / upgrade the tables only when this file is behind (reopening a current file is instant)
  if (d.prepare('PRAGMA user_version').get().user_version !== SCHEMA_VERSION) {
    initTeamSchema(d);
    d.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
  pool.set(id, d);
  if (pool.size > MAX_OPEN) {
    const busy = als.getStore()?.team?.id;
    for (const [old, od] of pool) {
      if (pool.size <= MAX_OPEN) break;
      if (old === id || old === busy) continue;
      try { od.close(); } catch { /* closed */ }
      pool.delete(old);
    }
  }
  return d;
}
export const openTeamCount = () => pool.size;
export function closeTeamDb(teamId) {
  const d = pool.get(Number(teamId));
  if (d) { try { d.close(); } catch { /* closed */ } pool.delete(Number(teamId)); }
}
export function closeAll() {
  for (const id of [...pool.keys()]) closeTeamDb(id);
  try { accounts.close(); } catch { /* closed */ }
}


/** Run fn with `db` pointing at this team's database. */
export function inTeam(teamId, fn) {
  const team = accounts.prepare('SELECT * FROM teams WHERE id = ?').get(Number(teamId));
  if (!team) throw new Error(`Unknown team ${teamId}`);
  return als.run({ team, db: teamDb(team.id) }, fn);
}
export const currentTeam = () => als.getStore()?.team || null;
export const currentTeamId = () => als.getStore()?.team?.id ?? null;
export const refreshCurrentTeam = () => {
  const st = als.getStore();
  if (st) st.team = accounts.prepare('SELECT * FROM teams WHERE id = ?').get(st.team.id);
  return st?.team;
};
export const allTeamIds = () => accounts.prepare('SELECT id FROM teams ORDER BY id').all().map((t) => t.id);
/** Run fn once inside every team (background jobs). Errors in one team never stop the others. */
export function forEachTeam(fn, only = null, withId = null) {
  for (const id of allTeamIds()) {
    if (only && !only(id)) continue;
    try { inTeam(id, withId ? () => withId(id) : fn); } catch (e) { console.error(`Team ${id}:`, e); }
  }
}

// Compiled queries are reused (compiling SQL is a big part of a request's cost). Bounded per database.
const stmtCache = new WeakMap();
function cachedPrepare(d) {
  let m = stmtCache.get(d);
  if (!m) { m = new Map(); stmtCache.set(d, m); }
  return (sql) => {
    let st = m.get(sql);
    if (!st) {
      if (m.size > 400) m.clear(); // queries with long IN (...) lists vary; don't let them pile up
      st = d.prepare(sql);
      m.set(sql, st);
    }
    return st;
  };
}
const rawPrepare = accounts.prepare.bind(accounts);
accounts.prepare = cachedPrepare({ prepare: rawPrepare });

/** The current team's database. Existing code keeps using `db.prepare(...)` unchanged. */
export const db = new Proxy({}, {
  get(_t, key) {
    const d = als.getStore()?.db;
    if (!d) throw new Error('No team selected for this operation');
    if (key === 'prepare') return cachedPrepare(d);
    const v = d[key];
    return typeof v === 'function' ? v.bind(d) : v;
  },
});

/** After a permanent delete, fold the write-ahead log into the database and empty it so no old copies linger. */
export function purgeWal() {
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* busy: the next checkpoint clears it */ }
}

// ---- settings helpers ------------------------------------------------------
export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}


export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const now = () => new Date().toISOString();

// ---- time zones: every team sees "today" in its own local time --------------
export const teamTimeZone = () => currentTeam()?.timezone || serverTimeZone();
export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
/** Minutes the team's clock is ahead of UTC at that moment. */
const fmtCache = new Map(); // building a formatter is slow; keep one per time zone
const fmtFor = (tz) => {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); fmtCache.set(tz, f); }
  return f;
};
export function tzOffsetMinutes(date = new Date(), tz = teamTimeZone()) {
  const parts = Object.fromEntries(fmtFor(tz)
    .formatToParts(date).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}
/** The moment (ms since 1970) of a date and time of day on the team's clock, e.g. ('2026-12-05', '17:00'). */
export function zonedTime(date, time = '00:00', tz = teamTimeZone()) {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let t = wall - tzOffsetMinutes(new Date(wall), tz) * 60000;
  t = wall - tzOffsetMinutes(new Date(t), tz) * 60000; // second pass settles daylight-saving changes
  return t;
}
/** SQLite modifier that turns a stored UTC time into the team's local time, e.g. date(x, sqlLocal()). */
export const sqlLocal = () => `${tzOffsetMinutes() >= 0 ? '+' : ''}${tzOffsetMinutes()} minutes`;
/** The calendar date (YYYY-MM-DD) in the team's time zone, optionally offset by days. */
export function localDay(offsetDays = 0) {
  const w = new Date(Date.now() + tzOffsetMinutes() * 60000 + offsetDays * 864e5);
  return w.toISOString().slice(0, 10);
}

// ---- upgrade from 1.x: one database for one team -> accounts + teams/1.db ----
(function migrateSingleTeam() {
  const legacy = path.join(DATA_DIR, 'querocura-tasks.db');
  if (!fs.existsSync(legacy) || accounts.prepare('SELECT COUNT(*) c FROM teams').get().c > 0) return;
  const old = new DatabaseSync(legacy);
  old.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const set = Object.fromEntries(old.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  const cols = old.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const people = old.prepare('SELECT * FROM users').all();
  old.close();
  for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(legacy + ext)) fs.renameSync(legacy + ext, teamDbPath(1) + ext);
  accounts.exec('BEGIN');
  try {
    if (set.jwt_secret) setAccountSetting('jwt_secret', set.jwt_secret);
    accounts.prepare('INSERT INTO teams (id, uid, name, invite_code, brand, timezone) VALUES (1, ?, ?, ?, ?, ?)').run(
      set.team_id || crypto.randomUUID(), set.team_name || 'My team', set.invite_code || newInviteCode(),
      JSON.stringify({ preset: 'querocura' }), serverTimeZone());
    for (const u of people) {
      accounts.prepare('INSERT INTO users (id, email, name, password_hash, token_version, avatar, color, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(u.id, u.email, u.name, u.password_hash, cols.includes('token_version') ? u.token_version || 0 : 0, u.avatar || null, u.color, u.created_at, u.last_seen);
      accounts.prepare('INSERT INTO memberships (team_id, user_id, joined_at) VALUES (1, ?, ?)').run(u.id, u.created_at);
    }
    accounts.exec('COMMIT');
  } catch (e) { accounts.exec('ROLLBACK'); throw e; }
  // Passwords now live only in accounts.db
  const d = teamDb(1);
  d.exec("UPDATE users SET password_hash = ''");
  d.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  console.log(`Upgraded the single-team database to the multi-team layout (${people.length} people moved).`);
})();

if (!accountSetting('jwt_secret')) setAccountSetting('jwt_secret', process.env.QC_JWT_SECRET || crypto.randomBytes(48).toString('hex'));
