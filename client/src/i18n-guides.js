// The words of the Guides (components/HowItWorks.jsx), in every interface language. Each language's guide text
// loads only when someone opens a guide in it. Languages without guide text yet (Manipuri and Sikkimese, which
// translate the main screens only) show the guides in English.
import { useEffect, useState } from 'react';
import en from './locales/guides/en.js';
import { getLang } from './i18n.js';

const loaders = {
  as: () => import('./locales/guides/as.js'), bn: () => import('./locales/guides/bn.js'), gu: () => import('./locales/guides/gu.js'),
  hi: () => import('./locales/guides/hi.js'), kn: () => import('./locales/guides/kn.js'), mr: () => import('./locales/guides/mr.js'),
  ml: () => import('./locales/guides/ml.js'), or: () => import('./locales/guides/or.js'), ta: () => import('./locales/guides/ta.js'),
  te: () => import('./locales/guides/te.js'), es: () => import('./locales/guides/es.js'), fr: () => import('./locales/guides/fr.js'),
  de: () => import('./locales/guides/de.js'), el: () => import('./locales/guides/el.js'), it: () => import('./locales/guides/it.js'),
  pt: () => import('./locales/guides/pt.js'), id: () => import('./locales/guides/id.js'), fil: () => import('./locales/guides/fil.js'),
  vi: () => import('./locales/guides/vi.js'),
};
export const GUIDE_LANGS = ['en', ...Object.keys(loaders)];

/** English with a language's translations laid over it: anything missing or empty stays English. */
export function mergeGuides(base, over) {
  if (!over) return base;
  const pick = (a, b) => (typeof b === 'string' && b.trim() ? b : a);
  const ui = Object.fromEntries(Object.entries(base.ui).map(([k, v]) => [k, pick(v, over.ui?.[k])]));
  const guides = Object.fromEntries(Object.entries(base.guides).map(([key, g]) => {
    const o = over.guides?.[key] || {};
    return [key, {
      title: pick(g.title, o.title), blurb: pick(g.blurb, o.blurb),
      cards: g.cards.map((c, i) => ({ title: pick(c.title, o.cards?.[i]?.title), text: pick(c.text, o.cards?.[i]?.text) })),
    }];
  }));
  return { ui, guides };
}

/** Fill {0}, {1}… in a line of guide text. */
export const fill = (s, ...args) => s.replace(/\{(\d)\}/g, (m, n) => (args[n] ?? m));

const cache = { en };
export async function loadGuides(code = getLang()) {
  if (cache[code]) return cache[code];
  if (!loaders[code]) return en;
  try { cache[code] = mergeGuides(en, (await loaders[code]()).default); } catch { return en; }
  return cache[code];
}

/** The guide text in the interface language; English until the language has loaded. */
export function useGuideText() {
  const code = getLang();
  const [text, setText] = useState(() => cache[code] || en);
  useEffect(() => { let live = true; loadGuides(code).then((t) => live && setText(t)); return () => { live = false; }; }, [code]);
  return text;
}
