# Agram: search and growth plan

Written 14 December 2026. This is a working plan for getting Agram found in search and better known among bigger work apps. Nothing in it has been published, submitted or sent. Each outside step (an account, a listing, a post, an email to a journalist) is for the founder to approve and do one at a time.

## 0. Update, 17 December 2026: the push for productivity-app searches

### Where Agram stands for these searches

On 17 December, searches for "best productivity apps for teams 2026" and for Agram by name with "productivity app" returned nothing from agram.work (checked with a general web search tool, not Google itself, so Search Console is the real test). The first results for the big searches ("best productivity apps", "task management app", "team chat app") are lists written by large companies and publishers: ClickUp, monday.com, Toggl, Pumble, TechRadar and similar.

That shapes the plan. A new site cannot outrank those lists for the biggest searches with its own pages alone. Two things have to happen together:

1. **Agram's own pages rank for the narrower searches** ("kanban board app free", "focus timer app with tasks", "taskade alternative", "team wiki software", "employee task tracker"). That is what this change builds.
2. **Agram gets named inside the lists that already rank** for the big searches, and listed on review sites. Only the founder can do this part (section 0.3).

### Built in code with this change

- **12 feature pages** for searches people make by feature: kanban board app, shared to-do list for teams, focus timer (Pomodoro) app, time tracking for tasks, recurring tasks, team calendar, AI productivity app (MCP), team chat with voice and video calls, team wiki software, workload management, offline task management, and employee task tracker. Every claim was checked against the app's code.
- **8 more comparison pages**: Taskade, Flock, Bitrix24, Zoho Projects, Microsoft Planner, Google Tasks, Wrike and Discord for work. That makes 21 comparisons, all in the same honest "may suit you / may suit you better" format.
- **A comparison hub** at `/compare.html`, linked from the top menu, the footer and the home page.
- **The use-case hub is grouped** into Popular uses, Features, By team and Comparisons, with list data search engines can read.
- **6 new guides**, including a pillar guide, "Best productivity apps for teams in 2026: how to choose", plus how to improve team productivity, kanban boards, the Pomodoro technique, the Eisenhower matrix and time blocking. Each links to the matching Agram feature pages. The home page links every guide.
- **3 new free templates**: SOP (standard operating procedure), brainstorming and research brief, each mirroring a template that ships in Agram notebooks.
- **Internal links**: each use-case page now links up to 8 closely related pages (same group first, then the broad pillars) instead of a list of 40. Guides link related guides in the same category first.
- **Structured data**: the app's feature list is now in the home page and use-case page data, and both hubs describe their pages as an ordered list.
- The sitemap grows from 65 to 95 addresses. IndexNow already tells Bing and others about new pages after each deploy.

### 0.3 Off-site steps only the founder can do, in order

Each step needs an account in Agram's name or a message sent as Agram, so each one is the founder's to approve and do.

1. **Search Console and Bing Webmaster Tools** (from section 2), then use URL Inspection to ask Google to crawl `/compare.html`, `/solutions.html` and the pillar guide. Watch the Pages report for "Discovered, not indexed".
2. **Review and alternative sites**: G2, Capterra, AlternativeTo, SaaSHub, SoftwareSuggest and Techjockey (section 5). On AlternativeTo, list Agram as an alternative to Slack, Trello, Asana, Notion, Todoist, ClickUp and WhatsApp. Ask 10 early teams for honest reviews; review sites rank for "best X software" searches themselves.
3. **Get named in the lists that rank**: search Google for "best productivity apps for teams", "best team chat apps", "best task management apps India" and "Notion alternatives". For each list by an independent publisher (not a competitor's own blog), find the author and send a short, factual note: what Agram is, the one thing it does differently (Indian-language interface, chat and tasks together, MCP), and a free account to try. Expect few replies; one or two inclusions are worth more than many new pages.
4. **Google Play listing** for the Android app, with the same name and wording as the site. App store pages rank for "app" searches.
5. **MCP directories** (official MCP Registry, Smithery, PulseMCP, mcp.so, Glama), which link back and reach people searching for "AI productivity app".
6. **Product Hunt launch** once there are reviews, framed around "your AI assistant, working in your team's tasks".
7. Add each new profile's address to `sameAs` in the home page's structured data, so search engines connect them to Agram.

### What to watch

In Search Console, filter queries containing "alternative", "app", "template" and "how to". The first rankings should come from comparisons, templates and feature pages within 4 to 8 weeks of indexing. If a page gets impressions but no clicks, rewrite its title. If a page gets clicks, give it a second guide that links to it.

## 1. Where the site stands

The technical base is good. `client/scripts/build-seo.mjs` builds crawlable pages with canonicals, social preview tags, breadcrumbs and structured data, a sitemap with hreflang, `llms.txt`, an RSS feed, and an IndexNow ping after every deploy. Robots rules keep the app and API private and welcome search engines and AI assistants. `www` forwards to the main address.

The real gap is **reach, not markup**:

- A web search for `site:agram.work` and for "Agram tasks team chat" found nothing from agram.work (14 Dec 2026, using a general search tool, not Google itself). The site may be very new to search engines, or not yet indexed widely. Search Console will say for sure.
- Only 7 guides and 6 templates. That is too little content to rank for many searches.
- Few or no links from other sites, reviews or directory listings, which is what moves a new domain up.
- The name "Agram" is shared with the old name of Zagreb and with other businesses. Brand searches will be crowded until Agram the app builds its own footprint.

### Fixed in code with this change

- The home page heading now says what Agram is ("Task management, team chat and notes") instead of only "Bring everything into focus." The look stays the same.
- Phones get 800px copies of the screenshots (about a third of the size) through `srcset`, including the main hero image, which is usually the page's Largest Contentful Paint.
- Thirteen page descriptions were longer than search results show; all English descriptions now fit in 160 characters, and the build fails if a use-case description or title gets too long.
- Four new comparison pages: monday.com, Jira (for business teams), Basecamp, and Todoist for teams. That makes 13 comparisons.
- The Android page has a clearer title and description and its own structured data. The home page's app data links to the Microsoft Store listing.
- `/blog`, `/pricing`, `/templates` and the other site pages without ".html" now forward to the real page instead of opening the app.
- The website's versioned styles and scripts can be cached for a day, which makes repeat visits faster.

## 2. First steps for the founder (in this order)

1. **Google Search Console**: add `agram.work` as a domain property (a DNS TXT record), submit `https://agram.work/sitemap.xml`, and check the Pages report for what is indexed and why anything is not.
2. **Bing Webmaster Tools**: import the site from Search Console and submit the sitemap. Bing's index is also used by Yahoo and DuckDuckGo, and by the web search of some AI assistants.
3. **PageSpeed Insights** on the home page and one use-case page, on mobile, after this change is deployed. Aim for LCP under 2.5 s, INP under 200 ms and CLS under 0.1.
4. Check the Microsoft Store listing's title, short description and screenshots use the same words as the site ("task management, team chat and notes").

## 3. Keywords worth targeting

Big general terms ("task management app", "team chat app") are dominated by large companies. Agram can win the narrower searches where it is clearly different: Indian languages, WhatsApp groups replaced, reminders with alarms, India hosting, and the MCP server.

| Group | Example searches | Page that answers |
|---|---|---|
| Replacing WhatsApp groups | whatsapp groups for work alternative, office whatsapp group problems | solutions/whatsapp-groups-for-work-alternative |
| Indian languages | task management app in hindi, team app in tamil, project management software hindi | language home pages, multilingual-team-app |
| Comparisons | slack alternative india, free trello alternative, monday alternative for small teams | the 13 comparison pages |
| Reminders | task reminder app with alarm, deadline reminder app for team | task-reminder-app-with-alarms |
| Small business, India | staff task management app, employee task tracker for small business | for-small-businesses |
| AI and MCP | mcp server for tasks, claude connector task management, chatgpt task manager integration | integrations |
| Templates | meeting notes template, handover checklist template, weekly plan template | templates |
| Brand | agram app, agram work, agram tasks | home |

Always pair the brand with "app" or "work" in posts and listings, because "Agram" alone collides with Zagreb.

## 4. Comparison pages to add next

Keep the same honest format ("Agram may suit you if… / X may suit you better if…"), state nothing about a competitor that its own site does not show, and recheck each page every few months.

Done on 17 December: Flock, Bitrix24, Zoho Projects, Microsoft Planner, Google Tasks, Wrike, Discord for work, Taskade and the `compare.html` hub. Still to do:

- Any.do and Zoho Workplace
- "Agram vs X" head-to-head pages for the strongest rivals (Slack, WhatsApp, Trello)

A second batch on 17 December added Pumble, Chanty, Microsoft To Do, TickTick and Lark (26 comparisons in all), team pages for field teams, startups and software teams, and four guides: staff tasks without WhatsApp groups, RACI charts, a 30-minute weekly meeting, and using Claude or ChatGPT with your team's tasks. The sitemap now has 107 addresses.

## 5. Listings and directories worth joining

Each needs an account and a profile in Agram's name, so each is the founder's call. Use the same name, description and logo everywhere, then add each profile's address to `sameAs` in the home page's structured data.

- **Review sites**: G2, Capterra (its owner also runs GetApp and Software Advice, which can share the listing), TrustRadius. These rank for "best X software" searches and need real reviews.
- **Alternative lists**: AlternativeTo (as an alternative to Slack, Trello, Asana, WhatsApp), SaaSHub.
- **India**: SoftwareSuggest, Techjockey. Both rank for Indian business software searches.
- **App stores**: the Microsoft Store listing exists. A Google Play listing would add a large discovery channel for Android users.
- **AI assistants**: Agram's MCP server can be listed in the official MCP Registry (modelcontextprotocol.io/registry supports remote servers) and in community directories such as Smithery, PulseMCP, mcp.so and Glama. Check whether Claude's and ChatGPT's own connector directories accept it.
- **Company profiles**: a LinkedIn company page, Crunchbase, and a GitHub organisation page.

## 6. Content plan

Two new guides a month, each built around one search and ending with how Agram helps. Suggested next topics (four earlier topics were written on 17 December):

1. Shift handover notes: a template for clinics, shops and support teams
2. Festival season planning for small businesses (Diwali, Eid, Christmas)
3. Remote team check-ins across time zones

Also:

- **More templates**: daily standup, RACI chart, OKRs, event checklist, shift handover, client onboarding (SOP, brainstorming and research brief were added on 17 December). Templates attract links and steady searches.
- **Guides in Hindi first**, then Tamil, Bengali and Marathi, written or reviewed by native speakers.
- **Home pages for Assamese, Odia, Manipuri and Sikkimese**, the four interface languages without one yet. These need native writers before they go live.
- **Case studies** once two or three teams agree to be named. These also help with review sites and press.

## 7. Building the name (authority and links)

- **Launch on Product Hunt** with the MCP angle ("your AI assistant, working in your team's tasks"), after reviews and screenshots are ready.
- **Show HN** on Hacker News focused on the MCP server and the 22-language interface, both technical stories.
- **Build in public** on LinkedIn and X: short weekly posts on what shipped, with screenshots.
- **Indian startup media** (for example YourStory and Inc42): a short story about a work app built for Indian-language teams.
- **Communities**: Indie Hackers, relevant subreddits and Slack/Discord groups for small-business owners. Read each community's rules on self-promotion first.
- **Partner pages**: a Zapier app listing (needs a Zapier integration built first), and integration write-ups that other tools can link to.
- **Guest posts and podcasts** on remote work, multilingual teams and small-business operations.
- Only add review stars to structured data once there are real, verifiable reviews.

## 8. What to measure

- Search Console: pages indexed, impressions and clicks by query, and which pages start to rank.
- Sign-ups by source: every sign-up link already carries `via=<page>:<spot>`, so the product stats show which pages bring sign-ups.
- Referral sign-ups from each listing or launch.
- Core Web Vitals in Search Console once there is enough traffic.

## 9. Suggested order

| When | What |
|---|---|
| Week 1 | Search Console and Bing set up, sitemap submitted, PageSpeed checked. LinkedIn page and Crunchbase. |
| Weeks 2 to 4 | G2, Capterra, AlternativeTo, SoftwareSuggest, Techjockey profiles. MCP Registry listing. Two guides and two templates. Ask early teams for reviews. |
| Month 2 | Four more comparison pages, `compare.html` hub, first Hindi guide. Product Hunt launch once there are at least 10 reviews. |
| Month 3 | Show HN, first case study, press outreach in India, Google Play listing. Review Search Console data and double down on the queries that work. |
