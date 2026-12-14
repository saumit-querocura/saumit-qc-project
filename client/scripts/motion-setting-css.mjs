// Agram's motion follows its own setting (Settings → Easier to use → Less motion), not the device's.
//
// The styles are written with the usual `@media (prefers-reduced-motion: …)` blocks. At build time this PostCSS
// plugin turns each one into the same rules scoped to the Less motion setting, which the app puts on <html> as
// `data-reduce-motion`:
//   @media (prefers-reduced-motion: reduce) { .x { … } }        →  :where(:root[data-reduce-motion]) .x { … }
//   @media (prefers-reduced-motion: no-preference) and (Q) { … } →  @media (Q) { :where(:root:not([data-reduce-motion])) … }
// :where() adds no specificity, so every rule wins and loses exactly where it did before.
// The same rule for scripts is in src/motion-preference.js.

const FEATURE = /\(\s*prefers-reduced-motion\s*(?::\s*(reduce|no-preference)\s*)?\)/i;

/** Split "a and b and c" into its parts, leaving anything more unusual alone (returns null). */
function parts(query) {
  if (/,|\bor\b|\bnot\b|\bonly\b/i.test(query)) return null;
  return query.split(/\s+and\s+/i).map((p) => p.trim()).filter(Boolean);
}

/** Put the condition on <html> in front of one selector, without changing its specificity. */
export function scopeSelector(selector, still) {
  const attr = still ? '[data-reduce-motion]' : ':not([data-reduce-motion])';
  const s = selector.trim();
  const lead = /^(:root|html)(?![\w-])/i.exec(s);
  if (lead) return `${lead[1]}:where(${attr})${s.slice(lead[0].length)}`;
  if (s.startsWith('::view-transition')) return `:where(:root${attr})${s}`;
  return `:where(:root${attr}) ${s}`;
}

function scopeRules(container, still) {
  container.walkRules((rule) => {
    for (let p = rule.parent; p && p !== container; p = p.parent) {
      if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return; // keyframe steps aren't selectors
      if (p.type === 'rule') return; // a nested rule already sits inside a scoped one
    }
    rule.selectors = rule.selectors.map((s) => scopeSelector(s, still));
  });
}

export default function motionSetting() {
  return {
    postcssPlugin: 'agram-motion-setting',
    AtRule: {
      media(atRule) {
        const m = FEATURE.exec(atRule.params);
        if (!m) return;
        const list = parts(atRule.params);
        if (!list) return;
        const still = (m[1] || 'reduce').toLowerCase() === 'reduce';
        const rest = list.filter((p) => !FEATURE.test(p));
        scopeRules(atRule, still);
        if (rest.length) atRule.params = rest.join(' and ');
        else atRule.replaceWith(atRule.nodes);
      },
    },
  };
}
motionSetting.postcss = true;
