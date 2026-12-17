import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { articles } from '../site-content/articles.mjs';
import { solutions } from '../site-content/solutions.mjs';
import { landings } from '../site-content/landing-i18n.mjs';
import { templates } from '../site-content/templates.mjs';
import { brandMark, GLYPHS, isLight, isVeryDark, LOOKS, tileColor } from '../src/components/connector-marks.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const base = 'https://agram.work';
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const jsonScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const urlOf = (article) => `${base}/blog/${article.slug}.html`;
const pageNameOf = (relative) => { const p = relative.replace(/\.html$/, '').replace(/\/index$/, ''); return /^[a-z]{2,3}$/.test(p) ? `lang-${p}` : p; };
// Every sign-up link says which page and spot it came from, so analytics can show which pages bring sign-ups.
// Pages in other languages also open the app in that language.
const attribute = (relative, html) => {
  if (!relative.endsWith('.html')) return html;
  const page = pageNameOf(relative), lang = page.startsWith('lang-') ? page.slice(5) : null;
  let n = 0;
  return html.replace(/href="\/app\?signup(?:=1)?(?:&amp;spot=([a-z]+))?"/g, (_, spot) => `href="/app?signup=1${lang ? `&amp;lang=${lang}` : ''}&amp;via=${page}:${spot || (n++ ? 'end' : 'main')}"`);
};
const write = (relative, content) => { const target = path.join(publicDir, relative); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, attribute(relative, content)); };
const formatDate = (date) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

const seen = new Set();
for (const article of articles) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug) || seen.has(article.slug)) throw new Error(`Invalid or duplicate article slug: ${article.slug}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(article.published) || article.updated < article.published) throw new Error(`Invalid article dates: ${article.slug}`);
  seen.add(article.slug);
}
for (const page of solutions) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.slug) || seen.has(page.slug)) throw new Error(`Invalid or duplicate use-case slug: ${page.slug}`);
  // Search results show about 155-160 characters of a description; longer ones get cut mid-sentence
  if (!page.description || page.description.length > 160) throw new Error(`Use-case description must be 1-160 characters: ${page.slug}`);
  if (`${page.title} · Agram`.length > 65) throw new Error(`Use-case title is too long for search results: ${page.slug}`);
  seen.add(page.slug);
}

function document({ title, description, canonical, type = 'website', schema, body }) {
  const t = escapeHtml(title), d = escapeHtml(description), c = escapeHtml(canonical);
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t} · Agram</title><meta name="description" content="${d}">
<link rel="canonical" href="${c}"><meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:site_name" content="Agram"><meta property="og:locale" content="en_US"><meta property="og:type" content="${type}">
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:url" content="${c}">
<meta property="og:image" content="${base}/site/img/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${base}/site/img/og.jpg">
<link rel="icon" href="/logo.png"><link rel="stylesheet" href="/site/blog.css?v=seo2"><link rel="alternate" type="application/rss+xml" title="Agram Guides" href="/blog/feed.xml">
<script type="application/ld+json">${jsonScript({ '@context': 'https://schema.org', '@graph': schema })}</script>
</head><body class="blog-page">
<a class="blog-skip" href="#main">Skip to content</a>
<header class="blog-header"><div class="blog-wrap blog-header-inner"><a class="blog-brand" href="/"><img src="/site/img/logo-64.webp" width="36" height="36" alt="">Agram</a><nav aria-label="Main"><a href="/">Home</a><a href="/solutions.html"${canonical === `${base}/solutions.html` ? ' aria-current="page"' : ''}>Use cases</a><a href="/compare.html"${canonical === `${base}/compare.html` ? ' aria-current="page"' : ''}>Compare</a><a href="/integrations.html"${canonical === `${base}/integrations.html` ? ' aria-current="page"' : ''}>Integrations</a><a href="/templates.html"${canonical === `${base}/templates.html` ? ' aria-current="page"' : ''}>Templates</a><a href="/blog.html"${canonical === `${base}/blog.html` ? ' aria-current="page"' : ''}>Guides</a><a href="/pricing.html">Pricing</a><a class="blog-sign-in" href="/app">Sign in</a><a class="blog-open" href="/app?signup&amp;spot=nav">Start free</a></nav></div></header>
<main id="main">${body}</main>
<footer class="blog-footer"><div class="blog-wrap"><p><strong>Agram</strong> by QueroCura · Clearer work, together.</p><nav aria-label="Footer"><a href="/">Home</a><a href="/solutions.html">Use cases</a><a href="/compare.html">Compare</a><a href="/integrations.html">Integrations</a><a href="/templates.html">Templates</a><a href="/blog.html">Guides</a><a href="/pricing.html">Pricing</a><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav></div></footer>
</body></html>\n`;
}

const crumbs = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, url], index) => ({ '@type': 'ListItem', position: index + 1, name, item: url })) });
const breadcrumbNav = (items) => `<nav class="blog-crumbs" aria-label="Breadcrumb"><ol>${items.map(([name, url], index) => `<li>${index === items.length - 1 ? `<span aria-current="page">${escapeHtml(name)}</span>` : `<a href="${escapeHtml(url.replace(base, '')) || '/'}">${escapeHtml(name)}</a>`}</li>`).join('')}</ol></nav>`;

const indexUrl = `${base}/blog.html`;
const indexCrumbs = [['Home', `${base}/`], ['Guides', indexUrl]];
const cards = [...articles].sort((a, b) => b.published.localeCompare(a.published)).map((article) => `<article class="blog-card"><div class="blog-card-meta"><span>${escapeHtml(article.category)}</span><time datetime="${article.published}">${formatDate(article.published)}</time></div><h2><a href="/blog/${article.slug}.html">${escapeHtml(article.title)}</a></h2><p>${escapeHtml(article.description)}</p><a class="blog-card-link" href="/blog/${article.slug}.html" aria-label="Read ${escapeHtml(article.title)}">Read guide <span aria-hidden="true">→</span></a></article>`).join('');
write('blog.html', document({
  title: 'Guides for clearer teamwork', description: 'Practical guides from Agram on planning workdays, handing off tasks and keeping meeting decisions visible.', canonical: indexUrl,
  schema: [
    { '@type': 'Blog', '@id': `${indexUrl}#blog`, url: indexUrl, name: 'Agram Guides', description: 'Practical guides for clearer teamwork', publisher: { '@type': 'Organization', name: 'QueroCura', url: 'https://querocura.com/' }, blogPost: articles.map((a) => ({ '@id': `${urlOf(a)}#article` })) },
    crumbs(indexCrumbs)
  ],
  body: `<div class="blog-wrap">${breadcrumbNav(indexCrumbs)}<section class="blog-index-hero"><p class="blog-kicker">Agram / Field notes</p><h1>Make work<br><em>easier to move.</em></h1><p>Short, practical guides for the moments between planning, doing and deciding. Written for the people doing the work.</p></section><section class="blog-index-list" aria-label="All guides">${cards}</section><aside class="blog-cta"><p class="blog-kicker">Put the ideas to work</p><h2>Keep the plan where your team can see it.</h2><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></aside></div>`
}));

for (const article of articles) {
  const url = urlOf(article);
  const trail = [['Home', `${base}/`], ['Guides', indexUrl], [article.title, url]];
  const midway = Math.min(2, article.sections.length - 1);
  const inline = `<aside class="blog-inline-cta" aria-label="Try Agram"><p><strong>Try it with your team.</strong> Agram keeps tasks with owners and deadlines, team chat and shared notes in one place. Free during early access.</p><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></aside>`;
  const sections = article.sections.map((section, index) => `<section id="section-${index + 1}"><h2>${escapeHtml(section.heading)}</h2>${section.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}${section.list ? `<ul>${section.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</section>${index === midway - 1 ? inline : ''}`).join('');
  const others = articles.filter((item) => item.slug !== article.slug);
  const related = [...others.filter((item) => item.category === article.category), ...others.filter((item) => item.category !== article.category)].slice(0, 6).map((item) => `<li><a href="/blog/${item.slug}.html">${escapeHtml(item.title)} <span aria-hidden="true">→</span></a></li>`).join('');
  const inAgram = (article.related || []).map((slug) => { const page = solutions.find((s) => s.slug === slug); if (!page) throw new Error(`Unknown related page ${slug} in ${article.slug}`); return `<li><a href="/solutions/${page.slug}.html">${escapeHtml(page.title)} <span aria-hidden="true">→</span></a></li>`; }).join('');
  write(`blog/${article.slug}.html`, document({
    title: article.title, description: article.description, canonical: url, type: 'article',
    schema: [
      { '@type': 'BlogPosting', '@id': `${url}#article`, mainEntityOfPage: url, headline: article.title, description: article.description, datePublished: article.published, dateModified: article.updated, inLanguage: 'en', author: { '@type': 'Organization', name: 'Agram editorial team', url: `${base}/` }, publisher: { '@type': 'Organization', name: 'QueroCura', url: 'https://querocura.com/', logo: { '@type': 'ImageObject', url: `${base}/logo.png` } }, image: `${base}/site/img/og.jpg`, isPartOf: { '@id': `${indexUrl}#blog` } },
      crumbs(trail)
    ],
    body: `<div class="blog-wrap">${breadcrumbNav(trail)}<div class="blog-article-layout"><article class="blog-article"><header><p class="blog-kicker">${escapeHtml(article.category)} / ${article.readMinutes} min read</p><h1>${escapeHtml(article.title)}</h1><p class="blog-deck">${escapeHtml(article.intro)}</p><p class="blog-byline">By Agram · <time datetime="${article.updated}">${formatDate(article.updated)}</time></p></header><div class="blog-prose">${sections}</div><div class="blog-article-end"><p>Put this into practice with your team. Free during early access.</p><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></div></article><aside class="blog-related" aria-label="More guides">${inAgram ? `<p>In Agram</p><ul>${inAgram}</ul>` : ''}<p>Keep reading</p><ul>${related}</ul><a href="/blog.html">All guides <span aria-hidden="true">→</span></a></aside></div></div>`
  }));
}

// Use-case pages: what Agram does for one need, with answers to common questions
const solutionsUrl = `${base}/solutions.html`;
const solutionUrl = (page) => `${base}/solutions/${page.slug}.html`;
const appSchema = { '@type': 'SoftwareApplication', '@id': `${base}/#app`, name: 'Agram', applicationCategory: 'BusinessApplication', operatingSystem: 'Windows, Android, Web', offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR', description: 'Free during early access' }, featureList: ['Task management with board, list, calendar and timeline views', 'Team chat with voice and video calls', 'Shared notebooks and databases', 'Deadline reminders and alarms', 'Recurring tasks', 'Focus timer', 'Time tracking', 'Workload planning', 'Offline use', 'MCP server for AI assistants', '22 interface languages'] };
// Use-case pages fall into four groups, shown as sections on the hub and used to pick related pages
const groupOf = (page) => page.kicker === 'Comparison' ? 'compare' : page.kicker === 'Feature' ? 'feature' : page.slug.startsWith('for-') ? 'team' : 'use';
const GROUPS = [['use', 'Popular uses', 'What teams most often use Agram for.'], ['feature', 'Features', 'The parts of Agram people search for by name.'], ['team', 'By team', 'How different kinds of teams use Agram.'], ['compare', 'Comparisons', 'How Agram compares with tools you may be using now.']];
const card = (p) => `<article class="blog-card"><div class="blog-card-meta"><span>${escapeHtml(p.kicker)}</span></div><h2><a href="/solutions/${p.slug}.html">${escapeHtml(p.title)}</a></h2><p>${escapeHtml(p.description)}</p><a class="blog-card-link" href="/solutions/${p.slug}.html" aria-label="Read about ${escapeHtml(p.title)}">Learn more <span aria-hidden="true">→</span></a></article>`;
const itemList = (id, pages) => ({ '@type': 'ItemList', '@id': id, numberOfItems: pages.length, itemListElement: pages.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}/solutions/${p.slug}.html`, name: p.title })) });
const renderSection = (section, index) => `<section id="section-${index + 1}"><h2>${escapeHtml(section.heading)}</h2>${(section.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}${section.list ? `<ul>${section.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</section>`;
const hubCrumbs = [['Home', `${base}/`], ['Use cases', solutionsUrl]];
// A real screenshot on each use-case page, matched to what the page is about
const SHOTS = { chat: ['chat', 'Agram team chat with group conversations and a message being turned into a task'], board: ['board', 'Agram team board with tasks by status, owners and due dates'], notebook: ['notebook', 'An Agram notebook with shared meeting notes and a checklist'], insights: ['insights', 'Agram insights showing finished work, overdue tasks and workload'], home: ['home', 'Agram home screen with today’s tasks and quick actions'] };
const shotFor = (slug) => /chat|whatsapp|slack|teams-alt|microsoft-teams|flock|discord/.test(slug) ? SHOTS.chat : /notes|students|wiki|notion|taskade/.test(slug) ? SHOTS.notebook : /management-software|agencies|healthcare|workload|employee|time-tracking/.test(slug) ? SHOTS.insights : /productivity|reminder|multilingual|coworking|to-do|focus|google-tasks|offline/.test(slug) ? SHOTS.home : SHOTS.board;
// Phones get the 800px copy of each screenshot, larger screens the full 1600px one
const figure = ([name, alt], eager = false) => `<figure class="lp-shot"><img src="/site/img/${name}.webp?v=2180" srcset="/site/img/${name}-800.webp?v=2180 800w, /site/img/${name}.webp?v=2180 1600w" sizes="(max-width: 860px) 100vw, 760px" width="1600" height="1000" alt="${escapeHtml(alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></figure>`;
const grouped = GROUPS.map(([key, name, blurb]) => [key, name, blurb, solutions.filter((p) => groupOf(p) === key)]);
write('solutions.html', document({
  title: 'What teams use Agram for: features, uses and comparisons', description: 'Team chat, task management, kanban boards, focus timers, team wikis and more, plus how Agram compares with Slack, Trello, Asana, Notion and others.', canonical: solutionsUrl,
  schema: [
    { '@type': 'CollectionPage', '@id': `${solutionsUrl}#page`, url: solutionsUrl, name: 'Agram use cases', about: { '@id': `${base}/#app` }, mainEntity: itemList(`${solutionsUrl}#list`, solutions) },
    crumbs(hubCrumbs)
  ],
  body: `<div class="blog-wrap">${breadcrumbNav(hubCrumbs)}<section class="blog-index-hero"><p class="blog-kicker">Agram / Use cases</p><h1>One app,<br><em>many ways to work.</em></h1><p>Agram brings tasks, team chat and shared notes together. Here is what that looks like for the jobs teams most often need done.</p></section>${grouped.map(([key, name, blurb, pages]) => `<section class="blog-index-group" id="${key}" aria-labelledby="group-${key}"><h2 class="blog-group-title" id="group-${key}">${escapeHtml(name)}</h2><p class="blog-group-blurb">${escapeHtml(blurb)}${key === 'compare' ? ' <a href="/compare.html">See all comparisons →</a>' : ''}</p><div class="blog-index-list">${pages.map(card).join('')}</div></section>`).join('')}<aside class="blog-cta"><p class="blog-kicker">Free during early access</p><h2>Bring your team into focus.</h2><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></aside></div>`
}));
// Comparison hub: one page that answers "X alternative" searches and links every comparison
const compareUrl = `${base}/compare.html`;
const comparisons = solutions.filter((p) => groupOf(p) === 'compare');
const compareCrumbs = [['Home', `${base}/`], ['Compare', compareUrl]];
write('compare.html', document({
  title: 'Agram vs Slack, Trello, Asana, Notion and other apps', description: 'Honest comparisons of Agram with the chat, task and project apps teams use most, with who each one suits better. Free during early access.', canonical: compareUrl,
  schema: [
    { '@type': 'CollectionPage', '@id': `${compareUrl}#page`, url: compareUrl, name: 'Compare Agram with other apps', about: { '@id': `${base}/#app` }, mainEntity: itemList(`${compareUrl}#list`, comparisons) },
    crumbs(compareCrumbs)
  ],
  body: `<div class="blog-wrap">${breadcrumbNav(compareCrumbs)}<section class="blog-index-hero"><p class="blog-kicker">Agram / Compare</p><h1>Agram and<br><em>the tools you know.</em></h1><p>Every comparison says who Agram suits and who the other tool suits better. Agram is free during early access, so the quickest test is to try it with one team.</p></section><section class="blog-index-list" aria-label="All comparisons">${comparisons.map(card).join('')}</section><aside class="blog-cta"><p class="blog-kicker">Free during early access</p><h2>Try it with one team this week.</h2><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></aside></div>`
}));
for (const page of solutions) {
  const url = solutionUrl(page);
  const trail = [['Home', `${base}/`], ['Use cases', solutionsUrl], [page.title, url]];
  const faq = page.faqs?.length ? `<section id="faq"><h2>Questions</h2>${page.faqs.map(([q, a]) => `<h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p>`).join('')}</section>` : '';
  // Same-group pages first, then the two broadest pages, so every page links somewhere useful without a list of 40
  const sameGroup = solutions.filter((item) => item.slug !== page.slug && groupOf(item) === groupOf(page));
  const start = Math.max(0, solutions.filter((item) => groupOf(item) === groupOf(page)).indexOf(page));
  const picks = [...sameGroup.slice(start), ...sameGroup.slice(0, start)].slice(0, 6);
  for (const slug of ['productivity-app-for-teams', 'task-management-app', 'team-chat-app']) { const p = solutions.find((s) => s.slug === slug); if (p && p !== page && !picks.includes(p) && picks.length < 8) picks.push(p); }
  const related = picks.map((item) => `<li><a href="/solutions/${item.slug}.html">${escapeHtml(item.title)} <span aria-hidden="true">→</span></a></li>`).join('');
  const hubLink = groupOf(page) === 'compare' ? '<a href="/compare.html">All comparisons <span aria-hidden="true">→</span></a>' : '<a href="/solutions.html">All use cases <span aria-hidden="true">→</span></a>';
  write(`solutions/${page.slug}.html`, document({
    title: page.title, description: page.description, canonical: url,
    schema: [
      { '@type': 'WebPage', '@id': `${url}#page`, url, name: page.h1, description: page.description, dateModified: page.updated, inLanguage: 'en', about: { '@id': `${base}/#app` }, isPartOf: { '@id': `${base}/#website` } },
      appSchema,
      ...(page.faqs?.length ? [{ '@type': 'FAQPage', '@id': `${url}#faq`, mainEntity: page.faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : []),
      crumbs(trail)
    ],
    body: `<div class="blog-wrap">${breadcrumbNav(trail)}<div class="blog-article-layout"><article class="blog-article"><header><p class="blog-kicker">${escapeHtml(page.kicker)}</p><h1>${escapeHtml(page.h1)}</h1><p class="blog-deck">${escapeHtml(page.intro)}</p><p class="lp-start"><a class="blog-open lp-cta" href="/app?signup">Start free <span aria-hidden="true">→</span></a><span>Free during early access · No card needed · Ready in two minutes</span></p></header>${figure(shotFor(page.slug), true)}<div class="blog-prose">${page.sections.map(renderSection).join('')}${faq}</div><div class="blog-article-end"><p>Free during early access. Windows, Android and the web.</p><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></div></article><aside class="blog-related" aria-label="More use cases"><p>Also see</p><ul>${related}</ul>${hubLink}</aside></div></div>`
  }));
}

// llms.txt (https://llmstxt.org): a plain summary for AI assistants and answer engines, with links to the pages that matter
const plain = (page, url) => `- [${page.title}](${url}): ${page.description}`;
const LANGS_TEXT = 'English, Hindi, Assamese, Bengali, Gujarati, Kannada, Marathi, Malayalam, Manipuri, Odia, Sikkimese, Tamil, Telugu, Spanish, French, German, Greek, Italian, Portuguese, Indonesian, Filipino and Vietnamese';
const facts = `Agram is a work app for teams that combines task management, team chat and shared notebooks in one place. It is made by QueroCura and runs on Windows (Microsoft Store), Android and any modern web browser. It is free during early access, with no automatic billing.

Key facts:
- Tasks: owners, due dates or date ranges, priorities, checklists, sub-tasks, attachments and comments; board, list, calendar and timeline views; assignees can accept or decline work; reminders 4 hours, 1 hour, 30 minutes or 5 minutes before a deadline, with optional alarms on Windows and Android.
- Team chat: team-wide chat, group chats and direct messages with @mentions, reactions, replies and files; any message can become a task.
- Notebooks: shared notes, plans and guides with templates; sharing with just you, chosen people or the whole team; locked pages are end-to-end encrypted on the device.
- Insights, My Day, focus mode, search across tasks, chats and notebooks, voice typing, offline use with sync.
- Interface in 22 languages: ${LANGS_TEXT}.
- Team settings: roles, working week, regional holidays, branding, required two-step sign-in, audit log.
- Security and privacy: HTTPS, files encrypted at rest, separate database per team, hosted in India (AWS Mumbai), daily encrypted backups, no ads, no selling of data, content is not sent to outside AI services or used to train AI.
- Integrations: built-in MCP server at ${base}/mcp so AI assistants (Claude, ChatGPT, Cursor, VS Code) can read and update tasks, chats, notebooks and events for a person; signed outgoing webhooks for Zapier, Make and n8n; Slack-compatible incoming webhooks into chats; GitHub events; private calendar feed; REST API with personal tokens and OAuth.
- Pricing: free during early access; planned reference prices are on ${base}/pricing.html.
- Contact: privacy@querocura.com. Legal disputes are governed by Indian law, with courts at Bengaluru, Karnataka.`;
const llms = `# Agram

> Agram is one app for a team's tasks, chat and notes, in 22 languages, on Windows, Android and the web. Free during early access.

${facts}

## Product
- [Home](${base}/): overview, features, downloads and FAQ
- [Integrations](${base}/integrations.html): MCP server for AI assistants (Claude, ChatGPT, Cursor), webhooks, GitHub, calendar feed, API
- [MCP server](${base}/mcp): remote MCP endpoint (Streamable HTTP, OAuth 2.1). Discovery at ${base}/.well-known/oauth-protected-resource
- [API description](${base}/api/v1/openapi.json): OpenAPI 3.1
- [Pricing](${base}/pricing.html): plans and early-access terms
- [Android app](${base}/android.html): download for Android
- [Windows app](https://apps.microsoft.com/detail/9NB58LSD6T8K): Agram on the Microsoft Store
- [Web app](${base}/app): sign in or create a free account

## Use cases
${solutions.map((p) => plain(p, solutionUrl(p))).join('\n')}

## Free templates
${templates.map((t) => plain(t, `${base}/templates/${t.slug}.html`)).join('\n')}

## Guides
${articles.map((a) => plain(a, urlOf(a))).join('\n')}

## Other languages
${landings.map((l) => `- [Agram in ${l.name}](${base}/${l.code}/): ${l.description}`).join('\n')}

## Legal
- [Privacy Policy](${base}/privacy.html)
- [Terms of Service](${base}/terms.html)

## Optional
- [Full text for AI assistants](${base}/llms-full.txt)
`;
write('llms.txt', llms);
const full = [`# Agram: full text

${facts}
`,
  ...solutions.map((p) => `\n## ${p.h1}\nURL: ${solutionUrl(p)}\n\n${p.intro}\n\n${p.sections.map((sec) => `### ${sec.heading}\n${(sec.paragraphs || []).join('\n\n')}${sec.list ? `${sec.paragraphs ? '\n\n' : ''}${sec.list.map((i) => `- ${i}`).join('\n')}` : ''}`).join('\n\n')}${p.faqs?.length ? `\n\n### Questions\n${p.faqs.map(([q, a]) => `Q: ${q}\nA: ${a}`).join('\n\n')}` : ''}\n`),
  ...articles.map((a) => `\n## ${a.title}\nURL: ${urlOf(a)}\n\n${a.intro}\n\n${a.sections.map((sec) => `### ${sec.heading}\n${sec.paragraphs.join('\n\n')}${sec.list ? `\n\n${sec.list.map((i) => `- ${i}`).join('\n')}` : ''}`).join('\n\n')}\n`)].join('');
write('llms-full.txt', full);

// Integrations: AI assistants over MCP, apps through webhooks, GitHub, calendars and the API
const integrationsUrl = `${base}/integrations.html`;
const INTEGRATIONS = [
  ['ai', 'AI assistants (MCP)', 'Connect Claude, ChatGPT, Cursor, VS Code or any assistant that supports the Model Context Protocol. It can find your work, plan your day, update tasks, catch up on chats and write notebook pages, acting as you with your permissions.', ['Claude and Claude Code', 'ChatGPT', 'Gemini CLI', 'Cursor, Windsurf and Zed', 'VS Code and GitHub Copilot', 'JetBrains AI Assistant', 'Mistral Le Chat and Raycast', 'Any MCP client with OAuth']],
  ['automation', 'Zapier, Make, n8n and IFTTT', 'Send signed webhooks when tasks, comments, events or projects change, and create tasks or post messages through the API. Build automations with thousands of apps.', ['Signed webhooks (HMAC-SHA256)', 'Retries and a delivery log', 'REST API with an OpenAPI description']],
  ['chat', 'Alerts into your chats', 'Any tool that can post to a Slack or Discord webhook can post into an Agram chat: Grafana, Sentry, Datadog, Netlify, Jenkins, uptime monitors and bots. Google Forms responses arrive with a ready-made script.', ['Slack-style and Discord-style messages', 'Plain text', 'Google Forms and Google Sheets recipes']],
  ['github', 'GitHub and GitLab', 'See pushes, pull and merge requests, issues, releases and failed builds in the chat where your team talks about the code.', ['Signed with your secret', 'Only the events that matter', 'Links straight to GitHub']],
  ['calendar', 'Google Calendar, Outlook and Apple Calendar', 'A private calendar link shows your Agram deadlines and events alongside the rest of your schedule.', ['Updates automatically', 'Times in your team’s time zone', 'Turn it off any time']],
  ['api', 'Agram API', 'Personal access tokens and OAuth for your own scripts and products. Read-only by default, limited to your work, and every change is recorded in the team’s audit log.', ['Tasks, chats, notebooks, events, search', 'OpenAPI 3.1', 'Per-team tokens']],
];
// The connectors behind each card, shown as their logos (the same marks and glyphs as the app)
const INTEGRATION_LOGOS = {
  ai: [['claude', 'Claude'], ['chatgpt', 'ChatGPT'], ['claude-code', 'Claude Code'], ['gemini', 'Gemini CLI'], ['cursor', 'Cursor'], ['vscode', 'VS Code'], ['copilot', 'GitHub Copilot'], ['mcp', 'Any MCP app']],
  automation: [['zapier', 'Zapier'], ['make', 'Make'], ['n8n', 'n8n'], ['ifttt', 'IFTTT']],
  chat: [['grafana', 'Grafana'], ['sentry', 'Sentry'], ['datadog', 'Datadog'], ['netlify', 'Netlify'], ['jenkins', 'Jenkins'], ['slack-hooks', 'Slack-style webhooks'], ['discord-style', 'Discord-style webhooks'], ['googleforms', 'Google Forms']],
  github: [['github', 'GitHub'], ['gitlab', 'GitLab']],
  calendar: [['google', 'Google Calendar'], ['outlook', 'Outlook'], ['apple', 'Apple Calendar']],
  api: [['api', 'Agram API'], ['postman', 'Postman'], ['openapi', 'OpenAPI'], ['webhooks', 'Custom webhooks']],
};
const logoTile = ([id, name]) => {
  const look = LOOKS[id], brand = brandMark(look.brand), color = tileColor(look);
  const mark = brand ? `<path d="${brand.path}" fill="currentColor"/>` : GLYPHS[look.glyph];
  const cls = `int-logo${brand ? '' : ' is-glyph'}${isVeryDark(color) ? ' is-dark' : ''}`;
  return `<li class="${cls}" style="--tile:${color};--ink:${isLight(color) ? '#16161a' : '#fff'}" title="${escapeHtml(name)}"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">${mark}</svg><span class="int-logo-name">${escapeHtml(name)}</span></li>`;
};
const logoRow = (key) => (INTEGRATION_LOGOS[key] ? `<ul class="int-logos" aria-label="Works with">${INTEGRATION_LOGOS[key].map(logoTile).join('')}</ul>` : '');
const intFaqs = [
  ['How do I connect Claude to Agram?', 'In Claude, open Settings, then Connectors, add a custom connector with the address https://agram.work/mcp, and approve the connection in Agram. Choose the team and whether Claude may make changes or only read.'],
  ['Is it safe to let an AI assistant use Agram?', 'The assistant acts as you, with your permissions, in the team you choose. It can never see your password, change security settings, manage the team or delete tasks, and every change it makes is recorded in the audit log. You can disconnect it at any time.'],
  ['Does Agram work with Zapier?', 'Yes. Use Agram webhooks with a “Catch Hook” trigger to start a Zap when tasks or comments change, and the Agram API with a personal token to create tasks or post messages.'],
  ['Can I move my Slack integrations to Agram?', 'Most tools that post to a Slack incoming webhook work with an Agram webhook address without other changes, so alerts and bots can move with you.'],
];
const intCrumbs = [['Home', `${base}/`], ['Integrations', integrationsUrl]];
write('integrations.html', document({
  title: 'Integrations: AI assistants (MCP), Zapier, GitHub and API', description: 'Connect Agram to Claude, ChatGPT, Cursor and other AI assistants over MCP, to Zapier, Make and n8n, to GitHub, your calendar and anything with the API.', canonical: integrationsUrl,
  schema: [
    { '@type': 'WebPage', '@id': `${integrationsUrl}#page`, url: integrationsUrl, name: 'Agram integrations', about: { '@id': `${base}/#app` } },
    { '@type': 'FAQPage', '@id': `${integrationsUrl}#faq`, mainEntity: intFaqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    crumbs(intCrumbs),
  ],
  body: `<div class="blog-wrap">${breadcrumbNav(intCrumbs)}<section class="blog-index-hero"><p class="blog-kicker">Agram / Integrations</p><h1>Connected to your tools,<br><em>and to your AI.</em></h1><p>Bring your AI assistant into your team’s work, automate the busywork, and see alerts where your team already talks.</p><p class="lp-start"><a class="blog-open lp-cta" href="/app?signup">Start free <span aria-hidden="true">→</span></a><span>Connect apps in Settings → Integrations &amp; AI</span></p></section>
<section class="int-mcp"><h2>Your AI assistant, working in Agram</h2><p>Agram has a built-in <strong>MCP server</strong>. Add this address to Claude, ChatGPT, Cursor or VS Code, approve it in Agram, and ask things like “What’s due for me this week?”, “Turn these meeting notes into tasks for Priya and Sam”, or “Summarise today’s chat and post the decisions in our notebook”.</p><pre class="tpl-box-pre">https://agram.work/mcp</pre></section>
<section class="blog-index-list" aria-label="All integrations">${INTEGRATIONS.map(([key, title, text, points]) => `<article class="blog-card" id="${key}"><div class="blog-card-meta"><span>Integration</span></div>${logoRow(key)}<h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p><ul>${points.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></article>`).join('')}</section>
<section class="blog-prose" id="faq"><h2>Questions</h2>${intFaqs.map(([q, a]) => `<h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p>`).join('')}<p>Developers: the <a href="/api/v1/openapi.json">OpenAPI description</a> lists every endpoint, and webhooks are signed with <code>X-Agram-Signature: sha256=HMAC(secret, timestamp + "." + body)</code>.</p></section>
<p class="int-credits">Logos are trademarks of their owners, shown to say Agram works with their products. Brand marks from <a href="https://simpleicons.org">Simple Icons</a>; the Jenkins logo is by the Jenkins project (CC BY-SA 3.0).</p>
<aside class="blog-cta"><p class="blog-kicker">Free during early access</p><h2>Connect your tools to Agram.</h2><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></aside></div>`
}));

// Free templates: copyable Markdown, the same structure as Agram's notebook templates
const templatesUrl = `${base}/templates.html`;
const templateUrl = (t) => `${base}/templates/${t.slug}.html`;
const tplCrumbs = [['Home', `${base}/`], ['Templates', templatesUrl]];
write('templates.html', document({
  title: 'Free templates for teams', description: 'Free meeting notes, project brief, weekly plan, retrospective, decision record and handover templates. Copy them, or use them in Agram.', canonical: templatesUrl,
  schema: [{ '@type': 'CollectionPage', '@id': `${templatesUrl}#page`, url: templatesUrl, name: 'Free templates for teams', hasPart: templates.map((t) => ({ '@type': 'CreativeWork', url: templateUrl(t), name: t.title })) }, crumbs(tplCrumbs)],
  body: `<div class="blog-wrap">${breadcrumbNav(tplCrumbs)}<section class="blog-index-hero"><p class="blog-kicker">Agram / Templates</p><h1>Free templates<br><em>for clearer teamwork.</em></h1><p>Copy any template into the tool you already use, or open it in Agram, where action items become tasks with owners and deadlines.</p></section><section class="blog-index-list" aria-label="All templates">${templates.map((t) => `<article class="blog-card"><div class="blog-card-meta"><span>Template</span></div><h2><a href="/templates/${t.slug}.html">${escapeHtml(t.title)}</a></h2><p>${escapeHtml(t.description)}</p><a class="blog-card-link" href="/templates/${t.slug}.html" aria-label="Open ${escapeHtml(t.title)}">Get the template <span aria-hidden="true">→</span></a></article>`).join('')}</section><aside class="blog-cta"><p class="blog-kicker">All templates are built in</p><h2>Use them with your team in Agram.</h2><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></aside></div>`
}));
for (const t of templates) {
  const url = templateUrl(t);
  const trail = [...tplCrumbs, [t.title, url]];
  const others = templates.filter((o) => o.slug !== t.slug).map((o) => `<li><a href="/templates/${o.slug}.html">${escapeHtml(o.title)} <span aria-hidden="true">→</span></a></li>`).join('');
  write(`templates/${t.slug}.html`, document({
    title: t.title, description: t.description, canonical: url,
    schema: [
      { '@type': 'WebPage', '@id': `${url}#page`, url, name: t.title, description: t.description, dateModified: t.updated, inLanguage: 'en', isPartOf: { '@id': `${base}/#website` }, mainEntity: { '@type': 'CreativeWork', name: t.title, text: t.body, isAccessibleForFree: true, license: `${base}/terms.html` } },
      { '@type': 'FAQPage', '@id': `${url}#faq`, mainEntity: t.faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
      crumbs(trail),
    ],
    body: `<div class="blog-wrap">${breadcrumbNav(trail)}<div class="blog-article-layout"><article class="blog-article"><header><p class="blog-kicker">Free template</p><h1>${escapeHtml(t.title)}</h1><p class="blog-deck">${escapeHtml(t.intro)}</p><p class="lp-start"><a class="blog-open lp-cta" href="/app?signup">Use it in Agram, free <span aria-hidden="true">→</span></a><span>It’s the “${escapeHtml(t.appName)}” template in Agram notebooks</span></p></header><div class="blog-prose"><section id="template"><h2>The template</h2><div class="tpl-box"><button type="button" class="tpl-copy" data-copy="tpl-${t.slug}" hidden>Copy template</button><pre id="tpl-${t.slug}" tabindex="0">${escapeHtml(t.body)}</pre></div></section><section id="tips"><h2>Tips for using it</h2><ul>${t.tips.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul></section><section id="faq"><h2>Questions</h2>${t.faqs.map(([q, a]) => `<h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p>`).join('')}</section></div><div class="blog-article-end"><p>Open this template in Agram and turn its action items into tasks.</p><a href="/app?signup">Start free <span aria-hidden="true">→</span></a></div></article><aside class="blog-related" aria-label="More templates"><p>More templates</p><ul>${others}</ul><a href="/templates.html">All templates <span aria-hidden="true">→</span></a></aside></div></div><script src="/site/copy.js" defer></script>`
  }));
}

// RSS feed of the guides, newest first
const xml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const rssDate = (d) => new Date(`${d}T09:00:00Z`).toUTCString();
const byDate = [...articles].sort((a, b) => (b.updated + b.slug).localeCompare(a.updated + a.slug));
write('blog/feed.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Agram Guides</title><link>${base}/blog.html</link><atom:link href="${base}/blog/feed.xml" rel="self" type="application/rss+xml"/><description>Practical guides for clearer teamwork from Agram.</description><language>en</language><lastBuildDate>${rssDate(byDate[0].updated)}</lastBuildDate>${byDate.map((a) => `<item><title>${xml(a.title)}</title><link>${urlOf(a)}</link><guid isPermaLink="true">${urlOf(a)}</guid><pubDate>${rssDate(a.published)}</pubDate><category>${xml(a.category)}</category><description>${xml(a.description)}</description></item>`).join('')}</channel></rss>\n`);

// Home pages in other languages, linked to each other and to the English home with hreflang
const landingUrl = (l) => `${base}/${l.code}/`;
const alternates = [['en', `${base}/`], ...landings.map((l) => [l.locale, landingUrl(l)]), ['x-default', `${base}/`]];
const hreflangTags = alternates.map(([lang, url]) => `<link rel="alternate" hreflang="${lang}" href="${url}">`).join('');
for (const l of landings) {
  if (l.features.length !== 6 || !l.faqs.length) throw new Error(`Landing ${l.code} needs six features and some questions`);
  const url = landingUrl(l), t = escapeHtml(l.title), d = escapeHtml(l.description);
  const schema = [
    { '@type': 'WebPage', '@id': `${url}#page`, url, name: l.title, description: l.description, inLanguage: l.locale, about: { '@id': `${base}/#app` }, isPartOf: { '@id': `${base}/#website` } },
    { ...appSchema, description: l.description, inLanguage: l.locale, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' } },
    { '@type': 'FAQPage', '@id': `${url}#faq`, inLanguage: l.locale, mainEntity: l.faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ];
  const others = landings.filter((o) => o.code !== l.code).map((o) => `<a href="/${o.code}/" hreflang="${o.locale}" lang="${o.locale}">${escapeHtml(o.name)}</a>`).join('');
  write(`${l.code}/index.html`, `<!doctype html>
<html lang="${l.locale}"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title><meta name="description" content="${d}">
<link rel="canonical" href="${url}"><meta name="robots" content="index, follow, max-image-preview:large">${hreflangTags}
<meta property="og:site_name" content="Agram"><meta property="og:locale" content="${l.og}"><meta property="og:type" content="website">
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:url" content="${url}">
<meta property="og:image" content="${base}/site/img/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${base}/site/img/og.jpg">
<link rel="icon" href="/logo.png"><link rel="stylesheet" href="/site/blog.css?v=seo2">
<script type="application/ld+json">${jsonScript({ '@context': 'https://schema.org', '@graph': schema })}</script>
</head><body class="blog-page">
<a class="blog-skip" href="#main">${escapeHtml(l.h1.split(/[,—]/)[0])}</a>
<header class="blog-header"><div class="blog-wrap blog-header-inner"><a class="blog-brand" href="/${l.code}/"><img src="/site/img/logo-64.webp" width="36" height="36" alt="">Agram</a><nav aria-label="Agram"><a href="/" hreflang="en" lang="en">English</a><a class="blog-open" href="/app?signup">${escapeHtml(l.cta)}</a></nav></div></header>
<main id="main"><div class="blog-wrap">
<section class="blog-index-hero"><p class="blog-kicker">Agram</p><h1>${escapeHtml(l.h1)}</h1><p>${escapeHtml(l.lead)}</p><p><a class="blog-open lp-cta" href="/app?signup">${escapeHtml(l.cta)} <span aria-hidden="true">→</span></a></p><p class="blog-byline">${escapeHtml(l.note)}</p></section>${figure(['board', l.h1], true)}
<section aria-labelledby="features"><h2 id="features">${escapeHtml(l.featuresTitle)}</h2><div class="blog-index-list lp-features">${l.features.map(([ft, fd]) => `<article class="blog-card"><h3>${escapeHtml(ft)}</h3><p>${escapeHtml(fd)}</p></article>`).join('')}</div></section>
<section class="blog-prose" aria-labelledby="faq"><h2 id="faq">${escapeHtml(l.faqTitle)}</h2>${l.faqs.map(([q, a]) => `<h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p>`).join('')}</section>
<aside class="blog-cta"><p class="blog-kicker">Windows · Android · Web</p><h2>${escapeHtml(l.h1)}</h2><a href="/app?signup">${escapeHtml(l.cta)} <span aria-hidden="true">→</span></a></aside>
</div></main>
<footer class="blog-footer"><div class="blog-wrap"><p><strong>Agram</strong> · QueroCura</p><nav aria-label="Languages" class="blog-langs"><a href="/" hreflang="en" lang="en">English</a>${others}</nav><nav aria-label="Legal"><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a></nav></div></footer>
</body></html>\n`);
}
// The English home page lists the same alternates
const homePath = path.join(publicDir, 'home.html');
const home = fs.readFileSync(homePath, 'utf8');
const marked = /<!-- hreflang:start -->[\s\S]*?<!-- hreflang:end -->/;
const block = `<!-- hreflang:start -->${hreflangTags}<!-- hreflang:end -->`;
let homeOut = marked.test(home) ? home.replace(marked, block) : home.replace('<link rel="canonical" href="https://agram.work/">', `<link rel="canonical" href="https://agram.work/">\n${block}`);
const langLinks = `<!-- langs:start --><nav class="foot-langs" aria-label="Agram in other languages">${landings.map((l) => `<a href="/${l.code}/" hreflang="${l.locale}" lang="${l.locale}">${escapeHtml(l.name)}</a>`).join('')}</nav><!-- langs:end -->`;
const langMarked = /<!-- langs:start -->[\s\S]*?<!-- langs:end -->/;
homeOut = langMarked.test(homeOut) ? homeOut.replace(langMarked, langLinks) : homeOut.replace('<p class="copy">', `${langLinks}\n    <p class="copy">`);
fs.writeFileSync(homePath, homeOut);

const staticPages = [
  ['/', '2026-12-17'], ['/solutions.html', '2026-12-17'], ['/compare.html', '2026-12-17'], ...solutions.map((page) => [`/solutions/${page.slug}.html`, page.updated]),
  ...landings.map((l) => [`/${l.code}/`, '2026-12-13']),
  ['/integrations.html', '2026-12-14'], ['/templates.html', '2026-12-13'], ...templates.map((t) => [`/templates/${t.slug}.html`, t.updated]),
  ['/pricing.html', '2026-12-05'], ['/android.html', '2026-12-14'], ['/blog.html', '2026-12-10'],
  ...articles.map((article) => [`/blog/${article.slug}.html`, article.updated]), ['/privacy.html', '2026-12-13'], ['/terms.html', '2026-12-13']
];
const homeImages = ['board.webp', 'chat.webp', 'notebook.webp', 'insights.webp'].map((name) => `<image:image><image:loc>${base}/site/img/${name}</image:loc></image:image>`).join('');
const localized = new Set(['/', ...landings.map((l) => `/${l.code}/`)]);
const xhtmlAlternates = alternates.map(([lang, url]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${url}"/>`).join('');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${staticPages.map(([url, updated]) => `  <url><loc>${base}${url}</loc>${updated ? `<lastmod>${updated}</lastmod>` : ''}${localized.has(url) ? xhtmlAlternates : ''}${url === '/' ? homeImages : ''}</url>`).join('\n')}\n</urlset>\n`;
write('sitemap.xml', sitemap);
console.log(`Built ${articles.length} guides, ${solutions.length} use cases, llms.txt and sitemap (${staticPages.length} URLs)`);
