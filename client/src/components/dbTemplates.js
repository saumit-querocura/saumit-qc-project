// Ready-made databases: properties, views and a few example rows, so a new database is useful straight away.
const opt = (id, name, color) => ({ id, name, color });
const STATUS = { id: 'status', name: 'Status', type: 'status', options: [opt('todo', 'Not started', 'grey'), opt('doing', 'In progress', 'blue'), opt('done', 'Done', 'green')] };
const v = (id, name, type, extra = {}) => ({ id, name, type, filters: [], sorts: [], hidden: [], ...extra });
const iso = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export const DB_TEMPLATES = [
  {
    key: 'empty', icon: '🗂️', name: 'Empty database', hint: 'A table with a few basic properties to start from',
    make: () => ({ title: 'Untitled database', schema: {
      props: [STATUS, { id: 'owner', name: 'Owner', type: 'person' }, { id: 'due', name: 'Due', type: 'date' }, { id: 'tags', name: 'Tags', type: 'multi_select', options: [] }],
      views: [v('table', 'Table', 'table'), v('board', 'Board', 'board', { group_by: 'status' })] }, rows: [{ title: '' }, { title: '' }, { title: '' }] }),
  },
  {
    key: 'projects', icon: '🚀', name: 'Project tracker', hint: 'Projects with owners, priorities, dates and a board',
    make: () => ({ title: 'Projects', schema: {
      props: [STATUS, { id: 'owner', name: 'Owner', type: 'person' },
        { id: 'priority', name: 'Priority', type: 'select', options: [opt('high', 'High', 'red'), opt('med', 'Medium', 'yellow'), opt('low', 'Low', 'grey')] },
        { id: 'due', name: 'Due', type: 'date' }, { id: 'progress', name: 'Progress', type: 'number', format: 'percent' },
        { id: 'team', name: 'Team', type: 'multi_select', options: [opt('design', 'Design', 'purple'), opt('eng', 'Engineering', 'blue'), opt('mkt', 'Marketing', 'orange')] }],
      views: [v('board', 'By status', 'board', { group_by: 'status' }), v('table', 'All projects', 'table', { sorts: [{ prop: 'due', dir: 'asc' }] }),
        v('cal', 'Timeline', 'calendar', { date_prop: 'due' }), v('mine', 'Mine', 'list', { filters: [{ prop: 'owner', op: 'contains', value: 'me' }] })] },
    rows: [
      { title: 'Website refresh', icon: '🌐', props: { status: 'doing', priority: 'high', due: iso(9), progress: 40, team: ['design', 'eng'] } },
      { title: 'Customer interviews', icon: '🎙️', props: { status: 'todo', priority: 'med', due: iso(16), team: ['mkt'] } },
      { title: 'Launch checklist', icon: '✅', props: { status: 'done', priority: 'high', due: iso(-3), progress: 100, team: ['eng', 'mkt'] } },
    ] }),
  },
  {
    key: 'reading', icon: '📚', name: 'Reading list', hint: 'Books and articles, with ratings and a gallery',
    make: () => ({ title: 'Reading list', schema: {
      props: [{ id: 'type', name: 'Type', type: 'select', options: [opt('book', 'Book', 'brown'), opt('article', 'Article', 'blue'), opt('podcast', 'Podcast', 'purple')] },
        { id: 'status', name: 'Status', type: 'status', options: [opt('want', 'Want to read', 'grey'), opt('reading', 'Reading', 'yellow'), opt('read', 'Finished', 'green')] },
        { id: 'author', name: 'Author', type: 'text' }, { id: 'rating', name: 'Rating', type: 'select', options: [opt('5', '★★★★★', 'yellow'), opt('4', '★★★★', 'yellow'), opt('3', '★★★', 'orange'), opt('2', '★★', 'grey'), opt('1', '★', 'grey')] },
        { id: 'link', name: 'Link', type: 'url' }, { id: 'finished', name: 'Finished on', type: 'date' }],
      views: [v('gallery', 'Shelf', 'gallery', { card_size: 'm' }), v('board', 'By status', 'board', { group_by: 'status' }), v('table', 'Everything', 'table')] },
    rows: [
      { title: 'Thinking, Fast and Slow', icon: '🧠', props: { type: 'book', status: 'reading', author: 'Daniel Kahneman' } },
      { title: 'The Mom Test', icon: '☕', props: { type: 'book', status: 'read', author: 'Rob Fitzpatrick', rating: '5', finished: iso(-12) } },
      { title: 'Shape Up', icon: '📐', props: { type: 'book', status: 'want', author: 'Ryan Singer', link: 'https://basecamp.com/shapeup' } },
    ] }),
  },
  {
    key: 'meetings', icon: '🗓️', name: 'Meeting notes', hint: 'Every meeting as a page, on a calendar',
    make: () => ({ title: 'Meeting notes', schema: {
      props: [{ id: 'date', name: 'Date', type: 'date' }, { id: 'type', name: 'Type', type: 'select', options: [opt('standup', 'Stand-up', 'blue'), opt('review', 'Review', 'purple'), opt('1on1', 'One-on-one', 'green'), opt('planning', 'Planning', 'orange')] },
        { id: 'people', name: 'Attendees', type: 'person' }, { id: 'made', name: 'Created by', type: 'created_by' }],
      views: [v('list', 'Recent', 'list', { sorts: [{ prop: 'date', dir: 'desc' }] }), v('cal', 'Calendar', 'calendar', { date_prop: 'date' }), v('table', 'Table', 'table')] },
    rows: [
      { title: 'Weekly planning', icon: '🧭', props: { date: iso(1), type: 'planning' }, content: { type: 'doc', content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Agenda' }] }, { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Decisions' }] }, { type: 'paragraph' },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Action items' }] }, { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] }] }] } },
      { title: 'Design review', icon: '🎨', props: { date: iso(-2), type: 'review' } },
    ] }),
  },
  {
    key: 'content', icon: '✍️', name: 'Content calendar', hint: 'Posts and articles from idea to published',
    make: () => ({ title: 'Content calendar', schema: {
      props: [{ id: 'stage', name: 'Stage', type: 'status', options: [opt('idea', 'Idea', 'grey'), opt('draft', 'Drafting', 'yellow'), opt('review', 'In review', 'purple'), opt('live', 'Published', 'green')] },
        { id: 'publish', name: 'Publish on', type: 'date' }, { id: 'channel', name: 'Channel', type: 'multi_select', options: [opt('blog', 'Blog', 'blue'), opt('li', 'LinkedIn', 'blue'), opt('ig', 'Instagram', 'pink'), opt('news', 'Newsletter', 'orange')] },
        { id: 'writer', name: 'Writer', type: 'person' }],
      views: [v('cal', 'Calendar', 'calendar', { date_prop: 'publish' }), v('board', 'Pipeline', 'board', { group_by: 'stage' }), v('table', 'All posts', 'table')] },
    rows: [
      { title: '5 lessons from our first year', props: { stage: 'draft', publish: iso(5), channel: ['blog', 'li'] } },
      { title: 'Behind the scenes', props: { stage: 'idea', publish: iso(12), channel: ['ig'] } },
      { title: 'Monthly update', props: { stage: 'review', publish: iso(2), channel: ['news'] } },
    ] }),
  },
  {
    key: 'bugs', icon: '🐞', name: 'Bug tracker', hint: 'Issues with severity, assignee and a triage board',
    make: () => ({ title: 'Bugs', schema: {
      props: [{ id: 'status', name: 'Status', type: 'status', options: [opt('new', 'New', 'red'), opt('triaged', 'Triaged', 'orange'), opt('fixing', 'Fixing', 'blue'), opt('fixed', 'Fixed', 'green'), opt('wont', "Won't fix", 'grey')] },
        { id: 'sev', name: 'Severity', type: 'select', options: [opt('s1', 'Critical', 'red'), opt('s2', 'Major', 'orange'), opt('s3', 'Minor', 'yellow'), opt('s4', 'Cosmetic', 'grey')] },
        { id: 'owner', name: 'Assignee', type: 'person' }, { id: 'area', name: 'Area', type: 'multi_select', options: [opt('web', 'Web', 'blue'), opt('android', 'Android', 'green'), opt('desktop', 'Desktop', 'purple')] },
        { id: 'reported', name: 'Reported', type: 'created_time' }, { id: 'by', name: 'Reported by', type: 'created_by' }],
      views: [v('board', 'Triage', 'board', { group_by: 'status' }), v('table', 'All bugs', 'table', { sorts: [{ prop: 'sev', dir: 'asc' }] }),
        v('open', 'Open critical', 'table', { filters: [{ prop: 'sev', op: 'is', value: 's1' }, { prop: 'status', op: 'is_not', value: 'fixed' }] })] },
    rows: [
      { title: 'Login button unresponsive on slow networks', props: { status: 'triaged', sev: 's2', area: ['web'] } },
      { title: 'Typo on the settings page', props: { status: 'new', sev: 's4', area: ['desktop'] } },
    ] }),
  },
  {
    key: 'crm', icon: '🤝', name: 'Contacts (CRM)', hint: 'People and companies with a sales pipeline',
    make: () => ({ title: 'Contacts', schema: {
      props: [{ id: 'stage', name: 'Stage', type: 'status', options: [opt('lead', 'Lead', 'grey'), opt('talk', 'In talks', 'blue'), opt('proposal', 'Proposal', 'purple'), opt('won', 'Won', 'green'), opt('lost', 'Lost', 'red')] },
        { id: 'company', name: 'Company', type: 'text' }, { id: 'email', name: 'Email', type: 'email' }, { id: 'phone', name: 'Phone', type: 'phone' },
        { id: 'value', name: 'Deal value', type: 'number', format: 'currency' }, { id: 'owner', name: 'Owner', type: 'person' }, { id: 'next', name: 'Next follow-up', type: 'date' }],
      views: [v('board', 'Pipeline', 'board', { group_by: 'stage', summaries: { value: 'sum' } }), v('table', 'All contacts', 'table', { summaries: { value: 'sum' } }), v('cal', 'Follow-ups', 'calendar', { date_prop: 'next' })] },
    rows: [
      { title: 'Asha Rao', props: { stage: 'talk', company: 'Lumen Labs', email: 'asha@example.com', value: 120000, next: iso(3) } },
      { title: 'Daniel Costa', props: { stage: 'proposal', company: 'Norte Foods', value: 85000, next: iso(6) } },
      { title: 'Mei Tanaka', props: { stage: 'lead', company: 'Kumo Studio' } },
    ] }),
  },
];
