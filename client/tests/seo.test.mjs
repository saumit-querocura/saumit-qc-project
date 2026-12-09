import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { articles } from '../site-content/articles.mjs';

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
