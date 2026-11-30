// Starter packs: a ready-made first project so a new team doesn't start from a blank page.
// Each task: [title, priority, due in N days (null = none), checklist items, status]
export const STARTERS = {
  marketing: {
    name: 'Marketing', project: 'Campaign launch', color: '#c0508a', description: 'Plan, create and launch a campaign',
    tasks: [
      ['Agree the campaign goal and audience', 'high', 2, ['Who is it for?', 'What should they do?', 'How will we measure it?'], 'in_progress'],
      ['Write the key message and copy', 'high', 5, ['Headline', 'Short version', 'Long version']],
      ['Design the visuals', 'medium', 8, ['Social posts', 'Banner', 'Email header']],
      ['Schedule social posts', 'medium', 10, []],
      ['Send the launch email', 'urgent', 12, ['Final proofread', 'Test send', 'Send']],
      ['Review results after one week', 'low', 19, []],
    ],
  },
  operations: {
    name: 'Office & admin', project: 'Office running', color: '#2f8fd1', description: 'Everyday admin, suppliers and paperwork',
    tasks: [
      ['Pay this month’s supplier invoices', 'high', 3, ['Check amounts', 'Approve', 'Pay'], 'todo'],
      ['Order office supplies', 'low', 7, []],
      ['Renew the insurance policy', 'urgent', 14, ['Get two quotes', 'Choose', 'Sign']],
      ['Monthly team meeting', 'medium', 6, ['Agenda', 'Book the room', 'Share notes']],
      ['Update the contacts list', 'low', null, []],
    ],
  },
  event: {
    name: 'Event', project: 'Team event', color: '#e0a52c', description: 'From idea to the day itself',
    tasks: [
      ['Set the date, budget and guest list', 'high', 3, ['Date', 'Budget', 'Guests'], 'in_progress'],
      ['Book the venue', 'urgent', 7, ['Shortlist 3 venues', 'Visit', 'Book']],
      ['Send invitations', 'high', 10, []],
      ['Arrange food and drinks', 'medium', 18, ['Dietary needs', 'Order']],
      ['Plan the running order', 'medium', 21, []],
      ['Thank-you message afterwards', 'low', 30, []],
    ],
  },
  software: {
    name: 'Software', project: 'Product release', color: '#7c6fdb', description: 'Build, test and ship the next release',
    tasks: [
      ['Write the release plan', 'high', 2, ['Scope', 'Risks', 'Dates'], 'in_progress'],
      ['Build the main feature', 'high', 9, ['Design', 'Code', 'Code review']],
      ['Fix the top 5 reported bugs', 'medium', 9, []],
      ['Test on all supported devices', 'high', 12, ['Windows', 'Phone', 'Browser']],
      ['Write the release notes', 'medium', 13, []],
      ['Release and monitor', 'urgent', 14, ['Release', 'Watch errors for a day']],
    ],
  },
  health: {
    name: 'Clinic / care', project: 'Patient onboarding', color: '#0e8f83', description: 'A smooth first week for every new patient',
    tasks: [
      ['Welcome call with the new patient', 'high', 1, ['Introduce the care team', 'Answer questions'], 'todo'],
      ['Collect medical history', 'urgent', 2, ['Allergies', 'Medication', 'Previous treatment']],
      ['Book the first appointment', 'high', 3, []],
      ['Send the welcome pack', 'medium', 4, []],
      ['Check in after one week', 'medium', 8, []],
    ],
  },
  personal: {
    name: 'Small team / personal', project: 'Getting organised', color: '#3e7d4f', description: 'A simple place for everything on your plate',
    tasks: [
      ['List everything that’s on my mind', 'medium', 0, [], 'in_progress'],
      ['Pick the 3 most important things this week', 'high', 1, []],
      ['Invite the people I work with', 'medium', 2, []],
      ['Plan tomorrow in My Day', 'low', 1, []],
    ],
  },
};

export const starterList = () => Object.entries(STARTERS).map(([key, s]) => ({ key, name: s.name, project: s.project, color: s.color, description: s.description, tasks: s.tasks.length }));
