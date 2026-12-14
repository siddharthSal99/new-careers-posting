import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { monthlyTotals, monthUsage, trackingSince } from "@/lib/ai-usage";

export const dynamic = "force-dynamic";

const dollars = (cents: number) => (cents > 0 && cents < 1 ? "<$0.01" : `$${(cents / 100).toFixed(2)}`);
const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const monthName = (ym: string, style: "short" | "long" = "long") =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", { month: style, year: style === "long" ? "numeric" : undefined, timeZone: "UTC" });

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser("/usage");
  const params = await searchParams;
  const history = await monthlyTotals(user.id, 12);
  const current = history[history.length - 1].month;
  // Any of the last 12 months can be opened from the chart or table.
  const month = params.month && history.some((h) => h.month === params.month) ? params.month : current;
  const [features, since] = await Promise.all([monthUsage(user.id, month), trackingSince(user.id)]);
  const total = features.reduce((n, f) => n + f.cents, 0);
  const max = Math.max(...history.map((h) => h.cents), 1);
  const yearTotal = history.reduce((n, h) => n + h.cents, 0);
  const active = history.filter((h) => h.cents > 0);

  return (
    <>
      <h1>AI usage</h1>
      <p className="muted small" style={{ marginTop: -8 }}>
        What the app's AI features have cost on your Anthropic API key, worked out from the tokens and web searches each request reports, at
        Anthropic's list prices. Your bill on <a href="https://platform.claude.com/usage" target="_blank" rel="noreferrer">platform.claude.com</a> is the
        authority; it also covers anything else that uses the same key.
        {since ? ` Tracking started in ${monthName(since)}.` : " Nothing recorded yet."}
      </p>

      <div className="usage-tiles">
        <div className="panel">
          <div className="muted small">{month === current ? "This month so far" : monthName(month)}</div>
          <div className="usage-hero">{dollars(total)}</div>
          <div className="muted small">{features.reduce((n, f) => n + f.calls, 0)} requests</div>
        </div>
        <div className="panel">
          <div className="muted small">Last 12 months</div>
          <div className="usage-hero">{dollars(yearTotal)}</div>
          <div className="muted small">
            {active.length ? `about ${dollars(yearTotal / active.length)} per month with usage` : "no usage yet"}
          </div>
        </div>
      </div>

      <h2>Monthly cost</h2>
      <div className="panel">
        <div className="usage-chart" role="img" aria-label="Monthly AI cost for the last 12 months; the same figures are in the table below.">
          {history.map((h) => (
            <Link
              key={h.month}
              href={h.month === current ? "/usage" : `/usage?month=${h.month}`}
              className={`usage-col${h.month === month ? " selected" : ""}`}
            >
              <span className="usage-tip">
                {monthName(h.month)}: <b>{dollars(h.cents)}</b> · {h.calls} requests
              </span>
              <span className="usage-bar-area">
                {h.cents > 0 && <span className="usage-bar" style={{ height: `${Math.max(2, (h.cents / max) * 100)}%` }} />}
              </span>
              <span className="usage-label">{monthName(h.month, "short")}</span>
            </Link>
          ))}
        </div>
        <p className="muted small" style={{ margin: "8px 0 0" }}>{yearTotal > 0 && <>Highest month: {dollars(max)}. </>}Click a month to see what it was spent on.</p>
      </div>

      <h2>{month === current ? "This month" : monthName(month)} by feature</h2>
      {features.length === 0 ? (
        <div className="panel muted small">No AI usage in {month === current ? "this month yet" : monthName(month)}.</div>
      ) : (
        <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th style={{ paddingLeft: 16 }}>Feature</th>
                <th style={{ textAlign: "right" }}>Requests</th>
                <th style={{ textAlign: "right" }} className="hide-sm">Tokens in / out</th>
                <th style={{ textAlign: "right" }} className="hide-sm">Web searches</th>
                <th style={{ textAlign: "right", paddingRight: 16 }}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {features.map((f) => (
                <tr key={f.feature}>
                  <td style={{ paddingLeft: 16 }}>{f.label}</td>
                  <td style={{ textAlign: "right" }}>{f.calls}</td>
                  <td style={{ textAlign: "right" }} className="hide-sm">{tokens(f.inputTokens)} / {tokens(f.outputTokens)}</td>
                  <td style={{ textAlign: "right" }} className="hide-sm">{f.searches || "—"}</td>
                  <td style={{ textAlign: "right", paddingRight: 16 }}>{dollars(f.cents)}</td>
                </tr>
              ))}
              <tr>
                <td style={{ paddingLeft: 16 }}><b>Total</b></td>
                <td style={{ textAlign: "right" }}><b>{features.reduce((n, f) => n + f.calls, 0)}</b></td>
                <td className="hide-sm"></td>
                <td className="hide-sm"></td>
                <td style={{ textAlign: "right", paddingRight: 16 }}><b>{dollars(total)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <h2>Every month</h2>
      <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
        <table>
          <thead>
            <tr>
              <th style={{ paddingLeft: 16 }}>Month</th>
              <th style={{ textAlign: "right" }}>Requests</th>
              <th style={{ textAlign: "right", paddingRight: 16 }}>Cost</th>
            </tr>
          </thead>
          <tbody>
            {[...history].reverse().map((h) => (
              <tr key={h.month}>
                <td style={{ paddingLeft: 16 }}>
                  {h.month === month ? <b>{monthName(h.month)}</b> : <Link href={h.month === current ? "/usage" : `/usage?month=${h.month}`}>{monthName(h.month)}</Link>}
                </td>
                <td style={{ textAlign: "right" }}>{h.calls}</td>
                <td style={{ textAlign: "right", paddingRight: 16 }}>{h.calls ? dollars(h.cents) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Months are calendar months in UTC. Totals are kept for two years.</p>
    </>
  );
}
