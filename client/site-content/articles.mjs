// Editorial source for public, crawlable Agram guides. Dates change only when content changes.
export const articles = [
  {
    slug: 'plan-a-workday-when-priorities-change',
    title: 'How to plan a workday when priorities keep changing',
    description: 'A practical workday planning method for small teams: choose outcomes, leave room for interruptions, and reset priorities without losing track.',
    category: 'Planning', published: '2026-12-10', updated: '2026-12-10', readMinutes: 5,
    intro: 'A useful daily plan is a short decision about what matters now. It should survive a new request, a late meeting or a teammate who needs help. Here is a way to make that decision without turning planning into another full-time task.',
    sections: [
      { heading: 'Start with outcomes, not a long list', paragraphs: [
        'Write down one important outcome for the day and two smaller things that would make the day feel complete. An outcome is concrete enough that another person could tell whether it happened: “send the reviewed proposal” is clearer than “work on proposal”.',
        'Before adding new work, scan what is already due and what is blocking somebody else. A task that unlocks a teammate can matter more than a task with a louder notification. If everything is marked urgent, ask who needs what by when; priority labels alone cannot make that decision.'
      ] },
      { heading: 'Give the work room to breathe', paragraphs: [
        'Estimate how long the first outcome will take, then leave an unallocated block for messages, reviews and unexpected work. A day planned to the minute is already behind as soon as something changes. For many teams, reserving roughly a quarter of the day is a reasonable starting experiment; adjust it using your own week, not a universal rule.',
        'Put time-specific work on the calendar. Keep work that can happen at any time in the task list. This distinction makes the calendar useful: it shows commitments and available space rather than becoming another copy of the backlog.'
      ] },
      { heading: 'Use a small reset when the plan breaks', paragraphs: [
        'When a new request arrives, take two minutes to compare its deadline, impact and dependencies with the current plan. Decide what moves out. Tell the people affected when a promise changes. That is more useful than silently adding one more item to an already full day.',
        'At the end of the day, move unfinished tasks intentionally. Record what is waiting on someone else, what needs a new deadline, and what no longer matters. Tomorrow should begin with a trustworthy list, not yesterday’s leftovers by default.'
      ], list: ['Name the new priority and the reason it changed.', 'Move or renegotiate one existing commitment.', 'Update the owner and deadline in the shared task.', 'Leave a short note so the next person can pick it up.'] },
      { heading: 'Make progress visible without making noise', paragraphs: [
        'A shared workspace helps when task owners, dates and status stay current. Update progress when a meaningful step is done, not after every minute of work. If the team can see what is ready for review, what is blocked and what is finished, fewer people need to ask for a status update.',
        'Agram brings My Day, tasks, events and team conversations into one place. The method works with a notebook too; the important part is making the trade-off visible to the people who rely on your work.'
      ] }
    ]
  },
  {
    slug: 'handoff-checklist-for-small-teams',
    title: 'A practical handoff checklist for small teams',
    description: 'What to include when handing a task to a teammate: outcome, owner, deadline, context, dependencies, and a clear next step.',
    category: 'Teamwork', published: '2026-12-10', updated: '2026-12-10', readMinutes: 5,
    intro: 'A handoff fails when the next person has to reconstruct the work from a chat thread. A good handoff is brief, but it answers the questions that would otherwise trigger another meeting.',
    sections: [
      { heading: 'Define the finish line', paragraphs: [
        'Start with what “done” looks like. “Prepare the launch” is a theme; “publish the approved launch page and verify the sign-up link” is a handoff. If the task has several outputs, separate them into a checklist so the owner can see what remains.',
        'Add the reason the work matters, especially when the next person did not join the original discussion. One sentence of context can prevent a polished answer to the wrong problem.'
      ] },
      { heading: 'Agree on one accountable owner', paragraphs: [
        'Several people can contribute, but one person should know they are responsible for moving the task forward. Ask for an explicit acceptance when you assign work. If they decline, keep the reason and choose another owner; a silent assignment is not a plan.',
        'Set a deadline that reflects the real commitment, then include any review time before that deadline. A draft due at the same moment as a client delivery leaves no space for feedback. When the date changes, tell the people waiting on the output.'
      ] },
      { heading: 'Collect the minimum useful context', paragraphs: [
        'Link the source material, current draft and decision notes from the task itself. Say which version is authoritative. If access is restricted, confirm the new owner can open the files before the handoff is considered complete.',
        'Call out dependencies explicitly: what must be finished first, who can answer questions, and what the owner can do while waiting. “Blocked by design approval” is more actionable than a task that simply has not moved.'
      ], list: ['Outcome and a short definition of done', 'One owner who has accepted the work', 'Deadline and any earlier review date', 'Links to the current source and decision record', 'Dependencies, open questions and the next action'] },
      { heading: 'Close the loop after the handoff', paragraphs: [
        'The person assigning the work should confirm that the owner has what they need. The owner should post a short update when the next milestone is reached or a blocker appears. That rhythm is enough for many small teams; a daily status meeting is rarely needed for every task.',
        'Agram keeps assignments, task notes, checklists and conversation together. Whichever tool you use, make the handoff readable by somebody who was not in the room. That is the real test of whether the work can move.'
      ] }
    ]
  },
  {
    slug: 'turn-meeting-decisions-into-action',
    title: 'Turn meeting decisions into work that actually moves',
    description: 'A simple system for turning meeting notes into decisions, owners and follow-up tasks so important work does not disappear in chat.',
    category: 'Meetings', published: '2026-12-10', updated: '2026-12-10', readMinutes: 5,
    intro: 'The most valuable part of a meeting is often the decision that comes out of it. That decision can vanish quickly when it lives only in a call, a private notebook or the middle of a fast-moving chat.',
    sections: [
      { heading: 'Write the decision in plain language', paragraphs: [
        'At the end of each agenda item, name what was decided, what is still open and why. “We discussed the launch date” is not a decision. “We will launch on Tuesday if the accessibility review passes by Friday” gives the team a condition they can act on.',
        'If no decision was made, say that too. Record who will gather the missing information and when the group will decide. Otherwise the same topic will arrive at the next meeting as if nothing happened.'
      ] },
      { heading: 'Give every follow-up a home', paragraphs: [
        'Turn each action into a task with an owner and a date. Keep the task title about the deliverable, not the meeting: “Review keyboard navigation” is clearer than “Tuesday follow-up”. Link back to the decision note so the owner can see the reasoning.',
        'Separate actions from reference material. Meeting notes explain context and history; tasks show what must happen next. A chat message is useful for telling people the decision exists, but it should not be the only record.'
      ] },
      { heading: 'Send a short recap people can scan', paragraphs: [
        'A useful recap can be four lines: decision, owner, deadline and unresolved question. Send it while the discussion is still fresh. Invite corrections when somebody heard a different conclusion. That small check prevents days of parallel work on incompatible assumptions.',
        'If the meeting did not create any action, the recap may simply confirm the decision and where it is documented. Do not invent tasks to make a meeting appear productive.'
      ], list: ['Decision: what the team agreed to do', 'Owner: who moves the next step', 'Date: when the next step is expected', 'Open question: what still needs an answer'] },
      { heading: 'Review the record, not just the calendar', paragraphs: [
        'Before the next meeting, look at the open tasks from the previous one. Close what is done, renegotiate what has changed and remove work that is no longer relevant. This makes meetings a place to resolve exceptions rather than repeat the same status reports.',
        'Agram lets teams keep events, conversations, notebook pages and tasks in one workspace. The broader principle is simple: every important decision should be findable, and every agreed action should have a visible owner.'
      ] }
    ]
  },
  {
    slug: 'run-a-daily-standup-in-ten-minutes',
    title: 'How to run a 10-minute daily standup people don’t dread',
    description: 'A simple format for daily standups that stay short and useful: three questions, a visible board, and a parking lot for anything that needs a longer talk.',
    category: 'Meetings', published: '2026-12-13', updated: '2026-12-13', readMinutes: 5,
    intro: 'A daily standup should help the team move, not report to a manager. When it drifts past twenty minutes, people stop listening and start waiting for their turn. Here is a format that keeps it short and genuinely useful.',
    sections: [
      { heading: 'Agree what the standup is for', paragraphs: [
        'The purpose of a standup is coordination: who needs help, what is blocked, and whether today’s plan still makes sense. It is not a status report and it is not the place to solve problems. Say this out loud once, and the meeting gets shorter immediately.',
        'Keep it at the same time every day and start on time even if someone is late. Consistency matters more than the exact time. Many teams find that early in the working day works best, before people are deep into focused work.'
      ] },
      { heading: 'Use three short questions', paragraphs: [
        'Each person answers in under a minute. If the answer needs more than that, it belongs in a follow-up conversation, not in the standup.'
      ], list: ['What did I finish that others should know about?', 'What am I working on next?', 'Is anything blocking me, or is anyone waiting on me?'] },
      { heading: 'Look at the board, not at people', paragraphs: [
        'Walk through the team board from right to left: first the work that is nearly done, then the work in progress, then new work. This keeps attention on finishing rather than starting. Blocked and overdue tasks should stand out visually, so they get discussed first.',
        'When everyone looks at the same board, updates are shorter because the facts are already on screen. People only need to add what the board cannot show: context, risks and requests for help.'
      ] },
      { heading: 'Keep a parking lot', paragraphs: [
        'Whenever a topic needs discussion, write it down in a shared note and move on. At the end, the people involved stay for those topics and everyone else gets back to work. This single habit is what keeps most standups under ten minutes.',
        'Turn anything agreed in the parking lot into a task with an owner and a date before people leave. Otherwise the same topic comes back tomorrow.'
      ] },
      { heading: 'Remote and hybrid teams', paragraphs: [
        'For teams in different places or time zones, a written standup can work better than a call. Each person posts their three answers in the team chat at the start of their day, and blockers get picked up asynchronously. Keep one live standup a week so people still see each other.',
        'In Agram, the team board, My Day and team chat sit side by side, so a written standup can link directly to the tasks it mentions, and any blocker can become a task in one tap.'
      ] }
    ]
  },
  {
    slug: 'delegate-tasks-without-micromanaging',
    title: 'How to delegate tasks without micromanaging',
    description: 'Delegation that works: define the outcome, agree the deadline, share context, set check-ins and let the owner decide how. A practical guide for team leads.',
    category: 'Leadership', published: '2026-12-13', updated: '2026-12-13', readMinutes: 6,
    intro: 'Most people who micromanage do not want to. They just were not sure the work was understood, so they keep checking. Good delegation removes that uncertainty up front, so both sides can relax.',
    sections: [
      { heading: 'Describe the outcome, not the steps', paragraphs: [
        'Say what “done” looks like and why it matters. “Send the client a revised quote that keeps us within budget, by Thursday” is clearer than a list of instructions. When people understand the goal, they can make good decisions you did not foresee.',
        'If there are real constraints, such as a budget, a format the client expects, or people who must approve, state them. Constraints are not micromanagement; surprises are.'
      ] },
      { heading: 'Agree the deadline and ask for acceptance', paragraphs: [
        'A task is not delegated until the other person accepts it. Ask whether the deadline is realistic given their other work. If it is not, decide together what moves. A task that was silently accepted and then missed damages trust on both sides.',
        'Tools help here. When work is assigned in a shared workspace, the owner can accept it or decline with a reason, so ownership is explicit rather than assumed.'
      ] },
      { heading: 'Share the context in one place', paragraphs: [
        'Attach the files, link the conversation and add the background to the task itself. If the person has to search through chats to understand the request, they will either guess or come back with questions at the worst moment.'
      ], list: ['The goal and why it matters', 'The deadline and any milestones', 'Files, links and earlier decisions', 'Who to ask if you are not available'] },
      { heading: 'Set check-in points instead of checking constantly', paragraphs: [
        'Agree one or two moments to look at progress, for example when a first draft is ready. Between those points, trust the owner. Ask them to flag early if something is at risk, and make it safe to do so.',
        'Visible progress makes this easier. If the owner updates status and checklists as they go, you can glance at the task instead of sending “any update?” messages.'
      ] },
      { heading: 'Review the result, then let go', paragraphs: [
        'When the work is done, give specific feedback on the outcome, not on how you would have done it. Over time, delegate bigger outcomes to people who handle smaller ones well. That is how teams grow, and how leads get their own time back.'
      ] }
    ]
  },
  {
    slug: 'team-chat-etiquette',
    title: 'Team chat etiquette: habits that keep work chat calm',
    description: 'Team chat rules that cut noise and stress: write complete messages, use threads, turn requests into tasks, respect off-hours and keep decisions findable.',
    category: 'Communication', published: '2026-12-13', updated: '2026-12-13', readMinutes: 5,
    intro: 'Team chat is fast, friendly and always on. That is exactly why it can become exhausting. A few shared habits make it calmer for everyone without making it formal.',
    sections: [
      { heading: 'Write complete messages', paragraphs: [
        'Avoid sending “hi” and waiting for a reply. Put the greeting, the question and the context in one message, so the other person can answer when they are free. This alone removes a surprising amount of back-and-forth.',
        'If a message needs a decision, say so in the first line, along with when you need it.'
      ] },
      { heading: 'Turn requests into tasks', paragraphs: [
        'Chat is a bad to-do list. When someone asks for something with a deadline, turn the message into a task with an owner and a date. The request stays visible after the conversation moves on, and nobody has to scroll back to remember what was agreed.'
      ] },
      { heading: 'Mention people on purpose', paragraphs: [
        'Use @mentions when you need a specific person, not to get attention in general. Mentioning everyone for routine updates trains people to ignore notifications, including the important ones.'
      ] },
      { heading: 'Respect quiet time', paragraphs: [
        'Teams across time zones and shifts are online at different hours. Agree that messages outside working hours do not need an immediate reply. If something truly cannot wait, call or use a clearly urgent channel.'
      ], list: ['Agree normal response times as a team', 'Keep urgent matters rare and clearly marked', 'Mute chats that do not need you, and say so'] },
      { heading: 'Keep decisions findable', paragraphs: [
        'When a chat reaches a decision, write it down where people will look later: on the task, or in a shared notebook. Chat history is searchable, but a short written decision saves everyone time, especially people who join the team later.',
        'Agram keeps team chat, tasks and notebooks together, so it is easy to move a decision from the conversation to the place where it belongs.'
      ] }
    ]
  },
  {
    slug: 'manage-a-multilingual-team',
    title: 'How to manage a team that works in several languages',
    description: 'Practical tips for multilingual teams: let people use their own interface language, write simply, confirm understanding, and keep shared terms consistent.',
    category: 'Teams', published: '2026-12-13', updated: '2026-12-13', readMinutes: 5,
    intro: 'Many teams work across languages: offices in different regions, field staff and head office, or colleagues who think best in their mother tongue. Language differences are rarely the real problem. Unclear expectations are.',
    sections: [
      { heading: 'Let people work in their own language', paragraphs: [
        'People make fewer mistakes when the tools they use every day speak their language. If your work app lets each person choose their own interface language, encourage them to. The tasks and messages stay exactly as written, so nobody loses the original wording.'
      ] },
      { heading: 'Write for clarity', paragraphs: [
        'Short sentences, one request per message, and concrete dates travel well across languages. Avoid idioms and abbreviations that only make sense to some of the team. Write “by Friday 4 pm” rather than “EOD Friday”.'
      ], list: ['One request per task or message', 'Dates and times written in full', 'Examples instead of abstract descriptions', 'Pictures or screenshots when words are hard'] },
      { heading: 'Confirm understanding, kindly', paragraphs: [
        'Ask people to restate the goal in their own words when something matters. It is not a test; it is a quick way to catch misunderstandings before they cost a day. Accepting a task explicitly, rather than assuming it was understood, does the same job in writing.'
      ] },
      { heading: 'Keep a shared glossary', paragraphs: [
        'Teams invent their own vocabulary: product names, customer codes, internal terms. Keep a short glossary in a shared notebook, with the term in each language the team uses. New people will thank you.'
      ] },
      { heading: 'Respect local calendars', paragraphs: [
        'Regional holidays and working weeks differ. Put them in the team calendar so deadlines are planned around them, not discovered too late. Agram lets each team set its working week and holidays, and offers its interface in 22 languages.'
      ] }
    ]
  },
  {
    slug: 'best-productivity-apps-for-teams',
    title: 'Best productivity apps for teams in 2026: how to choose',
    description: 'A plain guide to productivity apps for teams: what each kind is for, which well-known tools lead each kind, and how to pick fewer apps that work together.',
    category: 'Tools', published: '2026-12-17', updated: '2026-12-17', readMinutes: 8,
    related: ['productivity-app-for-teams', 'task-management-app', 'team-chat-app', 'asana-alternative'],
    intro: 'Most “best productivity apps” lists name thirty tools and leave you to work out which ones you need. This guide does the opposite. It explains the five jobs a team’s tools have to do, names well-known apps for each, and suggests how to cover all five with as few apps as possible.',
    sections: [
      { heading: 'The five jobs your tools have to do', paragraphs: [
        'Whatever you choose, a working team needs somewhere to agree who is doing what by when (tasks), somewhere to talk (chat and calls), somewhere to keep what was decided (notes and documents), somewhere to see time (a calendar) and a way to be reminded before something is late. Every productivity app covers one or more of these jobs.',
        'Problems start when the jobs are split across too many apps. A request is made in chat, tracked in a task tool, explained in a document and scheduled in a calendar, and nobody is sure which one is up to date. Before comparing features, decide how many apps your team will realistically keep open every day. For most small teams the honest answer is two or three.'
      ], list: ['Tasks: owners, deadlines, status and priorities', 'Chat and calls: quick questions, decisions and discussion', 'Notes: plans, how-to guides, meeting notes and decisions', 'Calendar: deadlines, events and time to do the work', 'Reminders: a nudge before something is late, not after'] },
      { heading: 'Well-known apps for each job', paragraphs: [
        'For tasks and projects, teams often look at Asana, Trello, monday.com, ClickUp, Jira for software teams and Todoist for individuals. For chat, Slack, Microsoft Teams, Google Chat and, in many Indian teams, WhatsApp groups. For notes and wikis, Notion, Confluence, Google Docs and OneNote. For calendars, Google Calendar and Outlook.',
        'Each of these is strong at its own job. The question is not which one is best in general, but which combination your team will actually use together, and how much copying between them you are willing to do.'
      ] },
      { heading: 'All-in-one or best of breed?', paragraphs: [
        'There are two sensible strategies. The first is best of breed: pick the strongest tool for each job and connect them with integrations. This suits larger teams with someone to set up and maintain those connections. The second is all-in-one: choose one app that covers tasks, chat and notes well enough, and accept that a specialist tool may beat it at one job.',
        'Small teams, agencies, schools and field teams usually do better with all-in-one, because the biggest productivity loss is not a missing feature. It is the time spent looking for where something was said, and the work that falls through the gap between two apps.'
      ] },
      { heading: 'What to check before you choose', paragraphs: [
        'Try any shortlisted app with one real project for a week, not a demo. Watch where requests get lost and whether people open the app without being reminded.'
      ], list: ['Can a message become a task with an owner and deadline in one step?', 'Can the person given a task accept or decline it?', 'Do reminders reach people on their phones and computers?', 'Does it work on the devices and connections your team really has?', 'Can each person use it in their own language?', 'Is the price clear, and what happens to your data if you leave?'] },
      { heading: 'Where Agram fits', paragraphs: [
        'Agram is an all-in-one option: tasks with board, list, calendar and timeline views, team chat with voice and video calls, shared notebooks, reminders with alarms and a focus timer, on Windows, Android and the web, in 22 languages. It is free during early access, so it is easy to include in a one-week trial next to whatever you use today. If your team already relies on a specialist tool for one job, our comparison pages say honestly when that tool may suit you better.'
      ] }
    ]
  },
  {
    slug: 'how-to-improve-team-productivity',
    title: 'How to improve team productivity without adding pressure',
    description: 'Practical ways to improve team productivity: clear owners, fewer handoffs, visible priorities, protected focus time and shorter feedback loops.',
    category: 'Teamwork', published: '2026-12-17', updated: '2026-12-17', readMinutes: 6,
    related: ['productivity-app-for-teams', 'workload-management-tool', 'focus-timer-pomodoro-app'],
    intro: 'Team productivity rarely improves because people work harder. It improves when less work is lost, repeated or waiting on someone. These changes remove that friction without asking anyone to do more hours.',
    sections: [
      { heading: 'Give every piece of work one owner', paragraphs: [
        'Work with two owners often has none. When a task is shared, each person assumes the other is on it. Give every task one named owner, even when several people contribute, and let that person ask for help. A clear owner also makes it obvious who to ask about progress.',
        'Ask the owner to accept the task. Acceptance is a small step, but it turns “I sent it” into “they have agreed to do it”, and it gives the owner a chance to say no or ask for a different deadline before the work is late.'
      ] },
      { heading: 'Make priorities visible', paragraphs: [
        'People cannot work on the most important thing if they do not know what it is. Keep a shared list of this week’s priorities and review it in a short weekly meeting. When something new arrives, decide what it replaces instead of adding it on top.'
      ] },
      { heading: 'Reduce handoffs and status questions', paragraphs: [
        'Every time work moves between people or apps, something can be lost. Keep the request, the discussion and the task in one place, so the next person sees the full context. When status is visible on a shared board, fewer people need to ask “where are we on this?” and fewer meetings are needed to find out.'
      ] },
      { heading: 'Protect time for focused work', paragraphs: [
        'Constant messages break concentration. Agree on response expectations, such as answering chat within a few hours unless something is marked urgent. Encourage people to block focus time and to work in short, timed sessions on one task, with real breaks in between.'
      ], list: ['Agree which channels are for urgent issues', 'Turn off notifications during focus blocks', 'Batch replies to non-urgent messages', 'Use a timer to start on the hardest task first'] },
      { heading: 'Watch workload, not activity', paragraphs: [
        'Busy is not the same as productive. Look at who has too much scheduled for the week and move work before deadlines slip. Celebrate finished work rather than long hours, and remove recurring tasks that no longer matter.',
        'Agram helps with each of these steps: tasks with one owner who can accept or decline, a shared board and calendar, chat next to the work, a focus timer and a weekly workload view. The habits matter more than the tool, so start with the one change your team needs most.'
      ] }
    ]
  },
  {
    slug: 'kanban-board-guide',
    title: 'Kanban boards for beginners: a practical guide for teams',
    description: 'What a kanban board is, how to set up columns, why to limit work in progress and how to run a quick weekly review, with examples for small teams.',
    category: 'Planning', published: '2026-12-17', updated: '2026-12-17', readMinutes: 6,
    related: ['kanban-board-app', 'trello-alternative', 'task-management-app'],
    intro: 'A kanban board shows work as cards moving across columns from “to do” to “done”. It is one of the simplest ways to see what a team is working on. This guide explains how to set one up so it stays useful after the first week.',
    sections: [
      { heading: 'What a kanban board is', paragraphs: [
        'Kanban started in manufacturing as a way to signal when more work could be started. For office teams, it means a board with columns that represent stages of work. Each task is a card. As work progresses, the card moves right. Anyone can look at the board and see what is waiting, what is in progress and what is finished.'
      ] },
      { heading: 'Start with three or four columns', paragraphs: [
        'Resist the urge to model every step. Start with To do, In progress and Done. Add a column such as Review or Waiting only when work regularly gets stuck at that stage. A board with too many columns becomes a form to fill in rather than a picture of the work.'
      ], list: ['To do: agreed work that has not started', 'In progress: work someone is actively doing', 'Review or waiting: work blocked on someone else', 'Done: finished and accepted'] },
      { heading: 'Limit work in progress', paragraphs: [
        'The most useful kanban rule is a limit on how many cards can be in progress at once, for each person or for the team. When the limit is reached, finish something before starting something new. This feels slower at first, but work moves through the board faster because it is not half-done in many places.'
      ] },
      { heading: 'Every card needs an owner and a date', paragraphs: [
        'A card without an owner tends to sit still. Give each card one owner and, where it matters, a due date. Keep the details, files and discussion on the card itself, so nobody has to search chat to understand it.'
      ] },
      { heading: 'Review the board once a week', paragraphs: [
        'Spend fifteen minutes each week looking at the board together. Look for cards that have not moved, cards in Waiting and anything overdue. Decide what to finish, what to drop and what to start next. Clear out the Done column so the board stays easy to read.',
        'In Agram, the board is one view of your team’s tasks, so you can switch to a list, calendar or timeline without copying anything. Cards have owners who accept the work, deadlines with reminders, and their own comments.'
      ] }
    ]
  },
  {
    slug: 'pomodoro-technique-guide',
    title: 'The Pomodoro technique: how to use it at work',
    description: 'How the Pomodoro technique works, how to plan sessions, what to do in breaks, how to handle interruptions and when to change the 25-minute default.',
    category: 'Focus', published: '2026-12-17', updated: '2026-12-17', readMinutes: 5,
    related: ['focus-timer-pomodoro-app', 'time-tracking-for-tasks', 'to-do-list-app-for-teams'],
    intro: 'The Pomodoro technique is a way to work in short, focused sessions with planned breaks. It was developed by Francesco Cirillo in the late 1980s and named after a tomato-shaped kitchen timer. It is simple enough to start today.',
    sections: [
      { heading: 'How it works', paragraphs: [
        'Pick one task. Set a timer for 25 minutes and work only on that task until it rings. Take a 5-minute break. After four sessions, take a longer break of 15 to 30 minutes. That is the whole method.'
      ], list: ['Choose one task', 'Work for 25 minutes without switching', 'Take a 5-minute break', 'After four sessions, take a longer break'] },
      { heading: 'Plan your sessions', paragraphs: [
        'At the start of the day, look at your tasks and estimate how many sessions each needs. A task that needs more than four or five sessions is probably several tasks. Breaking it down makes it easier to start and gives you a clear stopping point.'
      ] },
      { heading: 'Make breaks real breaks', paragraphs: [
        'A break spent reading messages is not a break. Stand up, get water, look out of a window or stretch. The point of the break is to come back to the next session rested, so the quality of your attention stays high through the day.'
      ] },
      { heading: 'Handle interruptions', paragraphs: [
        'When something comes up during a session, write it down and return to your task. If it really cannot wait, stop the session and start a new one afterwards rather than pretending the interrupted one counted. Over time, noticing how often you are interrupted helps you protect your focus time.'
      ] },
      { heading: 'Adjust it to your work', paragraphs: [
        'Twenty-five minutes is a starting point, not a rule. Some deep work suits 45 or 50 minutes; some admin suits 15. Keep the idea of a fixed session with a planned break, and change the length to fit the task.',
        'Agram’s focus mode starts a session from the task you choose, with 25 minutes as the default or a length you pick, suggests a 5-minute break when the timer ends and can play lofi music while you work. The time can be recorded on the task.'
      ] }
    ]
  },
  {
    slug: 'eisenhower-matrix-guide',
    title: 'The Eisenhower matrix: how to prioritise tasks at work',
    description: 'Use the Eisenhower matrix to sort tasks into do now, schedule, delegate and drop, with examples for team leads and a simple weekly routine.',
    category: 'Planning', published: '2026-12-17', updated: '2026-12-17', readMinutes: 5,
    related: ['task-management-app', 'employee-task-tracker', 'team-calendar-app'],
    intro: 'The Eisenhower matrix sorts tasks by two questions: is it urgent, and is it important? The answers put each task in one of four boxes, and each box has a clear action. It is a quick way to decide what to do first when everything feels pressing.',
    sections: [
      { heading: 'The four boxes', paragraphs: [
        'Urgent means it needs attention soon. Important means it contributes to your goals or your team’s. The two are often confused, which is why the matrix helps.'
      ], list: ['Urgent and important: do it now', 'Important but not urgent: schedule it', 'Urgent but not important: delegate it', 'Neither: drop it or leave it for later'] },
      { heading: 'Schedule the important work first', paragraphs: [
        'The second box, important but not urgent, is where planning, training, improvements and relationships live. It is the box most people neglect because nothing forces it. Put these tasks on the calendar with a real date, or they will be pushed aside by whatever is loudest.'
      ] },
      { heading: 'Delegate with a clear handoff', paragraphs: [
        'Urgent but less important tasks are often good to hand to someone else. Delegation only saves time if the handoff is clear: what done looks like, the deadline and who to ask. Give the task one owner and let them accept it or ask questions before they start.'
      ] },
      { heading: 'Be honest about what to drop', paragraphs: [
        'Some tasks stay on lists for months because nobody wants to admit they no longer matter. Use the fourth box to clear them out. If something turns out to matter after all, it will come back.'
      ] },
      { heading: 'Make it a weekly habit', paragraphs: [
        'Once a week, go through your open tasks and place each one in a box. It takes ten minutes and makes the next week clearer. Teams can do the same with shared work in a short planning meeting.',
        'In Agram you can use priority and due dates to mirror the matrix, assign tasks with a clear owner and deadline, and see scheduled work on the team calendar.'
      ] }
    ]
  },
  {
    slug: 'time-blocking-guide',
    title: 'Time blocking: how to plan your week around your tasks',
    description: 'How to time block your week: list your tasks, estimate time, put focus blocks on the calendar, leave buffers and review what actually happened.',
    category: 'Planning', published: '2026-12-17', updated: '2026-12-17', readMinutes: 5,
    related: ['team-calendar-app', 'focus-timer-pomodoro-app', 'recurring-tasks-app'],
    intro: 'Time blocking means giving your important tasks a specific slot on the calendar, instead of fitting them around meetings. It turns a to-do list into a plan you can actually follow.',
    sections: [
      { heading: 'Start from your task list', paragraphs: [
        'List what you need to finish this week, with deadlines. Estimate how long each task will take, and be generous: most work takes longer than we expect. Mark the two or three tasks that matter most.'
      ] },
      { heading: 'Block the most important work first', paragraphs: [
        'Put your most important tasks on the calendar first, at the times you concentrate best. For many people that is the morning. Then add meetings and smaller tasks around them. Treat a focus block like a meeting with yourself that you do not move without a good reason.'
      ] },
      { heading: 'Leave buffers', paragraphs: [
        'A calendar planned to the minute breaks the first time something runs over. Leave gaps between blocks, and keep an open block each day for messages, reviews and the unexpected. Group small tasks, such as replies and approvals, into one block instead of scattering them.'
      ], list: ['Leave 10 to 15 minutes between blocks', 'Keep one open block each day', 'Batch small tasks together', 'Put recurring work in the same slot each week'] },
      { heading: 'Review and adjust', paragraphs: [
        'At the end of the week, compare what you planned with what happened. Which tasks took longer? Which blocks were interrupted? Use what you learn to plan the next week more realistically.'
      ] },
      { heading: 'Time blocking in a team', paragraphs: [
        'Time blocking works best when your team can see your deadlines and respects focus time. Share deadlines on a team calendar, agree when people are expected to answer chat, and avoid booking meetings into others’ focus blocks.',
        'Agram shows task deadlines on a team calendar and lets each person subscribe to their own deadlines from Google Calendar, Outlook or Apple Calendar, so your blocks and your tasks sit side by side.'
      ] }
    ]
  },
  {
    slug: 'manage-staff-tasks-without-whatsapp-groups',
    title: 'How to manage staff tasks without WhatsApp groups',
    description: 'Why work requests get lost in WhatsApp groups, and a simple way to move staff tasks into one place with owners, deadlines and reminders.',
    category: 'Teamwork', published: '2026-12-17', updated: '2026-12-17', readMinutes: 6,
    related: ['whatsapp-groups-for-work-alternative', 'for-small-businesses', 'employee-task-tracker'],
    intro: 'Many small businesses run on WhatsApp groups. They are quick to start and everyone already has the app. The trouble starts when the group becomes the task list: requests scroll away, nobody is sure who agreed to what, and the owner ends up chasing people one by one.',
    sections: [
      { heading: 'Why WhatsApp groups struggle with tasks', paragraphs: [
        'A chat is a stream. It is good for quick questions and bad at remembering. A request made on Monday is buried under photos and good-morning messages by Wednesday. There is no owner, no deadline and no way to tick it off, so the only way to know whether something happened is to ask again.',
        'Work and personal life also mix. Staff get work messages late at night, and leaving the job means leaving the group with all its history still on their phone.'
      ] },
      { heading: 'Keep chat for chat, move tasks to a list', paragraphs: [
        'You do not have to give up chat. Keep it for quick questions and updates, and move anything that needs doing into a shared task list. A task has one owner, a deadline and a place to tick it off. Everyone can see what is open without scrolling.'
      ], list: ['One owner for each task, never “everyone”', 'A deadline, even a rough one', 'A short checklist for jobs with several steps', 'Photos and files attached to the task, not lost in chat'] },
      { heading: 'Make the switch in one week', paragraphs: [
        'Pick one team or one shop to start. For a week, every request that needs action goes into the task app instead of the group. When someone asks for something in chat, reply by creating the task and giving it to them. By the end of the week the habit is usually set.',
        'Set up repeating tasks for routine work, such as opening checklists, weekly stock counts or monthly reports, so nobody has to remember to ask for them.'
      ] },
      { heading: 'Follow up without chasing', paragraphs: [
        'With tasks in one place, you can see what is overdue at a glance and follow up only where it matters. Reminders before the deadline do the nudging for you.',
        'Agram was built for this switch: team chat where any message can become a task, staff who accept or decline what they are given, reminders with alarms, offline use and an interface in Hindi, Tamil, Marathi and other languages, free during early access.'
      ] }
    ]
  },
  {
    slug: 'raci-chart-guide',
    title: 'RACI chart: how to make clear who does what',
    description: 'What a RACI chart is, how to fill one in for a project, the common mistakes to avoid, and a simple version small teams can use in a shared note.',
    category: 'Teamwork', published: '2026-12-17', updated: '2026-12-17', readMinutes: 5,
    related: ['project-management-tool', 'team-management-software', 'team-wiki-software'],
    intro: 'A RACI chart lists the main tasks of a project and, for each one, who is Responsible, Accountable, Consulted and Informed. It takes half an hour to make and saves weeks of confusion about who was meant to do what.',
    sections: [
      { heading: 'The four letters', list: ['Responsible: does the work', 'Accountable: owns the outcome and signs it off; only one person', 'Consulted: gives input before the work is done', 'Informed: is told when it is done'], paragraphs: [
        'Each row is a task or deliverable, and each column is a person or role. In each cell you write one of the letters, or leave it blank.'
      ] },
      { heading: 'How to fill one in', paragraphs: [
        'List the five to fifteen tasks that matter most, not every small step. For each, name exactly one person as Accountable. Then mark who does the work, who must be asked first and who just needs to know. Share the chart and ask each person to confirm their row.'
      ] },
      { heading: 'Common mistakes', paragraphs: [
        'Too many Accountables means nobody is. Too many Consulted slows everything down. A person with no R or A on any task may not need to be on the project. A task with no R will not get done.'
      ] },
      { heading: 'Keep it where the work is', paragraphs: [
        'A RACI chart is only useful if people look at it. Keep it in a shared note next to the project, and make sure each Responsible person also has the task in their list with a deadline.',
        'In Agram you can keep the chart as a table in a project notebook and give each task one owner who accepts it, so the chart and the work agree.'
      ] }
    ]
  },
  {
    slug: 'run-a-weekly-team-meeting',
    title: 'How to run a weekly team meeting in 30 minutes',
    description: 'A 30-minute weekly team meeting agenda: wins, priorities, blockers and decisions, with notes that turn into tasks before the meeting ends.',
    category: 'Meetings', published: '2026-12-17', updated: '2026-12-17', readMinutes: 5,
    related: ['shared-notes-app-for-teams', 'task-management-app', 'team-calendar-app'],
    intro: 'A weekly team meeting should leave everyone clear on this week’s priorities and unblocked. It does not need an hour. With a fixed agenda and notes written during the meeting, 30 minutes is enough for most small teams.',
    sections: [
      { heading: 'A fixed agenda', list: ['5 minutes: wins from last week', '10 minutes: this week’s top priorities', '10 minutes: blockers and who will clear them', '5 minutes: decisions and action items read back'], paragraphs: [
        'Keep the same order every week so people know what to bring.'
      ] },
      { heading: 'Prepare before, not during', paragraphs: [
        'Ask everyone to add their priorities and blockers to a shared note before the meeting. The meeting is then for discussing, not for reading out updates that could be read in advance.'
      ] },
      { heading: 'Turn talk into tasks', paragraphs: [
        'Every action agreed in the meeting gets one owner and a date, written down before the meeting ends. Read them back in the last five minutes. If an item has no owner, it is not an action yet.'
      ] },
      { heading: 'Keep it short', paragraphs: [
        'Move long discussions to a separate conversation with only the people involved. Start on time even if someone is late, and end early when you can.',
        'Agram’s meeting notes template has sections for the agenda, decisions and action items, and each action can become a task with an owner and a deadline.'
      ] }
    ]
  },
  {
    slug: 'use-ai-assistant-with-team-tasks',
    title: 'How to use Claude or ChatGPT with your team’s task list',
    description: 'Connect an AI assistant to your team’s tasks, chats and notes with MCP, what it can do for you, and how to keep it safe with permissions and an audit log.',
    category: 'Tools', published: '2026-12-17', updated: '2026-12-17', readMinutes: 6,
    related: ['ai-productivity-app-mcp', 'productivity-app-for-teams', 'for-software-teams'],
    intro: 'AI assistants are good at planning, summarising and drafting. Until recently they could not see your team’s actual work. The Model Context Protocol (MCP) changes that: it lets an assistant connect to a work app and use it on your behalf, within your permissions.',
    sections: [
      { heading: 'What MCP is', paragraphs: [
        'MCP is an open standard for connecting AI assistants to apps. An app that runs an MCP server describes what it can do, such as listing tasks or posting a message. An assistant that supports MCP can then use those abilities when you ask it to.'
      ] },
      { heading: 'Useful things to ask', list: ['Plan my day from what is due and overdue', 'Summarise the last day of the marketing chat and list decisions', 'Create tasks from these meeting notes and assign them', 'Draft a status update from this week’s finished tasks', 'Find the notebook page about our refund process'], paragraphs: [
        'Start with reading and summarising, then move to creating and updating once you trust the results.'
      ] },
      { heading: 'Keep it safe', paragraphs: [
        'The assistant should sign in as you and see only what you can see. Check what it is about to change before it sends a message or assigns work to someone. Use an app that records the assistant’s changes in an audit log, and disconnect it when you no longer need it.'
      ] },
      { heading: 'Connecting Agram', paragraphs: [
        'Agram has a built-in MCP server. Add it as a connector in Claude, ChatGPT, Cursor or another assistant that supports remote MCP servers, sign in, and the assistant can read and update your tasks, chats and notebooks as you. Every change appears in your team’s audit log. The integrations page has the details.'
      ] }
    ]
  },
];
