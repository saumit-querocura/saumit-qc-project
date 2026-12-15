// OpenAPI 3.1 description of Agram's public API (the routes API tokens may use), for Zapier, Make, n8n,
// Postman, code generators and developers. Served at /api/v1/openapi.json.
const id = (name) => ({ name, in: 'path', required: true, schema: { type: 'integer' } });
const team = { name: 'X-Team', in: 'header', required: false, description: 'Team id. Needed when your token is not bound to one team and you are in several.', schema: { type: 'integer' } };
const json = (schema) => ({ content: { 'application/json': { schema } } });
const ok = (description, schema = { type: 'object' }) => ({ 200: { description, ...json(schema) } });
const created = (description) => ({ 201: { description, ...json({ type: 'object' }) } });

const Task = {
  type: 'object',
  properties: {
    id: { type: 'integer' }, title: { type: 'string' }, description: { type: 'string', nullable: true },
    status: { type: 'string', enum: ['backlog', 'todo', 'in_progress', 'review', 'done'] },
    priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
    start_date: { type: 'string', format: 'date', nullable: true }, due_date: { type: 'string', format: 'date', nullable: true },
    due_time: { type: 'string', example: '17:30', nullable: true }, project_id: { type: 'integer', nullable: true },
    assignee_ids: { type: 'array', items: { type: 'integer' } }, progress: { type: 'integer', minimum: 0, maximum: 100 },
    visibility: { type: 'string', enum: ['team', 'private', 'assigned'], description: 'team: everyone in the workspace; private: only whoever made it; assigned: whoever made it, the people assigned and whoever assigned them' },
  },
};
const TaskInput = { type: 'object', properties: { ...Task.properties }, required: ['title'] };
delete TaskInput.properties.id;

export function openApiDocument(base) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Agram API', version: '1.0.0',
      description: 'Work with tasks, chats, notebooks and events in Agram. Create a personal access token in Settings → Integrations, or connect an app with OAuth. A token acts as you, with your permissions. AI assistants can connect over MCP at ' + base + '/mcp.',
      contact: { name: 'Agram', url: base + '/integrations.html' },
    },
    servers: [{ url: base + '/api' }],
    security: [{ bearer: [] }, { oauth: ['read'] }],
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer', description: 'Personal access token (agram_pat_…) from Settings → Integrations.' },
        oauth: { type: 'oauth2', flows: { authorizationCode: { authorizationUrl: base + '/oauth/authorize', tokenUrl: base + '/oauth/token', refreshUrl: base + '/oauth/token', scopes: { read: 'Read your work', write: 'Make changes for you' } } } },
      },
      schemas: { Task, TaskInput },
    },
    paths: {
      '/teams': { get: { summary: 'Your teams', operationId: 'listTeams', responses: ok('Teams', { type: 'array', items: { type: 'object' } }) } },
      '/bootstrap': { get: { summary: 'You, your team, its people and projects', operationId: 'bootstrap', parameters: [team], responses: ok('Workspace') } },
      '/tasks': {
        get: { summary: 'List tasks', operationId: 'listTasks', parameters: [team,
          { name: 'mine', in: 'query', schema: { type: 'integer', enum: [1] } }, { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'project', in: 'query', schema: { type: 'integer' } }, { name: 'assignee', in: 'query', schema: { type: 'integer' } },
          { name: 'due_from', in: 'query', schema: { type: 'string', format: 'date' } }, { name: 'due_to', in: 'query', schema: { type: 'string', format: 'date' } },
          { name: 'q', in: 'query', schema: { type: 'string' } }, { name: 'include_done', in: 'query', schema: { type: 'integer', enum: [1] } }],
        responses: ok('Tasks', { type: 'array', items: { $ref: '#/components/schemas/Task' } }) },
        post: { summary: 'Create a task', operationId: 'createTask', parameters: [team], requestBody: { required: true, ...json({ $ref: '#/components/schemas/TaskInput' }) }, responses: created('The new task') },
      },
      '/tasks/{id}': {
        get: { summary: 'Get a task with checklist and comments', operationId: 'getTask', parameters: [team, id('id')], responses: ok('Task', { $ref: '#/components/schemas/Task' }) },
        patch: { summary: 'Update a task (send only the fields to change)', operationId: 'updateTask', parameters: [team, id('id')], requestBody: { required: true, ...json({ $ref: '#/components/schemas/TaskInput' }) }, responses: ok('Updated task') },
      },
      '/tasks/{id}/comments': { post: { summary: 'Comment on a task', operationId: 'commentOnTask', parameters: [team, id('id')], requestBody: { required: true, ...json({ type: 'object', properties: { body: { type: 'string' } }, required: ['body'] }) }, responses: created('Comment') } },
      '/tasks/{id}/checklist': { post: { summary: 'Add checklist items', operationId: 'addChecklist', parameters: [team, id('id')], requestBody: { required: true, ...json({ type: 'object', properties: { text: { type: 'string' }, items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, done: { type: 'boolean' } } } } } }) }, responses: created('Checklist') } },
      '/search': { get: { summary: 'Search tasks, messages, pages, files, people and projects', operationId: 'search', parameters: [team, { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2 } }], responses: ok('Results') } },
      '/conversations': { get: { summary: 'Your chats', operationId: 'listConversations', parameters: [team], responses: ok('Chats', { type: 'array', items: { type: 'object' } }) } },
      '/conversations/{id}/messages': {
        get: { summary: 'Messages in a chat', operationId: 'listMessages', parameters: [team, id('id')], responses: ok('Messages') },
        post: { summary: 'Send a message', operationId: 'sendMessage', parameters: [team, id('id')], requestBody: { required: true, ...json({ type: 'object', properties: { body: { type: 'string', maxLength: 8000 } }, required: ['body'] }) }, responses: created('Message') },
      },
      '/commands': { get: { summary: 'Slash commands you can use, and the ones you use most', operationId: 'listCommands', parameters: [team], responses: ok('Commands') } },
      '/conversations/{id}/commands': { post: { summary: 'Run a slash command in a chat, as if typed there (e.g. "/task Fix login @ravi tomorrow")', operationId: 'runCommand', parameters: [team, id('id')], requestBody: { required: true, ...json({ type: 'object', properties: { text: { type: 'string', example: '/remind me to call the bank tomorrow 9am' }, client_key: { type: 'string' } }, required: ['text'] }) }, responses: ok('The message posted, or a reply only you see') } },
      '/notebooks': { get: { summary: 'Notebooks you can open', operationId: 'listNotebooks', parameters: [team], responses: ok('Notebooks') } },
      '/notebooks/{id}': { get: { summary: 'A notebook and its pages', operationId: 'getNotebook', parameters: [team, id('id')], responses: ok('Notebook') } },
      '/notebooks/{id}/pages': { post: { summary: 'Create a page (content is a TipTap/ProseMirror document)', operationId: 'createPage', parameters: [team, id('id')], requestBody: { required: true, ...json({ type: 'object', properties: { title: { type: 'string' }, content: { type: 'object' }, parent_id: { type: 'integer' } } }) }, responses: created('Page') } },
      '/pages/{id}': {
        get: { summary: 'A notebook page', operationId: 'getPage', parameters: [team, id('id')], responses: ok('Page') },
        patch: { summary: 'Update a page (send base_version to avoid overwriting someone else’s edit)', operationId: 'updatePage', parameters: [team, id('id')], requestBody: { required: true, ...json({ type: 'object', properties: { title: { type: 'string' }, content: { type: 'object' }, base_version: { type: 'integer' } } }) }, responses: ok('Page') },
      },
      '/events': {
        get: { summary: 'Events in a period', operationId: 'listEvents', parameters: [team, { name: 'from', in: 'query', schema: { type: 'string', example: '2026-12-01T00:00' } }, { name: 'to', in: 'query', schema: { type: 'string', example: '2026-12-31T23:59' } }], responses: ok('Events') },
        post: { summary: 'Create an event (times in the team time zone)', operationId: 'createEvent', parameters: [team], requestBody: { required: true, ...json({ type: 'object', properties: { title: { type: 'string' }, starts_at: { type: 'string', example: '2026-12-15T10:00' }, ends_at: { type: 'string', example: '2026-12-15T10:30' }, description: { type: 'string' }, location: { type: 'string' }, attendee_ids: { type: 'array', items: { type: 'integer' } } }, required: ['title', 'starts_at', 'ends_at', 'attendee_ids'] }) }, responses: created('Event') },
      },
      '/my-day': {
        get: { summary: 'Your plan for a day', operationId: 'getMyDay', parameters: [team, { name: 'day', in: 'query', required: true, schema: { type: 'string', format: 'date' } }], responses: ok('Plan') },
        post: { summary: 'Add a task to your day', operationId: 'planTask', parameters: [team], requestBody: { required: true, ...json({ type: 'object', properties: { day: { type: 'string', format: 'date' }, task_id: { type: 'integer' } }, required: ['day', 'task_id'] }) }, responses: created('Plan') },
      },
    },
    'x-webhooks-note': 'Team admins can send events (task.created, task.updated, task.deleted, comment.created, event.created, event.updated, event.deleted, project.updated, project.deleted) to your URL. Each request carries X-Agram-Signature: sha256=HMAC(secret, "<X-Agram-Timestamp>.<body>").',
    'x-slash-commands-note': 'Team admins can add slash commands from your app in Integrations. Agram POSTs { type: "command", command, text, user, conversation, response_url, plus Slack-style team_id, channel_id, user_id, user_name } signed the same way, and button presses as type "action". Answer within 5 seconds with { text } (only the person sees it) or { visibility: "in_channel", card: { title, text, fields, actions: [{ id, label, style, url }] } }. Slack responses ({ response_type, blocks, replace_original }) work too. POST later answers to response_url (5 times within 30 minutes).',
  };
}
