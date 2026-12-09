import { db } from "./db";

/** List prices in US dollars per million tokens, and per web search. Used to show and limit what the scout spends. */
const PRICES = {
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
} as const;
const WEB_SEARCH_USD = 0.01;

export type PricedModel = keyof typeof PRICES;

interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

/** Adds up the usage of one or more API responses and prices it. */
export class Spend {
  searches = 0;
  inputTokens = 0;
  outputTokens = 0;
  usd = 0;

  constructor(private model: PricedModel) {}

  add(u: UsageLike | null | undefined) {
    if (!u) return;
    const p = PRICES[this.model];
    const searches = u.server_tool_use?.web_search_requests ?? 0;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    this.searches += searches;
    this.inputTokens += u.input_tokens + cacheRead + cacheWrite;
    this.outputTokens += u.output_tokens;
    this.usd +=
      (u.input_tokens * p.input + cacheRead * p.cacheRead + cacheWrite * p.cacheWrite + u.output_tokens * p.output) / 1e6 +
      searches * WEB_SEARCH_USD;
  }

  get cents() {
    return Math.round(this.usd * 100_000) / 1000;
  }
}

export type SpendKind = "backfill" | "recent" | "weekly" | "board_search" | "fit";

export async function startSpend(userId: number, kind: SpendKind): Promise<number> {
  const sql = await db();
  const [r] = await sql`insert into scout_runs (user_id, kind) values (${userId}, ${kind}) returning id`;
  return r.id;
}

export async function finishSpend(runId: number, s: Spend, extra: { found?: number; added?: number; error?: string | null } = {}) {
  const sql = await db();
  await sql`
    update scout_runs set finished_at = now(), searches = ${s.searches}, input_tokens = ${s.inputTokens},
      output_tokens = ${s.outputTokens}, cost_cents = ${s.cents}, found = ${extra.found ?? null}, added = ${extra.added ?? null},
      error = ${extra.error ?? null}
    where id = ${runId}`;
}

/** What the scout has spent on this user's key in the current calendar month (UTC), in cents. */
export async function monthSpendCents(userId: number): Promise<number> {
  const sql = await db();
  const [r] = await sql`
    select coalesce(sum(cost_cents), 0)::float as cents from scout_runs
    where user_id = ${userId} and started_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'`;
  return r.cents;
}

export interface ScanLog {
  kind: SpendKind;
  startedAt: Date;
  searches: number;
  cents: number;
  found: number | null;
  added: number | null;
  error: string | null;
}

/** The latest company scans (not board searches or fit ratings), newest first. */
export async function recentScans(userId: number, limit = 5): Promise<ScanLog[]> {
  const sql = await db();
  const rows = await sql`
    select kind, started_at, searches, cost_cents::float as cents, found, added, error from scout_runs
    where user_id = ${userId} and kind in ('backfill', 'recent', 'weekly') and finished_at is not null
    order by started_at desc limit ${limit}`;
  return rows.map((r) => ({ kind: r.kind, startedAt: r.started_at, searches: r.searches, cents: r.cents, found: r.found, added: r.added, error: r.error }));
}
