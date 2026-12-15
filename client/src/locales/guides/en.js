// Guides: short walk-throughs of the parts of the app that take a minute to learn (workflows, shared chats with
// other organisations, the rules admins set for them, and working across several teams).
// Every language file in this folder has the same shape as this one: the same `ui` keys, the same guides and the
// same number of cards in each. tests/guides-i18n.test.mjs checks the shapes. Keep the product name out of the text,
// because a team can rename the app. {0} and {1} are filled in by the app.
export default {
  ui: {
    guides: 'Guides',
    guidesIntro: 'Short walk-throughs of the parts that take a minute to learn. Open one any time.',
    howItWorks: 'How it works',
    open: 'Open guide',
    next: 'Next',
    back: 'Back',
    done: 'Done',
    close: 'Close',
    showMe: 'Show me',
    of: '{0} of {1}',
    steps: '{0} steps',
    forAdmins: 'For admins',
    take: 'Take the guide',
    notNow: 'Not now',
    nudgeWorkflows: 'New to workflows? A one-minute guide shows how they work.',
    nudgeShared: 'New to shared chats? A one-minute guide shows how they work.',
    when: 'When',
    check: 'Check',
    do: 'Do',
    you: 'You',
    external: 'External',
    guest: 'Guest',
    trusted: 'Trusted',
    ask: 'Ask',
    blocked: 'Blocked',
  },
  guides: {
    workflows: {
      title: 'Workflows, step by step',
      blurb: 'Let routine steps happen by themselves, with a rule of “when this happens, do that”.',
      cards: [
        { title: 'A small rule that runs itself', text: 'A workflow waits for something to happen, checks that it is the kind you care about, then does the steps you chose. No code needed.' },
        { title: 'When: what starts it', text: 'A task moves or is created, someone posts in a chat, fills in a form or joins the team, a set time comes round, or someone presses Run.' },
        { title: 'Check: only when it matches', text: 'Narrow it down so it runs only when it should: only urgent tasks, only one project, or only messages that mention “help”.' },
        { title: 'Do: the steps, in order', text: 'Post a message, notify people, create or change a task, comment, or wait a while first. Fill-ins like {task} and {person} become the real task and name.' },
        { title: 'Try it before it goes on', text: 'While you build, it is read back in plain words, anything missing is listed, and an example run shows what would happen without sending anything. Every real run is kept in History.' },
        { title: 'Who can do what', text: 'Admins and managers build workflows and switch them on. Everyone can see them, press Run and fill in forms. Anything a workflow posts is marked as coming from it.' },
      ],
    },
    shared: {
      title: 'Chats with other organisations',
      blurb: 'Talk with clients, partners and freelancers in one chat, while each side stays in charge of its own people.',
      cards: [
        { title: 'One chat, more than one organisation', text: 'Shared chats sit apart from your team’s own Messages. People from outside see only the chats they are in, never your tasks, your people or your other chats.' },
        { title: 'Invite by email', text: 'Start a chat with New, or invite people later from People & settings. Each invite link works once, and only for the email it was sent to.' },
        { title: 'They choose how to join', text: 'Someone you invite joins with their own team, so their colleagues can come in too, or on their own as a guest.' },
        { title: 'Always clear who is who', text: 'Everyone’s organisation shows next to their name, and people from outside are marked External or Guest. A line at the top says who can read the chat.' },
        { title: 'Each side keeps its own rules', text: 'Your organisation decides how long its people keep the history. Files can be shared only while every side allows them.' },
        { title: 'Leaving and coming back', text: 'You can leave a chat any time from People & settings. Someone in the chat can invite you back later.' },
      ],
    },
    rules: {
      title: 'Shared chat rules for admins',
      blurb: 'Decide who can talk with people outside your team, and how long history is kept.',
      cards: [
        { title: 'Your team’s rules', text: 'Admins set them on the rules tab in Shared chats: who can start chats and invite people, who can connect your team to another organisation’s chat, guests, files and history.' },
        { title: 'Requests to approve', text: 'When someone without that permission accepts an invite for your team, the request waits for an admin under “Waiting for you”.' },
        { title: 'Trusted, Ask or Blocked', text: 'Mark each organisation you work with. Trusted connects straight away, Ask follows your usual rule, and Blocked stops new chats between you.' },
        { title: 'Stay in control', text: 'Allow invites only to the email domains you list, remove an organisation from a chat, or export a chat for your own records.' },
      ],
    },
    teams: {
      title: 'When you are in several teams',
      blurb: 'One account for every team, and always clear which team you are speaking for.',
      cards: [
        { title: 'One account, many teams', text: 'Switch teams from the team name at the top of the sidebar. Each team has its own tasks, chats and workflows.' },
        { title: 'Choose which team speaks', text: 'When you start a shared chat, pick which of your teams it comes from. Under each chat’s name you can see which side you are on.' },
        { title: 'Each team’s rules apply', text: 'In a team’s chats you follow that team’s rules. Filter the Shared chats list by team to see one side at a time.' },
      ],
    },
  },
};
