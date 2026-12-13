// The core interface strings every language translates: sign-in, navigation, Home, tasks, chat, notebooks,
// settings and common buttons. Each language file in ./locales/ gives the same sections, in the same order, as
// arrays of translations; anything not listed here stays in English. tests/i18n-core.test.mjs checks the shapes.

export const CORE = {
  nav: ['Home', 'My Day', 'My work', 'Delegated', 'Messages', 'Inbox', 'Team board', 'Notebooks', 'Files', 'Insights',
    'People', 'Projects', 'Settings', 'New task', 'Search anything', 'More', 'Help', 'Switch team', 'Events', 'Digest'],
  home: ['Good morning', 'Good afternoon', 'Good evening', 'Quick actions', 'Plan or hand out work', 'Talk with your team',
    'Notes, plans and how-tos', 'Schedule event', 'Meetings and reminders', 'Plan my day', 'Focus on next task', 'Up next',
    'All my work', 'More tasks', 'At a glance', 'Today', 'Activity', 'Nothing due today.', 'Getting started', 'Pause motion',
    'Resume motion', 'Calendar', 'Your plate is clear.', 'Progress today'],
  tasks: ['To do', 'Backlog', 'In progress', 'In review', 'Done', 'Urgent', 'High', 'Medium', 'Low', 'No date',
    'Due by', 'Tomorrow', 'Yesterday', 'Next week', 'Set a date', 'Overdue', 'At risk', 'Blocked', 'Create task', 'Assign to me',
    'Add description', 'Progress', 'Checklist', 'Subtasks', 'Documents', 'Add files', 'Comments', 'Transfer', 'Focus', 'Accept',
    'Decline', 'Mark done', 'Filter', 'List', 'Board', 'Timeline', 'Add task', 'Search tasks', 'Delete task', 'Waiting to accept'],
  chat: ['Everyone', 'Search chats', 'New chat', 'Start a chat', 'Create group', 'Direct message', 'No messages yet', 'Seen',
    'Sent', 'Make this a task', 'Reply', 'Edit', 'Delete', 'React'],
  notebooks: ['New notebook', 'All notebooks', 'Just me', 'Chosen people', 'Whole team', 'Who can see it', 'Create notebook',
    'Share', 'Can edit', 'Can view'],
  settings: ['You', 'Account', 'Profile', 'Appearance', 'Sounds & alarms', 'Notifications', 'Accessibility', 'Plans & access',
    'Members & roles', 'Invite people', 'Branding', 'Calendar & holidays', 'Security', 'Data & devices', 'Language', 'Light',
    'Dark', 'System', 'Sign out', 'Download my data', 'Delete my account'],
  auth: ['Welcome back', 'Create your account', 'Email', 'Password', 'Full name', 'Sign in', 'Create account', 'Create an account',
    'New here?', 'Already have an account?', 'Forgot password?', 'Back to sign in', 'Send reset link', 'Show password',
    'Hide password', 'Two-step sign-in'],
  common: ['Save', 'Cancel', 'Close', 'Back', 'Next', 'Skip', 'Continue', 'Got it', 'Invite', 'Remove', 'Change', 'Yes', 'No'],
};

/** Turn a language file's arrays into an English → translation dictionary. Missing or empty entries stay English. */
export function dictionaryFrom(locale) {
  const dict = {};
  for (const [section, keys] of Object.entries(CORE)) {
    const values = locale?.[section] || [];
    keys.forEach((key, i) => { const v = values[i]; if (typeof v === 'string' && v.trim()) dict[key] = v; });
  }
  return dict;
}

// Each language loads only when someone chooses it, so the app stays small for everyone else.
const loaders = {
  as: () => import('./locales/as.js'), bn: () => import('./locales/bn.js'), gu: () => import('./locales/gu.js'),
  kn: () => import('./locales/kn.js'), mr: () => import('./locales/mr.js'), ml: () => import('./locales/ml.js'),
  mni: () => import('./locales/mni.js'), or: () => import('./locales/or.js'), sip: () => import('./locales/sip.js'),
  ta: () => import('./locales/ta.js'), te: () => import('./locales/te.js'), es: () => import('./locales/es.js'),
  fr: () => import('./locales/fr.js'), de: () => import('./locales/de.js'), el: () => import('./locales/el.js'),
  it: () => import('./locales/it.js'), id: () => import('./locales/id.js'), fil: () => import('./locales/fil.js'),
  vi: () => import('./locales/vi.js'),
};
export const hasCoreLocale = (code) => code in loaders;
export async function loadCoreDictionary(code) {
  if (!loaders[code]) return null;
  const mod = await loaders[code]();
  return dictionaryFrom(mod.default);
}
