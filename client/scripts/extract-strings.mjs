// Lists the English text the app can show, so every interface language can be checked for gaps.
// node scripts/extract-strings.mjs [--json out.json]   (static strings and {0}-style templates)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';

const traverse = traverseModule.default || traverseModule;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const SKIP_FILES = /(^|[\\/])(locales[\\/]|i18n[^\\/]*\.js$)/;
const UI_ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt', 'label', 'aria-description', 'aria-roledescription', 'aria-valuetext']);
const NON_UI_ATTRS = /^(className|class|key|type|id|href|src|name|role|value|htmlFor|for|rel|target|method|action|autoComplete|inputMode|pattern|accept|lang|dir|d|viewBox|fill|stroke|xmlns|style|tabIndex|data-[\w-]+|aria-(controls|labelledby|describedby|hidden|live|current|expanded|pressed|checked|selected|haspopup|owns|activedescendant|orientation|sort|level|modal|atomic|busy|relevant|invalid|required|disabled|multiselectable|autocomplete)|enterKeyHint|loading|decoding|referrerPolicy|sandbox|allow|kind|variant|size|tone|icon|as|mode|layout|side|align|position|color|accent)$/;
const NON_UI_CALLS = /^(fetch|api|get|post|put|patch|del|request|querySelector|querySelectorAll|closest|matches|getItem|setItem|removeItem|addEventListener|removeEventListener|getElementById|createElement|setAttribute|getAttribute|hasAttribute|removeAttribute|toggleAttribute|startsWith|endsWith|includes|indexOf|split|replace|replaceAll|match|test|join|padStart|padEnd|toLocaleDateString|toLocaleTimeString|toLocaleString|DateTimeFormat|NumberFormat|RelativeTimeFormat|import|require|log|warn|error|info|debug|postMessage|open|send|emit|on|off|dispatchEvent|CustomEvent|Event|URL|URLSearchParams|RegExp|play|load|vibrate|setProperty|getPropertyValue|cssVar|keyed|track|record|mark|measure|key|cls|classes|cx|clsx)$/;

const looksLikeText = (s) => {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length < 2 || t.length > 400 || !/[A-Za-z]{2}/.test(t)) return false;
  if (/^(https?:|mailto:|tel:|data:|blob:|\/|\.|#|--|@media|var\()/.test(t)) return false;
  if (/[{}<>=;\\]|\b[a-z]+[A-Z][a-zA-Z]*\b|\b\w+_\w+\b|\w\.\w+\(|=>/.test(t)) return false;
  if (/^[a-z0-9-]+$/.test(t) || /^[A-Z0-9_]+$/.test(t)) return false; // css-ish or constants
  if (/^[a-z][\w-]*( [a-z][\w-]*)*$/.test(t) && !/ /.test(t)) return false;
  if (/\d(px|rem|em|ms|deg|vh|vw|fr)\b|^[\d\s.-]+(px|auto|%)?( |$)|system-ui|sans-serif|(linear|radial)-gradient|^(rotate|translate|scale|matrix|calc|min|max|repeat|rgba?|hsla?|url)\(|^\((max|min|prefers|pointer|hover|forced)-|^(danger|primary|ghost|subtle) |\b(stroke-dashoffset|opacity|transform) [\d.]/.test(t)) return false;
  if (/^[mMlLcCzZ]-?\d+[\d\s.,-]/.test(t)) return false; // svg paths
  if (/^[\w.-]+\.(js|jsx|css|png|jpg|webp|svg|mp3|ogg|wav|json|html|txt)$/i.test(t)) return false;
  return /^[A-Z0-9“"'‘(¿¡+•·—–…→←↑↓✓✔×⌘]/.test(t) || / /.test(t);
};

export function extract() {
  const strings = new Map(), templates = new Map();
  const add = (map, s, file) => { const t = s.replace(/\s+/g, ' ').trim(); if (!map.has(t)) map.set(t, new Set()); map.get(t).add(file); };
  const files = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.(jsx?|mjs)$/.test(f) && !SKIP_FILES.test(p)) files.push(p); } };
  walk(root);
  for (const file of files) {
    const rel = path.relative(root, file);
    const ast = parse(fs.readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['jsx'], errorRecovery: true });
    traverse(ast, {
      JSXText(p) { const v = p.node.value; if (/[A-Za-z]{2}/.test(v)) add(strings, v, rel); },
      StringLiteral(p) {
        const v = p.node.value, parent = p.parent;
        if (p.parentPath.isImportDeclaration() || p.parentPath.isExportDeclaration() || p.parentPath.isExportAllDeclaration()) return;
        if (parent.type === 'ObjectProperty' && parent.key === p.node) return;
        if (parent.type === 'JSXAttribute') {
          const name = parent.name.name?.name ? `${parent.name.namespace.name}-${parent.name.name.name}` : parent.name.name;
          if (UI_ATTRS.has(name) || (!NON_UI_ATTRS.test(name) && looksLikeText(v))) { if (/[A-Za-z]{2}/.test(v)) add(strings, v, rel); }
          return;
        }
        if (parent.type === 'BinaryExpression' && /^(===|!==|==|!=|in)$/.test(parent.operator)) return;
        if (parent.type === 'SwitchCase' || parent.type === 'MemberExpression') return;
        if (parent.type === 'CallExpression' || parent.type === 'NewExpression') {
          const c = parent.callee; const n = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' ? c.property?.name : '';
          if (NON_UI_CALLS.test(n || '')) return;
        }
        if (looksLikeText(v)) add(strings, v, rel);
      },
      TemplateLiteral(p) {
        if (p.parent.type === 'TaggedTemplateExpression') return;
        const parts = p.node.quasis.map((q) => q.value.cooked);
        const text = parts.reduce((out, q, i) => out + (i ? `{${i - 1}}` : '') + q, '');
        const bare = parts.join(' ');
        if (!p.node.expressions.length) { if (looksLikeText(bare)) add(strings, bare, rel); return; }
        if (!/[A-Za-z]{3}/.test(bare.replace(/\{\d+\}/g, '')) || !/ /.test(bare.trim())) return;
        if (/[<>=;\\]|https?:|\/api\/|^[\s/.#?&-]|px|rem|deg|%\)|rgba?\(|var\(|--/.test(text)) return;
        const c = p.parent.type === 'CallExpression' ? (p.parent.callee.name || p.parent.callee.property?.name) : '';
        if (c && NON_UI_CALLS.test(c)) return;
        if (p.parent.type === 'JSXAttribute' && NON_UI_ATTRS.test(p.parent.name.name)) return;
        add(templates, text, rel);
      },
    });
  }
  // Messages the server sends back for the app to show (errors and notices)
  const serverRoot = path.resolve(root, '..', '..', 'server', 'src');
  const serverFiles = fs.existsSync(serverRoot) ? fs.readdirSync(serverRoot).filter((f) => f.endsWith('.js')).map((f) => path.join(serverRoot, f)) : [];
  const shown = (p) => {
    const parent = p.parent;
    if (parent.type === 'CallExpression' && /^(bad|badInput|fail|deny|reject)$/.test(parent.callee.name || '')) return parent.arguments.indexOf(p.node) > 0 || parent.arguments.length === 1;
    if (parent.type === 'ObjectProperty' && parent.value === p.node && /^(error|message|notice|hint)$/.test(parent.key.name || parent.key.value || '')) return true;
    if (parent.type === 'NewExpression' && /Error$/.test(parent.callee.name || '')) return true;
    return false;
  };
  for (const file of serverFiles) {
    const rel = 'server/' + path.basename(file);
    const ast = parse(fs.readFileSync(file, 'utf8'), { sourceType: 'module', errorRecovery: true });
    traverse(ast, {
      StringLiteral(p) { if (shown(p) && looksLikeText(p.node.value)) add(strings, p.node.value, rel); },
      TemplateLiteral(p) {
        if (!shown(p)) return;
        const parts = p.node.quasis.map((q) => q.value.cooked);
        if (!p.node.expressions.length) { if (looksLikeText(parts[0])) add(strings, parts[0], rel); return; }
        const text = parts.reduce((out, q, i) => out + (i ? `{${i - 1}}` : '') + q, '');
        if (/[A-Za-z]{3}/.test(parts.join(' ')) && / /.test(text)) add(templates, text, rel);
      },
    });
  }
  return { strings, templates };
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const { strings, templates } = extract();
  const out = process.argv.indexOf('--json');
  if (out > 0) fs.writeFileSync(process.argv[out + 1], JSON.stringify({ strings: [...strings.keys()].sort(), templates: [...templates.keys()].sort() }, null, 1));
  console.log(`${strings.size} strings, ${templates.size} templates`);
}
