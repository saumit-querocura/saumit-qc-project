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

// India: statutory deadlines that come round every month, quarter or year. Each task's last item says when
// it is due: { day } = that day every month, { dates: ['MM-DD', …] } = the next of those dates, plus how it repeats.
STARTERS.india_compliance = {
  name: 'Accounts & compliance (India)', project: 'GST, TDS & tax calendar', color: '#f07b1d',
  description: 'GST returns, TDS, PF/ESI and income-tax dates, repeating by themselves',
  note: 'Due date as usually set by the government. Dates are sometimes extended, so confirm on the GST / income-tax portal.',
  tasks: [
    ['Deposit TDS deducted last month', 'high', null, ['Calculate TDS for the month', 'Pay through challan ITNS 281', 'Save the challan receipt'], 'todo', { day: 7, recurrence: 'monthly' }],
    ['File GSTR-1 (sales / outward supplies)', 'high', null, ['Collect all sales invoices', 'Match with the books', 'File on the GST portal'], 'todo', { day: 11, recurrence: 'monthly' }],
    ['Pay PF and ESI contributions', 'high', null, ['Prepare the ECR / contribution file', 'Pay PF', 'Pay ESI'], 'todo', { day: 15, recurrence: 'monthly' }],
    ['File GSTR-3B and pay GST', 'urgent', null, ['Check input tax credit in GSTR-2B', 'Work out the tax due', 'Pay and file'], 'todo', { day: 20, recurrence: 'monthly' }],
    ['Pay advance tax instalment', 'high', null, ['Estimate this year’s income', 'Work out the instalment', 'Pay through challan 280'], 'todo', { dates: ['06-15', '09-15', '12-15', '03-15'], recurrence: 'quarterly' }],
    ['File quarterly TDS returns (24Q / 26Q)', 'medium', null, ['Collect PAN details of deductees', 'Prepare the return', 'File and issue Form 16A'], 'todo', { dates: ['07-31', '10-31', '01-31', '05-31'] }],
    ['File income-tax return (ITR)', 'urgent', null, ['Download Form 26AS / AIS', 'Collect investment proofs', 'File and e-verify'], 'todo', { dates: ['07-31'], recurrence: 'yearly' }],
    ['File GST annual return (GSTR-9)', 'medium', null, ['Reconcile the year’s returns with the books', 'File GSTR-9'], 'todo', { dates: ['12-31'], recurrence: 'yearly' }],
  ],
};

export const starterList = () => Object.entries(STARTERS).map(([key, s]) => ({ key, name: s.name, project: s.project, color: s.color, description: s.description, tasks: s.tasks.length }));

// Hindi versions of the everyday packs (the compliance pack keeps the official English names)
const HI = {
  operations: { name: 'ऑफ़िस और प्रशासन', project: 'ऑफ़िस का कामकाज', description: 'रोज़ का प्रशासन, सप्लायर और काग़ज़ी काम', tasks: [
    ['इस महीने के सप्लायर बिल चुकाएँ', ['रकम जाँचें', 'मंज़ूरी दें', 'भुगतान करें']], ['ऑफ़िस का सामान मँगवाएँ', []], ['बीमा पॉलिसी रिन्यू करें', ['दो कोटेशन लें', 'चुनें', 'हस्ताक्षर करें']],
    ['मासिक टीम मीटिंग', ['एजेंडा', 'कमरा बुक करें', 'नोट्स साझा करें']], ['संपर्क सूची अपडेट करें', []]] },
  event: { name: 'इवेंट', project: 'टीम इवेंट', description: 'आइडिया से लेकर इवेंट के दिन तक', tasks: [
    ['तारीख़, बजट और मेहमानों की सूची तय करें', ['तारीख़', 'बजट', 'मेहमान']], ['जगह बुक करें', ['3 जगहें चुनें', 'देखने जाएँ', 'बुक करें']], ['निमंत्रण भेजें', []],
    ['खाने-पीने का इंतज़ाम करें', ['खाने की पसंद/परहेज़', 'ऑर्डर करें']], ['कार्यक्रम की रूपरेखा बनाएँ', []], ['बाद में धन्यवाद संदेश भेजें', []]] },
  personal: { name: 'छोटी टीम / निजी', project: 'ज़िंदगी को व्यवस्थित करना', description: 'आपकी सूची की हर चीज़ के लिए एक आसान जगह', tasks: [
    ['जो कुछ भी दिमाग़ में है, लिख डालें', []], ['इस हफ़्ते की 3 सबसे ज़रूरी चीज़ें चुनें', []], ['जिनके साथ काम करते हैं, उन्हें आमंत्रित करें', []], ['मेरा दिन में कल की योजना बनाएँ', []]] },
};

// Portuguese (Brazil) versions: same packs, same timing, translated text.
const PT = {
  marketing: { name: 'Marketing', project: 'Lançamento de campanha', description: 'Planeje, crie e lance uma campanha', tasks: [
    ['Definir o objetivo e o público da campanha', ['Para quem é?', 'O que devem fazer?', 'Como vamos medir?']], ['Escrever a mensagem principal e os textos', ['Título', 'Versão curta', 'Versão longa']],
    ['Criar as peças visuais', ['Posts para redes sociais', 'Banner', 'Cabeçalho do e-mail']], ['Agendar os posts nas redes sociais', []], ['Enviar o e-mail de lançamento', ['Revisão final', 'Envio de teste', 'Enviar']], ['Analisar os resultados após uma semana', []]] },
  operations: { name: 'Escritório e administração', project: 'Rotina do escritório', description: 'Administração do dia a dia, fornecedores e documentos', tasks: [
    ['Pagar as faturas de fornecedores do mês', ['Conferir valores', 'Aprovar', 'Pagar']], ['Comprar material de escritório', []], ['Renovar a apólice de seguro', ['Pedir dois orçamentos', 'Escolher', 'Assinar']],
    ['Reunião mensal da equipe', ['Pauta', 'Reservar a sala', 'Compartilhar a ata']], ['Atualizar a lista de contatos', []]] },
  event: { name: 'Evento', project: 'Evento da equipe', description: 'Da ideia até o grande dia', tasks: [
    ['Definir data, orçamento e lista de convidados', ['Data', 'Orçamento', 'Convidados']], ['Reservar o local', ['Escolher 3 opções', 'Visitar', 'Reservar']], ['Enviar os convites', []],
    ['Organizar comida e bebidas', ['Restrições alimentares', 'Fazer o pedido']], ['Planejar a programação', []], ['Mensagem de agradecimento depois', []]] },
  software: { name: 'Software', project: 'Lançamento de versão', description: 'Desenvolver, testar e publicar a próxima versão', tasks: [
    ['Escrever o plano da versão', ['Escopo', 'Riscos', 'Datas']], ['Desenvolver a funcionalidade principal', ['Design', 'Código', 'Revisão de código']], ['Corrigir os 5 principais bugs reportados', []],
    ['Testar em todos os dispositivos suportados', ['Windows', 'Celular', 'Navegador']], ['Escrever as notas da versão', []], ['Publicar e acompanhar', ['Publicar', 'Acompanhar erros por um dia']]] },
  health: { name: 'Clínica / saúde', project: 'Acolhimento de pacientes', description: 'Uma primeira semana tranquila para cada novo paciente', tasks: [
    ['Ligação de boas-vindas ao novo paciente', ['Apresentar a equipe de cuidado', 'Tirar dúvidas']], ['Coletar o histórico médico', ['Alergias', 'Medicamentos', 'Tratamentos anteriores']],
    ['Agendar a primeira consulta', []], ['Enviar o kit de boas-vindas', []], ['Fazer contato após uma semana', []]] },
  personal: { name: 'Pequena equipe / pessoal', project: 'Organizando a vida', description: 'Um lugar simples para tudo o que está na sua lista', tasks: [
    ['Anotar tudo o que está na minha cabeça', []], ['Escolher as 3 coisas mais importantes da semana', []], ['Convidar as pessoas com quem trabalho', []], ['Planejar amanhã em Meu Dia', []]] },
};
export const EXAMPLE_NOTE = { hi: 'स्टार्टर पैक का उदाहरण कार्य: इसे बदलें, किसी को सौंपें या हटा दें।', en: 'Example task from the starter pack: edit it, assign it to someone, or delete it.', pt: 'Tarefa de exemplo do pacote inicial: edite, atribua a alguém ou exclua.' };

/** A starter pack in the requested language (falls back to English). */
export function starterFor(key, lang) {
  const st = STARTERS[key];
  const tr = lang === 'pt' ? PT[key] : lang === 'hi' ? HI[key] : null;
  if (!tr) return st;
  return { ...st, name: tr.name, project: tr.project, description: tr.description, tasks: st.tasks.map((t, i) => [tr.tasks[i]?.[0] || t[0], t[1], t[2], tr.tasks[i]?.[1] || t[3], t[4]]) };
}
export const starterListFor = (lang) => Object.keys(STARTERS).map((key) => { const s = starterFor(key, lang); return { key, name: s.name, project: s.project, color: s.color, description: s.description, tasks: s.tasks.length }; });
