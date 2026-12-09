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
  }
];
