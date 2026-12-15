# Job Tracker

Tracks the careers pages of companies you care about and emails you once a day when **new** jobs appear, so you can focus on postings that are less likely to be stale.

Multiple people can use one deployment. Each user has their own account, companies, filters, resume, digest email and Anthropic API key; job boards that several people track are fetched once.

- Paste a careers page URL (e.g. `https://openai.com/careers/search/`). The app finds the company's Greenhouse, Ashby or Lever job board behind it and saves every current job as already seen.
- If the page has no supported job board (a custom or other ATS careers site), you can still **save it to your company list**: it's listed with a link that opens the URL you pasted, but its jobs aren't checked or shown on the Jobs page. When a board was only guessed from the domain and looks wrong, **Save the careers page only** does the same. Discover skips companies saved this way.
- Once a day it fetches each board, compares it with what's saved, and emails you the jobs that are new **and** match your filters. If nothing is new, no email is sent.
- The email stays short however many companies you track: it lists your best matches (15 by default) and counts the rest per company, with links to them in the app. With AI matching on, only jobs scoring at or above your minimum (7/10 by default) are listed, and if none qualify no email is sent. Both limits are in Settings.
- Filters: departments (per company), title keywords, and locations (with an option for remote).
- Optional AI matching: each user can save their own Anthropic API key in Settings. New matching jobs are then scored 0-10 against their resume by Claude Haiku, with a one-line reason and any hard blockers (clearance, visa, years of experience). Poor fits go in a collapsed section of the email rather than being dropped.
- Also tracks removed jobs, flags likely reposts (same title and location as an earlier job), and warns you in the email if a board keeps failing to load.
- Star the jobs you like best (☆ on the Jobs list or a job's page) and find them all under **Starred**.
- Only jobs posted in the last 3 months are kept (see [Data retention](#data-retention)).

Supported job boards: **Greenhouse**, **Ashby** and **Lever**.

## How it finds the board

1. The URL is a board URL itself (`jobs.ashbyhq.com/openai`, `job-boards.greenhouse.io/anthropic`, `jobs.lever.co/palantir`).
2. Otherwise it loads the careers page and looks for links to a Greenhouse, Ashby or Lever board (this is how `anthropic.com/careers/jobs` is found).
3. If the page blocks automated requests (openai.com does), it guesses the board name from the domain (`openai`) and checks whether that board exists and has jobs. Guessed matches are labelled so you can check the name and job count before saving.

Daily checks call only the boards' public JSON APIs, never the company's own website.

## Deploying (free tiers)

1. **Database:** create a free Postgres database on [Neon](https://neon.tech) and copy the **pooled** connection string. Tables are created automatically the first time the app connects.
2. **Email:** create a [Resend](https://resend.com) account and an API key. Resend's shared sender (`onboarding@resend.dev`) can only email the address you signed up to Resend with. To send digests to other users, [verify a domain](https://resend.com/domains) and set `RESEND_FROM` to an address on it.
3. **Vercel:** import this repository into [Vercel](https://vercel.com) and set the environment variables from `.env.example`:

   | Variable | Required | Notes |
   |---|---|---|
   | `DATABASE_URL` | yes | Neon pooled connection string |
   | `ENCRYPTION_KEY` | for AI matching | Any random string of 32+ characters, e.g. `openssl rand -hex 32`. Encrypts users' API keys. Don't change it once users have saved keys. |
   | `CRON_SECRET` | yes | Any long random string; Vercel sends it to the cron route |
   | `SIGNUP_CODE` | no | If set, sign-up requires this invite code |
   | `RESEND_API_KEY` | for email | Without it the digest is only written to the logs |
   | `RESEND_FROM` | no | Defaults to `Job Tracker <onboarding@resend.dev>` |
   | `APP_URL` | no | Your deployment URL, for the link in emails |

4. Open the app, **sign up**, fill in **Settings** (preferences, resume, and optionally an Anthropic API key), and add companies.

The daily check is scheduled in `vercel.json` (`0 14 * * *`, i.e. 14:00 UTC). On Vercel's Hobby plan, cron jobs run at most once a day and may fire at any point within the scheduled hour. A second cron job (`/api/cron/scout`, 13:00 UTC) runs Discover's weekly scans. The cron routes and the home, Jobs and Discover pages set `maxDuration = 300`; if your plan rejects that, lower it in `app/api/cron/daily/route.ts`, `app/api/cron/scout/route.ts`, `app/page.tsx`, `app/jobs/page.tsx` and `app/discover/page.tsx`. One run handles everyone, so with many users each person gets a smaller share of the scoring time; unscored jobs carry over to the next day.

### Upgrading from the single-user version

`APP_PASSWORD` and `ANTHROPIC_API_KEY` are no longer used; remove them from Vercel. The **first account created** takes over the existing companies, settings, scores and emailed-job history, so set `SIGNUP_CODE` before deploying (you can remove it afterwards) and sign up straight away. Then paste your Anthropic API key in Settings.

## Accounts and security

- Passwords are hashed with scrypt (N=32768, r=8, p=1) and a random 16-byte salt per user. There's no password reset; a forgotten password needs a manual database fix.
- Sessions are random 256-bit tokens in an HttpOnly cookie; only their SHA-256 hash is stored. Sessions slide: using the app keeps you signed in (the expiry is pushed forward at most once an hour), a session unused for 7 days expires, and every session ends 30 days after login regardless. Settings shows how many devices are signed in and has **Sign out of all devices**; changing your password also signs out other devices.
- Replacing or removing a saved Anthropic API key requires your current password (saving the first key doesn't).
- After 10 wrong passwords an account is locked for 15 minutes. Login responses don't reveal whether an email has an account.
- Anthropic API keys are checked with Anthropic when saved, then encrypted with AES-256-GCM using `ENCRYPTION_KEY`. The user's ID is bound into the encryption, so a key copied onto another user's row won't decrypt. Keys are never sent back to the browser (Settings shows only `sk-ant-…` and the last 4 characters). Someone with both the database and `ENCRYPTION_KEY` (in practice, whoever runs the deployment) can decrypt them, which is unavoidable because the daily job has to use them while users are away. Users should use a dedicated key with a spend limit.
- Deleting an account removes its companies, scores, essays, sessions and saved key.
- Job pages, essays and draft generation only work for jobs on boards the signed-in user tracks. After logging in from an email link you're returned to that job (only paths inside the app are allowed as return destinations).

## Running locally

```bash
npm install
cp .env.example .env.local   # fill in DATABASE_URL and ENCRYPTION_KEY at least
npm run dev                  # http://localhost:3000
npm run daily -- --dry-run   # run the daily check from the command line without sending email
```

## Resume

Upload the resume PDF you send with applications (Settings > Resume, up to 4 MB). The app keeps the file and extracts its text layer the way application tracking systems do: in the PDF's own order, with no OCR or AI. That extracted text is the resume used for fit scores, essay drafts and score explanations, so what the app reads is what those systems read. To fix how it reads, fix the PDF.

- **Free checks** on the extracted text: whether any text could be read at all (scanned or image-only PDFs can't be), email and phone found, standard section headings (Experience, Education, Skills), undecodable characters, ligatures, letter-spaced words, and lines starting with a bare ":" (usually a bold title missing from the text layer).
- **Side by side:** your PDF next to the exact text the app extracted.
- **Compare pages with the text (AI, optional, about 1-2¢):** Claude Sonnet looks at the PDF as it appears and lists anything a reader sees that's missing, garbled, or out of order in the extracted text, with severity and a likely fix.

Accounts that pasted resume text in an earlier version keep using it until a PDF is uploaded.

### Tailoring the resume (LaTeX)

Upload your resume's `.tex` source too (Settings > Resume: a single file that compiles with pdfLaTeX; `\\input{glyphtounicode}` is fine, other `\\input`/`\\include` aren't). Then on a job page, **Tailor resume**:

1. **Suggest edits** (Claude Opus with your key, about 5-10¢): up to 10 edits to the `.tex`, each replacing one exact snippet: summary, bullets, skills order, or cutting a weak bullet. Each shows the reason and the resume line it's based on. Edits may only rephrase and re-emphasize what your resume (or notes you gave Explain this score) says; anything that goes further must be ticked "true" before it counts. It also lists questions about experience the posting values that your resume doesn't show, which it won't write in for you.
2. Every edit is checked before you see it, and again whenever you change one by hand: it must match your `.tex` exactly once (whitespace aside) and not overlap another; braces must balance as in the original; bare `& % $ # _` are escaped; and commands that do more than format text (`\\input`, `\\write`, `\\def`, `\\usepackage`, …) are refused.
3. Accept, edit or reject each one. Posting-keyword coverage and the change in length update as you go.
4. **Build PDF** compiles the tailored `.tex` in your browser with [Siglum](https://github.com/SiglumProject/siglum) (TeX Live in WebAssembly). Your `.tex` isn't sent anywhere; the compiler and TeX packages are downloaded from packages.siglum.org on the first build and cached. The PDF is then checked like an uploaded resume (readability, page count compared with your current resume, keyword coverage as read from the PDF) without being stored.
5. **Download** the PDF, or the `.tex` to keep in Overleaf.

Only the latest suggestions per job are kept; tailored PDFs aren't stored. The engine's worker is copied into `public/latex/` before `next dev`/`next build` (`scripts/copy-latex-worker.mjs`).

## Jobs page

- **Filters:** keywords, a company dropdown (with job counts), date posted (past 24 hours, week, or month), and "New today" / "New this week" for jobs that appeared after you started tracking the company (the email's links open this view). "Show non-matching too" includes jobs outside your Settings filters.
- **Keywords** search the title, company, department, location, AI reason and the full job description. Every term must match as a whole word (`go` doesn't match "good"); use `"quotes"` for phrases and a trailing `*` for word beginnings (`infra*`).
- **Sort** by most recently posted or by fit score. Unscored jobs sort last.
- **Fit scores:** new jobs are scored automatically. To score jobs that were already open when you added a company, filter to the jobs you care about and click **Score unscored jobs in this view**; each click scores for about 3 minutes, so click again to continue. The daily run also scores a batch of unscored jobs with its leftover time. If you edit your resume, existing scores are shown faded and get rescored.

## Job pages and essays

Clicking a job (in the app or in the daily email) opens its page in the app: salary if posted, location, posting age, fit score, an **Apply on the company's site** button, and the job description.

- **Application questions** are loaded the first time anyone opens the job and cached for a week. Greenhouse provides them (and pay ranges) through its official job board API. For Ashby they come from the GraphQL endpoint Ashby's own job pages use, which isn't an official API and could change; if it fails, the page says so and the Apply button still works.
- **Explain this score** compares your resume with the posting in four areas (skills & technologies, experience & seniority, domain & role type, requirements & logistics), listing matches and gaps for each, which posting keywords appear in your resume (checked exactly, not by the model), what drove the score, and things your resume may not be showing. You can add context your resume doesn't show. It uses Claude Opus with your API key (about 3-5¢), is saved per job, and is marked out of date when your resume changes. Its score is a second opinion; **Use this score** replaces the daily (Claude Haiku) score for that job.
- **Essay questions** (free-text answers; not available for Lever jobs, whose public API doesn't include the application form) each get an editor with a word count (showing the question's target length, e.g. 200-400 words), **Save** and **Copy**. The app can't submit applications; copy your answers into the company's form.
- **Generate draft / Revise draft** writes an answer with Claude Opus 5.5 using your own API key (roughly 2-3 cents a draft), streamed into the editor. It uses your resume, the job description, optional guidance, and your most relevant past answers, which are listed so you can remove or add others. Drafts are told to use only facts from your materials and to leave [bracketed notes] where something's missing.
- **Some companies have rules about AI-written answers.** When a form has a question about the company's AI policy (Anthropic's does), the job page shows it, with its links, above the essays. Read it before using a draft, and treat drafts as a starting point to rewrite in your own words.
- **Essays page:** every saved answer, with search, editing and delete. Saved essays keep their own copy of the question, company and job title, so they stay available (and keep informing new drafts) after the job is gone.

## Discover

The tracker monitors companies you've chosen; **Discover** finds new ones: AI companies that have reached the funding level you set. It uses Claude Sonnet with web search on your own Anthropic API key.

- **Criteria:** a minimum funding stage (Pre-seed through Series F or later, or Public) and/or a minimum valuation. A company qualifies if it meets **either** one; a stage includes every later one (Series D means D, E, F+ and public). Only AI-native companies are included (the core product is built on AI, in any industry), and Big Tech is left out. The app checks the stage and valuation itself rather than trusting the model, and skips companies you already track, have dismissed or have already been shown.
- **Find more existing companies** (the first run, and again for more): companies already at your level, whenever they raised. Up to 25 per run, about $0.50–$1.50.
- **Find newly funded companies:** rounds announced since the last scan (at least a week, at most 30 days back), searching only funding-news sites with at most 5 searches, about $0.15–$0.30.
- **Weekly scan (off by default):** every Monday (UTC), the newly funded search runs on its own and emails you any new companies, separately from the daily digest. It's skipped once the month's spending reaches your **monthly limit** (default $2, editable on the page). The buttons always run, and every scan shows what it cost.
- For each company found: its Greenhouse, Ashby or Lever board is found for free from its website or name (a board found only by guessing is flagged if it may belong to a different company), its roles are checked against your Settings filters, and one Claude Haiku call rates the fit with your resume. **Search for job board** (a few web searches, about 3–5¢) finds boards the free step missed; the weekly scan never does this on its own.
- **Track** adds a company to the tracker with the usual engineering departments pre-selected; **Dismiss** hides it for good (restore it from the Dismissed tab).

Costs are worked out from what the API reports (tokens and searches at list prices) and shown on the page. Valuations are often not public, so a company without one qualifies on stage alone. Scheduled scans run from a second cron job (`/api/cron/scout`, daily at 13:00 UTC; each user's scan only runs when due).

## AI usage

Every AI feature runs on the user's own Anthropic API key. The **Usage** page shows what each has cost: this month so far by feature (requests, tokens, web searches and cost), the last 12 months as a chart and a table, and any past month's breakdown. Costs are worked out from the usage each API response reports (tokens, cached tokens and web searches) at Anthropic's list prices, priced by the model that actually answered (a refusal fallback can be a different model). They're an estimate; the bill on platform.claude.com is the authority and also covers anything else using the same key. Monthly totals per feature are kept for two years (`lib/ai-usage.ts`); costs from before this was added aren't known, except Discover's, which were copied in once.

## Data retention

To keep the database small, and because older postings are more likely to be stale:

- Jobs posted more than 90 days ago (by the date on the company's job board) are never stored, even if they're still open. Adding a company shows how many open jobs that skips.
- Each daily run first deletes stored jobs that have passed 90 days since posting, together with every user's scores for them, plus closed jobs removed more than 90 days ago, run logs and Discover spending logs older than 90 days (companies Discover found are kept, so dismissed ones stay hidden), and expired login sessions.
- A job with no posting date is kept while it's open, since deleting it would make it look new the next time the board is fetched. It's deleted 90 days after it closes.
- Starred jobs are never deleted, so your Starred list doesn't lose entries (unstar a job to let it be cleaned up).

The window is `RETENTION_DAYS` in `lib/retention.ts`.

## How the daily check works

For each company:

1. Fetch the whole board (filters are applied on our side; neither API filters on theirs).
2. If the fetch fails, or returns zero jobs when there were open jobs before, record a failure and change nothing. This stops an outage from marking every job as removed and then re-announcing them all as new.
3. Jobs with an ID we haven't seen are **new**. New jobs are checked against your filters; ones that fail are recorded but never emailed. A new job with the same title and location as an earlier one is flagged as a likely repost.
4. Jobs that disappeared are marked removed. If one comes back, it's reopened without counting as new.

Then, for each user:

1. Jobs that appeared after they started tracking the company and pass their filters are scored with their API key. New jobs always get scoring time before any older backlog.
2. A new job that couldn't be scored in time (or because scoring failed) is held for the next run, so the email stays ranked. After 2 days it's sent anyway, marked "not scored", with a note if scoring is failing (e.g. a revoked key or no credits).
3. The email lists the best jobs at or above the user's minimum score, up to their per-email limit, and counts the rest per company with links to the app. Jobs left out of the email are still on the Jobs page.

Any time left over is used to score older open jobs. Jobs are marked as emailed only after the email is sent, so a failed send is retried the next day.

Changing filters affects future new jobs and the Jobs page; it never re-announces jobs you've already seen.

## Project layout

- `lib/ats/`: Greenhouse, Ashby and Lever adapters, plus board detection
- `lib/companies.ts`: adding a company (baseline) and diffing a fresh fetch against stored jobs
- `lib/saved-companies.ts`: companies saved by careers page only (unsupported job boards)
- `lib/filters.ts`: department, title and location filters
- `lib/scoring.ts`: resume matching with Claude Haiku (structured JSON output); `lib/score-jobs.ts`: time-limited batch scoring
- `lib/search.ts`: whole-word keyword search over open jobs
- `lib/retention.ts`: the 90-day retention window and daily purge
- `lib/ai-usage.ts` and `app/usage/`: AI cost tracking and the Usage page
- `lib/stars.ts`: starring jobs and the Starred list
- `lib/ats/details.ts`: application questions and pay ranges; `lib/job-details.ts`: the job page loader
- `lib/explain.ts`: the Explain this score analysis
- `lib/tailor.ts`, `lib/tailor-rules.ts`, `lib/latex-client.ts`: resume tailoring, edit safety rules, in-browser LaTeX compiling
- `lib/essays.ts`: saved essays and finding related ones; `lib/drafts.ts` and `app/api/essays/generate`: draft generation
- `lib/scout.ts`, `lib/scout-criteria.ts`, `lib/scout-spend.ts`, `lib/discover.ts` and `app/discover/`: Discover (the company scout)
- `lib/run.ts`: the daily pipeline; `lib/email.ts`: the digest email
- `lib/auth.ts`: accounts and sessions; `lib/crypto.ts`: password hashing and API-key encryption
- `lib/schema.ts`: database schema
- `app/`: Next.js pages (Companies, Jobs, Settings, login) and `app/api/cron/daily`
