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
    description: 'Delegation that works: define the outcome, agree the deadline, share context, set check-in points, and let the owner decide how. A practical guide for team leads.',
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
    description: 'Simple team chat rules that reduce noise and stress: write complete messages, use threads, turn requests into tasks, respect off-hours, and keep decisions findable.',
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
  }
];
