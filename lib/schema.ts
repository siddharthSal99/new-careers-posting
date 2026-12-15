// Applied automatically on first database use; every statement is idempotent.
export const SCHEMA = `
-- A job board (Greenhouse, Ashby or Lever). Shared by every user who tracks it, so each board is fetched once a day.
create table if not exists companies (
  id serial primary key,
  name text not null,
  source_url text not null,
  ats text not null,
  board_token text not null,
  -- legacy (single-user version): per-user departments now live on subscriptions
  departments text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  last_error text,
  consecutive_failures int not null default 0,
  unique (ats, board_token)
);

-- Jobs on a board. Shared between users; per-user state is in user_jobs.
create table if not exists jobs (
  id serial primary key,
  company_id int not null references companies(id) on delete cascade,
  external_id text not null,
  title text not null,
  department text,
  location text not null default '',
  is_remote boolean not null default false,
  url text not null,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  removed_at timestamptz,
  -- an earlier job on the same board with the same title and location
  repost_of int references jobs(id) on delete set null,
  -- plain-text description of open jobs (cleared when a job closes), for search and scoring
  description text,
  -- legacy (single-user version); copied into user_jobs for the first account
  is_baseline boolean not null default false,
  score int,
  verdict text,
  reason text,
  blockers text[],
  notified_at timestamptz,
  unique (company_id, external_id)
);
alter table jobs add column if not exists scored_resume_hash text;
-- added later: job page details
alter table jobs add column if not exists salary text;
alter table jobs add column if not exists apply_url text;
-- application questions etc., fetched when someone first opens the job page (see lib/job-details.ts)
alter table jobs add column if not exists details jsonb;
alter table jobs add column if not exists details_fetched_at timestamptz;
create index if not exists jobs_company_idx on jobs (company_id);

-- legacy (single-user version): copied into the first account, then unused
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  email text,
  resume text not null default '',
  title_include text[] not null default '{engineer,developer,software,swe,programmer}',
  title_exclude text[] not null default '{sales,account executive,account manager,recruit,marketing,legal,counsel,accountant,finance}',
  locations text[] not null default '{}',
  remote_ok boolean not null default true
);

create table if not exists users (
  id serial primary key,
  email text not null unique,
  -- scrypt with a random per-user salt; see lib/crypto.ts
  password_hash text not null,
  created_at timestamptz not null default now(),
  failed_logins int not null default 0,
  locked_until timestamptz,
  -- where the daily digest goes (defaults to the login email)
  digest_email text,
  resume text not null default '',
  title_include text[] not null default '{engineer,developer,software,swe,programmer}',
  title_exclude text[] not null default '{sales,account executive,account manager,recruit,marketing,legal,counsel,accountant,finance}',
  locations text[] not null default '{}',
  remote_ok boolean not null default true,
  -- the user's Anthropic API key, AES-256-GCM encrypted with ENCRYPTION_KEY; never sent back to the browser
  anthropic_key_enc text,
  -- e.g. "sk-ant-…a1b2", shown in Settings
  anthropic_key_hint text
);

-- added later: resume as an uploaded PDF. users.resume holds the text extracted from it (what scoring uses).
alter table users add column if not exists resume_pdf bytea;
alter table users add column if not exists resume_pdf_name text;
alter table users add column if not exists resume_pdf_pages int;
alter table users add column if not exists resume_pdf_uploaded_at timestamptz;
-- results of the free text-layer checks, and of the optional AI comparison of the pages with the text
alter table users add column if not exists resume_checks jsonb;
alter table users add column if not exists resume_ai_check jsonb;
-- added later: the LaTeX source of the resume, used to build tailored PDFs (compiled in the browser)
alter table users add column if not exists resume_tex text;
alter table users add column if not exists resume_tex_name text;
alter table users add column if not exists resume_tex_uploaded_at timestamptz;

-- added later: digest size limits
alter table users add column if not exists digest_max_jobs int not null default 15;
alter table users add column if not exists min_score int not null default 7;

create table if not exists sessions (
  -- sha256 of the cookie token, so a database leak doesn't expose live sessions
  token_hash text primary key,
  user_id int not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);
-- added later: sliding sessions (see lib/auth.ts); expires_at is pushed forward while the session is in use
alter table sessions add column if not exists last_refreshed_at timestamptz not null default now();
-- Apply the idle limit to sessions from before sliding sessions (they were issued for 30 days): no session may
-- outlast 7 days from its last use. Sessions refreshed under the new rules already satisfy this, so it's a no-op for them.
update sessions set expires_at = least(expires_at, last_refreshed_at + interval '7 days', created_at + interval '30 days')
  where expires_at > least(last_refreshed_at + interval '7 days', created_at + interval '30 days');
delete from sessions where expires_at < now();

-- A user tracking a board, with their own name and department choices.
-- Jobs first seen after created_at are "new" for this user; earlier ones are their baseline.
create table if not exists subscriptions (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  company_id int not null references companies(id) on delete cascade,
  name text not null,
  source_url text not null,
  -- departments to keep; empty means all
  departments text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id, company_id)
);
create index if not exists subscriptions_company_idx on subscriptions (company_id);

-- A company saved by its careers page only, because it doesn't use a job board the tracker supports.
-- Listed on the Companies page with a link to the page; never fetched, so it has no jobs.
create table if not exists saved_companies (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  name text not null,
  careers_url text not null,
  created_at timestamptz not null default now(),
  unique (user_id, careers_url)
);

-- Per-user state for a job: whether it was emailed (or skipped by filters) and its fit score for this user's resume.
create table if not exists user_jobs (
  user_id int not null references users(id) on delete cascade,
  job_id int not null references jobs(id) on delete cascade,
  notified_at timestamptz,
  score int,
  verdict text,
  reason text,
  blockers text[],
  scored_resume_hash text,
  primary key (user_id, job_id)
);
-- added later: the on-demand "Explain score" analysis (see lib/explain.ts)
alter table user_jobs add column if not exists explanation jsonb;
-- added later: the latest resume-tailoring suggestions for this job (lib/tailor.ts); tailored PDFs aren't stored
alter table user_jobs add column if not exists tailoring jsonb;
-- added later: when the user starred this job (null = not starred); starred jobs are kept past the retention window
alter table user_jobs add column if not exists starred_at timestamptz;
create index if not exists user_jobs_starred_idx on user_jobs (user_id, starred_at desc) where starred_at is not null;

-- A user's saved answer to an application question. Keeps its own copy of the question, company and job title,
-- so it stays useful (e.g. as a reference for new drafts) after the job itself is deleted.
create table if not exists essays (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  job_id int references jobs(id) on delete set null,
  -- the question's id on the application form (see lib/ats/details.ts)
  question_key text,
  question text not null,
  question_description text not null default '',
  company text not null default '',
  job_title text not null default '',
  answer text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists essays_job_question_idx on essays (user_id, job_id, question_key) where job_id is not null;
create index if not exists essays_user_idx on essays (user_id, updated_at desc);

-- The first Discover (companies read from screenshots), replaced by the company scout below.
drop table if exists discovery_rows;
drop table if exists discovery_runs;

-- Company scout settings (see lib/scout.ts). Stage keys are in lib/scout-criteria.ts; null means "not used".
alter table users add column if not exists scout_min_stage text default 'c';
alter table users add column if not exists scout_min_valuation bigint default 1000000000;
alter table users add column if not exists scout_weekly boolean not null default false;
-- monthly limit on what the scout spends on the user's API key, in cents
alter table users add column if not exists scout_monthly_cap_cents int not null default 200;
alter table users add column if not exists scout_last_weekly_at timestamptz;

-- Everything the scout spends on a user's API key: scans, web searches for job boards, fit ratings.
create table if not exists scout_runs (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  -- backfill (companies already at the user's level) | recent (newly funded) | weekly | board_search | fit
  kind text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  searches int not null default 0,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_cents numeric(10, 3) not null default 0,
  -- companies returned by the search, and how many were new and qualified
  found int,
  added int,
  error text
);
create index if not exists scout_runs_user_idx on scout_runs (user_id, started_at desc);

-- Companies the scout found for a user. Kept (not purged) so dismissed companies never come back.
create table if not exists scout_companies (
  id serial primary key,
  user_id int not null references users(id) on delete cascade,
  run_id int references scout_runs(id) on delete set null,
  -- lowercased name without punctuation or suffixes like "Inc" or "AI", for spotting repeats
  name_key text not null,
  name text not null,
  website text,
  stage text,
  last_round text,
  round_amount text,
  valuation_usd bigint,
  announced text,
  ai_reason text,
  sources text[] not null default '{}',
  -- new | tracked | dismissed
  state text not null default 'new',
  -- job board: pending | found | not_found | unsupported | error
  status text not null default 'pending',
  ats text,
  board_token text,
  careers_url text,
  -- how the board was found: url | page | guess | search
  how text,
  -- false when a guessed board may belong to a different company with the same name
  verified boolean,
  open_jobs int,
  matching int,
  top_titles text[],
  top_locations text[],
  fit text,
  fit_note text,
  -- the start of one job description, sent with the fit rating so the model knows what the company does
  excerpt text,
  error text,
  searched boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name_key)
);

-- What each user's AI features cost per month (see lib/ai-usage.ts), from the usage each API response reports.
-- Kept for 24 months; feature names are in FEATURES there.
create table if not exists ai_usage_monthly (
  user_id int not null references users(id) on delete cascade,
  month date not null,
  feature text not null,
  calls int not null default 0,
  searches int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_cents numeric(12, 3) not null default 0,
  primary key (user_id, month, feature)
);
-- One-time: bring in Discover spending logged before these totals existed (scout_runs keeps 90 days). Skipped once
-- any Discover totals exist, so it never counts anything twice.
insert into ai_usage_monthly (user_id, month, feature, calls, searches, input_tokens, output_tokens, cost_cents)
select user_id, date_trunc('month', started_at at time zone 'utc')::date,
       case kind when 'board_search' then 'discover_board_search' when 'fit' then 'discover_fit' else 'discover_scan' end,
       count(*), sum(searches), sum(input_tokens), sum(output_tokens), sum(cost_cents)
from scout_runs
where not exists (select 1 from ai_usage_monthly where feature like 'discover%')
group by 1, 2, 3
having sum(cost_cents) > 0;

create table if not exists runs (
  id serial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  summary jsonb
);
`;
