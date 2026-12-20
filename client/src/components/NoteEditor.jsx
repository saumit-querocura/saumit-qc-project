import { LiveFigure } from './LiveFigure.mjs';
// The notebook page editor (TipTap): a sticky toolbar, a bubble menu on selected text,
// "/" for blocks, "@" for people, callouts, images, tables and checklists.
import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EditorContent, Extension, Node, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes, useEditor } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Highlight from '@tiptap/extension-highlight';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { CharacterCount, Focus, Placeholder } from '@tiptap/extensions';
import TextAlign from '@tiptap/extension-text-align';
import Typography from '@tiptap/extension-typography';
import Mention from '@tiptap/extension-mention';
import Suggestion from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { fileUrl } from '../api.js';
import { Avatar, Icon } from './ui.jsx';
import { BlockHandle, Column, Columns, PageLink, TableOfContents, Toggle, insertColumns, pageStore } from './noteBlocks.jsx';

// ---- callout block -------------------------------------------------------------
const TONES = ['blue', 'green', 'yellow', 'red', 'purple', 'grey'];
const CALLOUT_EMOJI = ['💡', 'ℹ️', '✅', '⚠️', '🔥', '🎯', '📌', '💭', '🏆', '❤️', '🚀', '❗'];
function CalloutView({ node, updateAttributes, editor }) {
  const [pick, setPick] = useState(false);
  return (
    <NodeViewWrapper className={`nb-callout tone-${node.attrs.tone}`} data-callout="">
      <span className="nb-callout-side" contentEditable={false}>
        <button type="button" className="nb-callout-emoji" disabled={!editor.isEditable} onClick={() => setPick(!pick)} title="Change the icon and colour">{node.attrs.emoji}</button>
        {pick && (
          <span className="nb-callout-pick" onMouseLeave={() => setPick(false)}>
            <span className="row">{CALLOUT_EMOJI.map((e) => <button type="button" key={e} onClick={() => { updateAttributes({ emoji: e }); setPick(false); }}>{e}</button>)}</span>
            <span className="row">{TONES.map((t) => <button type="button" key={t} className={`tone-dot tone-${t}`} aria-label={t} onClick={() => { updateAttributes({ tone: t }); setPick(false); }} />)}</span>
          </span>
        )}
      </span>
      <NodeViewContent className="nb-callout-body" />
    </NodeViewWrapper>
  );
}
const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes: () => ({ emoji: { default: '💡' }, tone: { default: 'blue' } }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-callout': '' }), 0],
  addNodeView: () => ReactNodeViewRenderer(CalloutView),
});

// ---- images stored as team files (no sign-in tokens inside the page) -----------------
function ImageView({ node, updateAttributes, selected, editor }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (node.attrs.attachment) fileUrl(node.attrs.attachment, true).then(setSrc).catch(() => setErr(true));
    else if (node.attrs.preview) setSrc(node.attrs.preview);
  }, [node.attrs.attachment, node.attrs.preview]);
  return (
    <NodeViewWrapper className={`nb-image w-${node.attrs.width || 'l'} ${selected ? 'sel' : ''}`} data-drag-handle="">
      {err ? <div className="nb-image-missing">Image unavailable</div> : src ? <img src={src} alt={node.attrs.alt || ''} draggable={false} /> : <div className="nb-image-loading">Uploading…</div>}
      {selected && editor.isEditable && (
        <span className="nb-image-sizes" contentEditable={false}>
          {[['s', 'Small'], ['m', 'Medium'], ['l', 'Large'], ['full', 'Full width']].map(([k, l]) => <button type="button" key={k} className={node.attrs.width === k ? 'on' : ''} onClick={() => updateAttributes({ width: k })}>{l}</button>)}
        </span>
      )}
      <input className="nb-caption" contentEditable={false} disabled={!editor.isEditable} placeholder={editor.isEditable ? 'Add a caption' : ''} value={node.attrs.alt || ''} onChange={(e) => updateAttributes({ alt: e.target.value })} />
    </NodeViewWrapper>
  );
}
const TeamImage = Image.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      src: { default: null, renderHTML: () => ({}) }, // never stored: the file is looked up by id
      attachment: { default: null },
      width: { default: 'l' },
      preview: { default: null, rendered: false, renderHTML: () => ({}) },
    };
  },
  addNodeView: () => ReactNodeViewRenderer(ImageView),
});

// ---- suggestion menus ("/" and "@") --------------------------------------------------
function suggestionMenu(key, char, getItems, bus) {
  return {
    pluginKey: new PluginKey(key),
    char,
    allowSpaces: char === '@' || char === '/',
    items: ({ query }) => getItems(query),
    command: ({ editor, range, props }) => props.run(editor, range),
    render: () => ({
      onStart: (p) => bus.current?.({ ...p, key, index: 0 }),
      onUpdate: (p) => bus.current?.((s) => ({ ...p, key, index: s && s.key === key ? Math.min(s.index, Math.max(0, p.items.length - 1)) : 0 })),
      onKeyDown: ({ event }) => bus.key?.(event) || false,
      onExit: () => bus.current?.(null),
    }),
  };
}

export const BLOCKS = [
  { title: 'Text', hint: 'Just start writing', icon: '¶', k: 'paragraph plain', run: (e) => e.chain().focus().setParagraph().run() },
  { title: 'Heading 1', hint: 'Big section title', icon: 'H1', k: 'h1 title', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { title: 'Heading 2', hint: 'Medium section title', icon: 'H2', k: 'h2 subtitle', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { title: 'Heading 3', hint: 'Small section title', icon: 'H3', k: 'h3', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { title: 'Checklist', hint: 'Track things to do', icon: '☑', k: 'todo task check', run: (e) => e.chain().focus().toggleTaskList().run() },
  { title: 'Bullet list', hint: 'A simple list', icon: '•', k: 'ul unordered', run: (e) => e.chain().focus().toggleBulletList().run() },
  { title: 'Numbered list', hint: 'Steps in order', icon: '1.', k: 'ol ordered steps', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { title: 'Callout', hint: 'Make something stand out', icon: '💡', k: 'note info box', run: (e) => e.chain().focus().wrapIn('callout', { emoji: '💡', tone: 'blue' }).run() },
  { title: 'Warning', hint: 'A red callout', icon: '⚠️', k: 'alert danger', run: (e) => e.chain().focus().wrapIn('callout', { emoji: '⚠️', tone: 'red' }).run() },
  { title: 'Success', hint: 'A green callout', icon: '✅', k: 'done good', run: (e) => e.chain().focus().wrapIn('callout', { emoji: '✅', tone: 'green' }).run() },
  { title: 'Toggle', hint: 'A line that folds what is under it', icon: '▸', k: 'toggle fold collapse details', run: (e) => e.chain().focus().wrapIn('toggle').run() },
  { title: 'Link to a page', hint: 'Point to another page in this notebook', icon: '↗', k: 'link page [[ mention page', run: (e) => e.chain().focus().insertContent('[[').run() },
  { title: 'Sub-page', hint: 'A new page inside this one', icon: '📄', k: 'page subpage child new', run: (e) => e.storage.teamUpload?.createPage?.('page') },
  { title: 'Database', hint: 'A table, board or calendar inside this page', icon: '🗂️', k: 'database table board kanban calendar gallery list', run: (e) => e.storage.teamUpload?.createPage?.('database') },
  { title: '2 columns', hint: 'Put blocks side by side', icon: '▥', k: 'columns layout side two', run: (e) => insertColumns(e, 2) },
  { title: '3 columns', hint: 'Three blocks side by side', icon: '▥', k: 'columns layout three', run: (e) => insertColumns(e, 3) },
  { title: 'Table of contents', hint: 'The headings on this page', icon: '☰', k: 'toc contents outline headings', run: (e) => e.chain().focus().insertContent({ type: 'tableOfContents' }).run() },
  { title: 'Quote', hint: 'Someone said…', icon: '❝', k: 'blockquote', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { title: 'Table', hint: 'Rows and columns', icon: '▦', k: 'grid', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { title: 'Image', hint: 'Upload a picture', icon: '🖼️', k: 'picture photo', run: (e) => e.storage.teamUpload?.pick?.() },
  { title: 'Divider', hint: 'A line between sections', icon: '—', k: 'hr line separator', run: (e) => e.chain().focus().setHorizontalRule().run() },
  { title: 'Code', hint: 'Code or plain text block', icon: '</>', k: 'code snippet', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { title: "Today's date", hint: 'Insert the date', icon: '📅', k: 'date now today', run: (e) => e.chain().focus().insertContent(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' ').run() },
  { title: 'Mention someone', hint: 'Let a teammate know', icon: '@', k: 'person people user', run: (e) => e.chain().focus().insertContent('@').run() },
];

// Kept outside the component: the bubble menu re-registers whenever these change
const BUBBLE_OPTIONS = { placement: 'top' };
const bubbleShow = ({ editor: e, state }) => e.isEditable && !state.selection.empty && !e.isActive('image') && !e.isActive('codeBlock');

const TEXT_COLORS = [['Default', null], ['Grey', '#7b8190'], ['Red', '#e5484d'], ['Orange', '#f76b15'], ['Yellow', '#c99a06'], ['Green', '#30a46c'], ['Blue', '#0090ff'], ['Purple', '#8e4ec6'], ['Pink', '#d6409f']];
const HIGHLIGHTS = [['None', null], ['Yellow', '#fff3a3'], ['Green', '#c6f6d5'], ['Blue', '#cfe8ff'], ['Purple', '#e9d8fd'], ['Pink', '#fed7e2'], ['Orange', '#ffe1c2']];

/**
 * props: content, editable, onChange(json), onUpload(file) → attachment id, onMakeTask(text), people, pageStyle
 */
const NoteEditor = forwardRef(function NoteEditor({ content, editable = true, onChange, onUpload, onMakeTask, people = [], pages = [], pageId, onOpenPage, onCreatePage }, ref) {
  // Pages this one can link to with [[, kept in a small store so links update without rebuilding the editor
  const store = useRef(null);
  if (!store.current) store.current = pageStore();
  useEffect(() => { store.current.set(pages.filter((p) => p.id !== pageId)); }, [pages, pageId]);
  store.current.open = onOpenPage;
  const createRef = useRef(onCreatePage); createRef.current = onCreatePage;
  const wrap = useRef(null);
  const bus = useRef(null);
  const [suggest, setSuggest] = useState(null);
  bus.current = setSuggest;
  const suggestRef = useRef(null);
  suggestRef.current = suggest;
  const peopleRef = useRef(people); peopleRef.current = people;
  const uploadRef = useRef(onUpload); uploadRef.current = onUpload;
  const changeRef = useRef(onChange); changeRef.current = onChange;
  const fileInput = useRef(null);
  // Only real edits save: opening a page can make small automatic fixes (e.g. a line after a table)
  const touched = useRef(false);
  const touch = () => { touched.current = true; return false; };

  // Arrow keys / Enter / Escape inside the open menu
  bus.key = (event) => {
    const s = suggestRef.current;
    if (!s || !s.items.length) return false;
    if (event.key === 'ArrowDown') { setSuggest({ ...s, index: (s.index + 1) % s.items.length }); return true; }
    if (event.key === 'ArrowUp') { setSuggest({ ...s, index: (s.index - 1 + s.items.length) % s.items.length }); return true; }
    if (event.key === 'Enter' || event.key === 'Tab') { s.command(s.items[s.index]); return true; }
    if (event.key === 'Escape') { setSuggest(null); return true; }
    return false;
  };

  const extensions = useMemo(() => {
    const Slash = Extension.create({
      name: 'slash',
      addProseMirrorPlugins() {
        return [Suggestion({ editor: this.editor, ...suggestionMenu('slash', '/', (q) => {
          const s = q.toLowerCase();
          return BLOCKS.filter((b) => !s || b.title.toLowerCase().includes(s) || b.k.includes(s)).slice(0, 12);
        }, bus), command: ({ editor, range, props }) => { editor.chain().focus().deleteRange(range).run(); props.run(editor); } })];
      },
    });
    // [[ to link another page (or make a new one with that name)
    const link = (editor, range, p) => editor.chain().focus().insertContentAt(range, [{ type: 'pageLink', attrs: { id: p.id, title: p.title || 'Untitled' } }, { type: 'text', text: ' ' }]).run();
    const PageLinks = Extension.create({
      name: 'pageLinks',
      addProseMirrorPlugins() {
        return [Suggestion({ editor: this.editor, ...suggestionMenu('pages', '[[', (q) => {
          const s = q.trim().toLowerCase().replace(/\]+$/, '');
          const list = store.current.get().filter((p) => !s || (p.title || 'untitled').toLowerCase().includes(s)).slice(0, 8)
            .map((p) => ({ ...p, run: (editor, range) => link(editor, range, p) }));
          if (s && createRef.current && !list.some((p) => (p.title || '').toLowerCase() === s)) {
            list.push({ id: 'new', title: q.trim(), isNew: true, run: async (editor, range) => {
              const p = await createRef.current('page', q.trim(), false);
              if (p) link(editor, range, p);
            } });
          }
          return list;
        }, bus), allowSpaces: true })];
      },
    });
    const Uploads = Extension.create({
      name: 'teamUpload',
      addStorage: () => ({
        pick: () => fileInput.current?.click(),
        // A new page or database inside this one, linked from where the cursor is
        createPage: async (kind) => {
          const p = await createRef.current?.(kind, '', true);
          const ed = editorRef.current;
          if (p && ed) ed.chain().focus().insertContent([{ type: 'pageLink', attrs: { id: p.id, title: p.title || 'Untitled' } }, { type: 'text', text: ' ' }]).run();
        },
      }),
    });
    return [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false, autolink: true, defaultProtocol: 'https', HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } } }),
      TaskList, TaskItem.configure({ nested: true }),
      Highlight.configure({ multicolor: true }), TextStyle, Color,
      TableKit.configure({ table: { resizable: true } }),
      TeamImage, Callout, LiveFigure, Typography, CharacterCount,
      // Marks the block being written in, so writing mode can bring it forward and quiet the rest
      Focus.configure({ className: 'has-focus', mode: 'shallowest' }),
      PageLink.configure({ store: store.current }), Toggle, Columns, Column, TableOfContents,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? 'Heading' : "Write something, or type '/' for blocks and '@' to mention someone…") }),
      Mention.configure({
        HTMLAttributes: { class: 'mention' },
        renderText: ({ node }) => `@${node.attrs.label}`,
        suggestion: suggestionMenu('mention', '@', (q) => peopleRef.current.filter((u) => u.active !== 0 && u.name.toLowerCase().includes(q.toLowerCase())).slice(0, 7)
          .map((u) => ({ ...u, run: (editor, range) => editor.chain().focus().insertContentAt(range, [{ type: 'mention', attrs: { id: String(u.id), label: u.name } }, { type: 'text', text: ' ' }]).run() })), bus),
      }),
      Slash, Uploads, PageLinks,
    ];
  }, []);

  const insertImages = async (editor, files, pos) => {
    touched.current = true;
    for (const f of files) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) continue;
      try {
        const id = await uploadRef.current?.(f);
        if (!id) continue;
        const node = { type: 'image', attrs: { attachment: id, width: 'l', alt: '' } };
        if (pos != null) editor.chain().focus().insertContentAt(pos, node).run();
        else editor.chain().focus().insertContent(node).run();
      } catch { /* the uploader shows the error */ }
    }
  };

  const editor = useEditor({
    extensions,
    content,
    editable,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: { class: 'nb-prose', spellcheck: 'true', 'aria-label': 'Page content', 'aria-multiline': 'true' },
      // Keep the line being typed well clear of the window's edges, so there is always room to see what comes next
      scrollMargin: { top: 140, bottom: 180, left: 0, right: 0 },
      scrollThreshold: { top: 140, bottom: 180, left: 0, right: 0 },
      handleDOMEvents: { keydown: touch, mousedown: touch, paste: touch, drop: touch, beforeinput: touch, cut: touch },
      handlePaste: (view, event) => {
        const files = [...(event.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
        if (!files.length || !editor) return false;
        insertImages(editor, files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const files = [...(event.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
        if (!files.length || !editor) return false;
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        insertImages(editor, files, pos);
        return true;
      },
    },
    onUpdate: ({ editor: e }) => { if (touched.current) changeRef.current?.(e.getJSON()); },
  }, []);

  const editorRef = useRef(null);
  editorRef.current = editor;
  useEffect(() => { editor?.setEditable(editable); }, [editor, editable]);
  useImperativeHandle(ref, () => ({
    editor,
    setContent: (json) => { if (editor) { touched.current = false; editor.commands.setContent(json, { emitUpdate: false }); } },
    words: () => editor?.storage.characterCount?.words() || 0,
  }), [editor]);

  if (!editor) return null;
  return (
    <div ref={wrap} className={`nb-editor ${editable ? '' : 'readonly'}`} onMouseDownCapture={touch} onKeyDownCapture={touch}>
      {editable && <Toolbar editor={editor} onImage={() => fileInput.current?.click()} />}
      {editable && (
        <BubbleMenu editor={editor} options={BUBBLE_OPTIONS} shouldShow={bubbleShow}>
          <div className="nb-bubble">
            <Btn e={editor} cmd="toggleBold" active="bold" title="Bold (Ctrl B)"><b>B</b></Btn>
            <Btn e={editor} cmd="toggleItalic" active="italic" title="Italic (Ctrl I)"><i>I</i></Btn>
            <Btn e={editor} cmd="toggleUnderline" active="underline" title="Underline (Ctrl U)"><u>U</u></Btn>
            <Btn e={editor} cmd="toggleStrike" active="strike" title="Strikethrough"><s>S</s></Btn>
            <Btn e={editor} cmd="toggleCode" active="code" title="Code">{'</>'}</Btn>
            <LinkButton editor={editor} />
            <ColorMenu editor={editor} />
            {onMakeTask && (
              <button type="button" className="nb-tb-btn wide" title="Create an Agram task from the selected text" onClick={() => {
                const { from, to } = editor.state.selection;
                const text = editor.state.doc.textBetween(from, to, ' ').trim();
                if (text) onMakeTask(text);
              }}><Icon name="checklist" size={13} /> Make task</button>
            )}
          </div>
        </BubbleMenu>
      )}
      <EditorContent editor={editor} />
      {editable && <BlockHandle editor={editor} wrap={wrap} />}
      <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => { insertImages(editor, [...e.target.files]); e.target.value = ''; }} />
      {suggest && suggest.items.length > 0 && <SuggestPopup s={suggest} onPick={(i) => suggest.command(suggest.items[i])} />}
    </div>
  );
});
export default NoteEditor;

function SuggestPopup({ s, onPick }) {
  const r = s.clientRect?.();
  if (!r) return null;
  const below = r.bottom + 320 < window.innerHeight;
  const style = { left: Math.min(r.left, window.innerWidth - 300), ...(below ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }) };
  return createPortal(
    <div className="nb-suggest" style={style} role="listbox" onMouseDown={(e) => e.preventDefault()}>
      {s.key === 'slash' && <div className="nb-suggest-h">Blocks</div>}
      {s.key === 'mention' && <div className="nb-suggest-h">Mention a teammate</div>}
      {s.key === 'pages' && <div className="nb-suggest-h">Link to a page</div>}
      {s.items.map((it, i) => (
        <button type="button" key={it.id ?? it.title} role="option" aria-selected={i === s.index} className={i === s.index ? 'on' : ''} onClick={() => onPick(i)}
          ref={(el) => i === s.index && el?.scrollIntoView({ block: 'nearest' })}>
          {s.key === 'slash' ? <><span className="nb-sicon">{it.icon}</span><span className="nb-stext"><b>{it.title}</b><small>{it.hint}</small></span></>
            : s.key === 'pages' ? <><span className="nb-sicon">{it.isNew ? '＋' : it.icon || (it.kind === 'database' ? '🗂️' : '📄')}</span><span className="nb-stext"><b>{it.isNew ? `New page “${it.title}”` : it.title || 'Untitled'}</b>{it.isNew && <small>Make it and link to it</small>}</span></>
            : <><Avatar user={it} size={22} /><span className="nb-stext"><b>{it.name}</b>{it.title && <small>{it.title}</small>}</span></>}
        </button>
      ))}
    </div>,
    document.body,
  );
}

function Btn({ e, cmd, args, active, activeArgs, title, children, disabled, className = '' }) {
  return (
    <button type="button" className={`nb-tb-btn ${active && e.isActive(active, activeArgs) ? 'on' : ''} ${className}`} title={title} aria-label={title} disabled={disabled}
      onMouseDown={(ev) => ev.preventDefault()} onClick={() => e.chain().focus()[cmd](args).run()}>{children}</button>
  );
}

function Pop({ label, title, children, className = '' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (ev) => { if (!ref.current?.contains(ev.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <span className={`nb-pop ${className}`} ref={ref}>
      <button type="button" className={`nb-tb-btn ${open ? 'on' : ''}`} title={title} aria-label={title} onMouseDown={(ev) => ev.preventDefault()} onClick={() => setOpen(!open)}>{label}</button>
      {open && <div className="nb-pop-menu" onClick={(ev) => { if (ev.target.closest('[data-close]')) setOpen(false); }}>{children}</div>}
    </span>
  );
}

function ColorMenu({ editor }) {
  const cur = editor.getAttributes('textStyle').color;
  return (
    <Pop title="Text colour and highlight" label={<span className="nb-a" style={{ color: cur || undefined }}>A<i style={{ background: cur || 'currentColor' }} /></span>}>
      <div className="nb-pop-h">Text colour</div>
      <div className="nb-swatches">{TEXT_COLORS.map(([n, c]) => <button type="button" data-close key={n} title={n} aria-label={`${n} text`} className="sw text" style={{ color: c || 'var(--text)' }} onMouseDown={(ev) => ev.preventDefault()} onClick={() => (c ? editor.chain().focus().setColor(c).run() : editor.chain().focus().unsetColor().run())}>A</button>)}</div>
      <div className="nb-pop-h">Highlight</div>
      <div className="nb-swatches">{HIGHLIGHTS.map(([n, c]) => <button type="button" data-close key={n} title={n} aria-label={`${n} highlight`} className="sw" style={{ background: c || 'transparent' }} onMouseDown={(ev) => ev.preventDefault()} onClick={() => (c ? editor.chain().focus().toggleHighlight({ color: c }).run() : editor.chain().focus().unsetHighlight().run())}>{c ? '' : '⌀'}</button>)}</div>
    </Pop>
  );
}

function LinkButton({ editor }) {
  const set = () => {
    const prev = editor.getAttributes('link').href || '';
    const url = window.prompt('Link address (leave empty to remove the link)', prev);
    if (url === null) return;
    if (!url.trim()) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return; }
    const href = /^[a-z][\w+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    if (!/^(https?|mailto|tel):/i.test(href)) return;
    if (editor.state.selection.empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
  };
  return <button type="button" className={`nb-tb-btn ${editor.isActive('link') ? 'on' : ''}`} title="Link (Ctrl K)" aria-label="Link" onMouseDown={(ev) => ev.preventDefault()} onClick={set}><Icon name="link" size={14} /></button>;
}

function Toolbar({ editor, onImage }) {
  const [more, setMore] = useState(false);
  const moreId = useId();
  const moreButton = useRef(null);
  const moreTools = useRef(null);
  useEffect(() => {
    if (!more) return;
    const outside = e => { if (!moreButton.current?.contains(e.target) && !moreTools.current?.contains(e.target)) setMore(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [more]);
  const block = editor.isActive('heading', { level: 1 }) ? 'Heading 1' : editor.isActive('heading', { level: 2 }) ? 'Heading 2' : editor.isActive('heading', { level: 3 }) ? 'Heading 3' : editor.isActive('codeBlock') ? 'Code' : 'Text';
  const inTable = editor.isActive('table');
  return (
    <div className="nb-toolbar" role="toolbar" aria-label="Formatting">
      <Btn e={editor} cmd="undo" title="Undo (Ctrl Z)" disabled={!editor.can().undo()}>↶</Btn>
      <Btn e={editor} className="nb-redo-desktop" cmd="redo" title="Redo (Ctrl Y)" disabled={!editor.can().redo()}>↷</Btn>
      <i className="nb-sep" />
      <Pop className="nb-style" title="Text style" label={<span className="nb-style-label">{block} <Icon name="down" size={11} /></span>}>
        {[['Text', (c) => c.setParagraph()], ['Heading 1', (c) => c.setHeading({ level: 1 })], ['Heading 2', (c) => c.setHeading({ level: 2 })], ['Heading 3', (c) => c.setHeading({ level: 3 })], ['Code', (c) => c.toggleCodeBlock()]].map(([n, f]) => (
          <button type="button" data-close key={n} className={`nb-pop-opt s-${n.replace(' ', '')} ${block === n ? 'on' : ''}`} onMouseDown={(ev) => ev.preventDefault()} onClick={() => f(editor.chain().focus()).run()}>{n}</button>
        ))}
      </Pop>
      <i className="nb-sep" />
      <Btn e={editor} cmd="toggleBold" active="bold" title="Bold (Ctrl B)"><b>B</b></Btn>
      <Btn e={editor} cmd="toggleItalic" active="italic" title="Italic (Ctrl I)"><i>I</i></Btn>
      <button type="button" ref={moreButton} className="nb-tb-btn nb-extra-toggle" aria-label="More formatting" aria-expanded={more} aria-controls={moreId}
        onMouseDown={e=>e.preventDefault()} onClick={()=>setMore(!more)}><Icon name="more" size={20} /></button>
      <div id={moreId} ref={moreTools} className="nb-extra-tools" data-open={more}
        onKeyDown={e=>{ if(e.key==='Escape' && more) { e.preventDefault(); e.stopPropagation(); setMore(false); moreButton.current?.focus(); } }}>
        <Btn e={editor} className="nb-redo-mobile" cmd="redo" title="Redo (Ctrl Y)" disabled={!editor.can().redo()}>↷</Btn>
      <Btn e={editor} cmd="toggleUnderline" active="underline" title="Underline (Ctrl U)"><u>U</u></Btn>
      <Btn e={editor} cmd="toggleStrike" active="strike" title="Strikethrough"><s>S</s></Btn>
      <ColorMenu editor={editor} />
      <LinkButton editor={editor} />
      <i className="nb-sep" />
      <Btn e={editor} cmd="toggleBulletList" active="bulletList" title="Bullet list">•≡</Btn>
      <Btn e={editor} cmd="toggleOrderedList" active="orderedList" title="Numbered list">1≡</Btn>
      <Btn e={editor} cmd="toggleTaskList" active="taskList" title="Checklist">☑</Btn>
      <Pop title="Align" label={<span>≡</span>}>
        {[['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['justify', 'Justify']].map(([k, n]) => <button type="button" data-close key={k} className={`nb-pop-opt ${editor.isActive({ textAlign: k }) ? 'on' : ''}`} onMouseDown={(ev) => ev.preventDefault()} onClick={() => editor.chain().focus().setTextAlign(k).run()}>{n}</button>)}
      </Pop>
      <i className="nb-sep" />
      <Btn e={editor} cmd="toggleBlockquote" active="blockquote" title="Quote">❝</Btn>
      <button type="button" className={`nb-tb-btn ${editor.isActive('callout') ? 'on' : ''}`} title="Callout" aria-label="Callout" onMouseDown={(ev) => ev.preventDefault()}
        onClick={() => (editor.isActive('callout') ? editor.chain().focus().lift('callout').run() : editor.chain().focus().wrapIn('callout', { emoji: '💡', tone: 'blue' }).run())}>💡</button>
      <button type="button" className="nb-tb-btn" title="Table" aria-label="Insert a table" onMouseDown={(ev) => ev.preventDefault()} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>▦</button>
      <button type="button" className="nb-tb-btn" title="Image" aria-label="Insert an image" onMouseDown={(ev) => ev.preventDefault()} onClick={onImage}>🖼️</button>
      <Btn e={editor} cmd="setHorizontalRule" title="Divider">—</Btn>
      {inTable && (
        <>
          <i className="nb-sep" />
          <Pop title="Table options" label={<span className="nb-style-label">Table <Icon name="down" size={11} /></span>}>
            {[['Add row below', 'addRowAfter'], ['Add column right', 'addColumnAfter'], ['Delete row', 'deleteRow'], ['Delete column', 'deleteColumn'], ['Header row on/off', 'toggleHeaderRow'], ['Merge or split cells', 'mergeOrSplit'], ['Delete table', 'deleteTable']].map(([n, c]) => (
              <button type="button" data-close key={c} className="nb-pop-opt" onMouseDown={(ev) => ev.preventDefault()} onClick={() => editor.chain().focus()[c]().run()}>{n}</button>
            ))}
          </Pop>
        </>
      )}
      </div>
    </div>
  );
}

// ---- exports ---------------------------------------------------------------------------
/** A page as Markdown (for downloading or pasting elsewhere). */
export function toMarkdown(title, doc) {
  const inline = (nodes = []) => nodes.map((n) => {
    if (n.type === 'mention') return `@${n.attrs?.label || ''}`;
    if (n.type === 'pageLink') return `[[${n.attrs?.title || 'Untitled'}]]`;
    if (n.type === 'hardBreak') return '  \n';
    let t = n.text || '';
    for (const m of n.marks || []) {
      if (m.type === 'bold') t = `**${t}**`;
      else if (m.type === 'italic') t = `*${t}*`;
      else if (m.type === 'strike') t = `~~${t}~~`;
      else if (m.type === 'code') t = `\`${t}\``;
      else if (m.type === 'link') t = `[${t}](${m.attrs?.href})`;
    }
    return t;
  }).join('');
  const block = (n, indent = '') => {
    const c = n.content || [];
    switch (n.type) {
      case 'heading': return `${'#'.repeat(n.attrs.level)} ${inline(c)}`;
      case 'paragraph': return indent + inline(c);
      case 'bulletList': return c.map((li) => item(li, `${indent}- `, indent)).join('\n');
      case 'orderedList': return c.map((li, i) => item(li, `${indent}${i + 1}. `, indent)).join('\n');
      case 'taskList': return c.map((li) => item(li, `${indent}- [${li.attrs?.checked ? 'x' : ' '}] `, indent)).join('\n');
      case 'blockquote': return c.map((x) => `> ${block(x)}`).join('\n');
      case 'lectureFlow': return c.map(x => block(x)).join(' → ');
      case 'callout': return c.map((x, i) => `> ${i === 0 ? `${n.attrs.emoji} ` : ''}${block(x)}`).join('\n');
      case 'codeBlock': return `\`\`\`\n${c.map((x) => x.text).join('')}\n\`\`\``;
      case 'horizontalRule': return '---';
      case 'tableOfContents': return '';
      case 'toggle': return c.map((x, i) => (i === 0 ? `▸ ${block(x)}` : block(x, `${indent}  `))).join('\n');
      case 'columns': return c.map((col) => block(col, indent)).join('\n\n');
      case 'image': return `![${n.attrs?.alt || 'image'}](image)`;
      case 'table': {
        const rows = c.map((r) => `| ${(r.content || []).map((cell) => (cell.content || []).map((x) => inline(x.content)).join(' ')).join(' | ')} |`);
        if (rows.length) rows.splice(1, 0, `|${' --- |'.repeat((c[0].content || []).length)}`);
        return rows.join('\n');
      }
      default: return c.map((x) => block(x, indent)).join('\n');
    }
  };
  const item = (li, prefix, indent) => (li.content || []).map((x, i) => (i === 0 ? prefix + block(x).trimStart() : block(x, `${indent}  `))).join('\n');
  return `# ${title || 'Untitled'}\n\n${(doc.content || []).map((n) => block(n)).join('\n\n')}\n`;
}
