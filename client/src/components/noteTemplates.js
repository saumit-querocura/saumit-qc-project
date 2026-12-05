// Ready-made pages for notebooks (TipTap documents). Kept short so people make them their own.
const t = (text, marks) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
// (ProseMirror refuses empty text nodes, so an empty string means an empty paragraph)
const p = (...c) => { const content = c.filter((x) => x !== '').map((x) => (typeof x === 'string' ? t(x) : x)); return content.length ? { type: 'paragraph', content } : { type: 'paragraph' }; };
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const ul = (...items) => ({ type: 'bulletList', content: items.map((i) => ({ type: 'listItem', content: [p(i)] })) });
const ol = (...items) => ({ type: 'orderedList', content: items.map((i) => ({ type: 'listItem', content: [p(i)] })) });
const todo = (...items) => ({ type: 'taskList', content: items.map((i) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(i)] })) });
const callout = (emoji, tone, text) => ({ type: 'callout', attrs: { emoji, tone }, content: [p(text)] });
const hr = { type: 'horizontalRule' };
const b = (x) => t(x, [{ type: 'bold' }]);
const muted = (x) => t(x, [{ type: 'italic' }]);
const table = (rows) => ({
  type: 'table',
  content: rows.map((r, i) => ({ type: 'tableRow', content: r.map((c) => ({ type: i === 0 ? 'tableHeader' : 'tableCell', content: [c ? p(c) : { type: 'paragraph' }] })) })),
});
const doc = (...content) => ({ type: 'doc', content });
const today = () => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export const TEMPLATES = [
  { key: 'blank', name: 'Blank page', icon: '📄', hint: 'Start from nothing', make: () => ({ title: '', content: doc({ type: 'paragraph' }) }) },
  {
    key: 'meeting', name: 'Meeting notes', icon: '🗓️', hint: 'Agenda, notes, decisions, actions',
    make: () => ({
      title: `Meeting · ${today()}`,
      content: doc(
        p(b('Who: '), muted('type @ to add people')),
        h(2, 'Agenda'), ol('', ''),
        h(2, 'Notes'), p(''),
        h(2, 'Decisions'), callout('✅', 'green', 'What we agreed'),
        h(2, 'Action items'), todo('', ''),
      ),
    }),
  },
  {
    key: 'brief', name: 'Project brief', icon: '🚀', hint: 'Goal, scope, timeline, risks',
    make: () => ({
      title: 'Project brief',
      content: doc(
        callout('🎯', 'blue', 'One sentence: what are we doing and why does it matter?'),
        h(2, 'Goals'), ul('', ''),
        h(2, 'Out of scope'), ul(''),
        h(2, 'Timeline'), table([['Milestone', 'Who', 'When'], ['', '', ''], ['', '', '']]),
        h(2, 'Risks'), ul(''),
        h(2, 'Next steps'), todo(''),
      ),
    }),
  },
  {
    key: 'weekly', name: 'Weekly plan', icon: '📅', hint: 'Priorities and a day-by-day list',
    make: () => ({
      title: 'This week',
      content: doc(
        h(2, 'Top 3 priorities'), ol('', '', ''),
        ...['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].flatMap((d) => [h(3, d), todo('')]),
        h(2, 'Wins of the week'), callout('🏆', 'yellow', 'Celebrate something here'),
      ),
    }),
  },
  {
    key: 'brainstorm', name: 'Brainstorm', icon: '💡', hint: 'Wild ideas first, then pick',
    make: () => ({
      title: 'Brainstorm',
      content: doc(
        callout('💭', 'purple', 'The question we are answering:'),
        h(2, 'All the ideas (no bad ones!)'), ul('', '', ''),
        h(2, 'Favourites'), table([['Idea', 'Impact', 'Effort'], ['', '', ''], ['', '', '']]),
        h(2, "Let's try"), todo(''),
      ),
    }),
  },
  {
    key: 'journal', name: 'Journal', icon: '🌿', hint: 'Daily reflection, just for you',
    make: () => ({
      title: today(),
      content: doc(
        h(3, 'How I feel today'), p(''),
        h(3, "I'm grateful for"), ul('', '', ''),
        h(3, 'What went well'), p(''),
        h(3, 'Tomorrow I will'), todo(''),
      ),
    }),
  },
  {
    key: 'howto', name: 'How-to guide', icon: '🧭', hint: 'Step-by-step instructions (SOP)',
    make: () => ({
      title: 'How to …',
      content: doc(
        callout('ℹ️', 'blue', 'When to use this guide and who it is for.'),
        h(2, 'Before you start'), ul(''),
        h(2, 'Steps'), ol('', '', ''),
        callout('⚠️', 'red', 'Common mistakes to avoid'),
        h(2, 'Questions?'), p('Ask ', muted('@someone')),
      ),
    }),
  },
  {
    key: 'retro', name: 'Retrospective', icon: '🔁', hint: 'What went well, what to change',
    make: () => ({
      title: 'Retro',
      content: doc(
        h(2, '😀 Went well'), ul(''),
        h(2, '😕 Could be better'), ul(''),
        h(2, '💡 Ideas'), ul(''),
        hr,
        h(2, 'We will'), todo(''),
      ),
    }),
  },
  {
    key: 'research', name: 'Research brief', icon: '🔎', hint: 'Question, sources, evidence and open gaps',
    make: () => ({
      title: 'Research brief',
      content: doc(h(2, 'Question'), p(''), h(2, 'What we found'), ul('', ''),
        h(2, 'Sources'), table([['Source', 'Evidence', 'Caveat'], ['', '', '']]),
        h(2, 'Open questions'), todo('')),
    }),
  },
  {
    key: 'decision', name: 'Decision record', icon: '⚖️', hint: 'Record the options, the call, and why',
    make: () => ({
      title: 'Decision record',
      content: doc(h(2, 'Context'), p(''), h(2, 'Options considered'), table([['Option', 'Upside', 'Trade-off'], ['', '', '']]),
        h(2, 'Decision and rationale'), p(''), h(2, 'What would change our minds?'), ul(''), h(2, 'Follow-through'), todo('')),
    }),
  },
  {
    key: 'handover', name: 'Team handover', icon: '🤝', hint: 'Pass on ownership, deadlines, and blockers',
    make: () => ({
      title: 'Team handover',
      content: doc(h(2, 'Current status'), p(''), h(2, 'Open work'), table([['What', 'Owner', 'Due'], ['', '', '']]),
        h(2, 'Blockers and contacts'), ul(''), h(2, 'First steps for the next owner'), todo('', '')),
    }),
  },
];

export const COVERS = {
  aurora: 'linear-gradient(120deg, #126d66 0%, #48a796 55%, #ead5a0 100%)',
  sunset: 'linear-gradient(120deg, #ff7a59 0%, #ffb86b 50%, #ffd6a5 100%)',
  ocean: 'linear-gradient(120deg, #0f4c81 0%, #2f80ed 50%, #8ec5ff 100%)',
  forest: 'linear-gradient(120deg, #1d4d3a 0%, #2f855a 50%, #9ae6b4 100%)',
  candy: 'linear-gradient(120deg, #e9877b 0%, #efb778 50%, #f4d8a5 100%)',
  peach: 'linear-gradient(120deg, #ffcdb2 0%, #ffb4a2 50%, #e5989b 100%)',
  midnight: 'linear-gradient(120deg, #102e31 0%, #285553 55%, #173534 100%)',
  lemon: 'linear-gradient(120deg, #fff3b0 0%, #ffd166 60%, #f4a261 100%)',
  grape: 'linear-gradient(120deg, #793f4a 0%, #b5695b 50%, #e0a27c 100%)',
  mint: 'linear-gradient(120deg, #d8f3dc 0%, #95d5b2 50%, #52b788 100%)',
  paper: 'repeating-linear-gradient(0deg, #fbf8f1 0 27px, #e9e2d0 27px 28px)',
  none: 'none',
};
export const EMOJI = ['📓', '📒', '📔', '📕', '📗', '📘', '📙', '🗂️', '💡', '🚀', '🎯', '🧠', '🌱', '🌿', '🌸', '🌈', '⭐', '🔥', '✨', '🎉', '🧭', '🗺️', '📌', '📎', '✏️', '🖋️', '🎨', '🎵', '📸', '🍀', '☕', '🍕', '🏆', '❤️', '🤝', '🧩', '🛠️', '📈', '🗓️', '✅', '🦄', '🐙', '🦊', '🐝', '🌍', '🏡', '🏥', '💼'];
