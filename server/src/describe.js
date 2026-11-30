// Rule-based helpers for task descriptions (no outside services): pull out the points someone wrote,
// and suggest a tidier version. Everything here is a suggestion; nothing changes until a person accepts it.

const BULLET = /^\s*(?:[-*•·–—▪◦>]+|\d{1,3}[.)]|[a-zA-Z][.)]|\[[ xX✓]?\])\s+/;
const BOX = /^\s*(?:[-*•]\s*)?\[([ xX✓]?)\]\s*/;
const clean = (s) => s.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
const cap = (s) => s.replace(/^([“"'(]*)(\p{Ll})/u, (_, a, b) => a + b.toUpperCase());

/** The separate points in a description: bullets, numbered lines, short lines, or else its sentences. */
export function descriptionPoints(text) {
  const src = String(text || '').replace(/\r/g, '');
  if (!src.trim()) return [];
  const lines = src.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const bulleted = lines.filter((l) => BULLET.test(l));
  let raw;
  if (bulleted.length >= 1 && (bulleted.length >= 2 || lines.length === 1)) {
    raw = bulleted.map((l) => ({ text: l, done: (l.match(BOX)?.[1] || '').trim() !== '' }));
  } else if (lines.length >= 2 && lines.every((l) => l.length <= 140) && lines.filter((l) => !/:$/.test(l.trim())).length >= 2) {
    raw = lines.filter((l) => !/:$/.test(l.trim())).map((l) => ({ text: l, done: false }));
  } else {
    // One paragraph: inline lists ("1) a 2) b", "a; b; c") or sentences
    const flat = clean(src);
    let parts = flat.split(/\s(?=\(?\d{1,2}[.)]\s)/);
    if (parts.length < 3) parts = flat.split(/;\s+/);
    if (parts.length < 2) parts = flat.split(/(?<=[.!?])\s+(?=[“"'(]?[\p{Lu}\d])/u);
    raw = parts.map((p) => ({ text: p, done: false }));
  }
  const seen = new Set();
  const out = [];
  for (const r of raw) {
    let t = clean(r.text.replace(BOX, '').replace(BULLET, '').replace(/^\(?\d{1,2}[.)]\s*/, '')).replace(/[.;,]+$/, '');
    if (t.length < 2) continue;
    if (t.length > 200) t = `${t.slice(0, 199)}…`;
    t = cap(t);
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ text: t, done: r.done });
    if (out.length >= 30) break;
  }
  return out.length >= 2 ? out : [];
}

const TYPOS = { teh: 'the', adn: 'and', dont: "don't", cant: "can't", wont: "won't", doesnt: "doesn't", didnt: "didn't", isnt: "isn't", im: "I'm", ive: "I've", thats: "that's", lets: "let's",
  recieve: 'receive', recieved: 'received', seperate: 'separate', definately: 'definitely', untill: 'until', occured: 'occurred', tommorow: 'tomorrow', tomorow: 'tomorrow', tommorrow: 'tomorrow',
  wich: 'which', becuase: 'because', beacuse: 'because', alot: 'a lot', acheive: 'achieve', adress: 'address', calender: 'calendar', goverment: 'government', enviroment: 'environment',
  existance: 'existence', occassion: 'occasion', persue: 'pursue', publically: 'publicly', reccomend: 'recommend', refered: 'referred', thier: 'their', truely: 'truly', wierd: 'weird', u: 'you', pls: 'please', plz: 'please' };
const typo = (w) => {
  const fix = TYPOS[w.toLowerCase()];
  if (!fix) return w;
  return w[0] === w[0].toUpperCase() && w !== w.toLowerCase() ? fix[0].toUpperCase() + fix.slice(1) : fix;
};

/** A tidier version of a description, or null when it already looks tidy. Keeps the writer's words and order. */
export function tidyDescription(text) {
  const src = String(text || '').replace(/\r/g, '');
  if (!src.trim()) return null;
  const lines = src.split('\n').map((l) => l.replace(/[ \t]+$/, ''));
  const inBlock = (i) => !!(lines[i - 1]?.trim() || lines[i + 1]?.trim());
  const out = lines.map((line, i) => {
    if (!line.trim()) return '';
    let l = line;
    let lead = '';
    const box = l.match(BOX);
    if (box) { lead = (box[1] || '').trim() ? '- [x] ' : '- [ ] '; l = l.slice(box[0].length); }
    else if (/^\s*[*•·–—▪◦]+\s+/.test(l) || /^\s*-+\s+/.test(l)) { lead = '- '; l = l.replace(/^\s*[-*•·–—▪◦]+\s+/, ''); }
    else if (/^\s*\d{1,3}[.)]\s+/.test(l)) { const n = l.match(/^\s*(\d{1,3})/)[1]; lead = `${n}. `; l = l.replace(/^\s*\d{1,3}[.)]\s+/, ''); }
    const isUrl = /^\s*\S+:\/\/\S+\s*$/.test(l);
    l = l.replace(/[ \t]{2,}/g, ' ').trim();
    if (!isUrl) {
      l = l.replace(/\b[\p{L}']+\b/gu, (w) => (/'/.test(w) ? w : typo(w)))
        .replace(/\bi\b(?=[\s,.!?']|$)/g, 'I')
        .replace(/\s+([,.;:!?])(?=\s|$)/g, '$1')
        .replace(/([,;:])(?=[\p{L}])/gu, (m, p, off, s) => (/\d/.test(s[off - 1] || '') || /\/\//.test(s.slice(off, off + 3)) ? m : `${p} `))
        .replace(/([!?.])\1{1,}/g, (m, p) => (p === '.' && m.length === 3 ? m : p))
        .replace(/([.!?]\s+)(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
      l = cap(l);
      // Paragraph sentences (not list lines, bullets, headings or links) end with a full stop
      if (!lead && !inBlock(i) && l.split(' ').length >= 4 && /[\p{L}\d)]$/u.test(l)) l += '.';
    }
    return lead + l;
  });
  const tidy = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  return tidy === src.trim() ? null : tidy;
}
