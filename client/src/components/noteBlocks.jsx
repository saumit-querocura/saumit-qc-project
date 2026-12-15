// More blocks for notebook pages: [[page links]], toggles, columns, a table of contents, and a handle to drag,
// duplicate or delete any block.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Node, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes } from '@tiptap/react';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import { Icon } from './ui.jsx';
import './note-blocks.css';

// ---- the pages a page can link to, kept fresh without re-creating the editor ---------------
export function pageStore() {
  let pages = [];
  const subs = new Set();
  return {
    get: () => pages,
    set: (next) => { pages = next; subs.forEach((f) => f()); },
    subscribe: (f) => { subs.add(f); return () => subs.delete(f); },
    open: null,
  };
}

// ---- [[page]] link ---------------------------------------------------------------------
function PageLinkView({ node, extension, selected }) {
  const store = extension.options.store;
  const pages = useSyncExternalStore(store?.subscribe || (() => () => {}), store?.get || (() => []));
  const p = pages.find((x) => x.id === Number(node.attrs.id));
  const gone = pages.length > 0 && !p;
  const title = p ? p.title || 'Untitled' : node.attrs.title || 'Untitled';
  const icon = p ? p.icon || (p.kind === 'database' ? '🗂️' : '📄') : '📄';
  return (
    <NodeViewWrapper as="span" className={`nb-pagelink ${gone ? 'gone' : ''} ${selected ? 'sel' : ''}`} data-page-link={node.attrs.id}>
      <button type="button" contentEditable={false} title={gone ? 'This page was deleted or moved' : `Open ${title}`} disabled={gone}
        onClick={(e) => { e.preventDefault(); store?.open?.(Number(node.attrs.id)); }}>
        <span aria-hidden="true">{icon}</span><span className="t">{gone ? `${title} (deleted)` : title}</span>
      </button>
    </NodeViewWrapper>
  );
}
export const PageLink = Node.create({
  name: 'pageLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions: () => ({ store: null }),
  addAttributes: () => ({ id: { default: null }, title: { default: '' } }),
  parseHTML: () => [{ tag: 'span[data-page-link]', getAttrs: (el) => ({ id: Number(el.getAttribute('data-page-link')), title: el.textContent }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-page-link': node.attrs.id }), node.attrs.title || 'Untitled'],
  renderText: ({ node }) => `[[${node.attrs.title || 'Untitled'}]]`,
  addNodeView() { return ReactNodeViewRenderer(PageLinkView); },
});

// ---- toggle: the first line is always shown; the rest folds away -----------------------
function ToggleView({ node, updateAttributes, editor }) {
  const [localOpen, setLocalOpen] = useState(node.attrs.open);
  const open = editor.isEditable ? node.attrs.open : localOpen;
  return (
    <NodeViewWrapper className={`nb-toggle ${open ? 'open' : ''}`} data-toggle="">
      <button type="button" className="nb-toggle-btn" contentEditable={false} aria-expanded={open} aria-label={open ? 'Fold' : 'Unfold'}
        onMouseDown={(e) => e.preventDefault()} onClick={() => (editor.isEditable ? updateAttributes({ open: !open }) : setLocalOpen(!open))}>
        <Icon name="chevron" size={12} />
      </button>
      <NodeViewContent className="nb-toggle-body" />
    </NodeViewWrapper>
  );
}
export const Toggle = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'paragraph block*',
  defining: true,
  addAttributes: () => ({ open: { default: true, parseHTML: (el) => el.getAttribute('data-open') !== 'false', renderHTML: (a) => ({ 'data-open': String(a.open) }) } }),
  parseHTML: () => [{ tag: 'div[data-toggle]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-toggle': '' }), 0],
  addNodeView() { return ReactNodeViewRenderer(ToggleView); },
  addKeyboardShortcuts() {
    return {
      // Enter on an empty last line of an open toggle steps out of it, like a list
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty) return false;
        for (let d = $from.depth; d > 0; d--) {
          const n = $from.node(d);
          if (n.type.name !== 'toggle') continue;
          const para = $from.parent;
          const isLast = $from.index(d) === n.childCount - 1 && $from.depth === d + 1;
          if (isLast && para.type.name === 'paragraph' && !para.content.size && n.childCount > 1) return editor.commands.lift('paragraph');
          return false;
        }
        return false;
      },
    };
  },
});

// ---- columns ---------------------------------------------------------------------------
export const Column = Node.create({
  name: 'column',
  content: 'block+',
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-column]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-column': '', class: 'nb-column' }), 0],
});
export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2,4}',
  defining: true,
  isolating: true,
  parseHTML: () => [{ tag: 'div[data-columns]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-columns': node.childCount, class: 'nb-columns' }), 0],
});
export const columnsBlock = (n) => ({ type: 'columns', content: Array.from({ length: n }, () => ({ type: 'column', content: [{ type: 'paragraph' }] })) });
/** Insert columns and put the cursor in the first one. */
export function insertColumns(editor, n) {
  const at = editor.state.selection.from;
  editor.chain().focus().insertContent(columnsBlock(n)).run();
  let target = null;
  editor.state.doc.nodesBetween(Math.max(0, at - 2), editor.state.doc.content.size, (node, pos) => {
    if (target != null) return false;
    if (node.type.name === 'column') { target = pos; return false; }
    return true;
  });
  if (target != null) editor.commands.setTextSelection(target + 2);
}

// ---- table of contents ---------------------------------------------------------------------
function TocView({ editor }) {
  const [heads, setHeads] = useState([]);
  useEffect(() => {
    const read = () => {
      const out = [];
      editor.state.doc.descendants((n, pos) => { if (n.type.name === 'heading') out.push({ pos, level: n.attrs.level, text: n.textContent }); });
      setHeads((h) => (JSON.stringify(h) === JSON.stringify(out) ? h : out));
    };
    read();
    editor.on('update', read);
    return () => editor.off('update', read);
  }, [editor]);
  return (
    <NodeViewWrapper className="nb-toc-block" contentEditable={false} data-toc="">
      <div className="nb-toc-title">Contents</div>
      {heads.length ? <ol>{heads.map((h) => (
        <li key={h.pos} className={`l${h.level}`}>
          <button type="button" onClick={() => editor.view.nodeDOM(h.pos)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}>{h.text || 'Untitled heading'}</button>
        </li>
      ))}</ol> : <p className="hint">Add headings to the page and they show up here.</p>}
    </NodeViewWrapper>
  );
}
export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  parseHTML: () => [{ tag: 'div[data-toc]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-toc': '' })],
  addNodeView() { return ReactNodeViewRenderer(TocView); },
});

// ---- block handle: hover a block to drag it, add below it, or open its menu -----------------
/** The top-level block at a height on the page, as { pos, node, dom }. */
function blockAt(view, y) {
  const box = view.dom.getBoundingClientRect();
  const hit = view.posAtCoords({ left: box.left + Math.min(60, box.width / 3), top: y });
  if (!hit) return null;
  const at = hit.inside >= 0 ? hit.inside : hit.pos;
  const $p = view.state.doc.resolve(Math.min(at, view.state.doc.content.size));
  const pos = $p.depth >= 1 ? $p.before(1) : at;
  const node = view.state.doc.nodeAt(pos);
  const dom = node && view.nodeDOM(pos);
  return node && dom?.getBoundingClientRect ? { pos, node, dom } : null;
}

export function BlockHandle({ editor, wrap }) {
  const [hover, setHover] = useState(null);
  const [menu, setMenu] = useState(false);
  const hoverRef = useRef(null);
  hoverRef.current = hover;
  useEffect(() => {
    const el = wrap.current;
    if (!el || !editor) return undefined;
    const move = (e) => {
      if (menu || e.target.closest?.('.nb-block-handle')) return;
      const b = blockAt(editor.view, e.clientY);
      if (!b) return;
      const r = b.dom.getBoundingClientRect(), w = el.getBoundingClientRect();
      if (e.clientY < r.top - 6 || e.clientY > r.bottom + 6) return;
      setHover((h) => (h && h.pos === b.pos && Math.abs(h.top - (r.top - w.top)) < 1 ? h : { pos: b.pos, top: r.top - w.top, h: Math.min(r.height, 40) }));
    };
    const leave = (e) => { if (!el.contains(e.relatedTarget) && !menu) setHover(null); };
    el.addEventListener('mousemove', move);
    el.addEventListener('mouseleave', leave);
    return () => { el.removeEventListener('mousemove', move); el.removeEventListener('mouseleave', leave); };
  }, [editor, wrap, menu]);
  useEffect(() => { const f = () => setHover(null); editor?.on('update', f); return () => editor?.off('update', f); }, [editor]);
  if (!hover || !editor.isEditable) return null;
  const node = () => editor.state.doc.nodeAt(hover.pos);
  const select = () => editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, hover.pos)));
  const dragStart = (e) => {
    const n = node();
    if (!n) return;
    const { view } = editor;
    const sel = NodeSelection.create(view.state.doc, hover.pos);
    view.dispatch(view.state.tr.setSelection(sel));
    const slice = sel.content();
    const { dom, text } = view.serializeForClipboard(slice);
    e.dataTransfer.clearData();
    e.dataTransfer.setData('text/html', dom.innerHTML);
    e.dataTransfer.setData('text/plain', text);
    e.dataTransfer.effectAllowed = 'copyMove';
    const blockDom = view.nodeDOM(hover.pos);
    if (blockDom instanceof HTMLElement) e.dataTransfer.setDragImage(blockDom, 0, 0);
    view.dragging = { slice, move: true, node: sel };
  };
  const addBelow = () => {
    const n = node();
    if (!n) return;
    const at = hover.pos + n.nodeSize;
    editor.chain().insertContentAt(at, { type: 'paragraph' }).setTextSelection(at + 1).insertContent('/').focus().run();
  };
  const run = (f) => { f(); setMenu(false); setHover(null); };
  const moveBy = (dir) => {
    const n = node();
    const { doc } = editor.state;
    const $p = doc.resolve(hover.pos);
    const i = $p.index(0);
    if ((dir < 0 && i === 0) || (dir > 0 && i >= doc.childCount - 1)) return;
    const other = doc.child(i + dir);
    const tr = editor.state.tr.delete(hover.pos, hover.pos + n.nodeSize);
    const to = dir < 0 ? hover.pos - other.nodeSize : hover.pos + other.nodeSize;
    tr.insert(to, n);
    tr.setSelection(TextSelection.near(tr.doc.resolve(to + 1)));
    editor.view.dispatch(tr.scrollIntoView());
    editor.commands.focus();
  };
  return (
    <div className="nb-block-handle" style={{ top: hover.top, height: hover.h }} contentEditable={false}>
      <button type="button" className="nb-bh-add" aria-label="Add a block below" title="Add a block below" onMouseDown={(e) => e.preventDefault()} onClick={addBelow}><Icon name="plus" size={14} /></button>
      <button type="button" className="nb-bh-grip" draggable onDragStart={dragStart} onDragEnd={() => setHover(null)} aria-label="Drag to move, or click for options" title="Drag to move · Click for options"
        aria-haspopup="menu" aria-expanded={menu} onMouseDown={(e) => e.stopPropagation()} onClick={() => { select(); setMenu(!menu); }}><Icon name="grip" size={14} /></button>
      {menu && (
        <div className="nb-bh-menu" role="menu" onMouseLeave={() => { setMenu(false); }}>
          <button type="button" role="menuitem" onClick={() => run(() => { const n = node(); editor.chain().insertContentAt(hover.pos + n.nodeSize, n.toJSON()).focus().run(); })}><Icon name="copy" size={13} /> Duplicate</button>
          <button type="button" role="menuitem" onClick={() => run(() => moveBy(-1))}>↑ Move up</button>
          <button type="button" role="menuitem" onClick={() => run(() => moveBy(1))}>↓ Move down</button>
          {['paragraph', 'heading'].includes(node()?.type.name) && <>
            <div className="nb-bh-sub">Turn into</div>
            <button type="button" role="menuitem" onClick={() => run(() => editor.chain().setTextSelection(hover.pos + 1).setParagraph().focus().run())}>¶ Text</button>
            {[1, 2, 3].map((l) => <button key={l} type="button" role="menuitem" onClick={() => run(() => editor.chain().setTextSelection(hover.pos + 1).setHeading({ level: l }).focus().run())}>H{l} Heading {l}</button>)}
            <button type="button" role="menuitem" onClick={() => run(() => editor.chain().setTextSelection(hover.pos + 1).wrapIn('toggle').focus().run())}>▸ Toggle</button>
          </>}
          <button type="button" role="menuitem" className="danger" onClick={() => run(() => { const n = node(); editor.chain().deleteRange({ from: hover.pos, to: hover.pos + n.nodeSize }).focus().run(); })}><Icon name="trash" size={13} /> Delete</button>
        </div>
      )}
    </div>
  );
}
