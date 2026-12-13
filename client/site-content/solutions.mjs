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
  {
    slug: 'whatsapp-groups-for-work-alternative',
    title: 'Better than WhatsApp groups for work',
    h1: 'Running your team on WhatsApp groups? Here is a calmer way to work',
    description: 'WhatsApp groups are great for talking but tasks get lost in the scroll. Agram keeps team chat with tasks that have owners, deadlines and reminders. Free during early access.',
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
    description: 'Like Trello boards but want your team’s conversations and notes next to the cards? Agram has boards, lists, calendars and timelines, plus team chat and notebooks.',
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
    description: 'Set reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a task is due, with alarms that ring on Windows and Android. Agram never lets a deadline slip quietly.',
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
    description: 'Agram helps small businesses assign work, follow up with staff, chat as a team and keep procedures in one place. Free during early access, on Windows, Android and the web.',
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
    description: 'Creative, marketing and digital agencies use Agram to plan client projects, hand off work between people, chat as a team and keep briefs and decisions in shared notes.',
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
    description: 'Clinics and care teams use Agram for internal task hand-offs, shift notes, procedures and team chat. Designed for coordinating staff work, not for storing patient records.',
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
    description: 'Notion is great for documents. If your team also needs assigned tasks with reminders and a team chat, Agram puts notes, tasks and chat in one simpler app. An honest comparison.',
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
    description: 'ClickUp does a lot. If your team wants the essentials (assigned tasks, boards, reminders, chat and notes) without the setup, Agram is a calmer choice. An honest comparison.',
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
    description: 'Zoho Cliq is a solid team chat, especially inside Zoho. Agram combines team chat with assigned tasks, reminders and shared notes in one app, in 22 languages. An honest comparison.',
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
    description: 'Google Chat works well inside Google Workspace. Agram adds assigned tasks with reminders, team boards and shared notes to team chat, on Windows, Android and the web. An honest comparison.',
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
];
