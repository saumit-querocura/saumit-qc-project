# Agram search and AI discovery

The canonical product reference is /about.html. Keep its facts and the homepage's SoftwareApplication entity aligned with the pricing comparison and release pages. Avoid listing planned functionality as shipped. Add useful examples and first-hand screenshots before adding more landing pages.

## Release check
- Fetch the public homepage, both new pages, robots.txt and the sitemap from outside the production network. Check status, canonical URL, HTML headings without JavaScript, and links to current offers and downloads.
- Keep public pages accessible to ordinary visitors and search crawlers. Keep the /app shell noindex and /api/ blocked for crawlers; neither directive replaces authentication. The generic robots.txt policy also allows OAI-SearchBot to crawl public pages. This update does not change the separate GPTBot training preference. Inspect CDN security events for actual crawler errors before changing the firewall; don't trust an unauthenticated User-Agent string in production.
- In a verified Google Search Console property, submit the sitemap and inspect the homepage, product reference and guides. In verified Bing Webmaster Tools, submit the same sitemap and check AI Performance when data is available.

## Measure
- Compare 28-day periods for indexed canonical pages, organic impressions/clicks, and non-brand query groups (small-team project boards, chat-to-task handoffs, and campus event planning).
- Track Bing AI Performance citations and cited URLs separately from referral traffic. Agram's owner-only analytics label observed ChatGPT referrers; referrers can be missing, and visits are not citations, signups, or team conversions.
- For a small manual spot check, use questions such as “What is Agram by QueroCura?”, “How do I download Agram for Android?” and “Can I turn a message into a task in Agram?” Record the cited URL and whether price, platform and capability facts are accurate. A missing citation in one check does not establish invisibility.

References: [Google guidance for generative search](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), [OpenAI crawler controls](https://developers.openai.com/api/docs/bots), [Bing AI Performance](https://www.bing.com/webmasters/help/ai-performance-9f8e7d6c).

## Homepage preview budget
- Keep the 1600px original for full-size viewing. Regenerate 640px and 960px WebP variants together for both themes when replacing the board screenshot.
- Keep the preload candidates and its sizes identical to the initial image's srcset/sizes so mobile does not download two images. For the 390px / 2× browser check the light candidate is 48,122 bytes, down from 112,904 bytes (57%). This is a lab asset measurement, not a field Core Web Vitals result.
