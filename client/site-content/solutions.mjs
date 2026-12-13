// Use-case pages: one page per thing people search for, each saying plainly what Agram does for it.
// Keep every claim true of the shipped product. Dates change only when the content changes.
export const solutions = [
  {
    slug: 'team-chat-app',
    title: 'Team chat app with tasks built in',
    h1: 'A team chat app where conversations turn into finished work',
    description: 'Agram is a team chat app with group chats, direct messages, @mentions, files and reactions, right beside the tasks they are about. Free during early access.',
    kicker: 'Team chat', updated: '2026-12-13',
    intro: 'Most chat apps are good at talking and bad at remembering. In Agram, a message can become a task with an owner and a deadline in one tap, so decisions made in chat do not get lost in the scroll.',
    sections: [
      { heading: 'Everything a team chat needs', list: [
        'Group chats, team-wide chat and direct messages',
        '@mentions, reactions, replies, edits and file sharing',
        'Seen and sent status, so you know a message landed',
        'Notifications on Windows, Android and the web',
        'Search across chats, tasks and notebooks at once',
      ] },
      { heading: 'Turn a message into a task', paragraphs: [
        'When someone writes “can you send the revised quote by Friday?”, choose Make this a task. Agram keeps the message as context, and you set an owner and a due date. The person gets a clear request they can accept, and everyone can see its progress instead of asking in the thread again.',
      ] },
      { heading: 'Chat in your language', paragraphs: [
        'The interface works in 22 languages, including Hindi, Bengali, Tamil, Telugu, Marathi, Spanish, French, German, Portuguese, Indonesian, Filipino and Vietnamese. Everyone on a team can pick their own. Messages are always shown as written.',
      ] },
    ],
    faqs: [
      ['Is Agram a free team chat app?', 'Yes. During early access every team uses Agram free, with no automatic billing.'],
      ['Can I use Agram chat on my phone and computer?', 'Yes. Agram runs on Windows, Android and any modern web browser, and your chats stay in sync across them.'],
      ['Are private chats private from admins?', 'Yes. Direct and private group chats are seen only by the people in them.'],
    ],
  },
  {
    slug: 'task-management-app',
    title: 'Task management app for teams',
    h1: 'Task management that shows who owns what, and by when',
    description: 'Assign tasks with owners, deadlines and priorities, track them on a board, list, calendar or timeline, and get reminders before they are due. Agram task management for teams.',
    kicker: 'Task management', updated: '2026-12-13',
    intro: 'A task is only useful if everyone agrees who is doing it and when it is due. Agram keeps that agreement visible, from the moment work is assigned to the moment it is done.',
    sections: [
      { heading: 'Plan the work your way', list: [
        'Board, list, calendar and timeline views of the same tasks',
        'Owners, due dates or date ranges, priority and status',
        'Checklists, sub-tasks, attachments and comments on each task',
        'Projects to group related work',
        'Quick add that understands dates like “tomorrow 4pm” or “Friday”',
      ] },
      { heading: 'Assign work people actually accept', paragraphs: [
        'When you give someone a task, they can accept it, or decline it with a reason. You know the work is taken, not just sent. Tasks that are overdue, at risk or blocked stand out, so problems surface early.',
      ] },
      { heading: 'Never miss a deadline', paragraphs: [
        'Set reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a deadline. On Windows and Android, an alarm can ring until you respond. My Day pulls together what is due for you today.',
      ] },
    ],
    faqs: [
      ['What views does Agram have for tasks?', 'Board, list, calendar and timeline. They all show the same tasks, so you can switch freely.'],
      ['Does Agram work offline?', 'Yes. Agram keeps a copy of your work on your device, and changes you make offline are sent when you reconnect.'],
      ['Is there a limit on tasks?', 'No task limit applies during early access.'],
    ],
  },
  {
    slug: 'team-management-software',
    title: 'Team management software',
    h1: 'Team management software for leads who want clarity, not micromanagement',
    description: 'See workload, progress and blockers across your team. Agram combines assignments, team chat, insights, roles and permissions in one team management app.',
    kicker: 'Team management', updated: '2026-12-13',
    intro: 'Managing a team means knowing what is in progress, what is stuck and who has too much on their plate, without asking for a status update every hour.',
    sections: [
      { heading: 'See the whole team at a glance', list: [
        'Team board with every person’s work and status',
        'Insights on finished work, overdue tasks and workload',
        'Delegated work view: everything you assigned, in one place',
        'Daily digest of what changed',
      ] },
      { heading: 'Roles, permissions and security', paragraphs: [
        'Admins manage members and roles, set the team’s working week and holidays, add their logo and colours, and can require two-step sign-in. An audit log records security changes. Each team’s data is kept in its own separate database.',
      ] },
      { heading: 'Built around how your team really works', paragraphs: [
        'Set working days, regional holidays and local formats for dates and numbers. Agram can also add a filing calendar, such as GST and TDS dates in India, as tasks with reminders.',
      ] },
    ],
    faqs: [
      ['Can I control what members can do?', 'Yes. Admins assign roles, approve members and manage team settings. Private notebooks and chats stay private, even from admins.'],
      ['Can our team use its own branding?', 'Yes. Admins can set the team’s name, logo and colours.'],
      ['How many people can join a team?', 'During early access, teams can invite the people they work with at no cost.'],
    ],
  },
  {
    slug: 'productivity-app-for-teams',
    title: 'Productivity app for teams',
    h1: 'One productivity app for tasks, chat and notes',
    description: 'Stop switching between a to-do app, a chat app and a notes app. Agram brings tasks, team chat, notebooks, reminders and focus mode into one productivity app.',
    kicker: 'Productivity', updated: '2026-12-13',
    intro: 'Every switch between apps costs attention. Agram puts the plan, the conversation and the notes in one place, so you spend less time looking for things and more time finishing them.',
    sections: [
      { heading: 'Tools that save real time', list: [
        'My Day: what is due today and what to do next',
        'Focus mode for working through one task at a time',
        'Voice typing for tasks and messages, in many languages',
        'Search across tasks, chats and notebooks at once',
        'Keyboard shortcuts and quick add',
      ] },
      { heading: 'Notes that stay connected to the work', paragraphs: [
        'Notebooks hold plans, meeting notes and how-to guides, with templates and sharing with just you, chosen people or the whole team. Locked pages are encrypted on your device, so not even Agram can read them.',
      ] },
    ],
    faqs: [
      ['Can I use Agram on my own?', 'Yes. Agram works for one person as well as for a team, and you can invite others later.'],
      ['Which devices does Agram run on?', 'Windows 10 and 11, Android 8 or newer, and any modern web browser.'],
    ],
  },
  {
    slug: 'project-management-tool',
    title: 'Simple project management tool',
    h1: 'A project management tool your whole team will actually use',
    description: 'Projects, timelines, owners and deadlines without the complexity. Agram is a simple project management tool with team chat and notes built in.',
    kicker: 'Project management', updated: '2026-12-13',
    intro: 'Heavy project tools often end up used by one person while the rest of the team works in chat. Agram keeps projects simple enough that everyone updates them.',
    sections: [
      { heading: 'From plan to done', list: [
        'Projects that group tasks, files and conversations',
        'Timeline view to see overlaps and deadlines',
        'Status columns from To do through In review to Done',
        'Templates for repeated work',
        'Progress and overdue work in Insights',
      ] },
      { heading: 'Decisions stay next to the plan', paragraphs: [
        'Comments live on the task they are about. Meeting notes live in a shared notebook. When someone new joins, they can read why things were decided, not just what was decided.',
      ] },
    ],
    faqs: [
      ['Does Agram have Gantt charts?', 'Agram has a timeline view that shows tasks across dates. It is meant to be simple rather than a full Gantt planner.'],
      ['Can I import from another tool?', 'You can add tasks quickly with quick add and templates. Write to us if you need help moving a larger project.'],
    ],
  },
  {
    slug: 'coworking-and-remote-teams',
    title: 'App for remote, hybrid and coworking teams',
    h1: 'Work together from anywhere: an app for remote, hybrid and coworking teams',
    description: 'Agram keeps distributed teams in sync with shared tasks, team chat, notebooks and offline support, across Windows, Android and the web, in 22 languages.',
    kicker: 'Remote and coworking', updated: '2026-12-13',
    intro: 'When people work from home, from a coworking space or from different cities, the team needs one shared place that shows what is happening. Agram is that place.',
    sections: [
      { heading: 'Made for teams that are not in one room', list: [
        'Shared team board and chat that everyone sees',
        'Works offline on patchy connections, then syncs',
        'Time zone and working week settings for each team',
        'Notifications on every device, so nobody misses a handoff',
        'Every person can use their own language',
      ] },
      { heading: 'Coworking spaces and freelancers', paragraphs: [
        'Freelancers and small companies sharing a space can each have their own team, and one person can belong to several teams and switch between them in a click. Each team’s data stays separate.',
      ] },
    ],
    faqs: [
      ['Can one person be in several teams?', 'Yes. You can join several teams with one account and switch between them.'],
      ['Does Agram handle different time zones?', 'Yes. Each team sets its time zone, and dates are shown in your local format.'],
    ],
  },
  {
    slug: 'multilingual-team-app',
    title: 'Work app in 22 languages',
    h1: 'A work app in 22 languages, so everyone on the team feels at home',
    description: 'Use Agram in English, Hindi, Bengali, Assamese, Gujarati, Kannada, Marathi, Malayalam, Manipuri, Odia, Sikkimese, Tamil, Telugu, Spanish, French, German, Greek, Italian, Portuguese, Indonesian, Filipino or Vietnamese.',
    kicker: 'Languages', updated: '2026-12-13',
    intro: 'Teams are multilingual. In Agram, each person chooses their own interface language, while tasks and messages are always shown exactly as they were written.',
    sections: [
      { heading: 'Indian languages', paragraphs: ['Assamese, Bengali, English, Gujarati, Hindi, Kannada, Marathi, Malayalam, Manipuri, Odia, Sikkimese, Tamil and Telugu.'] },
      { heading: 'International languages', paragraphs: ['Spanish, French, German, Greek, Italian, Portuguese, Indonesian, Filipino and Vietnamese.'] },
      { heading: 'More than words', list: [
        'Dates and times in your language and local format',
        'Voice typing in many of the supported languages',
        'Regional holidays and your team’s working week',
      ] },
    ],
    faqs: [
      ['Can each person use a different language?', 'Yes. The language is a personal setting, so a team can mix languages freely.'],
      ['Is every screen translated?', 'The main screens are translated in every language. Some newer or less common screens may still show English while translations are completed.'],
    ],
  },
  {
    slug: 'slack-alternative',
    title: 'Slack alternative with tasks and notes',
    h1: 'Looking for a Slack alternative? Try chat, tasks and notes in one app',
    description: 'An honest comparison: when Agram is a good Slack alternative for small and growing teams that want chat, task management and shared notes together, and when it is not.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Slack is an excellent chat tool with a huge app ecosystem. Many small teams, though, use it alongside a separate task tracker and a separate notes app. Agram combines the three, so it fits teams who want fewer tools.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want tasks with owners and deadlines in the same app as your chat',
        'Your team works in several languages',
        'You need a capable free option while you grow',
        'You want your data hosted in India',
        'Some of your team are on slow or patchy connections',
      ] },
      { heading: 'Slack may suit you better if', list: [
        'You depend on many third-party integrations and bots',
        'You need shared channels with many external organisations',
        'Your company already runs its workflows on Slack',
      ] },
      { heading: 'Switching is gradual', paragraphs: [
        'You can start Agram with one project or one team, see whether it helps, and move more over when it does. There is no cost during early access.',
      ] },
    ],
    faqs: [
      ['Is Agram a free Slack alternative?', 'Agram is free during early access, with no automatic billing. See the pricing page for planned prices after early access.'],
      ['Does Agram replace Asana or Trello too?', 'For many small teams, yes: Agram has task boards, lists, calendars and timelines. Teams with complex portfolio planning may still want a dedicated tool.'],
    ],
  },
];
