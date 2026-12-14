import { recordUsage, Usage, type Feature } from "./ai-usage";
import { db } from "./db";

/** Discover's spending uses the app-wide usage tracking (lib/ai-usage.ts), plus this per-scan log for its monthly limit. */
export { Usage as Spend };

export type SpendKind = "backfill" | "recent" | "weekly" | "board_search" | "fit";

export async function startSpend(userId: number, kind: SpendKind): Promise<number> {
  const sql = await db();
  const [r] = await sql`insert into scout_runs (user_id, kind) values (${userId}, ${kind}) returning id`;
  return r.id;
}

const FEATURE: Record<SpendKind, Feature> = {
  backfill: "discover_scan",
  recent: "discover_scan",
  weekly: "discover_scan",
  board_search: "discover_board_search",
  fit: "discover_fit",
};

export async function finishSpend(runId: number, s: Usage, extra: { found?: number; added?: number; error?: string | null } = {}) {
  const sql = await db();
  const [r] = await sql`
    update scout_runs set finished_at = now(), searches = ${s.searches}, input_tokens = ${s.inputTokens},
      output_tokens = ${s.outputTokens}, cost_cents = ${s.cents}, found = ${extra.found ?? null}, added = ${extra.added ?? null},
      error = ${extra.error ?? null}
    where id = ${runId}
    returning user_id, kind`;
  if (r) await recordUsage(r.user_id, FEATURE[r.kind as SpendKind], s);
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
