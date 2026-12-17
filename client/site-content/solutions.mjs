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
    description: 'Assign tasks with owners, deadlines and priorities, see them on a board, list, calendar or timeline, and get reminders before they are due.',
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
    description: 'Agram works in 22 languages, from English, Hindi, Tamil and Bengali to Spanish, French and Vietnamese, and each person picks their own.',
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
    description: 'An honest comparison: when Agram suits small teams that want chat, task management and shared notes in one app, and when Slack is the better fit.',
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
  {
    slug: 'whatsapp-groups-for-work-alternative',
    title: 'Better than WhatsApp groups for work',
    h1: 'Running your team on WhatsApp groups? Here is a calmer way to work',
    description: 'Tasks get lost in the scroll of WhatsApp groups. Agram keeps team chat next to tasks with owners, deadlines and reminders. Free during early access.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Many teams start on WhatsApp because everyone already has it. It works until a request gets buried under fifty messages, nobody is sure who agreed to do it, and work chats spill into family time.',
    sections: [
      { heading: 'Where WhatsApp groups struggle at work', list: [
        'A request in chat has no owner or deadline, so it is easy to forget',
        'Important decisions disappear in long threads',
        'Personal and work messages share one inbox',
        'There is no simple view of what is done and what is pending',
      ] },
      { heading: 'What changes with Agram', paragraphs: [
        'You still chat in groups and one to one, with files and @mentions. But any message can become a task in one tap, with an owner who accepts it, a due date and reminders. The team board shows what is pending at a glance, and decisions live in shared notebooks instead of scrolling away.',
        'Inviting people is still easy: share a link or an invite code, including over WhatsApp.',
      ] },
      { heading: 'Keep WhatsApp for what it is good at', paragraphs: [
        'Agram does not replace your personal messaging. It gives work its own place, so evenings can stay quieter.',
      ] },
    ],
    faqs: [
      ['Can I invite my team from WhatsApp?', 'Yes. Share Agram’s invite link or code in your existing group, and people join in a minute.'],
      ['Does Agram work on cheap phones and slow networks?', 'Agram runs on Android 8 or newer and keeps working offline, syncing when the connection returns.'],
      ['Is it free?', 'Yes, during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'microsoft-teams-alternative',
    title: 'Microsoft Teams alternative for small teams',
    h1: 'A lighter Microsoft Teams alternative for small and growing teams',
    description: 'If Microsoft Teams feels heavy for a small team, Agram offers chat, tasks with owners and deadlines, and shared notes in a simpler app. An honest comparison.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Microsoft Teams is powerful, especially inside companies that already run on Microsoft 365. Small teams sometimes find it more than they need. Agram focuses on the daily loop: decide, assign, follow up.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want tasks with owners and deadlines in the same place as chat',
        'You do not need the wider Microsoft 365 suite',
        'Your team uses several languages',
        'You want a simple app that also works offline on Android',
      ] },
      { heading: 'Microsoft Teams may suit you better if', list: [
        'Your company already uses Microsoft 365, SharePoint and Outlook heavily',
        'You need large scheduled video meetings and webinars',
        'You need enterprise compliance tools that come with Microsoft 365',
      ] },
    ],
    faqs: [
      ['Does Agram run on Windows?', 'Yes. Agram is on the Microsoft Store for Windows 10 and 11, and also runs on Android and the web.'],
      ['Can we try it without moving everyone?', 'Yes. Start with one team or project and grow from there.'],
    ],
  },
  {
    slug: 'trello-alternative',
    title: 'Trello alternative with team chat',
    h1: 'A Trello alternative with chat and notes built in',
    description: 'Like Trello boards but want your team’s chat and notes next to the cards? Agram has boards, lists, calendars and timelines, plus chat and notebooks.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Trello made boards popular, and boards are a great way to see work move. Agram keeps the board and adds the conversations and notes that usually happen somewhere else.',
    sections: [
      { heading: 'What feels familiar', list: [
        'Board columns from To do to Done',
        'Cards with checklists, attachments, comments and due dates',
        'Drag and drop to move work forward',
      ] },
      { heading: 'What Agram adds', list: [
        'Team chat, where any message can become a task',
        'Assignees accept or decline work, so ownership is clear',
        'Reminders and optional alarms before deadlines',
        'Notebooks for plans and meeting notes',
        'An interface in 22 languages',
      ] },
      { heading: 'When Trello may be better', paragraphs: [
        'If your team relies on Trello’s Power-Ups and integrations, or only needs a board and nothing else, Trello may remain the simpler choice.',
      ] },
    ],
    faqs: [
      ['Does Agram have Kanban boards?', 'Yes. Every team gets a board, plus list, calendar and timeline views of the same tasks.'],
      ['Is Agram free like Trello’s free plan?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'asana-alternative',
    title: 'Simple Asana alternative',
    h1: 'A simpler Asana alternative with chat built in',
    description: 'Agram gives small teams Asana-style task assignment, deadlines and timelines, plus team chat and shared notes, without the setup. An honest comparison.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Asana is a strong work management tool for larger organisations. Small teams often need a faster start: assign work, talk about it, and see what is due.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want to start in minutes, without designing workflows first',
        'Your team discusses work in chat and wants that next to the tasks',
        'You need a free option during early access',
        'You work in a language other than English',
      ] },
      { heading: 'Asana may suit you better if', list: [
        'You manage portfolios, goals and complex dependencies across many teams',
        'You need advanced automation rules and many integrations',
      ] },
    ],
    faqs: [
      ['Does Agram have timelines?', 'Yes. Agram has a timeline view, plus board, list and calendar views.'],
      ['Can people decline a task?', 'Yes. Assignees can accept or decline with a reason, so nothing is silently dropped.'],
    ],
  },
  {
    slug: 'shared-notes-app-for-teams',
    title: 'Shared notes app for teams',
    h1: 'Shared notes for your team, right next to the work',
    description: 'Agram notebooks hold meeting notes, plans and how-to guides, shared with just you, chosen people or the whole team. Locked pages are end-to-end encrypted.',
    kicker: 'Notebooks', updated: '2026-12-13',
    intro: 'Notes are where decisions live. In Agram, they sit beside the tasks and chats they belong to, so nothing important lives in someone’s personal document.',
    sections: [
      { heading: 'Notebooks that fit how teams work', list: [
        'Pages with headings, checklists, tables, images and code snippets',
        'Templates for meeting notes, plans and guides',
        'Sharing with just you, chosen people or the whole team',
        'Search across notebooks, tasks and chats together',
      ] },
      { heading: 'Private when it needs to be', paragraphs: [
        'Lock a page with a passphrase and it is encrypted on your device before it is saved. Not even Agram can read it. Private notebooks stay private, even from team admins.',
      ] },
    ],
    faqs: [
      ['Can I turn a note into tasks?', 'Yes. Checklist items and decisions can become tasks with owners and dates.'],
      ['Who can see my notebook?', 'Only the people you choose: just you, chosen people, or the whole team.'],
    ],
  },
  {
    slug: 'task-reminder-app-with-alarms',
    title: 'Task reminder app with alarms',
    h1: 'Task reminders that actually get noticed',
    description: 'Reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a task is due, with alarms that ring on Windows and Android, so deadlines never slip quietly.',
    kicker: 'Reminders', updated: '2026-12-13',
    intro: 'A notification is easy to swipe away. For the deadlines that matter, Agram can ring an alarm until you respond, and remind you at the moments you choose.',
    sections: [
      { heading: 'Reminders your way', list: [
        'Remind 4 hours, 1 hour, 30 minutes or 5 minutes before a deadline',
        'Alarms with ringtones on Windows and Android',
        'My Day shows what is due today',
        'Daily digest of what needs attention',
      ] },
      { heading: 'For the whole team', paragraphs: [
        'When you assign a task, the owner gets the reminders too. Overdue and at-risk work stands out on the team board, so leads can help before it is too late.',
      ] },
    ],
    faqs: [
      ['Do reminders work when the app is closed?', 'Yes. On Windows and Android, Agram delivers reminders and alarms even when the app is closed.'],
      ['Can I snooze an alarm?', 'Yes. You can snooze, open the task or mark it done from the alarm.'],
    ],
  },
  {
    slug: 'for-small-businesses',
    title: 'Team app for small businesses',
    h1: 'The work app for small businesses that are growing fast',
    description: 'Assign work, follow up with staff, chat as a team and keep procedures in one place. Agram is free during early access on Windows, Android and the web.',
    kicker: 'Small businesses', updated: '2026-12-13',
    intro: 'In a small business, everyone does a bit of everything, and the owner often keeps the plan in their head. Agram puts it where the whole team can see it.',
    sections: [
      { heading: 'Built for busy owners and managers', list: [
        'Give work to staff with a deadline and know it was accepted',
        'See what is pending and overdue on one board',
        'Keep procedures and checklists in shared notebooks',
        'Set your working week and regional holidays',
        'Add your logo and colours',
      ] },
      { heading: 'Easy for every employee', paragraphs: [
        'Each person can use Agram in their own language and on their own phone, even with a weak connection. Simple mode keeps the screen uncluttered for people who just need their tasks.',
      ] },
    ],
    faqs: [
      ['How much does it cost?', 'Agram is free during early access. Planned prices after early access are on the pricing page.'],
      ['Can staff use it on Android phones?', 'Yes. Agram runs on Android 8 or newer and works offline.'],
    ],
  },
  {
    slug: 'for-agencies',
    title: 'Project and team app for agencies',
    h1: 'Keep every client project moving: Agram for agencies',
    description: 'Agencies use Agram to plan client projects, hand work between people, chat as a team and keep briefs and decisions in shared notes.',
    kicker: 'Agencies', updated: '2026-12-13',
    intro: 'Agencies juggle many clients, deadlines and hand-offs. Agram keeps each project’s tasks, conversations and briefs together, so the next person always knows what to do.',
    sections: [
      { heading: 'From brief to delivery', list: [
        'A project for each client, with tasks, files and notes',
        'Review status for work waiting on feedback',
        'Timeline view to spot clashing deadlines',
        'Clear hand-offs: owners accept or decline work',
        'Insights on finished and overdue work',
      ] },
      { heading: 'Briefs and decisions in one place', paragraphs: [
        'Write the brief in a notebook, link the tasks, and record client decisions as they happen. When someone joins halfway, they can catch up in minutes.',
      ] },
    ],
    faqs: [
      ['Can I keep clients separate?', 'Yes. Use a project for each client, or a separate team when you need fully separate data.'],
      ['Can I share work with clients?', 'Agram is designed for your internal team. Invite client contacts to a team only if you want them to see its work.'],
    ],
  },
  {
    slug: 'for-students-and-schools',
    title: 'Group project app for students and schools',
    h1: 'Group projects without the chaos: Agram for students',
    description: 'Students use Agram to split group project work, set deadlines, chat and keep shared notes. Free student early access, in 22 languages, on phones and laptops.',
    kicker: 'Students and education', updated: '2026-12-13',
    intro: 'Group projects go wrong when nobody knows who is doing what. Agram gives every part an owner and a date, and keeps the group chat and notes beside it.',
    sections: [
      { heading: 'Made for group work', list: [
        'Split the project into tasks, each with an owner and a due date',
        'Group chat with files and mentions',
        'Shared notebooks for research and drafts',
        'Reminders before each deadline',
        'Your own private space for personal study plans',
      ] },
      { heading: 'Free for students during early access', paragraphs: [
        'Student early access needs no proof. Use the same account for your own planning and for every group you join.',
      ] },
    ],
    faqs: [
      ['Is it safe for students?', 'Agram has no ads and does not sell data. Users under 18 should use it with a parent’s or school’s consent, as our privacy policy explains.'],
      ['Can teachers use it?', 'Yes. Teachers can create a team for a class or project group and invite students.'],
    ],
  },
  {
    slug: 'for-healthcare-teams',
    title: 'Team coordination app for clinics and care teams',
    h1: 'Coordinate your clinic’s daily work in one place',
    description: 'Clinics and care teams use Agram for staff task hand-offs, shift notes, procedures and team chat. It coordinates staff work; it does not store patient records.',
    kicker: 'Healthcare teams', updated: '2026-12-13',
    intro: 'Busy clinics depend on clear hand-offs between people and shifts. Agram helps teams coordinate the operational side of care: who is doing what, by when, and how.',
    sections: [
      { heading: 'Clear hand-offs between shifts', list: [
        'Assign follow-ups with owners and deadlines',
        'Reminders and alarms for time-critical tasks',
        'Shared notebooks for procedures and checklists',
        'Team chat for quick coordination',
      ] },
      { heading: 'Important: not a medical record system', paragraphs: [
        'Agram is a coordination tool. Do not store patient health records or other sensitive health data in it unless your organisation has assessed that this meets your legal obligations. Use your clinical system for patient records.',
      ] },
    ],
    faqs: [
      ['Is Agram a hospital management system?', 'No. Agram coordinates staff work and communication. Use dedicated clinical software for patient records.'],
      ['Where is data stored?', 'Agram’s servers are in India (AWS Mumbai), with daily encrypted backups.'],
    ],
  },
  {
    slug: 'notion-alternative',
    title: 'Notion alternative for team tasks and chat',
    h1: 'A Notion alternative when your team needs tasks and chat, not just pages',
    description: 'Notion is great for documents. If your team also needs assigned tasks with reminders and team chat, Agram puts all three in one simpler app.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Notion is a flexible workspace for documents and databases. Many teams end up building their own task system in it, then keep chatting somewhere else. Agram starts with tasks and chat, and keeps notes beside them.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want tasks with owners, deadlines and reminders without building a database first',
        'Your team chats about the work and wants that next to the tasks',
        'You want alarms on Windows and Android for important deadlines',
        'Your team works in several languages',
      ] },
      { heading: 'Notion may suit you better if', list: [
        'Your main need is a wiki or a large knowledge base',
        'You rely on custom databases, formulas and many page templates',
      ] },
      { heading: 'Notes still matter', paragraphs: [
        'Agram notebooks hold meeting notes, plans and guides with templates and sharing, and locked pages are end-to-end encrypted. They are simpler than Notion pages by design, so the whole team actually uses them.',
      ] },
    ],
    faqs: [
      ['Can Agram replace Notion?', 'For teams that mainly use Notion for tasks and meeting notes, often yes. For large wikis and custom databases, Notion is the stronger tool.'],
      ['Is Agram free?', 'Yes, during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'clickup-alternative',
    title: 'Simpler ClickUp alternative',
    h1: 'A simpler ClickUp alternative your whole team can learn in a day',
    description: 'ClickUp does a lot. If your team wants the essentials (tasks, boards, reminders, chat and notes) without the setup, Agram is a calmer choice.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'ClickUp aims to do everything, which suits teams that want deep customisation. Agram does fewer things and makes them easy, so new people are productive on their first day.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'Your team found ClickUp’s settings and views overwhelming',
        'You want a free option during early access',
        'You need an interface in your team’s own languages',
        'You want it to keep working offline on Android',
      ] },
      { heading: 'ClickUp may suit you better if', list: [
        'You need custom fields, automations and dashboards across many teams',
        'You depend on its integrations',
      ] },
    ],
    faqs: [
      ['Does Agram have boards and timelines?', 'Yes: board, list, calendar and timeline views of the same tasks.'],
      ['Can I try it with one project?', 'Yes. Create a team, invite a few people and run one project before moving more over.'],
    ],
  },
  {
    slug: 'zoho-cliq-alternative',
    title: 'Zoho Cliq alternative with tasks built in',
    h1: 'Looking beyond Zoho Cliq? Team chat with tasks and notes built in',
    description: 'Zoho Cliq is a solid team chat inside Zoho. Agram combines chat with assigned tasks, reminders and shared notes in one app, in 22 languages.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Zoho Cliq works well for companies already running on Zoho apps. Teams that just want chat and task follow-up in one place, without a suite, may find Agram simpler.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want a message to become a task with an owner in one tap',
        'You do not use, or do not need, the wider Zoho suite',
        'Your team prefers working in Hindi, Tamil, Bengali or another Indian language',
        'You want your data hosted in India',
      ] },
      { heading: 'Zoho Cliq may suit you better if', list: [
        'Your company runs on Zoho CRM, Zoho Projects and other Zoho apps',
        'You need its bots and Zoho integrations',
      ] },
    ],
    faqs: [
      ['Is Agram an Indian product?', 'Agram is made by QueroCura and its servers are in India (AWS Mumbai). It is used in many languages.'],
      ['Is it free?', 'Yes, during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'google-chat-alternative',
    title: 'Google Chat alternative with tasks and notes',
    h1: 'A Google Chat alternative that keeps tasks and decisions with the conversation',
    description: 'Google Chat works well inside Workspace. Agram adds assigned tasks with reminders, boards and shared notes to team chat, on Windows, Android and the web.',
    kicker: 'Comparison', updated: '2026-12-13',
    intro: 'Google Chat is convenient if your company lives in Google Workspace. Teams that need clear task ownership and follow-up alongside chat often add a separate tool. Agram brings both together.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want chat and tasks with owners and deadlines in one app',
        'Your team includes people without Google Workspace accounts',
        'You want offline use and alarms for deadlines',
      ] },
      { heading: 'Google Chat may suit you better if', list: [
        'Your company is all-in on Google Workspace and its admin controls',
        'You mostly need chat and video meetings',
      ] },
      { heading: 'Sign in with Google', paragraphs: [
        'You can create your Agram account with Google in one click, so switching does not mean another password.',
      ] },
    ],
    faqs: [
      ['Can I sign in to Agram with my Google account?', 'Yes, on the web you can sign up and sign in with Google.'],
      ['Does Agram replace Google Docs?', 'Agram notebooks cover team notes, plans and guides. For long formatted documents you may still prefer Docs.'],
    ],
  },
  {
    slug: 'monday-alternative',
    title: 'monday.com alternative for small teams',
    h1: 'A monday.com alternative with team chat and notes built in',
    description: 'monday.com is a flexible work platform. If your team wants assigned tasks, boards, reminders, chat and notes without building it all first, Agram is simpler.',
    kicker: 'Comparison', updated: '2026-12-14',
    intro: 'monday.com can be shaped into almost any workflow, with boards, dashboards and automations. That flexibility suits teams with someone to set it up. Smaller teams often want the essentials ready on day one, with the conversation about the work in the same place. That is what Agram is for.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want tasks with owners, deadlines and reminders working on the first day',
        'You want team chat and shared notes next to the tasks, not in another app',
        'Your team works in several languages, including Indian languages',
        'You want your data hosted in India',
        'You want a capable free option while you grow',
      ] },
      { heading: 'monday.com may suit you better if', list: [
        'You need custom dashboards across many departments',
        'You rely on a large marketplace of apps and automations',
        'You have someone whose job is to design and maintain your workflows',
      ] },
      { heading: 'Moving over a little at a time', paragraphs: [
        'Start Agram with one team or one project. Boards, lists, calendars and timelines work the way most people expect, and anyone can turn a chat message into a task. Move more over once it helps.',
      ] },
    ],
    faqs: [
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing. Planned prices after early access are on the pricing page.'],
      ['Does Agram have boards like monday.com?', 'Yes. Tasks can be seen as a board by status, a list, a calendar or a timeline, with owners, due dates, priorities and checklists.'],
    ],
  },
  {
    slug: 'jira-alternative-for-business-teams',
    title: 'Jira alternative for business teams',
    h1: 'A Jira alternative for teams that are not writing software',
    description: 'Jira is built for software teams. Marketing, operations, sales and support teams can use Agram for tasks, boards, reminders, team chat and notes instead.',
    kicker: 'Comparison', updated: '2026-12-14',
    intro: 'Jira is a strong tool for software development, with issues, sprints and detailed workflows. Teams outside engineering often find it more than they need. Agram gives them clear tasks with owners and deadlines, a board to see progress, and team chat and notes in the same app.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'Your team plans campaigns, operations, events or client work rather than code',
        'You want tasks people understand without training',
        'You want to discuss work in chat and turn any message into a task',
        'Your team includes people on Android phones and Windows PCs',
      ] },
      { heading: 'Jira may suit you better if', list: [
        'You run sprints, story points and release planning',
        'You need custom issue types and strict workflow rules',
        'Your engineers already track everything in Jira',
      ] },
      { heading: 'Working next to your engineers', paragraphs: [
        'Agram can post GitHub and GitLab events, such as merged pull requests, new releases and failed builds, into a team chat. Business teams see what shipped without opening the engineering tools.',
      ] },
    ],
    faqs: [
      ['Can Agram replace Jira for a software team?', 'For a very small team, it may. Larger engineering teams that depend on sprints and detailed workflows usually keep Jira and use Agram for everyone around them.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'basecamp-alternative',
    title: 'Basecamp alternative with boards and reminders',
    h1: 'A Basecamp alternative with task boards, reminders and 22 languages',
    description: 'Basecamp organises work by project. Agram adds task boards, timelines, reminders with alarms and 22 interface languages, with team chat and notes alongside.',
    kicker: 'Comparison', updated: '2026-12-14',
    intro: 'Basecamp keeps each project in one place, with to-dos, message boards, schedules and docs. Agram shares that idea of fewer tools, and adds views and follow-up that many growing teams ask for: boards and timelines, reminders before deadlines, and an interface in the language each person prefers.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want boards, calendars and timelines as well as lists',
        'You want reminders and alarms before a deadline, on Windows and Android',
        'People on your team prefer to work in Hindi, Tamil, Spanish or another language',
        'You want to see who has too much on their plate',
      ] },
      { heading: 'Basecamp may suit you better if', list: [
        'You prefer its calm, project-by-project way of working exactly as it is',
        'You work mostly with clients inside each project',
      ] },
      { heading: 'Keep what works', paragraphs: [
        'Agram notebooks hold plans, briefs and decisions, and every team chat sits next to its tasks. Teams moving from Basecamp usually start with one project and bring the rest over when it feels right.',
      ] },
    ],
    faqs: [
      ['Does Agram have message boards?', 'Agram uses team chat, group chats and threaded replies for discussion, and notebooks for longer write-ups that should stay put.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'todoist-for-teams-alternative',
    title: 'Todoist alternative for teams',
    h1: 'Outgrowing a personal to-do app? A Todoist alternative built for teams',
    description: 'Todoist is a great personal to-do list. When a team needs owners, deadlines, accepted tasks, chat and shared notes in one place, Agram is built for that.',
    kicker: 'Comparison', updated: '2026-12-14',
    intro: 'Todoist is one of the best ways to manage your own tasks, and it can share projects. As a team grows, people need to know who owns what, whether a task was accepted, and where it was discussed. Agram starts from the team: tasks, chat and notes together.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You hand out work and want people to accept or decline it',
        'You want reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a deadline',
        'You want a team board, workload and insights, not only lists',
        'You want the conversation about each task in the same app',
      ] },
      { heading: 'Todoist may suit you better if', list: [
        'You mainly manage your own tasks',
        'You love its quick-add shortcuts and personal filters',
      ] },
      { heading: 'Your own day still matters', paragraphs: [
        'My Day and focus mode in Agram show just your work for today, so the personal side of a to-do list is still there inside the team app.',
      ] },
    ],
    faqs: [
      ['Can I use Agram on my own?', 'Yes. You can keep a personal space for your own tasks and notes, and invite your team when you are ready.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'kanban-board-app',
    title: 'Kanban board app for teams, free to start',
    h1: 'A kanban board app where every card has an owner and a deadline',
    description: 'See your team’s work on a kanban board, then switch to a list, calendar or timeline of the same tasks. Owners, deadlines, reminders and chat built in.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'A kanban board shows at a glance what is waiting, what is in progress and what is done. Agram’s board is one view of your team’s tasks, so the card you drag is the same task with its owner, deadline, checklist and conversation.',
    sections: [
      { heading: 'What the board gives you', list: [
        'Columns by status, so you can drag a card from To do to Done',
        'Owner, due date, priority and progress on every card',
        'Overdue, at risk and blocked work that stands out',
        'The same tasks as a list, a calendar or a timeline, one tap away',
        'Filters by project, person and priority',
      ] },
      { heading: 'A board that stays honest', paragraphs: [
        'Boards go stale when cards have no owner. In Agram, the person a task is given to accepts it or declines it with a reason, so every card on the board is work someone has actually taken on.',
      ] },
      { heading: 'Talk about the card on the card', paragraphs: [
        'Each task has its own comments and attachments, and any chat message can become a task. The discussion and the work stay together instead of being split across two apps.',
      ] },
    ],
    faqs: [
      ['Is Agram a free kanban board?', 'Yes. Agram is free during early access, with no automatic billing and no limit on boards or cards.'],
      ['Can I use the board on my phone?', 'Yes. The board works on Android, Windows and in any modern browser.'],
    ],
  },
  {
    slug: 'to-do-list-app-for-teams',
    title: 'Shared to-do list app for teams',
    h1: 'A shared to-do list your whole team can see and trust',
    description: 'A to-do list for teams: give each item an owner and a deadline, get reminders before it is due, and see what everyone is doing today in My Day.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'A personal to-do list works until other people are involved. Then you need to know who has which item, whether they agreed to it and when it will be done. Agram turns the to-do list into something a team can share.',
    sections: [
      { heading: 'From personal list to team list', list: [
        'A personal space for your own to-dos, and team spaces for shared work',
        'Quick add that understands “call supplier tomorrow 4pm”',
        'Owners, due dates and priorities on every item',
        'Daily, weekly and monthly repeating to-dos',
        'Checklists inside a to-do for the smaller steps',
      ] },
      { heading: 'Start each day with My Day', paragraphs: [
        'My Day gathers what is due for you today across every team you belong to, so you do not have to check several lists. Finish an item and it leaves the list.',
      ] },
      { heading: 'Reminders that get noticed', paragraphs: [
        'Choose reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a deadline. On Windows and Android an alarm can ring until you respond.',
      ] },
    ],
    faqs: [
      ['Can I keep private to-dos?', 'Yes. Your personal space is only yours, and team tasks live in the team’s space.'],
      ['Does it work offline?', 'Yes. You can add and tick off to-dos without a connection, and Agram syncs when you are back online.'],
    ],
  },
  {
    slug: 'focus-timer-pomodoro-app',
    title: 'Focus timer app with tasks and lofi music',
    h1: 'A focus timer that starts from the task you need to finish',
    description: 'Start a 25-minute focus session from any task, take a 5-minute break when it ends, and play lofi music while you work. Built into Agram’s task app.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'The Pomodoro technique is simple: work on one thing for 25 minutes, then take a short break. Agram builds it into your tasks, so you choose what to work on and start the timer in the same place.',
    sections: [
      { heading: 'How focus mode works', list: [
        'Open a task and start focus mode',
        'Work for 25 minutes, or a length you choose',
        'When the timer ends, Agram suggests a 5-minute break',
        'Play lofi music in the background if it helps you concentrate',
        'Time spent can be recorded on the task',
      ] },
      { heading: 'Why a timer tied to tasks helps', paragraphs: [
        'Standalone timers make it easy to start a session without deciding what it is for. Starting from a task means you begin with one clear goal, and the time you put in is counted against that work.',
      ] },
      { heading: 'Learn the method', paragraphs: [
        'Our guide to the Pomodoro technique explains how to plan sessions, what to do in breaks and how to handle interruptions.',
      ] },
    ],
    faqs: [
      ['Is there a free Pomodoro timer in Agram?', 'Yes. Focus mode is part of Agram, which is free during early access.'],
      ['Can I change the session length?', 'Yes. 25 minutes is the default, and you can choose another length.'],
    ],
  },
  {
    slug: 'time-tracking-for-tasks',
    title: 'Time tracking for tasks, built into your to-dos',
    h1: 'Track time on the task itself, not in another app',
    description: 'Record time against each task as you work, including focus sessions, so your team sees where the hours went without a separate timesheet app.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Time tracking is most accurate when it happens where the work is. In Agram you log time on the task you are working on, so there is no second app to open and no list of tasks to keep in sync.',
    sections: [
      { heading: 'What you can do', list: [
        'Record time on any task',
        'Count focus mode sessions towards the task',
        'See time alongside status, owner and deadline',
        'Export task data to CSV for invoices or reports',
      ] },
      { heading: 'Useful for agencies and freelancers', paragraphs: [
        'If you bill by the hour, time recorded on client tasks gives you a clear record to build an invoice from. If you do not bill, it still shows which work takes longer than planned.',
      ] },
    ],
    faqs: [
      ['Does Agram have a timesheet?', 'Agram records time against tasks rather than in a separate timesheet, so the time and the work stay together.'],
      ['Is time tracking free?', 'Yes, it is included in team workspaces during early access.'],
    ],
  },
  {
    slug: 'recurring-tasks-app',
    title: 'Recurring tasks app for daily and weekly work',
    h1: 'Recurring tasks that come back on time, every time',
    description: 'Set tasks to repeat daily, weekly or monthly, with an owner and a reminder each time. Agram creates the next one when the last is done.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Every team has work that repeats: the Monday report, the monthly invoice run, the daily stock check. Agram lets you set it up once, so nobody has to remember to create it again.',
    sections: [
      { heading: 'Set it once', list: [
        'Repeat tasks every day, every week or every month',
        'Keep the same owner, checklist and priority each time',
        'Get a reminder before each one is due',
        'See upcoming repeats on the calendar',
      ] },
      { heading: 'Good uses for recurring tasks', list: [
        'Weekly team updates and reports',
        'Monthly billing, payroll checks and reconciliations',
        'Daily opening and closing checklists',
        'Regular maintenance and inspections',
      ] },
    ],
    faqs: [
      ['Can a recurring task have a checklist?', 'Yes. The checklist comes back with each new copy of the task.'],
      ['Is this free?', 'Daily, weekly and monthly repeats are free during early access.'],
    ],
  },
  {
    slug: 'team-calendar-app',
    title: 'Team calendar app for deadlines and events',
    h1: 'A team calendar that shows deadlines and the work behind them',
    description: 'See every task deadline and event on a shared team calendar, and subscribe from Google Calendar, Outlook or Apple Calendar with a private link.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'A team calendar should answer one question quickly: what is due, and when? In Agram the calendar is a view of your tasks, so every date on it is linked to an owner and the work to be done.',
    sections: [
      { heading: 'What is on the calendar', list: [
        'Task deadlines and date ranges for the whole team',
        'Filters by person and project',
        'Drag a task to a new day to move its deadline',
        'Repeating tasks shown where they fall',
      ] },
      { heading: 'Keep using your own calendar', paragraphs: [
        'Each person gets a private calendar link. Add it to Google Calendar, Outlook or Apple Calendar and your Agram deadlines appear next to your meetings.',
      ] },
    ],
    faqs: [
      ['Can I see Agram in Google Calendar?', 'Yes. Subscribe to your private Agram calendar link from Google Calendar, Outlook or Apple Calendar.'],
      ['Is the team calendar free?', 'Yes, during early access.'],
    ],
  },
  {
    slug: 'ai-productivity-app-mcp',
    title: 'AI productivity app that works with your assistant',
    h1: 'Let your AI assistant work inside your tasks, chats and notes',
    description: 'Agram has a built-in MCP server, so Claude, ChatGPT, Cursor and other assistants can read and update your tasks, chats and notes with your permissions.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Most AI features are a chat box bolted onto an app. Agram takes a different approach: it lets the AI assistant you already use connect to your workspace through the Model Context Protocol (MCP), and act as you, within your permissions.',
    sections: [
      { heading: 'What your assistant can do', list: [
        'Plan your day from what is due and overdue',
        'Create, update and assign tasks',
        'Summarise a busy chat and pull out decisions',
        'Search and write in shared notebooks',
      ] },
      { heading: 'Safe by design', paragraphs: [
        'The assistant signs in as you and can only see what you can see. Every change it makes is recorded in your team’s audit log, and you can disconnect it at any time.',
      ] },
      { heading: 'Works with the tools you have', paragraphs: [
        'Any assistant that supports MCP can connect. You do not need a separate AI subscription from Agram.',
      ] },
    ],
    faqs: [
      ['What is MCP?', 'The Model Context Protocol is an open standard that lets AI assistants connect to apps and use them on your behalf.'],
      ['Which assistants work with Agram?', 'Any assistant that supports MCP, including Claude, ChatGPT and Cursor.'],
    ],
  },
  {
    slug: 'team-chat-with-video-calls',
    title: 'Team chat with voice and video calls',
    h1: 'Team chat with voice and video calls, next to your tasks',
    description: 'Start a voice or video call from any Agram chat for up to 8 people, with a data saver for slow connections. Chat, tasks and notes stay one tap away.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Some things are faster to say than to type. Agram lets you start a call from the chat you are already in, so you do not need a separate meeting link for a quick conversation.',
    sections: [
      { heading: 'Calls in Agram', list: [
        'Voice and video calls from any group or direct chat',
        'Up to 8 people on a call',
        'A data saver mode for slow or mobile connections',
        'Works on Windows, Android and the web',
      ] },
      { heading: 'After the call', paragraphs: [
        'Write the decisions in a shared notebook, or turn them into tasks with owners and deadlines from the same chat. The follow-up happens where the call started.',
      ] },
    ],
    faqs: [
      ['How many people can join a call?', 'Up to 8 people.'],
      ['Do calls cost extra?', 'No. Calls are part of Agram, which is free during early access.'],
    ],
  },
  {
    slug: 'team-wiki-software',
    title: 'Team wiki and knowledge base software',
    h1: 'A team wiki that sits next to the work it describes',
    description: 'Write how-to guides, policies and project notes in shared notebooks, organise them in databases, and link them to the tasks and chats they belong to.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'A team wiki is only useful if people find it when they need it. Agram keeps your knowledge base in the same app as your tasks and chats, so the answer is a search away instead of in a tool nobody opens.',
    sections: [
      { heading: 'Notebooks for your knowledge', list: [
        'Rich pages for guides, policies and project notes',
        'Templates for how-to guides (SOPs), meeting notes, project briefs and more',
        'Databases with table, board, list, gallery and calendar views',
        'Search across notebooks, tasks and chats together',
      ] },
      { heading: 'Keep it current', paragraphs: [
        'Because notebooks sit next to the work, it is easy to link a guide from a task or a chat, and to update it when a process changes.',
      ] },
    ],
    faqs: [
      ['Can I build a database in Agram?', 'Yes. Notebook databases have table, board, list, gallery and calendar views.'],
      ['Is there a template for SOPs?', 'Yes. Agram includes a how-to guide template for standard operating procedures.'],
    ],
  },
  {
    slug: 'workload-management-tool',
    title: 'Workload management tool for small teams',
    h1: 'See who has too much on before deadlines slip',
    description: 'Agram’s workload view compares each person’s estimated task hours with their available hours for the week, so you can spot overload before deadlines slip.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Deadlines are usually missed because one person has too much, not because the team is slow. Agram shows each person’s workload so a manager can move work before it piles up.',
    sections: [
      { heading: 'What the workload view shows', list: [
        'Each person’s available hours for the week, which they or a manager can set',
        'The estimated hours of the tasks scheduled for them that week',
        'Tasks with no estimate or no date, so nothing hides from the plan',
        'Any week ahead, so you can plan before it starts',
      ] },
      { heading: 'Rebalance in a few taps', paragraphs: [
        'Reassign a task from the person who is overloaded to someone with room. They can accept it, and the change is visible to everyone.',
      ] },
    ],
    faqs: [
      ['Is workload management free?', 'Yes, during early access.'],
      ['Does it work for small teams?', 'Yes. It is designed for teams of a few people up to a few hundred.'],
    ],
  },
  {
    slug: 'offline-task-management-app',
    title: 'Offline task management app that syncs later',
    h1: 'A task app that keeps working when the internet does not',
    description: 'Agram keeps a copy of your tasks, chats and notes on your device. Work offline on a site, in transit or with patchy signal, and it syncs when you reconnect.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Field teams, site staff and anyone on a train know that the internet is not always there. Agram is built to keep working offline, so a weak signal does not stop the work.',
    sections: [
      { heading: 'What works offline', list: [
        'Reading and updating your tasks',
        'Ticking off checklists',
        'Changes are sent automatically when you reconnect',
      ] },
      { heading: 'Light on data', paragraphs: [
        'Voice and video calls have a data saver mode for slow connections, and the Android app runs on the phones your team already has.',
      ] },
    ],
    faqs: [
      ['Does Agram work without internet?', 'Yes. You can keep working offline and Agram syncs your changes when you are back online.'],
      ['Which devices support offline use?', 'Android, Windows and the web app in a modern browser.'],
    ],
  },
  {
    slug: 'employee-task-tracker',
    title: 'Employee task tracker for managers',
    h1: 'An employee task tracker that shows progress, not just activity',
    description: 'Give staff clear tasks with deadlines, see who accepted them, track progress and overdue work, and get updates without chasing people in chat.',
    kicker: 'Feature', updated: '2026-12-17',
    intro: 'Managers need to know whether work is on track without asking every hour. Agram gives each person clear tasks and shows their progress, so check-ins are about problems, not status.',
    sections: [
      { heading: 'Track the work, not the person', list: [
        'Assign tasks with owners, deadlines and priority',
        'See who accepted or declined each task',
        'Progress, overdue and blocked work in one view',
        'A weekly workload view to spot overload',
        'An audit log of changes to tasks',
      ] },
      { heading: 'Fair and transparent', paragraphs: [
        'Agram tracks tasks, not screens or keystrokes. Everyone can see the same information about the work they share, and private chats stay private.',
      ] },
    ],
    faqs: [
      ['Does Agram monitor employees’ screens?', 'No. Agram tracks tasks and their progress, not screens, keystrokes or location.'],
      ['Can staff use it on their phones?', 'Yes, on Android, Windows and the web.'],
    ],
  },
  {
    slug: 'taskade-alternative',
    title: 'Taskade alternative with team chat and alarms',
    h1: 'A Taskade alternative for teams that want clear owners and deadlines',
    description: 'Taskade mixes outlines, tasks and AI agents. Agram keeps it simpler: tasks with owners, deadlines and alarms, team chat, notes and calls, in 22 languages.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Taskade is a flexible workspace built around outlines, projects and AI agents. Some teams love that freedom. Others want a plainer answer to “who is doing what, by when”, with the conversation next to it. Agram is built for the second kind of team.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want every task to have one owner, a deadline and reminders before it is due',
        'You want people to accept or decline work they are given',
        'You want team chat with voice and video calls in the same app',
        'Some of your team prefer Hindi, Tamil, Bengali or another Indian language',
        'You want your AI assistant to work in your tasks through MCP, with your permissions',
      ] },
      { heading: 'Taskade may suit you better if', list: [
        'You think in outlines and mind maps',
        'You want AI agents to generate and run whole projects for you',
      ] },
      { heading: 'Bring your own AI', paragraphs: [
        'Agram does not ask you to adopt a new AI. Connect Claude, ChatGPT, Cursor or another assistant to Agram’s MCP server and it can read and update your tasks, chats and notebooks as you, and every change appears in the team’s audit log.',
      ] },
    ],
    faqs: [
      ['Does Agram have AI features?', 'Agram connects to the AI assistant you already use through its built-in MCP server, so the assistant can plan your day, update tasks and summarise chats with your permissions.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'flock-alternative',
    title: 'Flock alternative with tasks and notes built in',
    h1: 'A Flock alternative that keeps tasks, chat and notes together',
    description: 'Flock is a focused team messenger. Agram pairs team chat and calls with tasks that have owners and deadlines, shared notebooks and 22 interface languages.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Flock is a fast, simple team messenger. Many teams that use a messenger also keep a separate task tracker and a separate place for notes. Agram brings the three together so a message can become a task in one tap and the decision lands in a shared notebook.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'Requests in chat keep getting lost and you want them to become tasks with owners',
        'You want boards, lists and a calendar for your team’s work',
        'Your team works in English and Indian languages side by side',
        'You want your data hosted in India',
      ] },
      { heading: 'Flock may suit you better if', list: [
        'You only need a messenger and already have a task tool you like',
        'Your team relies on integrations built specifically for Flock',
      ] },
      { heading: 'Try it on one team first', paragraphs: [
        'Start with the team whose requests most often get lost in chat. If follow-ups improve, bring the rest of the company over. Agram is free during early access.',
      ] },
    ],
    faqs: [
      ['Can Agram replace a team messenger?', 'Yes. Agram has team-wide chat, group chats, direct messages, mentions, files, replies and voice and video calls for up to 8 people.'],
      ['Does Agram work on Android and Windows?', 'Yes, with apps for Android and Windows, and the web app in any modern browser.'],
    ],
  },
  {
    slug: 'bitrix24-alternative',
    title: 'Bitrix24 alternative that is simpler to start',
    h1: 'A simpler Bitrix24 alternative for small teams',
    description: 'Bitrix24 bundles CRM, sites and much more. If your team mainly needs tasks, team chat, notes and reminders that work on day one, Agram is a lighter choice.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Bitrix24 is a large suite: CRM, sales pipelines, websites, contact centre, tasks and chat. That breadth helps companies that use most of it. Small teams that mainly need to hand out work and talk about it often find a smaller app easier to start and keep using.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You mainly need tasks with owners, deadlines and reminders, plus team chat and notes',
        'You want new staff to understand the app without training',
        'You want alarms for deadlines on Windows and Android',
        'You want a clean interface in Hindi, Tamil, Marathi or another language',
      ] },
      { heading: 'Bitrix24 may suit you better if', list: [
        'You need a CRM and sales pipeline in the same product',
        'You want to build your website and online store in the same suite',
      ] },
      { heading: 'Keep your other tools', paragraphs: [
        'Agram sends signed webhooks and has an API, so a CRM or form tool you already use can create tasks or post updates into a team chat through Zapier, Make or n8n.',
      ] },
    ],
    faqs: [
      ['Does Agram include a CRM?', 'No. Agram focuses on tasks, team chat and notes, and connects to other tools through webhooks and its API.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'zoho-projects-alternative',
    title: 'Zoho Projects alternative with team chat built in',
    h1: 'A Zoho Projects alternative with chat and notes in the same app',
    description: 'Zoho Projects fits teams inside Zoho. Agram puts project tasks, boards, a calendar, team chat with calls and shared notes in one app, free during early access.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Zoho Projects is a capable project tool, and works best alongside the rest of Zoho’s apps. Teams that do not live in Zoho, or that want chat and notes in the same window as their tasks, often look for one app that covers all three.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want project tasks, team chat and meeting notes in one place',
        'You want a board, a list and a calendar of the same tasks',
        'Your team includes people on phones with patchy connections',
        'You want each person to pick their own interface language',
      ] },
      { heading: 'Zoho Projects may suit you better if', list: [
        'Your company runs on Zoho One and wants everything in that suite',
        'You need detailed Gantt dependencies and resource planning',
      ] },
      { heading: 'Moving projects over', paragraphs: [
        'Agram can import tasks from a CSV file, so you can bring an active project across and keep the old one for reference.',
      ] },
    ],
    faqs: [
      ['Can I import tasks into Agram?', 'Yes. You can import tasks from a CSV file exported from another tool.'],
      ['Does Agram work offline?', 'Yes. You can keep working without a connection and Agram syncs when you are back online.'],
    ],
  },
  {
    slug: 'microsoft-planner-alternative',
    title: 'Microsoft Planner alternative with chat and alarms',
    h1: 'A Microsoft Planner alternative with chat, notes and deadline alarms',
    description: 'Planner works inside Microsoft 365. Agram gives any team boards, owners, deadlines, reminders with alarms, chat and notes, without a Microsoft 365 account.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Microsoft Planner is a natural choice when everyone already has Microsoft 365. Teams with people outside that setup, or that want tasks, chat and notes in one app on Windows, Android and the web, often prefer something standalone.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'Not everyone on your team has a Microsoft 365 account',
        'You want reminders that ring like an alarm before a deadline',
        'You want people to accept or decline the tasks they are given',
        'You want the chat about a task right next to it',
      ] },
      { heading: 'Planner may suit you better if', list: [
        'Your company is standardised on Microsoft 365 and Teams',
        'You need Microsoft’s admin and compliance controls across every app',
      ] },
      { heading: 'It runs on Windows too', paragraphs: [
        'Agram is on the Microsoft Store for Windows 10 and 11, with alarms and notifications that work like a native app.',
      ] },
    ],
    faqs: [
      ['Is there an Agram app for Windows?', 'Yes, Agram is available on the Microsoft Store for Windows 10 and Windows 11.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'google-tasks-alternative',
    title: 'Google Tasks alternative for teams',
    h1: 'Outgrowing Google Tasks? A shared task app for the whole team',
    description: 'Google Tasks is a simple personal list. When your team needs shared tasks with owners, deadlines, reminders, a board, chat and notes, Agram is built for it.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Google Tasks is a quick personal to-do list next to Gmail and Calendar. It is not designed for handing work to other people and following it up. When a team starts sharing work, it needs owners, status and a place to discuss each task.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You hand tasks to other people and need to see whether they accepted them',
        'You want a shared board and calendar for the team',
        'You want reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a deadline',
        'You want to sign in with your Google account',
      ] },
      { heading: 'Google Tasks may suit you better if', list: [
        'You only keep a personal list and want it inside Gmail',
      ] },
      { heading: 'Your calendar still works', paragraphs: [
        'Agram gives you a private calendar link, so your Agram deadlines and events show in Google Calendar next to everything else.',
      ] },
    ],
    faqs: [
      ['Can I see Agram tasks in Google Calendar?', 'Yes. Agram gives each person a private calendar feed that Google Calendar, Outlook and Apple Calendar can subscribe to.'],
      ['Can I sign in with Google?', 'Yes, on the web you can sign up and sign in with your Google account.'],
    ],
  },
  {
    slug: 'wrike-alternative',
    title: 'Wrike alternative for small and growing teams',
    h1: 'A Wrike alternative that small teams can set up in minutes',
    description: 'Wrike is built for large organisations with complex workflows. Agram gives small teams tasks, boards, a calendar, chat and notes that work on day one.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Wrike offers deep project planning, custom workflows and reporting for large organisations. Smaller teams often need far less: clear owners and deadlines, a board to see progress, and a place to talk about the work.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want to start this afternoon, without an admin project first',
        'You want chat, calls and shared notes in the same app as tasks',
        'You want workload views that show who has too much on',
        'You want a capable free option while you grow',
      ] },
      { heading: 'Wrike may suit you better if', list: [
        'You run portfolios of projects with detailed dependencies',
        'You need enterprise reporting across many departments',
      ] },
      { heading: 'Simple, not basic', paragraphs: [
        'Agram has custom task fields, recurring tasks, workflows that run when something changes, an audit log and roles, so it grows with you without asking you to configure everything up front.',
      ] },
    ],
    faqs: [
      ['Does Agram have custom fields?', 'Yes. Teams can add their own fields to tasks, such as a client, a cost or a stage.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'discord-for-work-alternative',
    title: 'Discord for work alternative with tasks',
    h1: 'Using Discord for work? Try chat and calls with tasks built in',
    description: 'Discord is great for communities. For work, Agram adds tasks with owners and deadlines, shared notes and reminders to team chat and voice and video calls.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Plenty of small teams and student groups run their work on Discord because the voice channels and chat are excellent. What it does not give you is a way to assign work, set deadlines and see what is done. Agram keeps the chat and calls and adds the work.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want any message to become a task with an owner and a deadline',
        'You want a board of what is in progress, blocked and done',
        'You want shared notes for plans and decisions',
        'You want a tool that looks professional to clients and new hires',
      ] },
      { heading: 'Discord may suit you better if', list: [
        'You run a public community rather than a work team',
        'You depend on bots built for Discord servers',
      ] },
      { heading: 'Alerts can follow you', paragraphs: [
        'Tools that post to a Discord-style webhook can post into an Agram chat, so build alerts and monitoring messages arrive where your team talks.',
      ] },
    ],
    faqs: [
      ['Does Agram have voice and video calls?', 'Yes. You can start a voice or video call from any chat, for up to 8 people, with a data saver for slow connections.'],
      ['Is Agram good for student group projects?', 'Yes. Students use Agram to split group work, set deadlines and keep notes together, free during early access.'],
    ],
  },
  {
    slug: 'for-field-teams',
    title: 'Task app for field teams and site staff',
    h1: 'A task app for field teams that works where the signal does not',
    description: 'Give site and field staff clear tasks with checklists and deadlines on their phones, keep working offline, and see progress back at the office.',
    kicker: 'Field teams', updated: '2026-12-17',
    intro: 'Field teams work on sites, in shops, on the road and in places where the internet comes and goes. They need a short list of what to do today, a checklist to follow and a quick way to report back. Agram is built to keep working when the connection does not.',
    sections: [
      { heading: 'What field teams get', list: [
        'Today’s tasks on their phone, with checklists and deadlines',
        'Offline use, with changes sent when the connection is back',
        'Photos and files attached to the task they belong to',
        'Team chat and calls with a data saver for weak signal',
        'An interface in Hindi, Tamil, Marathi and 19 other languages',
      ] },
      { heading: 'What the office sees', paragraphs: [
        'Managers see which tasks are done, overdue or blocked on a shared board and calendar, without calling each person. Repeating checks, such as a daily opening checklist or a weekly site inspection, come back by themselves.',
      ] },
      { heading: 'Works on the phones your team has', paragraphs: [
        'Agram runs on Android and in any modern browser, so staff can use the phones they already carry. Office staff can use the Windows app or the web.',
      ] },
    ],
    faqs: [
      ['Can field staff use Agram offline?', 'Yes. Agram keeps a copy of their work on the device, and changes made offline are sent automatically when the connection is back.'],
      ['Can staff attach photos to a task?', 'Yes. Files and photos can be attached to tasks and chat messages.'],
    ],
  },
  {
    slug: 'for-startups',
    title: 'Work app for startups: tasks, chat and notes',
    h1: 'One work app for a startup that is still finding its shape',
    description: 'Startups use Agram to plan sprints, talk as a team, keep decisions in shared notes and connect their AI assistant, in one app that is free during early access.',
    kicker: 'Startups', updated: '2026-12-17',
    intro: 'Early teams change how they work every few weeks. Paying for and wiring together a chat app, a task tracker and a wiki is a lot of overhead for five people. Agram covers all three in one place, so the team spends its time on the product.',
    sections: [
      { heading: 'Why startups pick Agram', list: [
        'Tasks with board, list, calendar and timeline views for sprints and launches',
        'Team chat with threads, and voice and video calls for up to 8 people',
        'Notebooks for product briefs, decision records and onboarding docs',
        'GitHub and GitLab events posted into a team chat',
        'An MCP server so Claude, ChatGPT or Cursor can work in your tasks',
      ] },
      { heading: 'Grows with you', paragraphs: [
        'Custom task fields, workflows that run when something changes, roles and an audit log are there when you need them, without having to configure them on day one.',
      ] },
    ],
    faqs: [
      ['Is Agram free for startups?', 'Agram is free for every team during early access, with no automatic billing.'],
      ['Can Agram post GitHub updates into chat?', 'Yes. A GitHub or GitLab webhook can post pushes, pull requests and other events into a team chat.'],
    ],
  },
  {
    slug: 'for-software-teams',
    title: 'Team chat and tasks for software teams',
    h1: 'Chat, tasks and docs for software teams, with your repo in the loop',
    description: 'Software teams use Agram for sprint boards, team chat with GitHub and GitLab events, design docs in notebooks, an API, webhooks and an MCP server.',
    kicker: 'Software teams', updated: '2026-12-17',
    intro: 'Developers already live in their editor and their repository. Agram keeps the team conversation, the plan and the docs in one place, and brings repository events into the chat so nobody has to switch tabs to see what shipped.',
    sections: [
      { heading: 'Built to plug in', list: [
        'GitHub and GitLab webhooks that post events into a team chat',
        'Incoming webhooks that understand Slack- and Discord-style messages',
        'Signed outgoing webhooks and a documented API (OpenAPI 3.1)',
        'An MCP server for Claude, ChatGPT, Cursor and other assistants',
      ] },
      { heading: 'For the rest of the work', paragraphs: [
        'Plan sprints on a board or timeline, keep design docs and decision records in notebooks, and use team chat with threads and calls for everything that is faster to say than to write.',
      ] },
    ],
    faqs: [
      ['Does Agram replace Jira?', 'For product and business teams it can. Teams with complex issue workflows may prefer to keep Jira and use Agram for chat, notes and cross-team tasks.'],
      ['Is there an API?', 'Yes. Agram has a documented API, signed webhooks and an MCP server.'],
    ],
  },
  {
    slug: 'pumble-alternative',
    title: 'Pumble alternative with tasks and notes built in',
    h1: 'A Pumble alternative that adds tasks and notes to team chat',
    description: 'Pumble is a focused team chat app. Agram adds tasks with owners and deadlines, boards, shared notebooks and reminders with alarms to chat and calls.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Pumble is a straightforward team messenger. Teams that pair it with a separate task tool sometimes find requests made in chat never make it into the tracker. Agram keeps chat and tasks in one app so a message can become a task in one step.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want any message to become a task with an owner and a deadline',
        'You want boards, a calendar and shared notes next to your chats',
        'You want reminders that ring like an alarm before a deadline',
        'Your team works in English and Indian languages',
      ] },
      { heading: 'Pumble may suit you better if', list: [
        'You only need team chat and already use a task tool you like',
        'You already use other apps from the same company and want them together',
      ] },
    ],
    faqs: [
      ['Does Agram have voice and video calls?', 'Yes, for up to 8 people, from any chat.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
  {
    slug: 'chanty-alternative',
    title: 'Chanty alternative with notebooks and alarms',
    h1: 'A Chanty alternative with shared notebooks and deadline alarms',
    description: 'Chanty pairs team chat with a task board. Agram adds shared notebooks and databases, reminders with alarms, a focus timer and 22 interface languages.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Chanty combines team chat with a simple kanban board. If that is close to what you want but you also need a place for documents and stronger deadline reminders, Agram covers the same ground and adds notebooks, alarms and a focus timer.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want shared notebooks and databases for plans and procedures',
        'You want reminders that ring before a deadline on Windows and Android',
        'You want board, list, calendar and timeline views of the same tasks',
        'Each person should pick their own interface language',
      ] },
      { heading: 'Chanty may suit you better if', list: [
        'You want only chat with a light task board and nothing more',
        'Your team already relies on Chanty’s own integrations',
      ] },
    ],
    faqs: [
      ['Can a chat message become a task in Agram?', 'Yes. Choose Make this a task, then set an owner and a deadline.'],
      ['Does Agram work offline?', 'Yes. It syncs your changes when you reconnect.'],
    ],
  },
  {
    slug: 'microsoft-to-do-alternative',
    title: 'Microsoft To Do alternative for teams',
    h1: 'Outgrowing Microsoft To Do? A to-do app built for teams',
    description: 'Microsoft To Do is a personal list. When you need shared tasks with owners, acceptance, reminders, a team board and chat, Agram is built for teams.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Microsoft To Do is a clean personal task list. Shared lists help a little, but teams soon need to know who owns each task, whether they agreed to it and how the work is going. Agram is a to-do app designed for that.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You hand tasks to other people and want them to accept or decline',
        'You want a team board, calendar and workload view',
        'You want the discussion about a task next to it',
        'You want a personal space and team spaces in one app',
      ] },
      { heading: 'Microsoft To Do may suit you better if', list: [
        'You only keep a personal list',
        'You want your tasks inside Outlook and Microsoft 365',
      ] },
    ],
    faqs: [
      ['Can I keep personal to-dos in Agram?', 'Yes. Every person has a personal space next to their team spaces.'],
      ['Can I see Agram deadlines in Outlook?', 'Yes. Subscribe to your private Agram calendar link from Outlook.'],
    ],
  },
  {
    slug: 'ticktick-alternative-for-teams',
    title: 'TickTick alternative for teams',
    h1: 'A TickTick alternative for teams that work together',
    description: 'TickTick is a strong personal planner with a Pomodoro timer. Agram brings tasks, a focus timer and reminders to the whole team, with chat and notes.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'TickTick is loved by individuals for its lists, calendar and built-in Pomodoro timer. When the work involves other people, a team needs owners, shared boards and a place to talk. Agram keeps the focus tools and adds the team.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want a focus timer that starts from a shared team task',
        'You assign work to others and want them to accept it',
        'You want team chat, calls and shared notes in the same app',
        'You want to see your team’s workload for the week',
      ] },
      { heading: 'TickTick may suit you better if', list: [
        'You plan only for yourself',
        'You want habit tracking in your task app',
      ] },
    ],
    faqs: [
      ['Does Agram have a Pomodoro timer?', 'Yes. Focus mode runs a 25-minute session by default, suggests a 5-minute break and can play lofi music.'],
      ['Is Agram free?', 'Agram is free during early access.'],
    ],
  },
  {
    slug: 'lark-alternative',
    title: 'Lark alternative: a lighter all-in-one work app',
    h1: 'A lighter Lark alternative for small teams',
    description: 'Lark bundles chat, docs, calendar and much more. Agram keeps the essentials, tasks, team chat, calls and notes, in a simpler app with 22 languages.',
    kicker: 'Comparison', updated: '2026-12-17',
    intro: 'Lark is a broad suite with chat, documents, spreadsheets, calendar, approvals and more. Teams that want the all-in-one idea with fewer parts to learn often look for something simpler.',
    sections: [
      { heading: 'Agram may suit you if', list: [
        'You want tasks, team chat, calls and notes without a full office suite',
        'You want new staff to get going without training',
        'You want hosting in India and an interface in Indian languages',
        'You want reminders with alarms on Windows and Android',
      ] },
      { heading: 'Lark may suit you better if', list: [
        'You want spreadsheets, approvals and HR forms in the same suite',
        'Your company already runs on Lark across many departments',
      ] },
    ],
    faqs: [
      ['Where is Agram data hosted?', 'Agram is hosted in India, on AWS in Mumbai.'],
      ['Is Agram free?', 'Agram is free during early access, with no automatic billing.'],
    ],
  },
];
