import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { articles } from '../site-content/articles.mjs';
import { solutions } from '../site-content/solutions.mjs';

const publicDir = path.resolve(import.meta.dirname, '../public');
const read = (file) => fs.readFileSync(path.join(publicDir, file), 'utf8');
const origin = 'https://agram.work';

test('each guide is crawlable HTML with a unique canonical, metadata and matching structured data', () => {
  for (const article of articles) {
    const url = `${origin}/blog/${article.slug}.html`;
    const html = read(`blog/${article.slug}.html`);
    assert.match(html, new RegExp(`<link rel="canonical" href="${url.replaceAll('.', '\\.')}"`));
    assert.match(html, /<meta name="description" content="[^"]+">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/agram\.work\//);
    assert.match(html, /<nav class="blog-crumbs" aria-label="Breadcrumb">/);
    assert.ok(html.replace(/<[^>]*>/g, ' ').trim().split(/\s+/).length >= 400, `${article.slug} needs useful depth`);
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
    assert.equal(schema['@graph'][0]['@type'], 'BlogPosting');
    assert.equal(schema['@graph'][0].mainEntityOfPage, url);
    assert.equal(schema['@graph'][1]['@type'], 'BreadcrumbList');
    assert.equal(schema['@graph'][1].itemListElement.at(-1).item, url);
  }
});

test('sitemap lists only canonical public pages and robots keeps the signed-in app out', () => {
  const sitemap = read('sitemap.xml');
  const urls = [...sitemap.matchAll(/<url><loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(urls.length, new Set(urls).size);
  for (const article of articles) assert.ok(urls.includes(`${origin}/blog/${article.slug}.html`));
  assert.ok(urls.includes(`${origin}/blog.html`));
  assert.ok(urls.includes(`${origin}/pricing.html`));
  assert.match(sitemap, /<image:image><image:loc>https:\/\/agram\.work\/site\/img\/board\.webp<\/image:loc><\/image:image>/);
  assert.ok(!urls.some((url) => url.includes('/app') || url.includes('agram.querocura.com')));
  const robots = read('robots.txt');
  assert.match(robots, /Disallow: \/app/);
  assert.match(robots, /Sitemap: https:\/\/agram\.work\/sitemap\.xml/);
});

test('homepage links to every guide without JavaScript', () => {
  const home = read('home.html');
  assert.match(home, /href="\/blog\.html"/);
  for (const article of articles) assert.ok(home.includes(`href="/blog/${article.slug}.html"`));
});

test('public supporting pages point search engines to their own agram.work URL', () => {
  for (const page of ['pricing', 'android', 'privacy', 'terms']) {
    const html = read(`${page}.html`);
    assert.ok(html.includes(`<link rel="canonical" href="${origin}/${page}.html">`));
    assert.match(html, /<meta name="description" content="[^"]+">/);
  }
  const pricing = read('pricing.html');
  assert.match(pricing, /aria-label="Breadcrumb"/);
  assert.match(pricing, /"@type":"BreadcrumbList"/);
});

test('each use-case page is crawlable, answers questions in structured data and is in the sitemap', () => {
  const sitemap = read('sitemap.xml');
  const hub = read('solutions.html');
  for (const page of solutions) {
    const url = `${origin}/solutions/${page.slug}.html`;
    const html = read(`solutions/${page.slug}.html`);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`));
    assert.equal(html.match(/<h1>/g).length, 1, `${page.slug} needs exactly one h1`);
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1])['@graph'];
    const faq = graph.find((node) => node['@type'] === 'FAQPage');
    assert.equal(faq.mainEntity.length, page.faqs.length);
    assert.ok(graph.some((node) => node['@type'] === 'BreadcrumbList'));
    assert.ok(sitemap.includes(`<loc>${url}</loc>`));
    assert.ok(hub.includes(`href="/solutions/${page.slug}.html"`));
  }
  assert.match(read('home.html'), /href="\/solutions\.html"/);
});

test('AI assistants and search engines get a plain summary, crawl access and a security contact', () => {
  const llms = read('llms.txt');
  assert.match(llms, /^# Agram\n\n> /);
  for (const page of solutions) assert.ok(llms.includes(`${origin}/solutions/${page.slug}.html`));
  assert.ok(read('llms-full.txt').length > 5000);
  const robots = read('robots.txt');
  for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Bingbot']) assert.match(robots, new RegExp(`User-agent: ${bot}\\n`));
  assert.equal(robots.match(/Disallow: \/app/g).length, robots.match(/^Allow: \/$/gm).length, 'every group keeps the app private');
  const key = fs.readdirSync(publicDir).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
  assert.equal(read(key), key.slice(0, -4));
  assert.doesNotMatch(read('home.html'), /made for india/i);
});

test('home pages in other languages are real translations, linked with hreflang both ways', async () => {
  const { landings } = await import('../site-content/landing-i18n.mjs');
  const home = read('home.html');
  const sitemap = read('sitemap.xml');
  for (const l of landings) {
    const html = read(`${l.code}/index.html`);
    assert.match(html, new RegExp(`<html lang="${l.locale}">`));
    assert.ok(html.includes(`<link rel="canonical" href="${origin}/${l.code}/">`));
    assert.ok(html.includes(`hreflang="x-default" href="${origin}/"`));
    assert.ok(home.includes(`hreflang="${l.locale}" href="${origin}/${l.code}/"`), `home is missing ${l.code}`);
    assert.ok(home.includes(`href="/${l.code}/"`));
    assert.ok(sitemap.includes(`<loc>${origin}/${l.code}/</loc>`));
    assert.ok(!html.includes(articles[0].title), 'should not be English content');
  }
  assert.match(read('blog/feed.xml'), /<rss version="2.0"/);
});

test('template pages show the template as text, invite sign-up with attribution and are linked everywhere', async () => {
  const { templates } = await import('../site-content/templates.mjs');
  const sitemap = read('sitemap.xml');
  for (const t of templates) {
    const html = read(`templates/${t.slug}.html`);
    assert.ok(html.includes(`<link rel="canonical" href="${origin}/templates/${t.slug}.html">`));
    assert.ok(html.includes('<pre id="tpl-'));
    assert.match(html, new RegExp(`href="/app\\?signup=1&amp;via=templates/${t.slug}:(main|nav|end)"`));
    assert.ok(sitemap.includes(`${origin}/templates/${t.slug}.html`));
  }
  assert.match(read('home.html'), /href="\/templates\.html"/);
  // every sign-up link on generated pages carries its source
  for (const file of ['solutions/team-chat-app.html', 'blog/team-chat-etiquette.html', 'es/index.html']) {
    for (const m of read(file).matchAll(/href="(\/app\?signup[^"]*)"/g)) assert.match(m[1], /via=[a-z0-9/-]+:(main|nav|end)/);
  }
  assert.match(read('es/index.html'), /lang=es&amp;via=lang-es/);
});

test('the home page heading says what Agram is, and phones get smaller screenshots', () => {
  const home = read('home.html');
  const h1 = home.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)[1].replace(/<[^>]*>/g, ' ');
  assert.match(h1, /Task management, team chat and notes/);
  assert.equal(home.match(/<h1[\s>]/g).length, 1);
  // The picture at the top comes in two sizes, and the early download asks for exactly the same files
  const set = home.match(/<img[^>]*srcset="([^"]+)"[^>]*id="hero-img"/)[1];
  assert.match(set, /^\/site\/img\/thread-hero-800\.webp\?v=\d+ 800w, \/site\/img\/thread-hero\.webp\?v=\d+ 1300w$/);
  assert.equal(home.match(/<link rel="preload"[^>]*imagesrcset="([^"]+)"/)[1], set);
  for (const m of home.matchAll(/srcset="\/site\/img\/([a-z-]+)\.webp/g)) assert.ok(fs.existsSync(path.join(publicDir, 'site/img', `${m[1]}.webp`)), m[1]);
  assert.match(read('solutions/team-chat-app.html'), /srcset="\/site\/img\/chat-800\.webp\?v=2180 800w/);
  const graph = JSON.parse(home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.ok(graph.find((n) => n['@type'] === 'SoftwareApplication').sameAs.length);
});

test('search snippets fit: English page descriptions stay within 160 characters', () => {
  const english = [...solutions.map((p) => `solutions/${p.slug}.html`), ...articles.map((a) => `blog/${a.slug}.html`), 'home.html', 'android.html', 'integrations.html', 'solutions.html', 'compare.html', 'templates.html', 'blog.html'];
  for (const file of english) {
    const d = read(file).match(/<meta name="description" content="([^"]*)"/)[1].replace(/&(#39|quot|amp|lt|gt);/g, 'x');
    assert.ok(d.length <= 160, `${file} description is ${d.length} characters`);
  }
  const android = JSON.parse(read('android.html').match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.ok(android.some((n) => n['@type'] === 'MobileApplication'));
});

test('comparison hub lists every comparison, and use-case pages link a short related list', () => {
  const compare = read('compare.html');
  const comparisons = solutions.filter((p) => p.kicker === 'Comparison');
  assert.ok(comparisons.length >= 20);
  for (const p of comparisons) assert.ok(compare.includes(`href="/solutions/${p.slug}.html"`), p.slug);
  const graph = JSON.parse(compare.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
  assert.equal(graph.find((n) => n['@type'] === 'CollectionPage').mainEntity.numberOfItems, comparisons.length);
  assert.match(read('home.html'), /href="\/compare\.html"/);
  assert.match(read('solutions.html'), /href="\/compare\.html"/);
  for (const p of solutions) {
    const html = read(`solutions/${p.slug}.html`);
    const aside = html.match(/<aside class="blog-related"[^>]*>([\s\S]*?)<\/aside>/)[1];
    const links = aside.match(/<li>/g) || [];
    assert.ok(links.length >= 3 && links.length <= 8, `${p.slug} links ${links.length} related pages`);
    assert.ok(!aside.includes(`/solutions/${p.slug}.html`), `${p.slug} links to itself`);
  }
  // Every guide that names related pages links to them
  for (const a of articles.filter((x) => x.related)) for (const slug of a.related) assert.ok(read(`blog/${a.slug}.html`).includes(`href="/solutions/${slug}.html"`), `${a.slug} → ${slug}`);
});
