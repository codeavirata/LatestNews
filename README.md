# Latest News

A Hindi news website with an AI drafting desk, for latestnews.naivebit.com.

The agent reads news outlets' RSS feeds, groups reports of the same event, and asks Gemini to list the facts that more than one outlet reports. A second Gemini call writes an article from those facts alone. It never sees the outlets' sentences. Drafts wait for an editor unless an admin turns on auto-publish.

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

The site is one Node process. It fits any host that runs a container or Node and keeps a disk, using the `Dockerfile`. Mount a disk at `/app/data`. On a host without a disk, create a [Turso](https://turso.tech) database and set `DATABASE_URL` and `DATABASE_AUTH_TOKEN`.

Run one instance only: rate limits and the agent's lock live in memory. If the host puts idle apps to sleep, have a scheduler call `POST /cron/tick` every few minutes with `Authorization: Bearer <CRON_SECRET>`.

Point `latestnews.naivebit.com` at the host with a DNS record, and set these on the server:

| Setting | For |
| --- | --- |
| `SITE_URL` | `https://latestnews.naivebit.com` |
| `ADMIN_EMAIL` | The first admin's address |
| `GEMINI_API_KEY` | Drafting. A free key comes from [Google AI Studio](https://aistudio.google.com/apikey). |
| `SMTP_URL`, `MAIL_FROM` | Sign-in codes, invites and the newsletter. Readers cannot finish signing up without it. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in, with redirect address `{SITE_URL}/auth/google/callback` |
| `TRUST_PROXY` | `1` when the host's proxy sets `X-Forwarded-For` |

## Before launch

1. Admin > News agent: press Test the Gemini key, set the daily call limit shown in AI Studio, and press Read now on each outlet. Check each outlet's terms.
2. Admin > Settings: fill in the publisher, contact and grievance officer details. Delete the samples. Turn off "Keep the site out of search engines".
3. Have someone who knows the law read the Privacy and Terms pages.
4. Add the site to Google Search Console and submit `/sitemap.xml` and `/news-sitemap.xml`.
5. Apply for AdSense once there is enough reviewed work on the site, then fill in Admin > Ads.

## Rules the agent keeps

- It drafts only when at least two outlets report an event and at least three facts appear in more than one of them.
- It obeys robots.txt, reads full pages only for outlets an admin allows, skips paid pages, and never takes photos.
- Publishing is blocked when the wording is too close to a source. Numbers that no report contains are flagged.
- AI drafts carry the news desk's byline. The Editorial policy page says how AI is used and changes when auto-publish is on.

On Gemini's free tier, Google may use what is sent to it to improve its products, so the agent sends only published news text. Reader data is never sent.

## Where things are

`src/agent` feeds, grouping, Gemini. `src/routes` pages. `src/views` layout and schema markup. `src/client/editor.ts` the composer. `src/db.ts` tables and default settings. Fonts are Mukta for all text and Poppins for the Latest News wordmark, under the licences in `public/fonts`.

## Design

Pages are React components rendered on the server with the [Astryx](https://www.npmjs.com/package/@astryxdesign/core) component library. Readers download no React. Colours, type and corner sizes live in `src/theme/khabarTheme.ts`: change them there, then run `npm run build:theme` and `npm run build`. Page styles are in `src/styles`, and `npm run build` writes them to `public/css`. Stories without a photo get a quiet panel with their section's symbol from `src/views/art.tsx`.
