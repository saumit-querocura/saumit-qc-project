import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { articles } from '../site-content/articles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const base = 'https://agram.work';
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const jsonScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
const urlOf = (article) => `${base}/blog/${article.slug}.html`;
const write = (relative, content) => { const target = path.join(publicDir, relative); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, content); };
const formatDate = (date) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));

const seen = new Set();
for (const article of articles) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug) || seen.has(article.slug)) throw new Error(`Invalid or duplicate article slug: ${article.slug}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(article.published) || article.updated < article.published) throw new Error(`Invalid article dates: ${article.slug}`);
  seen.add(article.slug);
}

function document({ title, description, canonical, type = 'website', schema, body }) {
  const t = escapeHtml(title), d = escapeHtml(description), c = escapeHtml(canonical);
  return `<!doctype html>
<html lang="en-IN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t} · Agram</title><meta name="description" content="${d}">
<link rel="canonical" href="${c}"><meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:site_name" content="Agram"><meta property="og:locale" content="en_IN"><meta property="og:type" content="${type}">
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}"><meta property="og:url" content="${c}">
<meta property="og:image" content="${base}/site/img/og.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${t}"><meta name="twitter:description" content="${d}"><meta name="twitter:image" content="${base}/site/img/og.jpg">
<link rel="icon" href="/logo.png"><link rel="stylesheet" href="/site/blog.css">
<script type="application/ld+json">${jsonScript({ '@context': 'https://schema.org', '@graph': schema })}</script>
</head><body class="blog-page">
<a class="blog-skip" href="#main">Skip to content</a>
<header class="blog-header"><div class="blog-wrap blog-header-inner"><a class="blog-brand" href="/"><img src="/logo.png" width="36" height="36" alt="">Agram</a><nav aria-label="Main"><a href="/">Home</a><a href="/blog.html"${canonical === `${base}/blog.html` ? ' aria-current="page"' : ''}>Guides</a><a href="/pricing.html">Pricing</a><a class="blog-open" href="/app">Open Agram</a></nav></div></header>
<main id="main">${body}</main>
<footer class="blog-footer"><div class="blog-wrap"><p><strong>Agram</strong> by QueroCura · Clearer work, together.</p><nav aria-label="Footer"><a href="/">Home</a><a href="/blog.html">Guides</a><a href="/pricing.html">Pricing</a><a href="/privacy.html">Privacy</a></nav></div></footer>
</body></html>\n`;
}

const crumbs = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([name, url], index) => ({ '@type': 'ListItem', position: index + 1, name, item: url })) });
const breadcrumbNav = (items) => `<nav class="blog-crumbs" aria-label="Breadcrumb"><ol>${items.map(([name, url], index) => `<li>${index === items.length - 1 ? `<span aria-current="page">${escapeHtml(name)}</span>` : `<a href="${escapeHtml(url.replace(base, '')) || '/'}">${escapeHtml(name)}</a>`}</li>`).join('')}</ol></nav>`;

const indexUrl = `${base}/blog.html`;
const indexCrumbs = [['Home', `${base}/`], ['Guides', indexUrl]];
const cards = articles.map((article) => `<article class="blog-card"><div class="blog-card-meta"><span>${escapeHtml(article.category)}</span><time datetime="${article.published}">${formatDate(article.published)}</time></div><h2><a href="/blog/${article.slug}.html">${escapeHtml(article.title)}</a></h2><p>${escapeHtml(article.description)}</p><a class="blog-card-link" href="/blog/${article.slug}.html" aria-label="Read ${escapeHtml(article.title)}">Read guide <span aria-hidden="true">→</span></a></article>`).join('');
write('blog.html', document({
  title: 'Guides for clearer teamwork', description: 'Practical guides from Agram on planning workdays, handing off tasks and keeping meeting decisions visible.', canonical: indexUrl,
  schema: [
    { '@type': 'Blog', '@id': `${indexUrl}#blog`, url: indexUrl, name: 'Agram Guides', description: 'Practical guides for clearer teamwork', publisher: { '@type': 'Organization', name: 'QueroCura', url: 'https://querocura.com/' }, blogPost: articles.map((a) => ({ '@id': `${urlOf(a)}#article` })) },
    crumbs(indexCrumbs)
  ],
  body: `<div class="blog-wrap">${breadcrumbNav(indexCrumbs)}<section class="blog-index-hero"><p class="blog-kicker">Agram / Field notes</p><h1>Make work<br><em>easier to move.</em></h1><p>Short, practical guides for the moments between planning, doing and deciding. Written for the people doing the work.</p></section><section class="blog-index-list" aria-label="All guides">${cards}</section><aside class="blog-cta"><p class="blog-kicker">Put the ideas to work</p><h2>Keep the plan where your team can see it.</h2><a href="/app">Explore Agram <span aria-hidden="true">→</span></a></aside></div>`
}));

for (const article of articles) {
  const url = urlOf(article);
  const trail = [['Home', `${base}/`], ['Guides', indexUrl], [article.title, url]];
  const sections = article.sections.map((section, index) => `<section id="section-${index + 1}"><h2>${escapeHtml(section.heading)}</h2>${section.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}${section.list ? `<ul>${section.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}</section>`).join('');
  const related = articles.filter((item) => item.slug !== article.slug).map((item) => `<li><a href="/blog/${item.slug}.html">${escapeHtml(item.title)} <span aria-hidden="true">→</span></a></li>`).join('');
  write(`blog/${article.slug}.html`, document({
    title: article.title, description: article.description, canonical: url, type: 'article',
    schema: [
      { '@type': 'BlogPosting', '@id': `${url}#article`, mainEntityOfPage: url, headline: article.title, description: article.description, datePublished: article.published, dateModified: article.updated, inLanguage: 'en-IN', author: { '@type': 'Organization', name: 'Agram editorial team', url: `${base}/` }, publisher: { '@type': 'Organization', name: 'QueroCura', url: 'https://querocura.com/', logo: { '@type': 'ImageObject', url: `${base}/logo.png` } }, image: `${base}/site/img/og.jpg`, isPartOf: { '@id': `${indexUrl}#blog` } },
      crumbs(trail)
    ],
    body: `<div class="blog-wrap">${breadcrumbNav(trail)}<div class="blog-article-layout"><article class="blog-article"><header><p class="blog-kicker">${escapeHtml(article.category)} / ${article.readMinutes} min read</p><h1>${escapeHtml(article.title)}</h1><p class="blog-deck">${escapeHtml(article.intro)}</p><p class="blog-byline">By Agram · <time datetime="${article.updated}">${formatDate(article.updated)}</time></p></header><div class="blog-prose">${sections}</div><div class="blog-article-end"><p>Keep the next step visible.</p><a href="/app">Open Agram <span aria-hidden="true">→</span></a></div></article><aside class="blog-related" aria-label="More guides"><p>Keep reading</p><ul>${related}</ul><a href="/blog.html">All guides <span aria-hidden="true">→</span></a></aside></div></div>`
  }));
}

const staticPages = [
  ['/', '2026-12-10'], ['/pricing.html', '2026-12-05'], ['/android.html', null], ['/blog.html', '2026-12-10'],
  ...articles.map((article) => [`/blog/${article.slug}.html`, article.updated]), ['/privacy.html', '2026-12-02'], ['/terms.html', '2026-12-02']
];
const homeImages = ['board.webp', 'chat.webp', 'notebook.webp', 'insights.webp'].map((name) => `<image:image><image:loc>${base}/site/img/${name}</image:loc></image:image>`).join('');
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${staticPages.map(([url, updated]) => `  <url><loc>${base}${url}</loc>${updated ? `<lastmod>${updated}</lastmod>` : ''}${url === '/' ? homeImages : ''}</url>`).join('\n')}\n</urlset>\n`;
write('sitemap.xml', sitemap);
console.log(`Built ${articles.length} guides, blog index and sitemap (${staticPages.length} URLs)`);
