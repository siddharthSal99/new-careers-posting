import { db } from "./db";

/**
 * List prices in US dollars per million tokens (5-minute cache writes), and per web search. Costs shown in the app are
 * worked out from the usage each API response reports at these prices; the Anthropic bill is the authority.
 */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};
/** Claude Haiku 5.5 charges more for prompts over 100K tokens. */
const HAIKU_LONG = { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 };
const WEB_SEARCH_USD = 0.01;

/** Where the money goes, as shown on the Usage page. */
export const FEATURES = {
  scoring: "Fit scores (daily check and Score button)",
  explain: "Explain this score",
  tailor: "Resume tailoring",
  drafts: "Essay drafts",
  resume_check: "Resume AI check",
  discover_scan: "Discover: company searches",
  discover_board_search: "Discover: job board searches",
  discover_fit: "Discover: fit ratings",
} as const;
export type Feature = keyof typeof FEATURES;

interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

/** Adds up the usage of one or more API responses and prices it. */
export class Usage {
  calls = 0;
  searches = 0;
  inputTokens = 0;
  outputTokens = 0;
  usd = 0;

  /** `model` is the model asked for; `servedModel` (the response's model) wins when a fallback answered instead. */
  constructor(private model: string) {}

  add(u: UsageLike | null | undefined, servedModel?: string) {
    if (!u) return;
    const model = servedModel && PRICES[servedModel] ? servedModel : this.model;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    const prompt = u.input_tokens + cacheRead + cacheWrite;
    const p = model === "claude-haiku-5-5" && prompt > 100_000 ? HAIKU_LONG : (PRICES[model] ?? PRICES["claude-opus-5-5"]);
    const searches = u.server_tool_use?.web_search_requests ?? 0;
    this.calls++;
    this.searches += searches;
    this.inputTokens += prompt;
    this.outputTokens += u.output_tokens;
    this.usd +=
      (u.input_tokens * p.input + cacheRead * p.cacheRead + cacheWrite * p.cacheWrite + u.output_tokens * p.output) / 1e6 +
      searches * WEB_SEARCH_USD;
  }

  get cents() {
    return Math.round(this.usd * 100_000) / 1000;
  }
}

/**
 * Adds usage to the user's monthly totals for a feature. Never throws: a failed write here mustn't break the feature
 * that already ran (and was billed).
 */
export async function recordUsage(userId: number, feature: Feature, u: Usage) {
  if (!u.calls) return;
  try {
    const sql = await db();
    await sql`
      insert into ai_usage_monthly (user_id, month, feature, calls, searches, input_tokens, output_tokens, cost_cents)
      values (${userId}, date_trunc('month', now() at time zone 'utc')::date, ${feature}, ${u.calls}, ${u.searches},
              ${u.inputTokens}, ${u.outputTokens}, ${u.cents})
      on conflict (user_id, month, feature) do update set
        calls = ai_usage_monthly.calls + excluded.calls,
        searches = ai_usage_monthly.searches + excluded.searches,
        input_tokens = ai_usage_monthly.input_tokens + excluded.input_tokens,
        output_tokens = ai_usage_monthly.output_tokens + excluded.output_tokens,
        cost_cents = ai_usage_monthly.cost_cents + excluded.cost_cents`;
  } catch (e) {
    console.error(`couldn't record ${feature} usage for user ${userId}:`, (e as Error).message);
  }
}

export interface FeatureUsage {
  feature: Feature;
  label: string;
  calls: number;
  searches: number;
  inputTokens: number;
  outputTokens: number;
  cents: number;
}

/** One month's usage per feature, most expensive first. `month` is "YYYY-MM"; default the current month (UTC). */
export async function monthUsage(userId: number, month?: string): Promise<FeatureUsage[]> {
  const sql = await db();
  const rows = await sql`
    select feature, calls, searches, input_tokens::float as input_tokens, output_tokens::float as output_tokens, cost_cents::float as cents
    from ai_usage_monthly
    where user_id = ${userId}
      and month = ${month ? sql`${month + "-01"}::date` : sql`date_trunc('month', now() at time zone 'utc')::date`}
    order by cost_cents desc`;
  return rows.map((r) => ({
    feature: r.feature,
    label: FEATURES[r.feature as Feature] ?? r.feature,
    calls: r.calls,
    searches: r.searches,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    cents: r.cents,
  }));
}

/** Total cost per month for the last `months` months including this one, oldest first, with empty months as 0. */
export async function monthlyTotals(userId: number, months = 12): Promise<{ month: string; cents: number; calls: number }[]> {
  const sql = await db();
  const rows = await sql`
    with m as (
      select (date_trunc('month', now() at time zone 'utc') - make_interval(months => g))::date as month
      from generate_series(0, ${months - 1}) g
    )
    select to_char(m.month, 'YYYY-MM') as month, coalesce(sum(a.cost_cents), 0)::float as cents, coalesce(sum(a.calls), 0)::int as calls
    from m left join ai_usage_monthly a on a.user_id = ${userId} and a.month = m.month
    group by m.month order by m.month`;
  return rows.map((r) => ({ month: r.month, cents: r.cents, calls: r.calls }));
}

/** The first month with any recorded usage ("YYYY-MM"), or null. */
export async function trackingSince(userId: number): Promise<string | null> {
  const sql = await db();
  const [r] = await sql`select to_char(min(month), 'YYYY-MM') as m from ai_usage_monthly where user_id = ${userId}`;
  return r?.m ?? null;
}
