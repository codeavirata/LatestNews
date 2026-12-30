# Latest News

A Hindi news website with an AI drafting desk, for latestnews.naivebit.com.

The agent reads government releases and news outlets' RSS feeds, groups reports of the same event, and has an AI model (Cloudflare Workers AI, Claude Haiku 5.5 or Google Gemini) read them all and list the facts. A second call, acting as the site's editor, writes a full story from the government text and those facts. It never sees a news outlet's sentences. A third call checks the story against every report. Drafts wait for an editor unless an admin turns on auto-publish.

## Run it

Needs Node.js 22 or newer.

```sh
npm install
cp .env.example .env      # set ADMIN_EMAIL at least, and SITE_URL=http://localhost:3000 for local use
npm run build
node --env-file=.env --import tsx src/index.ts
```

The first start prints a link in the terminal for creating the admin account. `npm run samples` adds ten marked sample articles, and Admin > Settings removes them again.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests. They use a pretend Gemini and pretend feeds. |
| `npm run typecheck` | Checks types |
| `npm run invite-admin -- you@example.com` | Prints a new admin invite link |
| `npm run restore -- backup.json` | Loads a backup into an empty database |

## Put it online

### Cloudflare

`wrangler.jsonc` holds the setup. One Worker serves the files in `public` and keeps signed-out pages for a minute. Everything else runs in one Durable Object with its own SQLite database, which also stores the images. A cron trigger runs the agent and scheduled publishing every five minutes. No D1, KV or R2 is needed. It is built to fit the free plan: Workers there get 10 ms of processing per request, but [Durable Objects get 30 seconds](https://developers.cloudflare.com/durable-objects/platform/limits/). The free plan also stops at 100,000 requests a day.

1. In the Cloudflare dashboard open Workers & Pages, Create, Import a repository, and pick this one. Name it `latestnews`. Leave the build command empty and use `npx wrangler deploy` as the deploy command. Every push to the chosen branch then deploys.
2. The first deploy adds the address `latestnews.naivebit.com`. It changes no other record.
3. In the Worker's Settings, Variables and Secrets, add the settings from the table below as secrets, except `SITE_URL` and `TRUST_PROXY`, plus `CRON_SECRET`: any long random text.
4. Get the first admin's link, which works once: `curl -X POST -H "Authorization: Bearer <CRON_SECRET>" https://latestnews.naivebit.com/setup/admin`. With Google sign-in set up, the owner can skip this and sign in with Google.

`npm run cf:dev` runs the same setup on your computer. The Durable Object can be [restored to any point in the last 30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), and Admin > Backup downloads a copy.

### Any Node host

The site is one Node process. It fits any host that runs a container or Node and keeps a disk, using the `Dockerfile`. Mount a disk at `/app/data`. On a host without a disk, create a [Turso](https://turso.tech) database and set `DATABASE_URL` and `DATABASE_AUTH_TOKEN`.

Run one instance only: the agent's lock lives in memory. If the host puts idle apps to sleep, have a scheduler call `POST /cron/tick` every few minutes with `Authorization: Bearer <CRON_SECRET>`.

Point `latestnews.naivebit.com` at the host with a DNS record, and set these on the server:

| Setting | For |
| --- | --- |
| `SITE_URL` | `https://latestnews.naivebit.com` |
| `ADMIN_EMAIL` | The owner's address. It gets the first admin link, and becomes an admin by signing in with Google. |
| `ANTHROPIC_API_KEY` | Drafting with Claude Haiku 5.5, paid by use. Make a key in the [Claude Console](https://platform.claude.com/settings/keys) and buy credit there. |
| `GEMINI_API_KEY` | Drafting. A free key comes from [Google AI Studio](https://aistudio.google.com/apikey). |
| `SMTP_URL`, `MAIL_FROM` | Sign-in codes, invites and the newsletter. Readers cannot finish signing up without it. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in. Create a web client in [Google Cloud](https://console.cloud.google.com/auth/clients) with the redirect address `{SITE_URL}/auth/google/callback`. The button appears once both are set. |
| `TRUST_PROXY` | `1` when the host's proxy sets `X-Forwarded-For` |

## Before launch

1. Admin > News agent: choose the AI model, press Test the AI in use, set the daily limit (neurons for Workers AI, US cents for Claude, the calls shown in AI Studio for Gemini), and press Read now on each outlet. Check each outlet's terms.
2. Admin > Settings: fill in the publisher, contact and grievance officer details. Delete the samples. Turn off "Keep the site out of search engines".
3. Have someone who knows the law read the Privacy and Terms pages.
4. Add the site to Google Search Console and submit `/sitemap.xml` and `/news-sitemap.xml`.
5. Apply for AdSense once there is enough reviewed work on the site, then fill in Admin > Ads.

## The newsroom

Staff land on the dashboard at `/workspace` after signing in, and `/admin` leads there too. What each person sees follows their role. The bin beside an article, or Delete under several ticked ones, opens a page that asks first. Live articles are deleted only when their box is ticked there. Writers can delete their own drafts.

| Role | Can do |
| --- | --- |
| Writer | Write, plan and send their own articles for review, upload photos, take open assignments |
| Editor | All of that for every article, plus review, publish, schedule, delete, bulk changes, home page order, the breaking line, series and tags |
| Admin | All of that, plus the news agent, analytics, sections, people, newsletter, ads, settings and backup |

- The AI suggestions in the composer use the fact-finding model and count toward its daily limit. They send the open draft to the chosen AI, and nothing changes until someone presses Use.
- Articles can hold YouTube videos and tables. `cleanHtml` in `src/lib/text.ts` decides what HTML an article may contain, and the security policy in `src/app.tsx` allows frames from YouTube's player only.
- The home page order is the `featured` column: 1 is the lead, 2 to 9 follow, 0 means not picked.

## Security

- Passwords are stored only as salted scrypt hashes, never as text. The cost is part of each hash. Raise `COST` in `src/lib/auth.ts` and each password moves to the new cost at its owner's next sign-in. One-time codes, invites and sign-in cookies are stored as hashes too.
- Every value from a visitor goes to the database as a bound `?`, never inside the SQL text. Anything put into a query with `${}` must be a fixed word from the code.
- Pages escape everything by default. Article HTML passes `cleanHtml` first, and the security policy in `src/app.tsx` blocks scripts from elsewhere. Pages in `PRIVATE` keep the strictest policy when ads are on, so add new private pages there.
- Sign-in attempts are limited by address and by account. Staff sign-ins last 7 days, readers' 30. Staff sign-ins and failed attempts appear in Admin > Audit log.
- Staff confirm each password sign-in with an emailed code once email is set up. Until then the password is the only lock.
- `test/security.test.ts` runs the attacks. `.github/dependabot.yml` opens pull requests for package updates.

## Rules the agent keeps

- It drafts only when a government source or at least two outlets report an event, and at least three facts are confirmed by the government source or by two outlets. A detail from a single outlet is written as a media report's claim, or left out if an admin prefers.
- Reports of the same event are grouped under one headline: first by their words, then by one AI call that compares the headlines of all stories.
- Everything collected from the sources is deleted 20 hours after its source published it (Admin > News agent can set 6 to 72). Articles and drafts stay. An article keeps the names, headlines and links of its sources, and its last copy check. The links of deleted reports are remembered for 30 days, so old news does not come back.
- A story that would come out shorter than 250 words is left, not drafted (Admin > News agent can change this). When reports give different figures, the writer is told to use the lowest certain one and give the range.
- It obeys robots.txt, skips paid pages, and never takes an outlet's photos. Admins can limit any outlet to its feed.
- The Press Information Bureau's 27 regional offices have feeds in English only. The agent reads a release's Hindi version when there is one, and otherwise the AI writes from the English text. Offices count as one source.
- Photos come from Press Information Bureau releases, whose [copyright policy](https://pib.gov.in/Content/102_2_Copyright-Policy.aspx) allows reuse when the source is named, or from government pictures on Wikimedia Commons under the Government Open Data License of India. Each keeps its credit and a link. DD News and Akashvani do not allow reuse, so do not mark them as government sources.
- Auto-publish (`src/agent/auto.ts`) holds a draft for an editor on any doubt. Deaths, minors, sexual violence, communal and self-harm stories are always held.
- Publishing is blocked when the wording is too close to a source. The agent rewords such passages itself before a draft is saved, and the composer has a button for it. Names and official titles do not count as copied. Numbers that no report contains are flagged.
- AI drafts carry the news desk's byline. The public pages do not mention AI unless Admin > Settings > Label AI-assisted articles is on.

Admin > News agent has the choice of AI model: Cloudflare Workers AI (Gemma 4, free), Claude Haiku 5.5 (paid), Gemini Flash or Gemini Flash-Lite (free). Workers AI is the default and needs no key: it writes the stories, and Gemini Flash-Lite still reads and checks while `GEMINI_API_KEY` is set. Its free allowance, 10,000 neurons a day, is shared by the whole Cloudflare account, so the page has a daily limit for this site. Where the chosen AI cannot work, another one with a key does. On Node there is no Workers AI. Claude stops for the day at the amount set there, worked out from the token counts it reports.

On Gemini's free tier, Google may use what is sent to it to improve its products, so the agent sends only published news text. The composer's suggestions send the draft someone is working on. Reader data is never sent.

## Where things are

`src/agent` holds the agent: `brief.ts` the editor's brief that Admin > News agent can change, `ai.ts` the choice of AI, `cloudflare.ts`, `claude.ts` and `gemini.ts` the calls to each, `write.ts` every prompt, `feeds.ts` and `cluster.ts` reading and grouping, `pib.ts` the government feeds, `photos.ts` cover photos, `auto.ts` auto-publish, `run.ts` a run from start to end, cut into steps because free Workers may make 50 requests at a time. `src/routes` pages: `newsroom.tsx` has the dashboard, home page, planner and tags, `workspace.tsx` the articles, composer and media, `autopublish.tsx` the auto-publish controls, `admin.tsx` the rest. `src/views` layout and schema markup. `src/client/editor.ts` the composer. `src/db.ts` tables and default settings. `src/platform` the few things that differ between Node and Cloudflare, `src/index.ts` and `src/worker.ts` their starting points. Fonts are Anek Devanagari (narrowed to 88% width) for headlines, menus and the Latest News wordmark, and Tiro Devanagari Hindi for article text, under the licences in `public/fonts`.

## Design

Pages are React components rendered on the server with the [Astryx](https://www.npmjs.com/package/@astryxdesign/core) component library. Readers download no React. Colours, type and corner sizes live in `src/theme/khabarTheme.ts`: change them there, then run `npm run build:theme` and `npm run build`. Page styles are in `src/styles`, and `npm run build` writes them to `public/css`. Reader pages (`src/styles/site.css`) are a news portal: white panels on cool grey under a navy menu, set in Hind. Navy is the frame (menu, panel titles, footer); red belongs to the logo, links, times and breaking news. The reader site has its own colours and font, set at the top of that file, so the staff tools keep the theme's. The front page shows the first three key points of the main story, and opens its column of latest headlines once there are enough stories to fill it. The row under the menu lists the tags recent stories share most.

A story without its own photo gets a section photo from `public/stock`, captioned as a representative picture. Authors and licences are in `src/lib/stock.json` and shown on `/photos`; keep that file in step when you add or remove a photo. Admin > Settings turns section photos off.
