// Free templates, each mirroring a template that ships in Agram notebooks (src/components/noteTemplates.js).
// body is plain Markdown that people can copy into any tool; the page invites them to use it in Agram.
export const templates = [
  {
    slug: 'meeting-notes-template', appName: 'Meeting notes', updated: '2026-12-13',
    title: 'Free meeting notes template',
    description: 'A simple meeting notes template with agenda, notes, decisions and action items with owners. Copy it free, or use it in Agram where actions become tasks.',
    intro: 'Good meeting notes answer three questions: what did we decide, who is doing what, and by when. This template keeps those answers at the top, so nobody has to read the whole page to find them.',
    body: `# Meeting · [date]

**Who:** [people in the meeting]

## Agenda
1. [topic]
2. [topic]

## Notes
- [key points, questions, numbers]

## Decisions
> ✅ What we agreed: [decision, and why in one line]

## Action items
- [ ] [action] — @[owner], by [date]
- [ ] [action] — @[owner], by [date]`,
    tips: [
      'Write the decision in one sentence that someone who missed the meeting can understand.',
      'Every action item gets one owner and a date. “Team” is not an owner.',
      'Share the notes within an hour, while people still remember the context.',
    ],
    faqs: [
      ['What should meeting notes include?', 'The people present, the agenda, short notes, the decisions made and the action items with an owner and a due date.'],
      ['How do I turn action items into tasks?', 'In Agram, each checklist item in a notebook can become a task with an owner and a deadline, so follow-ups do not get lost.'],
    ],
  },
  {
    slug: 'project-brief-template', appName: 'Project brief', updated: '2026-12-13',
    title: 'Free project brief template',
    description: 'A one-page project brief template: goal, scope, out of scope, timeline with owners, risks and next steps. Free to copy, or use it in Agram.',
    intro: 'A project brief gets everyone to agree on the goal before work starts. One page is enough: if it does not fit, the project probably needs to be split.',
    body: `# Project brief: [name]

> 🎯 One sentence: what are we doing and why does it matter?

## Goals
- [measurable goal]
- [measurable goal]

## Out of scope
- [what we are deliberately not doing]

## Timeline
| Milestone | Who | When |
|---|---|---|
| [milestone] | [owner] | [date] |
| [milestone] | [owner] | [date] |

## Risks
- [risk and how we will reduce it]

## Next steps
- [ ] [first step] — @[owner]`,
    tips: [
      '“Out of scope” prevents more arguments than any other section. Fill it in.',
      'Give every milestone a single owner.',
      'Revisit the brief when the plan changes, and note what changed.',
    ],
    faqs: [
      ['What is a project brief?', 'A short document that states a project’s goal, scope, timeline, risks and owners, so everyone starts with the same understanding.'],
      ['How long should a project brief be?', 'Usually one page. Link to details instead of adding them to the brief.'],
    ],
  },
  {
    slug: 'weekly-plan-template', appName: 'Weekly plan', updated: '2026-12-13',
    title: 'Free weekly plan template',
    description: 'A weekly planning template with your top three priorities, a day-by-day checklist and a place for wins. Free to copy, or plan your week in Agram.',
    intro: 'A weekly plan works when it is short. Choose three priorities, spread the work across the days, and leave room for the unexpected.',
    body: `# This week

## Top 3 priorities
1. [priority]
2. [priority]
3. [priority]

### Monday
- [ ] [task]
### Tuesday
- [ ] [task]
### Wednesday
- [ ] [task]
### Thursday
- [ ] [task]
### Friday
- [ ] [task]

## Wins of the week
> 🏆 [something worth celebrating]`,
    tips: [
      'Plan the week on Friday afternoon or Monday morning, in 15 minutes.',
      'Keep a quarter of each day free for requests you cannot predict.',
      'Write down one win every week. It makes progress visible.',
    ],
    faqs: [
      ['How do I plan my week effectively?', 'Pick three priorities, place the tasks that serve them on specific days, and review the plan briefly each morning.'],
      ['Can my whole team use a weekly plan?', 'Yes. In Agram each person has My Day for their own plan, and the team board shows everyone’s work.'],
    ],
  },
  {
    slug: 'retrospective-template', appName: 'Retrospective', updated: '2026-12-13',
    title: 'Free team retrospective template',
    description: 'A simple retrospective template: what went well, what could be better, ideas, and the actions the team will take. Free to copy, or run your retro in Agram.',
    intro: 'A retrospective is only useful if something changes afterwards. This template ends with a short list of actions, each with an owner.',
    body: `# Retro: [project or sprint]

## 😀 Went well
- [item]

## 😕 Could be better
- [item]

## 💡 Ideas
- [item]

---

## We will
- [ ] [action] — @[owner], by [date]`,
    tips: [
      'Let everyone write silently for five minutes before discussing.',
      'Pick at most three actions. More rarely get done.',
      'Start the next retro by checking last time’s actions.',
    ],
    faqs: [
      ['What are the questions in a retrospective?', 'What went well, what could be better, and what ideas the team has. Then agree on a few concrete actions.'],
      ['How often should a team run a retrospective?', 'Every two to four weeks, or at the end of each project.'],
    ],
  },
  {
    slug: 'decision-record-template', appName: 'Decision record', updated: '2026-12-13',
    title: 'Free decision record template',
    description: 'A decision record (decision log) template: context, options with trade-offs, the decision and rationale, and what would change your mind. Free to copy.',
    intro: 'Teams forget why they decided things. A decision record captures the context and the reasoning, so future discussions start from facts instead of memory.',
    body: `# Decision record: [title]

## Context
[what situation forced a decision]

## Options considered
| Option | Upside | Trade-off |
|---|---|---|
| [option] | [upside] | [trade-off] |
| [option] | [upside] | [trade-off] |

## Decision and rationale
[what we chose, and why]

## What would change our minds?
- [signal]

## Follow-through
- [ ] [action] — @[owner]`,
    tips: [
      'Write the record when the decision is made, not weeks later.',
      'Include the options you rejected. That is what people ask about later.',
      'Link the record from the tasks it creates.',
    ],
    faqs: [
      ['What is a decision record?', 'A short document that records a decision, the options considered, the reasoning, and the follow-up actions.'],
      ['Where should decision records live?', 'Somewhere the whole team can find them, such as a shared notebook next to the project’s tasks.'],
    ],
  },
  {
    slug: 'handover-checklist-template', appName: 'Team handover', updated: '2026-12-13',
    title: 'Free work handover checklist template',
    description: 'A handover template for passing work to a teammate: current status, open work with owners and dates, blockers and contacts, and first steps. Free to copy.',
    intro: 'Handovers fail when the next person has to guess. This checklist makes sure they know the status, the deadlines, the blockers and exactly what to do first.',
    body: `# Team handover: [area or project]

## Current status
[where things stand, in two or three sentences]

## Open work
| What | Owner | Due |
|---|---|---|
| [task] | [new owner] | [date] |

## Blockers and contacts
- [blocker] — ask [person]

## First steps for the next owner
- [ ] [step]
- [ ] [step]`,
    tips: [
      'Walk through the handover together for ten minutes, even if it is written down.',
      'Transfer tasks explicitly, so the new owner accepts them.',
      'List the people to ask, not just the documents to read.',
    ],
    faqs: [
      ['What should a handover document include?', 'The current status, open work with owners and due dates, blockers, key contacts and the first steps for the new owner.'],
      ['How do I hand over tasks in Agram?', 'Use Transfer on a task. The new owner accepts it, and the history stays with the task.'],
    ],
  },
];
