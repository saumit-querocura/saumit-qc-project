// Questionnaire v2 → versioned, side-effect-free Enterprise blueprint.
// Stable IDs are independent of customer copy. No database, network or quote dependency.
const choices = (entries) => entries.map(([id, label]) => ({ id, label }));
const choose = (id, label, entries) => ({ id, label, type:'choice', options:choices(entries) });
const multi = (id, label, entries, emptyLabel) => ({ id, label, type:'multiple', options:choices(entries), emptyLabel });
const field = (id, label, type, more = {}) => ({ id, label, type, ...more });
const vendors = [
  ['google','Google Workspace'],['microsoft','Microsoft 365 / Outlook'],['teams','Microsoft Teams'],
  ['slack','Slack'],['github','GitHub'],['zoom','Zoom'],['jira','Jira'],['salesforce','Salesforce'],
  ['zoho','Zoho'],['tally','TallyPrime'],['razorpay','Razorpay'],['hrms','Corporate HRMS'],
  ['sap','SAP Business One'],['oracle','Oracle ERP'],['dynamics','Dynamics 365'],['custom','Custom system'],
];
const industries = [
  ['technology','Technology'],['healthcare','Healthcare'],['education','Education'],['manufacturing','Manufacturing'],
  ['retail','Retail'],['finance','Finance'],['professional_services','Professional services'],['custom','Other'],
];
const layouts = [['flat','Flat'],['departmental','Departmental'],['hierarchical','Hierarchical'],['matrix','Matrix'],['multi_subsidiary','Multi-subsidiary']];
export const questionnaire = {
  schemaVersion: 1,
  questionnaireVersion: 'enterprise-discovery@2',
  sections: [
    { id:'organisation', title:'Organisation', description:'Tell us how your people are organised. We’ll suggest a starting structure.', fields:[
      field('name','Organisation name','text',{maxLength:100}),
      choose('industry','Industry',industries),
      field('licensedSeats','Employees who need Agram licences','integer',{min:1,max:1000000}),
      multi('location','Location-specific requirements',[
        ['branches','Branch or regional teams'],['schedules','Time zones, work schedules or holidays'],['policies','Regional policies and reporting'],
      ],'None: one shared configuration'),
      choose('structure','Organisation structure',layouts),
      { ...choose('depth','Hierarchy depth',[['1-2','1–2 levels'],['3-5','3–5 levels'],['6+','6 or more levels']]), hideWhen:{id:'structure',equals:'flat'} },
      choose('onboarding','Employee onboarding',[['invites','Invitations'],['csv','CSV / Excel'],['hrms','HRMS sync'],['directory','Corporate directory']]),
    ]},
    { id:'preferences', title:'Ways of working', description:'Choose how work moves, how decisions are reported, and what your rollout needs.', fields:[
      choose('workflow','Workflow',[['standard','Standard'],['approval','Approval-based'],['multi_stage','Multi-stage'],['custom','Custom']]),
      choose('reporting','Reporting',[['team','Team'],['department','Department'],['executive','Executive'],['custom','Custom']]),
      choose('branding','Branding',[['standard','Standard'],['corporate','Corporate branding'],['domain','Custom domain']]),
      choose('auth','Authentication',[['standard','Standard login'],['microsoft','Microsoft SSO'],['google','Google SSO'],['other','Other SSO']]),
      choose('migration','Migration',[['none','None'],['employees','Employees only'],['tasks','Tasks and projects'],['full','Full migration']]),
      choose('infrastructure','Infrastructure',[['shared','Shared cloud'],['dedicated','Dedicated cloud'],['private','Private deployment']]),
      choose('support','Account management',[['standard','Named account contact'],['enhanced','Enhanced support'],['exclusive','Exclusive manager']]),
      choose('launch','Target launch',[['month','Within a month'],['1-3','1–3 months'],['3-6','3–6 months'],['flexible','Flexible']]),
    ]},
    { id:'connections', title:'Integrations', description:'Describe the systems you want to connect. This does not grant access. Never enter passwords or keys.', fields:[
      multi('integrations','Systems to connect',vendors,'None: skip integrations'),
    ]},
  ],
  connectorFields:[
    field('edition','System name or edition','text',{maxLength:80,optional:true}),
    multi('objects','Data to synchronise',[
      ['employees','Employees'],['tasks','Tasks'],['calendars','Calendars'],['documents','Documents'],['reports','Reports'],['other','Other'],
    ]),
    choose('direction','Direction',[['inbound','Into Agram'],['outbound','From Agram'],['two_way','Two-way']]),
    choose('frequency','Frequency',[['realtime','Real-time'],['hourly','Hourly'],['daily','Daily']]),
    choose('api','API access available?',[['yes','Yes'],['no','No'],['unsure','Unsure']]),
    choose('admin','IT administrator available?',[['yes','Yes'],['no','No'],['unsure','Unsure']]),
    choose('test','Test environment available?',[['yes','Yes'],['no','No'],['unsure','Unsure']]),
    choose('migration','Existing data to migrate?',[['yes','Yes'],['no','No'],['unsure','Unsure']]),
  ],
};
const fields = questionnaire.sections.flatMap(section => section.fields);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const keysAllowed = (v, keys) => plain(v) && Object.keys(v).every(k => keys.includes(k));
export class BlueprintInputError extends Error {
  constructor(message, field) { super(message); this.field=field; }
}
function parse(f, v, path) {
  const fail = (why) => { throw new BlueprintInputError(why, path); };
  if (f.type === 'text') {
    if (f.optional && (v === undefined || v === '')) return '';
    if (typeof v !== 'string' || v.length > f.maxLength || (!f.optional && !v.trim()) || /[\p{Cc}\p{Cf}]/u.test(v))
      return fail(`Enter ${f.label.toLowerCase()} using up to ${f.maxLength} characters.`);
    return v.trim();
  }
  if (f.type === 'integer') {
    if (!Number.isSafeInteger(v) || v < f.min || v > f.max) return fail('Enter a whole number of licences between 1 and 1,000,000.');
    return v;
  }
  const valid = f.options.map(o => o.id);
  if (f.type === 'choice') {
    if (!valid.includes(v)) return fail(`Choose an option for ${f.label.toLowerCase().replace(/\?$/, '')}.`);
    return v;
  }
  if (!Array.isArray(v) || (v.length === 0 && !f.emptyLabel) || v.length > valid.length || new Set(v).size !== v.length || !v.every(k=>valid.includes(k))) {
    return fail(`Choose valid, non-duplicate options for ${f.label.toLowerCase()}.`);
  }
  return valid.filter(k => v.includes(k));
}
const departments = {
  technology:['Engineering','Product','Design','QA','Sales','HR','Finance'],
  healthcare:['Administration','Clinical Operations','Nursing','IT','Finance'],
  education:['Administration','Faculty','Admissions','Examinations'],
  manufacturing:['Production','Quality Control','Procurement','Logistics'],
  retail:['Sales','Inventory','Store Operations','Marketing'],
  finance:['Operations','Compliance','Risk','Finance','IT'],
  professional_services:['Client Services','Operations','Sales','Finance'],
  custom:[],
};
const starter = {
  technology:'Release planning and issue follow-up',
  healthcare:'Operational approvals and maintenance (not clinical records)',
  education:'Academic planning, examinations and events',
  manufacturing:'Production planning and quality checks',
  retail:'Store operations and stock follow-up',
  finance:'Operational reviews and compliance checklists',
  professional_services:'Client onboarding and delivery',
  custom:'Confirm a customer-defined starter',
};
const node = (label, kind, children = []) => ({label,kind,children});
const stageSets = {
  standard:['To do','In progress','Done'],
  approval:['To do','In progress','Review','Decision: approve or return','Done'],
  multi_stage:['Intake','Planned','Execution','Review','Done'],
  custom:[],
};
const label = (defs, id, value) => defs.find(f => f.id === id).options.find(o => o.id === value).label;
const nameFor = (id, value) => label(fields,id,value);
const visibility = {
  flat:'Only explicit workspace membership grants access.',
  departmental:'Separate department scopes; membership in one department does not grant access to another.',
  hierarchical:'No automatic parent, child or sibling access. Only approved summaries can roll up.',
  matrix:'Functional teams and project teams have independent memberships.',
  multi_subsidiary:'Subsidiaries are separate workspace boundaries. Consolidated reports need explicit approval.',
};

export function previewEnterpriseBlueprint(input) {
  if (!keysAllowed(input,['schemaVersion','questionnaireVersion','answers','connectors'])
      || input.schemaVersion !== questionnaire.schemaVersion || input.questionnaireVersion !== questionnaire.questionnaireVersion)
    throw new BlueprintInputError('This questionnaire version is not supported. Reload the questionnaire.', 'schemaVersion');
  if (!keysAllowed(input.answers, fields.map(f => f.id))) throw new BlueprintInputError('The questionnaire contains unsupported fields.', 'answers');
  const a = Object.create(null);
  for (const f of fields) {
    if (f.hideWhen && a[f.hideWhen.id] === f.hideWhen.equals) {
      if (Object.hasOwn(input.answers, f.id)) throw new BlueprintInputError('Flat organisations do not specify hierarchy depth.', f.id);
    } else a[f.id] = parse(f, input.answers[f.id], f.id);
  }
  if (!keysAllowed(input.connectors, a.integrations) || Object.keys(input.connectors).length !== a.integrations.length)
    throw new BlueprintInputError('Complete a follow-up for each selected integration only.', 'connectors');
  const connections = a.integrations.map(id => {
    const raw = input.connectors[id];
    if (!keysAllowed(raw, questionnaire.connectorFields.map(f => f.id))) throw new BlueprintInputError('Connector contains unsupported fields.', id);
    const v = Object.fromEntries(questionnaire.connectorFields.map(f => [f.id,parse(f,raw[f.id],`${id}.${f.id}`)]));
    const next = ['Confirm approved scopes, licensing and tenant consent.'];
    if (!v.edition) next.push('Confirm the exact product edition.');
    if (v.api !== 'yes') next.push('Verify API access or assess a supported import.');
    if (v.admin !== 'yes') next.push('Identify an authorised IT administrator.');
    if (v.test !== 'yes') next.push('Arrange a test environment using sanitised data.');
    if (v.direction !== 'inbound') next.push('Review outbound permissions, ownership of records and reconciliation.');
    if (v.frequency === 'realtime') next.push('Validate webhook support, volume limits and retries.');
    if (v.migration !== 'no') next.push('Scope any initial migration separately.');
    return {id, label:nameFor('integrations',id), edition:v.edition, status:'Pending authorisation', active:false,
      objects:v.objects.map(x=>label(questionnaire.connectorFields,'objects',x)), direction:label(questionnaire.connectorFields,'direction',v.direction),
      frequency:label(questionnaire.connectorFields,'frequency',v.frequency), next};
  });
  const deptNodes = (departments[a.industry].length ? departments[a.industry] : ['Name your teams']).map(d=>node(d,'Suggested department'));
  let branches;
  switch (a.structure) {
    case 'flat': branches=[node('Shared workspace','Workspace', [node('Members','Explicit membership')])]; break;
    case 'departmental': branches=deptNodes; break;
    case 'hierarchical': branches=[node('Divisions','Confirm division and parent teams',deptNodes), node('Subteams','Confirm scope and requested depth')]; break;
    case 'matrix': branches=[node('Functional teams','Separate memberships',deptNodes),node('Project teams','Separate memberships',[node('First project','Confirm name and owner')])]; break;
    default: branches=[node('Subsidiary workspace 1','Separate workspace',deptNodes),node('Additional subsidiaries','Confirm organisation boundaries')];
  }
  if (a.location.includes('branches')) branches.push(node('Branch or regional teams','Confirm regional boundaries'));
  const review = [
    { title:'Name teams and confirm membership', status:'Approval required', detail:'Approve team names, owners and membership in each workspace. Nothing is granted by the questionnaire.' },
    { title:'Workflow', status:a.workflow === 'standard' ? 'Available to configure manually' : 'Requires design', detail:a.workflow === 'standard' ? 'Use the normal task stages in an existing workspace.' : 'The stages are a draft. Confirm who approves, how returns work and which steps need new automation.' },
    { title:'Reporting', status:a.reporting === 'team' ? 'Available to configure manually' : 'Planned or scoped', detail:a.reporting === 'team' ? 'Use team-level reporting without widening access.' : 'Agree which summary metrics can roll up without exposing private team records.' },
    { title:'Employee onboarding', status:['invites','csv'].includes(a.onboarding) ? 'Available to configure manually' : 'Planned or scoped', detail:a.onboarding === 'invites' ? 'Use verified employee invitations separately.' : a.onboarding === 'csv' ? 'Convert Excel to a one-column email CSV and review matches before issuing invitations.' : 'Validate the directory or HRMS, ownership, lifecycle and consent before provisioning people.' },
    { title:'Identity', status:a.auth === 'standard' ? 'Available to configure manually' : 'Planned or scoped', detail:a.auth === 'standard' ? 'Keep standard sign-in and workspace two-step sign-in policies.' : 'Enterprise SSO is not activated here. Validate the provider, consent and recovery access.' },
    { title:'Branding', status:a.branding === 'domain' ? 'Planned or scoped' : 'Available to configure manually', detail:a.branding === 'domain' ? 'Verify domain ownership and hosting requirements separately.' : 'Standard branding or workspace name, logo and colours can be set separately.' },
    { title:'Deployment and support', status:'Commercial review', detail:'Confirm deployment fit, support coverage and any bespoke work. The launch target is not a delivery commitment.' },
  ];
  if (a.structure !== 'flat' || a.location.length) review.push({title:'Hierarchy and locations',status:'Planned or scoped',detail:'Confirm workspace boundaries, holiday calendars and any rollups. Advanced hierarchy is not provisioned.'});
  if (a.migration !== 'none') review.push({title:'Migration',status:'Requires design',detail:'Agree record scope, permissions, reconciliation and rollback with a sanitised sample before using production data.'});
  if (a.launch === 'month' && (connections.length || a.auth !== 'standard' || a.migration !== 'none' || a.infrastructure !== 'shared')) {
    review.push({title:'Launch dependencies',status:'Approval required',detail:'Review the aggressive target against connector, identity, migration and deployment approvals. Start with a smaller pilot if needed.'});
  }
  return {
    schemaVersion:1, status:'draft', templateVersions:{industry:`${a.industry}@1`, structure:`${a.structure}@1`, workflow:`${a.workflow}@1`},
    organisation:{name:a.name,industry:nameFor('industry',a.industry),licensedSeats:a.licensedSeats,structure:nameFor('structure',a.structure),
      depth:a.depth??null, locations:a.location.map(x=>nameFor('location',x)), tree:node(a.name,'Proposed organisation',branches)},
    workflow:{name:nameFor('workflow',a.workflow), starter:starter[a.industry], stages:stageSets[a.workflow], enforceApprovals:false},
    choices:Object.fromEntries(['onboarding','reporting','branding','auth','migration','infrastructure','support','launch'].map(k=>[k,nameFor(k,a[k])])),
    permissions:{visibility:visibility[a.structure], xpEnabled:false, grantsCreated:false, rules:[
      'Use explicit memberships and separate team roles. No automatic ancestor or sibling access.',
      'New delegated tasks stay within the task’s team; admins and leads of that team are not eligible recipients. Self-assignment is separate.',
      'Business settings, team visibility and reporting access must be reviewed independently.',
    ]},
    connections, review, billing:{status:'not_quoted'},
  };
}
