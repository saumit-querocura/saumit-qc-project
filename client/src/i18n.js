// Interface languages. The app is written in English; this swaps the interface's fixed text for the chosen
// language as it appears on screen (never what people type: task titles, messages, names and so on).
import { HI, HI_RULES } from './i18n-hi.js';
import { loadCoreDictionary, hasCoreLocale } from './i18n-core.js';
import { loadFullLocale, hasFullLocale } from './i18n-full.js';

// Every interface language: its own name in its own script, its English name, and where it is spoken.
// `partial` languages translate the main screens for now; the rest of the app stays in English.
export const LANGUAGE_LIST = [
  { code: 'en', native: 'English', english: 'English', group: 'world' },
  { code: 'as', native: 'অসমীয়া', english: 'Assamese', group: 'india' },
  { code: 'bn', native: 'বাংলা', english: 'Bengali', group: 'india' },
  { code: 'gu', native: 'ગુજરાતી', english: 'Gujarati', group: 'india' },
  { code: 'hi', native: 'हिन्दी', english: 'Hindi', group: 'india' },
  { code: 'kn', native: 'ಕನ್ನಡ', english: 'Kannada', group: 'india' },
  { code: 'mr', native: 'मराठी', english: 'Marathi', group: 'india' },
  { code: 'ml', native: 'മലയാളം', english: 'Malayalam', group: 'india' },
  { code: 'mni', native: 'মৈতৈলোন্', english: 'Manipuri', group: 'india', partial: true },
  { code: 'or', native: 'ଓଡ଼ିଆ', english: 'Odia', group: 'india' },
  { code: 'sip', native: 'འབྲས་ལྗོངས་སྐད།', english: 'Sikkimese', group: 'india', partial: true },
  { code: 'ta', native: 'தமிழ்', english: 'Tamil', group: 'india' },
  { code: 'te', native: 'తెలుగు', english: 'Telugu', group: 'india' },
  { code: 'es', native: 'Español', english: 'Spanish', group: 'world' },
  { code: 'fr', native: 'Français', english: 'French', group: 'world' },
  { code: 'de', native: 'Deutsch', english: 'German', group: 'world' },
  { code: 'el', native: 'Ελληνικά', english: 'Greek', group: 'world' },
  { code: 'it', native: 'Italiano', english: 'Italian', group: 'world' },
  { code: 'pt', native: 'Português', english: 'Portuguese', group: 'world' },
  { code: 'id', native: 'Bahasa Indonesia', english: 'Indonesian', group: 'world' },
  { code: 'fil', native: 'Filipino', english: 'Filipino', group: 'world' },
  { code: 'vi', native: 'Tiếng Việt', english: 'Vietnamese', group: 'world' },
];

// Each language's own name, then its English name, so anyone can find theirs.
const LANGS = Object.fromEntries(LANGUAGE_LIST.map((l) => [l.code, l.native === l.english ? l.native : `${l.native} (${l.english})`]));
export const languages = LANGS;

// BCP 47 tags, for <html lang>, dates and voice typing
export const LOCALE_TAGS = {
  en: 'en', as: 'as-IN', bn: 'bn-IN', gu: 'gu-IN', hi: 'hi-IN', kn: 'kn-IN', mr: 'mr-IN', ml: 'ml-IN', mni: 'mni-IN',
  or: 'or-IN', sip: 'sip', ta: 'ta-IN', te: 'te-IN', es: 'es', fr: 'fr', de: 'de', el: 'el', it: 'it', pt: 'pt-BR',
  id: 'id-ID', fil: 'fil-PH', vi: 'vi-VN',
};

export function getLang() {
  // The website in another language opens the app in that language (/app?lang=es) and remembers it
  try {
    const asked = new URLSearchParams(location.search).get('lang');
    if (asked && LANGS[asked]) { localStorage.setItem('qc.lang', asked); return asked; }
  } catch { /* ignore */ }
  try { const v = localStorage.getItem('qc.lang'); if (v && LANGS[v]) return v; } catch { /* ignore */ }
  for (const pref of navigator.languages?.length ? navigator.languages : [navigator.language || 'en']) {
    const base = String(pref).toLowerCase().split('-')[0];
    if (base === 'en') return 'en';
    if (base === 'tl') return 'fil';
    if (base === 'in') return 'id';
    if (LANGS[base]) return base;
  }
  return 'en';
}
export function setLang(l) { try { localStorage.setItem('qc.lang', l); } catch { /* ignore */ } location.reload(); }

export const PT = {
  'A shared desk': 'Um espaço compartilhado', 'for your team.': 'para sua equipe.',
  'Plan tasks, talk with your team and keep decisions in one workspace.': 'Planeje tarefas, converse com a equipe e reúna as decisões em um só lugar.',
  'Daily summary': 'Resumo do dia', 'Focus on next task': 'Focar na próxima tarefa',
  Preferences: 'Preferências', 'Team workspace': 'Espaço da equipe', 'Settings sections': 'Seções das configurações',
  'No notebooks yet': 'Nenhum caderno por enquanto', 'Clear filters': 'Limpar filtros', 'Clear search': 'Limpar busca',
  // navigation
  Home: 'Início', 'My Day': 'Meu Dia', 'My work': 'Meu trabalho', Delegated: 'Delegadas', Messages: 'Mensagens', Inbox: 'Caixa de entrada',
  Team: 'Equipe', 'Team board': 'Quadro da equipe', Files: 'Arquivos', Digest: 'Resumo', Insights: 'Indicadores', People: 'Pessoas', Projects: 'Projetos', Views: 'Visualizações',
  Settings: 'Configurações', 'New task': 'Nova tarefa', 'Search anything': 'Pesquisar', More: 'Mais', Help: 'Ajuda', 'Switch team': 'Trocar de equipe', Board: 'Quadro',
  // page headers
  'Your plan for today': 'Seu plano para hoje', 'Everything assigned to you': 'Tudo o que foi atribuído a você', 'Work you assigned to other people': 'Trabalho que você atribuiu a outras pessoas',
  'Every task across the team': 'Todas as tarefas da equipe', 'Assignments, mentions and updates': 'Atribuições, menções e novidades', 'Chats and calls with your team': 'Conversas e chamadas com a sua equipe', 'Chats with your team': 'Conversas com a sua equipe',
  'Every document shared on tasks and in chats': 'Todos os documentos compartilhados em tarefas e conversas', 'Summaries, standups and what needs attention': 'Resumos, reuniões diárias e o que precisa de atenção',
  'How the team is doing': 'Como a equipe está indo', 'Everyone in this team': 'Todos nesta equipe',
  // home
  'Good morning': 'Bom dia', 'Good afternoon': 'Boa tarde', 'Good evening': 'Boa noite', 'Plan my day': 'Planejar meu dia', 'Add a task': 'Adicionar tarefa',
  'moved forward': 'avançadas', 'day streak': 'dias seguidos', 'this week': 'esta semana', 'Up next': 'A seguir', 'All my work': 'Todo o meu trabalho', 'Your week': 'Sua semana',
  'tasks done': 'tarefas concluídas', 'Progress today': 'Progresso hoje', 'Team wins': 'Conquistas da equipe', 'Your plate is clear.': 'Você não tem nada pendente.',
  'Getting started': 'Primeiros passos', 'Get your team set up': 'Configure a sua equipe', Hide: 'Ocultar', 'Add your photo': 'Adicione sua foto', 'Turn on notifications': 'Ative as notificações',
  'Move a task forward': 'Avance uma tarefa', 'Say hello in Messages': 'Diga olá em Mensagens', 'Plan today in My Day': 'Planeje hoje em Meu Dia', 'Create or assign a task': 'Crie ou atribua uma tarefa',
  'So teammates recognise you on tasks and in chats': 'Para que colegas reconheçam você em tarefas e conversas', 'Get assignments, messages and calls even when the app is closed': 'Receba atribuições, mensagens e chamadas mesmo com o app fechado',
  'Tick a checklist step, drag the progress bar, or mark something done': 'Marque um item da lista, arraste a barra de progresso ou conclua algo', 'Everyone in the team is in the “Everyone” chat': 'Toda a equipe está na conversa “Todos”',
  'Pick the few things that matter today': 'Escolha as poucas coisas que importam hoje', 'Press N anywhere; give it a due date or a from → to period': 'Pressione N em qualquer lugar; defina um prazo ou um período de → até',
  'Turn on': 'Ativar', 'Make it yours: add your logo and colours': 'Deixe com a sua cara: logo e cores', 'Create your first project': 'Crie seu primeiro projeto', 'Invite the team': 'Convide a equipe',
  'Save a template for repeat work': 'Salve um modelo para trabalho recorrente', Invite: 'Convidar', Branding: 'Identidade visual', 'Open board': 'Abrir quadro',
  // tasks
  'To do': 'A fazer', Backlog: 'Lista de espera', 'In progress': 'Em andamento', 'In review': 'Em revisão', Done: 'Concluída', Urgent: 'Urgente', High: 'Alta', Medium: 'Média', Low: 'Baixa',
  Urgency: 'Urgência', 'No date': 'Sem data', 'Due by': 'Prazo até', 'From → to': 'De → até', From: 'De', To: 'Até', 'Add times': 'Adicionar horários', 'Remove times': 'Remover horários',
  Today: 'Hoje', Tomorrow: 'Amanhã', Yesterday: 'Ontem', Friday: 'Sexta', 'Next week': 'Próxima semana', 'Create task': 'Criar tarefa', Cancel: 'Cancelar', 'Assign to…': 'Atribuir a…', 'Assign to me': 'Atribuir a mim',
  'Add description': 'Adicionar descrição', 'Hide description': 'Ocultar descrição', 'Drop everything: it needs doing now': 'Pare tudo: precisa ser feito agora', 'Important, soon': 'Importante, em breve',
  'Normal priority': 'Prioridade normal', 'Whenever there is time': 'Quando houver tempo', Progress: 'Progresso', Checklist: 'Lista de verificação', Subtasks: 'Subtarefas', Documents: 'Documentos',
  'Add files': 'Adicionar arquivos', Comments: 'Comentários', Activity: 'Atividade', Time: 'Tempo', Transfer: 'Transferir', Focus: 'Foco', 'At risk': 'Em risco', Blocked: 'Bloqueada', Overdue: 'Atrasada',
  'Set a date': 'Definir data', 'Use checklist': 'Usar a lista', 'Set by hand': 'Definido manualmente', 'Add a subtask and press Enter': 'Adicione uma subtarefa e pressione Enter', 'Add a checklist item': 'Adicione um item',
  'Add a description…': 'Adicione uma descrição…', 'Transfer this task': 'Transferir esta tarefa', 'Extend the deadline?': 'Prorrogar o prazo?', 'Change the deadline?': 'Alterar o prazo?', 'Extend deadline': 'Prorrogar prazo',
  'Change deadline': 'Alterar prazo', 'Delete task': 'Excluir tarefa', 'Transfer to someone else…': 'Transferir para outra pessoa…', 'Save as template': 'Salvar como modelo', 'Copy task number': 'Copiar número da tarefa',
  Accept: 'Aceitar', Decline: 'Recusar', Nudge: 'Lembrar', 'Mark done': 'Concluir', Filter: 'Filtrar', List: 'Lista', Calendar: 'Calendário', Timeline: 'Linha do tempo', 'Save view': 'Salvar visualização', 'Add task': 'Adicionar tarefa',
  'Drop tasks here': 'Solte as tarefas aqui', 'Search tasks': 'Pesquisar tarefas', 'Waiting to accept': 'Aguardando aceite', 'Write a comment… type @ to mention a teammate': 'Escreva um comentário… digite @ para mencionar alguém', Comment: 'Comentar',
  // messages & calls
  Everyone: 'Todos', 'Search chats': 'Pesquisar conversas', New: 'Nova', 'New chat': 'Nova conversa', 'Start a chat': 'Iniciar conversa', 'Open chat': 'Abrir conversa', 'Create group': 'Criar grupo', Call: 'Ligar',
  'Direct message': 'Mensagem direta', 'No messages yet': 'Nenhuma mensagem ainda', Seen: 'Visto', Sent: 'Enviado', 'Make this a task': 'Transformar em tarefa', React: 'Reagir', Edit: 'Editar', Delete: 'Excluir',
  'Incoming call…': 'Chamada recebida…', 'Incoming video call…': 'Videochamada recebida…', 'Ringing…': 'Chamando…', 'Connecting…': 'Conectando…', Mute: 'Silenciar', Unmute: 'Ativar som', 'Hang up': 'Desligar',
  'Share your screen': 'Compartilhar tela', 'Stop sharing': 'Parar de compartilhar', Answer: 'Atender',
  // v2.8: description tools, comment threads, calls
  'Catch-up summary': 'Resumo rápido', "What it's about:": 'Do que se trata:', 'Tidy up the description': 'Arrumar a descrição', 'Use this description': 'Usar esta descrição', 'Keep mine': 'Manter a minha',
  'Suggested tidy-up: capitals, full stops, spacing, list markers and common typos. Change anything you like, then save it.': 'Sugestão de ajustes: maiúsculas, pontuação, espaços, marcadores de lista e erros comuns. Altere o que quiser e salve.',
  'Add the remaining point to the checklist': 'Adicionar o ponto restante à lista de verificação', 'Make it a checklist item': 'Transformar em item da lista', 'New checklist items': 'Novos itens da lista de verificação',
  'from the description; edit, untick or add before saving': 'da descrição; edite, desmarque ou adicione antes de salvar', 'Another item': 'Outro item', 'Click to edit': 'Clique para editar',
  Reply: 'Responder', 'Add a reaction': 'Adicionar reação', 'Delete this reply?': 'Excluir esta resposta?',
  'Add people to the call': 'Adicionar pessoas à chamada', 'Add someone to this call': 'Adicionar alguém a esta chamada', 'Search people…': 'Pesquisar pessoas…', 'Nobody matches': 'Ninguém encontrado',
  'Everyone in the team is already here': 'Toda a equipe já está aqui', 'Calls can have up to 8 people.': 'As chamadas podem ter até 8 pessoas.', 'Microphone, camera and speakers': 'Microfone, câmera e alto-falantes',
  Devices: 'Dispositivos', Microphone: 'Microfone', Camera: 'Câmera', Speakers: 'Alto-falantes', 'Your choice is remembered for next time.': 'Sua escolha fica salva para a próxima vez.', 'Looking for devices…': 'Procurando dispositivos…',
  Bigger: 'Maior', Smaller: 'Menor', 'Make the call bigger': 'Aumentar a chamada', 'Make the call smaller': 'Diminuir a chamada', 'Make bigger': 'Aumentar', 'Show everyone': 'Mostrar todos', Minimise: 'Minimizar',
  'Double-click to make bigger': 'Clique duas vezes para aumentar', 'Double-click to show everyone': 'Clique duas vezes para mostrar todos', "That device is being used by another app": 'Esse dispositivo está sendo usado por outro app', "Couldn't switch to that device": 'Não foi possível trocar para esse dispositivo',
  'Shown in the sidebar, on Home and on your invite page': 'Aparece na barra lateral, no Início e na página de convite', 'Choose an app name first.': 'Escolha primeiro um nome para o app.',
  'Your data': 'Seus dados', 'Download my data': 'Baixar meus dados', 'Preparing…': 'Preparando…', 'Your data was downloaded': 'Seus dados foram baixados', 'Please wait a minute before downloading your data again': 'Aguarde um minuto antes de baixar seus dados de novo',
  'Download a copy of everything Agram keeps about you in all your teams: your profile, tasks, comments, messages you sent, time logged, notebooks you own and more.': 'Baixe uma cópia de tudo o que o Agram guarda sobre você em todas as suas equipes: perfil, tarefas, comentários, mensagens enviadas, tempo registrado, cadernos seus e mais.',
  // notebooks
  'Notes that look great': 'Notas bonitas e organizadas', 'Type / to insert a block or @ to mention someone.': 'Digite / para inserir um bloco ou @ para mencionar alguém.', 'Make a notebook just for you, for a few people, or for the whole team. In a page, type / for headings, checklists, callouts, tables and images, and @ to mention someone.': 'Crie um caderno só para você, para algumas pessoas ou para toda a equipe. Numa página, digite / para títulos, listas, destaques, tabelas e imagens, e @ para mencionar alguém.',
  'Edited by you': 'Editado por você', 'Hide the page list': 'Ocultar a lista de páginas', 'Show the page list': 'Mostrar a lista de páginas',
  Notebooks: 'Cadernos', 'Notes for you, for a few people, or for the whole team': 'Notas para você, para algumas pessoas ou para toda a equipe', 'New notebook': 'Novo caderno', 'Start blank or from a template': 'Comece em branco ou com um modelo',
  'Just me': 'Só eu', 'Chosen people': 'Pessoas escolhidas', 'Whole team': 'Toda a equipe', 'Only you can see it': 'Só você vê', 'You pick who can see or edit': 'Você escolhe quem pode ver ou editar', 'Everyone in the team': 'Todos da equipe',
  'Who can see it': 'Quem pode ver', Cover: 'Capa', 'First page': 'Primeira página', 'Create notebook': 'Criar caderno', 'Notebook settings': 'Configurações do caderno', 'Sharing updated': 'Compartilhamento atualizado',
  'Team members can': 'Membros da equipe podem', 'Edit pages': 'Editar páginas', 'Only read (people you add below can edit)': 'Só ler (quem você adicionar abaixo pode editar)', 'People who can edit': 'Quem pode editar',
  'Can edit': 'Pode editar', 'Can view': 'Pode ver', 'All notebooks': 'Todos os cadernos', Page: 'Página', Share: 'Compartilhar', 'Find a notebook…': 'Encontrar um caderno…', 'Shared': 'Compartilhados', '⭐ Favourites': '⭐ Favoritos',
  'Blank page': 'Página em branco', 'Start from nothing': 'Comece do zero', 'Meeting notes': 'Ata de reunião', 'Agenda, notes, decisions, actions': 'Pauta, notas, decisões, ações', 'Project brief': 'Resumo do projeto', 'Goal, scope, timeline, risks': 'Objetivo, escopo, prazos, riscos',
  'Weekly plan': 'Plano semanal', 'Priorities and a day-by-day list': 'Prioridades e lista por dia', Brainstorm: 'Brainstorm', 'Wild ideas first, then pick': 'Ideias livres primeiro, depois escolha', Journal: 'Diário', 'Daily reflection, just for you': 'Reflexão diária, só para você',
  'How-to guide': 'Guia passo a passo', 'Step-by-step instructions (SOP)': 'Instruções passo a passo', Retrospective: 'Retrospectiva', 'What went well, what to change': 'O que deu certo, o que mudar', 'New page': 'Nova página', 'New page inside this page': 'Nova página dentro desta',
  'Saving…': 'Salvando…', '✓ Saved': '✓ Salvo', 'View only': 'Somente leitura', 'Offline: will save when back': 'Sem conexão: salva quando voltar', 'Not saved: see above': 'Não salvo: veja acima', Contents: 'Sumário', 'On this page': 'Nesta página',
  'Page history': 'Histórico da página', 'Restore this version': 'Restaurar esta versão', 'Page options': 'Opções da página', 'Page style': 'Estilo da página', 'Full width': 'Largura total', '🎨 Add a cover': '🎨 Adicionar capa', '⬇️ Download as Markdown': '⬇️ Baixar como Markdown',
  '🖨️ Print or save as PDF': '🖨️ Imprimir ou salvar em PDF', '🔗 Copy page name': '🔗 Copiar nome da página', '📑 Duplicate': '📑 Duplicar', '🗑️ Delete page': '🗑️ Excluir página', 'Remove cover': 'Remover capa', 'Delete this page?': 'Excluir esta página?',
  'Load their version': 'Carregar a versão da outra pessoa', 'Show the latest': 'Mostrar a mais recente', 'Add to favourites': 'Adicionar aos favoritos', 'Remove from favourites': 'Remover dos favoritos', 'Add a caption': 'Adicionar legenda',
  Blocks: 'Blocos', 'Mention a teammate': 'Mencionar alguém', Text: 'Texto', 'Heading 1': 'Título 1', 'Heading 2': 'Título 2', 'Heading 3': 'Título 3', 'Bullet list': 'Lista com marcadores', 'Numbered list': 'Lista numerada', Callout: 'Destaque',
  Warning: 'Aviso', Success: 'Sucesso', Quote: 'Citação', Table: 'Tabela', Image: 'Imagem', Divider: 'Divisória', Code: 'Código', "Today's date": 'Data de hoje', 'Mention someone': 'Mencionar alguém', 'Make task': 'Criar tarefa', 'Text colour': 'Cor do texto', Highlight: 'Destaque de cor',
  'Just start writing': 'Comece a escrever', 'Big section title': 'Título grande', 'Medium section title': 'Título médio', 'Small section title': 'Título pequeno', 'Track things to do': 'Acompanhe o que fazer', 'A simple list': 'Uma lista simples', 'Steps in order': 'Passos em ordem',
  'Make something stand out': 'Destaque algo', 'A red callout': 'Um destaque vermelho', 'A green callout': 'Um destaque verde', 'Someone said…': 'Alguém disse…', 'Rows and columns': 'Linhas e colunas', 'Upload a picture': 'Envie uma imagem', 'A line between sections': 'Uma linha entre seções',
  'Code or plain text block': 'Bloco de código ou texto', 'Insert the date': 'Inserir a data', 'Let a teammate know': 'Avise alguém', 'Opening notebook…': 'Abrindo caderno…', 'Loading page…': 'Carregando página…', 'Loading the editor…': 'Carregando o editor…',
  'Add a page inside': 'Adicionar página dentro', 'Hide pages': 'Ocultar páginas', 'Show pages': 'Mostrar páginas', 'Choose an icon': 'Escolher ícone', 'Surprise me': 'Surpreenda-me', 'Untitled': 'Sem título', 'Write it down, together': 'Anote tudo, juntos',
  // inbox, files, people
  'Mark all read': 'Marcar tudo como lido', 'Clear all': 'Limpar tudo', All: 'Todas', Unread: 'Não lidas', Assignments: 'Atribuições', Mentions: 'Menções', Briefs: 'Resumos', 'Earlier this week': 'No início da semana', Older: 'Mais antigas',
  Everywhere: 'Em todo lugar', 'On tasks': 'Em tarefas', 'In chats': 'Em conversas', 'Added by me': 'Adicionados por mim', Spreadsheets: 'Planilhas', Images: 'Imagens', Other: 'Outros', 'No files yet': 'Nenhum arquivo ainda',
  'Invite people': 'Convidar pessoas', 'Assign a task': 'Atribuir tarefa', Online: 'Online', 'Pause access': 'Pausar acesso', 'Remove from team…': 'Remover da equipe…', 'Reset password': 'Redefinir senha',
  // settings
  'Your profile': 'Seu perfil', Name: 'Nome', 'Job title': 'Cargo', 'Upload a photo': 'Enviar foto', 'Avatar colour': 'Cor do avatar', 'Save profile': 'Salvar perfil', Appearance: 'Aparência', Light: 'Claro', Dark: 'Escuro', System: 'Sistema',
  'Accent colour': 'Cor de destaque', Language: 'Idioma', 'Change password': 'Alterar senha', 'Current password': 'Senha atual', 'New password': 'Nova senha', 'Update password': 'Atualizar senha',
  'Sign out of all other devices': 'Sair de todos os outros dispositivos', 'Desktop notifications': 'Notificações', 'Send test notification': 'Enviar notificação de teste', 'Delete my account': 'Excluir minha conta', 'Delete my account…': 'Excluir minha conta…',
  'Team name': 'Nome da equipe', 'Time zone': 'Fuso horário', 'Leave team': 'Sair da equipe', 'Delete team…': 'Excluir equipe…', Save: 'Salvar', 'Save branding': 'Salvar identidade', 'Discard changes': 'Descartar alterações', 'Starter packs': 'Pacotes iniciais',
  'Add this project': 'Adicionar este projeto', 'Data safety': 'Segurança dos dados', 'Back up now': 'Fazer backup agora', 'Download a backup': 'Baixar um backup', 'App version': 'Versão do app', 'Check for updates': 'Verificar atualizações',
  Labels: 'Etiquetas', Templates: 'Modelos', 'Add label': 'Adicionar etiqueta', 'Main colour': 'Cor principal', 'Light accent': 'Destaque claro', Sidebar: 'Barra lateral', 'App name': 'Nome do app', Tagline: 'Slogan', Font: 'Fonte', Corners: 'Cantos',
  Logo: 'Logo', 'Upload logo': 'Enviar logo', Change: 'Trocar', Remove: 'Remover', 'Start from a look': 'Comece com um visual',
  // sign-in & teams
  'Welcome back': 'Bem-vindo de volta', 'Create your account': 'Crie sua conta', 'Sign in': 'Entrar', 'Create account': 'Criar conta', 'Full name': 'Nome completo', Email: 'E-mail', Password: 'Senha',
  'Forgot password?': 'Esqueceu a senha?', 'New here?': 'Novo por aqui?', 'Create an account': 'Criar uma conta', 'Already have an account?': 'Já tem uma conta?', 'Sign out': 'Sair',
  'Choose a team': 'Escolha uma equipe', 'Create a new team': 'Criar uma nova equipe', 'Join a team': 'Entrar em uma equipe', 'Back to my team': 'Voltar para minha equipe', 'Create team': 'Criar equipe', Back: 'Voltar',
  'Start with': 'Começar com', Blank: 'Em branco', 'Start empty': 'Começar vazio', 'Your teams': 'Suas equipes', 'Create or join a team': 'Criar ou entrar em uma equipe', 'Teamwork,': 'Trabalho em equipe,', 'beautifully organised.': 'lindamente organizado.',
  'Forgot your password?': 'Esqueceu sua senha?', 'Send reset link': 'Enviar link', 'Back to sign in': 'Voltar para entrar', 'Choose a new password': 'Escolha uma nova senha', 'Save and sign in': 'Salvar e entrar', 'Check your email': 'Verifique seu e-mail',
  // tour & help
  'Skip tour': 'Pular tour', Next: 'Próximo', 'Start the tour': 'Começar o tour', "Let's go": 'Vamos lá', 'Got it': 'Entendi', 'Replay the welcome tour': 'Rever o tour', 'Keyboard shortcuts': 'Atalhos de teclado', Close: 'Fechar',
  'Your team': 'Sua equipe', 'Create and assign tasks': 'Crie e atribua tarefas', 'Home and your daily goal': 'Início e sua meta diária', 'The team board': 'O quadro da equipe', 'Open any task': 'Abra qualquer tarefa',
  'Messages and calls': 'Mensagens e chamadas', 'Search everything': 'Pesquise tudo', 'Insights and Digest': 'Indicadores e Resumo', 'Make it yours': 'Deixe com a sua cara', 'Help is always here': 'A ajuda está sempre aqui',
  'Chat with your team': 'Converse com a sua equipe', 'Plan your day': 'Planeje o seu dia', 'Work you handed out': 'Trabalho que você entregou', 'Every document in one place': 'Todos os documentos em um só lugar',
  'Your inbox': 'Sua caixa de entrada', 'Summaries for you': 'Resumos para você', 'Your teammates': 'Seus colegas',
  'Press N anywhere to add a task, and type @name ^fri !high to fill it in instantly.': 'Pressione N em qualquer lugar para criar uma tarefa e digite @nome ^sex !high para preenchê-la na hora.',
  'Press F on an open task for focus mode: a calm timer that tracks time for you.': 'Pressione F numa tarefa aberta para o modo foco: um cronômetro tranquilo que registra o tempo para você.',
  'Plan your morning in My Day; unfinished tasks move to tomorrow by themselves.': 'Planeje sua manhã em Meu Dia; o que ficar pendente passa para amanhã sozinho.',
  'Use the bell on a task to get a reminder exactly when you need it.': 'Use o sino de uma tarefa para receber um lembrete na hora certa.',
  'Save repeat work as a template: open a task → ⋯ → Save as template.': 'Salve trabalho recorrente como modelo: abra uma tarefa → ⋯ → Salvar como modelo.',
  'Ctrl+K finds any task, person or project in a second.': 'Ctrl+K encontra qualquer tarefa, pessoa ou projeto em um segundo.',
  'Filter the board and click Save view to pin it in the sidebar.': 'Filtre o quadro e clique em Salvar visualização para fixá-lo na barra lateral.',
  'Nudge a teammate from any task you delegated; it is limited to once an hour.': 'Lembre um colega a partir de qualquer tarefa que você delegou; no máximo uma vez por hora.',
  'The Timeline view lets you drag tasks to new dates across weeks.': 'Na Linha do tempo você arrasta tarefas para novas datas ao longo das semanas.',
  'Press ? to see every keyboard shortcut.': 'Pressione ? para ver todos os atalhos de teclado.',
  'Move 3 tasks forward today: tick a step, update progress or finish one.': 'Avance 3 tarefas hoje: marque um passo, atualize o progresso ou conclua uma.',
  'Pick one thing and get it moving.': 'Escolha uma coisa e comece.',
  'Settings → Branding. The whole app takes on your look': 'Configurações → Identidade visual. O app inteiro ganha o seu visual',
  'Group related work, e.g. Website launch': 'Agrupe trabalhos relacionados, ex.: Lançamento do site',
  'Copy an invite link to send by email, WhatsApp or Teams': 'Copie um link de convite para enviar por e-mail, WhatsApp ou Teams',
  'Open any task → ⋯ → Save as template': 'Abra uma tarefa → ⋯ → Salvar como modelo',
  'Keep a second copy of backups': 'Guarde uma segunda cópia dos backups',
  'Copy daily backups to OneDrive or a USB drive': 'Copie os backups diários para o OneDrive ou um pendrive',
  'Set up': 'Configurar',
  'Use + next to Projects': 'Use + ao lado de Projetos',
  'What needs to be done?  e.g. Prepare patient report @maria #ops !high ^fri': 'O que precisa ser feito?  ex.: Preparar relatório @maria #ops !high ^sex',
  'Enter to create · Shift+Enter to create another': 'Enter para criar · Shift+Enter para criar outra',
  'assign': 'atribuir',
  'estimate': 'estimativa',
  'For work that takes place over a period, like a campaign, an event or a training session.': 'Para trabalhos que acontecem ao longo de um período, como uma campanha, um evento ou um treinamento.',
  '(optional, sent with the notification)': '(opcional, enviada com a notificação)',
  'Search tasks, messages, files, people, projects or actions…': 'Pesquise tarefas, mensagens, arquivos, pessoas, projetos ou ações…',
  'Help and how-tos': 'Ajuda e tutoriais',
  'Search help, e.g. deadline, call, invite': 'Pesquise na ajuda, ex.: prazo, chamada, convite',
  'No reason given': 'Nenhum motivo informado',
  'Why is it being extended?': 'Por que o prazo está sendo prorrogado?',
  'Why is it changing?': 'Por que está mudando?',
  'Was': 'Era',
  'Note for them': 'Recado para a pessoa',
  'Search people': 'Pesquisar pessoas',
  "They'll be asked to accept it, and whoever assigned it is told about the change.": 'A pessoa precisará aceitar, e quem atribuiu a tarefa será avisado da mudança.',
  'Drop files here, paste, or click to attach briefs, contracts, photos and spreadsheets (up to 25 MB each)': 'Solte arquivos aqui, cole ou clique para anexar briefings, contratos, fotos e planilhas (até 25 MB cada)',
  'Everything planned is done 🎉': 'Tudo o que foi planejado está concluído 🎉',
  'Getting started ': 'Primeiros passos ', Tasks: 'Tarefas', 'Messages & calls': 'Mensagens e chamadas', 'Your account': 'Sua conta', 'For admins': 'Para administradores',
};

// Sentences with numbers or names in them
export const PT_RULES = [
  [/^(\d+) pages? · edited (.+)$/, '$1 página(s) · editado $2'],
  [/^Edited by (.+)$/, 'Editado por $1'],
  [/^(.+) · (\d+) pages?$/, '$1 · $2 página(s)'],
  [/^· (\d+) words · (\d+) min read$/, '· $1 palavras · $2 min de leitura'],
  [/^(\d+) chosen · (.*)$/, '$1 escolhida(s) · $2'],
  [/^(.+) just edited this page\.$/, '$1 acabou de editar esta página.'],
  [/^(.+) updated this page$/, '$1 atualizou esta página'],
  [/^(.+) changed this page while you were editing\.$/, '$1 alterou esta página enquanto você editava.'],
  [/^Make (\d+) checklist items$/, 'Criar $1 itens na lista de verificação'],
  [/^Turn the (\d+) points into a checklist$/, 'Transformar os $1 pontos em lista de verificação'],
  [/^Add (\d+) to the checklist$/, 'Adicionar $1 à lista de verificação'],
  [/^Added (\d+) checklist items?$/, '$1 item(ns) adicionado(s) à lista'],
  [/^Reply to (.+)…$/, 'Responder a $1…'],
  [/^Calling (.+)…$/, 'Chamando $1…'],
  [/^(.+) didn't answer$/, '$1 não atendeu'],
  [/^ · (\d+) people$/, ' · $1 pessoas'],
  [/^The description lists (\d+) points?(.*)\.$/, 'A descrição tem $1 ponto(s)$2.'],
  [/^Hide the (.+) name$/, 'Ocultar o nome $1'],
  [/^(\d+) tasks? (?:is|are) due soon but less than half done\.$/, '$1 tarefa(s) vencem em breve com menos da metade feita.'],
  [/^(\d+) (?:thing is|things are) overdue; start there\.$/, '$1 item(ns) atrasado(s); comece por aí.'],
  [/^Focus on “(.+)”$/, 'Focar em “$1”'],
  [/^You've moved (\d+) tasks? forward\. (\d+) more for your daily goal\.$/, 'Você avançou $1 tarefa(s). Faltam $2 para a sua meta diária.'],
  [/^Daily goal reached: you moved (\d+) tasks forward\. Brilliant work!$/, 'Meta diária atingida: você avançou $1 tarefas. Excelente!'],
  [/^Move 3 tasks forward today: tick a step, update progress or finish one\. (\d+) tasks? (?:is|are) due soon but less than half done\.$/, 'Avance 3 tarefas hoje: marque um passo, atualize o progresso ou conclua uma. $1 tarefa(s) vencem em breve com menos da metade feita.'],
  [/^(\d+) of (\d+)$/, '$1 de $2'], [/^(\d+) of (\d+) done$/, '$1 de $2 concluídas'], [/^(\d+) open$/, '$1 abertas'], [/^(\d+) OF (\d+)$/, '$1 DE $2'],
  [/^(\d+) of (\d+) moved forward today$/, '$1 de $2 avançadas hoje'], [/^Due (.+)$/, 'Prazo $1'], [/^Message (.+)$/, 'Mensagem para $1'], [/^(.+) is typing…$/, '$1 está digitando…'],
  [/^Join (.+)$/, 'Entrar em $1'], [/^Opening (.+)…$/, 'Abrindo $1…'], [/^(\d+) people$/, '$1 pessoas'], [/^(\d+) tasks?$/, '$1 tarefas'], [/^Seen by (.+)$/, 'Visto por $1'],
];

const SKIP = '.title, .bubble, .msg-main b, .focus-title, .plan-title, .cl-row b, .cl-prev, .fc-name, .tr-text b, .brand-name, .brand-team, .ct-title b, input, textarea, [contenteditable], .dl-title, .fl-where span, .ts-item span, .person-name, .who b, .cp-name, .cr-text b, .mention, .notif .msg span, code, pre, [data-no-tr]';
const original = new WeakMap();
const attrOriginal = new WeakMap();

// A team can hide the product name ("Hide Agram" in Branding): every mention becomes its own app name.
let alias = null;
let rewalk = null;
const PRODUCT_RE = /Agram/g;
export function setProductAlias(name) {
  const next = name && name.trim() ? name.trim() : null;
  if (next === alias) return;
  alias = next;
  if (alias && !rewalk) startI18n(true);
  rewalk?.();
}

function translate(text, dict, rules) {
  const t = text.trim();
  if (!t || t.length > 400) return null;
  let hit = !dict ? null : dict[t] ?? (t.length > 300 ? null : rules.reduce((out, [re, rep, needle]) => out ?? ((!needle || t.includes(needle)) && re.test(t) ? t.replace(re, rep) : null), null));
  if (alias && (hit ?? t).includes('Agram')) hit = (hit ?? t).replace(PRODUCT_RE, alias);
  return hit == null ? null : text.replace(t, hit);
}

let started = false;
/** Start translating the interface (call once at startup). */
export function startI18n(forAlias = false) {
  const lang = getLang();
  const tag = LOCALE_TAGS[lang] || 'en';
  if (!forAlias) document.documentElement.lang = tag;
  if (started || (lang === 'en' && !forAlias)) return;
  started = true;
  // Dates and times in the chosen language too (where the app doesn't name a language itself),
  // when this browser knows how to write them
  let dateTag = null;
  try { dateTag = Intl.DateTimeFormat.supportedLocalesOf([tag]).length ? tag : null; } catch { /* ignore */ }
  if (lang !== 'en' && dateTag && !forAlias) {
    for (const fn of ['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString']) {
      const orig = Date.prototype[fn];
      Date.prototype[fn] = function localised(locales, opts) { return orig.call(this, locales ?? dateTag, opts); }; // eslint-disable-line no-extend-native
    }
  }
  // Hand-written Hindi and Portuguese ship with the app. Every language then loads its full dictionary on first use;
  // hand-written text always wins over it.
  const hand = lang === 'pt' ? PT : lang === 'hi' ? HI : {};
  const dict = lang === 'en' ? null : { ...hand };
  const rules = lang === 'pt' ? [...PT_RULES] : lang === 'hi' ? [...HI_RULES] : [];
  if (lang !== 'en' && !forAlias && (hasCoreLocale(lang) || hasFullLocale(lang))) {
    Promise.all([loadFullLocale(lang).catch(() => null), hasCoreLocale(lang) ? loadCoreDictionary(lang).catch(() => null) : null])
      .then(([full, core]) => {
        Object.assign(dict, full?.dict, core, hand);
        if (full?.rules.length) rules.push(...full.rules);
        rewalk?.();
      });
  }
  const doText = (n) => {
    if (!n.parentElement || n.parentElement.closest(SKIP)) return;
    const cur = n.data;
    const orig = original.get(n);
    const src = orig && cur === orig.out ? orig.in : cur; // React may have changed the English text since
    const out = translate(src, dict, rules);
    if (out != null && out !== cur) { original.set(n, { in: src, out }); n.data = out; }
    else if (out == null && orig && cur === orig.out) { original.delete(n); n.data = src; } // the alias was switched off
  };
  const doAttrs = (el) => {
    if (el.closest?.('[data-no-tr]')) return;
    for (const a of ['placeholder', 'title', 'aria-label']) {
      const v = el.getAttribute?.(a);
      if (!v) continue;
      const out = translate(v, dict, rules);
      if (out != null && out !== v) { el.setAttribute(a, out); attrOriginal.set(el, true); }
    }
  };
  const walk = (root) => {
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1) return;
    doAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.nextNode(); n; n = w.nextNode()) (n.nodeType === 3 ? doText(n) : doAttrs(n));
  };
  rewalk = () => walk(document.body);
  let queued = new Set(), scheduled = false;
  const flush = () => { scheduled = false; const q = queued; queued = new Set(); q.forEach((n) => n.isConnected && walk(n)); };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') queued.add(m.target);
      else if (m.type === 'attributes') queued.add(m.target);
      else m.addedNodes.forEach((n) => queued.add(n));
    }
    if (!scheduled) { scheduled = true; queueMicrotask(flush); }
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] });
  walk(document.body);
}
