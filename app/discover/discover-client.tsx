"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import type { ScoutCompany } from "@/lib/discover";
import { formatUsd, STAGES, stageLabel, VALUATIONS, type Stage } from "@/lib/scout-criteria";
import {
  dismissAction,
  findBoardAction,
  rateFitAction,
  saveScoutSettingsAction,
  scanAction,
  searchBoardAction,
  trackAction,
  type SettingsState,
} from "./actions";

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

// ---------- Criteria, weekly scan and spending limit ----------

export function ScoutSettingsForm({ settings, monthCents, lastScan }: {
  settings: { minStage: Stage | null; minValuation: number | null; weekly: boolean; monthlyCapCents: number };
  monthCents: number;
  lastScan: { kind: string; startedAt: string; searches: number; cents: number; added: number | null; error: string | null } | null;
}) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveScoutSettingsAction, null);
  const overCap = monthCents >= settings.monthlyCapCents;
  return (
    <form action={action} className="panel">
      <div className="filters" style={{ marginBottom: 0 }}>
        <div className="filter-field">
          <label htmlFor="minStage">Minimum stage</label>
          <select id="minStage" name="minStage" defaultValue={settings.minStage ?? ""}>
            <option value="">Not used</option>
            {STAGES.map((s) => <option key={s.key} value={s.key}>{s.key === "public" || s.key === "f_plus" ? s.label : `${s.label} or later`}</option>)}
          </select>
        </div>
        <div className="filter-field">
          <label htmlFor="minValuation">Or minimum valuation</label>
          <select id="minValuation" name="minValuation" defaultValue={settings.minValuation ?? ""}>
            <option value="">Not used</option>
            {VALUATIONS.map((v) => <option key={v} value={v}>{formatUsd(v)} or more</option>)}
          </select>
        </div>
        <div className="filter-field" style={{ flex: "0 1 150px" }}>
          <label htmlFor="cap">Monthly limit ($)</label>
          <input id="cap" name="cap" type="number" min={0} max={100} step={0.5} defaultValue={settings.monthlyCapCents / 100} />
        </div>
      </div>
      <p className="muted small" style={{ margin: "6px 0 0" }}>
        A company qualifies if it meets either one. Only AI-native companies are included; Big Tech is left out.
      </p>
      <label className="inline" style={{ marginTop: 12 }}>
        <input type="checkbox" name="weekly" defaultChecked={settings.weekly} />
        Scan for newly funded companies every Monday and email me what's new
      </label>
      <div className="row small" style={{ marginTop: 12, gap: 12 }}>
        <button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        {state?.ok && <span>{state.ok}</span>}
        {state?.error && <span className="error">{state.error}</span>}
      </div>
      <p className="small" style={{ marginBottom: 0 }}>
        <span className={overCap ? "error" : "muted"}>
          Spent this month: {dollars(monthCents)} of your {dollars(settings.monthlyCapCents)} limit
          {overCap && settings.weekly ? " — the weekly scan is paused until next month" : ""}.
        </span>{" "}
        {lastScan && (
          <span className="muted">
            Last scan ({new Date(lastScan.startedAt).toLocaleDateString()}): {lastScan.searches} searches, {dollars(lastScan.cents)}
            {lastScan.error ? `, failed: ${lastScan.error}` : `, ${lastScan.added ?? 0} new`}.
          </span>
        )}
        <br />
        <span className="muted">The limit stops the weekly scan; the buttons below always run, and show what they cost.</span>
      </p>
    </form>
  );
}

// ---------- Companies ----------

const FIT_ORDER = { strong: 0, possible: 1, weak: 2 } as const;

export function CompanyList({ tab, initial, hasKey, hasResume, hasBackfilled }: {
  tab: "new" | "tracked" | "dismissed";
  initial: ScoutCompany[];
  hasKey: boolean;
  hasResume: boolean;
  hasBackfilled: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resumed = useRef(false);

  const replace = (c: ScoutCompany | null) => {
    if (c) setRows((prev) => prev.map((x) => (x.id === c.id ? c : x)));
  };
  const withBusy = async (id: number, fn: () => Promise<void>) => {
    setBusy((b) => new Set(b).add(id));
    try {
      await fn();
    } finally {
      setBusy((b) => {
        const n = new Set(b);
        n.delete(id);
        return n;
      });
    }
  };

  /** Finds boards (free), then rates fit for everything found (one cheap call). */
  async function checkCompanies(ids: number[]) {
    if (ids.length) {
      setPhase(`Finding job boards for ${ids.length} compan${ids.length === 1 ? "y" : "ies"}…`);
      await mapLimit(ids, 3, (id) => withBusy(id, async () => replace(await findBoardAction(id))));
    }
    if (hasKey && hasResume) {
      setPhase("Rating fit with your resume…");
      const r = await rateFitAction();
      if (r.error) setError(r.error);
    }
    setPhase(null);
    router.refresh();
  }

  // Companies left half-checked (e.g. the page was closed mid-scan) are picked up again.
  useEffect(() => {
    if (resumed.current || tab !== "new") return;
    resumed.current = true;
    const pending = initial.filter((c) => c.status === "pending").map((c) => c.id);
    if (pending.length) void checkCompanies(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function scan(mode: "recent" | "backfill") {
    setError(null);
    setMessage(null);
    setPhase(mode === "recent" ? "Searching funding news (usually 1–2 minutes)…" : "Searching for companies at your level (usually 1–3 minutes)…");
    try {
      const r = await scanAction(mode);
      if (!r.ok) {
        setError(r.error);
        setPhase(null);
        return;
      }
      setMessage(
        `${r.added.length} new compan${r.added.length === 1 ? "y" : "ies"} (${r.found} reported, the rest were known or didn't meet your criteria). ` +
          `${r.searches} searches, about ${dollars(r.cents)}.`,
      );
      setRows((prev) => [...r.added, ...prev]);
      await checkCompanies(r.added.map((c) => c.id));
    } catch (e) {
      setError((e as Error).message);
      setPhase(null);
    }
  }

  const sorted = [...rows].sort(
    (a, b) =>
      (a.status === "found" ? (a.fit ? FIT_ORDER[a.fit] : 3) : 10) - (b.status === "found" ? (b.fit ? FIT_ORDER[b.fit] : 3) : 10) ||
      b.createdAt.valueOf() - a.createdAt.valueOf(),
  );
  // Rows stay put when tracked or dismissed (with their new status) until the page is reloaded.
  const visible = sorted;

  return (
    <>
      {tab === "new" && (
        <div className="row" style={{ marginBottom: 8 }}>
          <button type="button" onClick={() => scan("backfill")} disabled={!hasKey || !!phase}>
            {hasBackfilled ? "Find more existing companies" : "Find companies (first run)"}
          </button>
          <button type="button" className="secondary" onClick={() => scan("recent")} disabled={!hasKey || !!phase}>
            Find newly funded companies
          </button>
          <span className="muted small">Existing: up to 25 companies, about $0.50–$1.50. Newly funded: last few weeks, about $0.15–$0.30.</span>
        </div>
      )}
      {phase && <p className="small"><b>{phase}</b></p>}
      {message && <p className="small">{message}</p>}
      {error && <p className="error small">{error}</p>}

      {visible.length === 0 ? (
        <div className="panel muted small">
          {tab === "new" ? "No new companies. Run a search above." : tab === "tracked" ? "No tracked companies from Discover yet." : "Nothing dismissed."}
        </div>
      ) : (
        <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th style={{ paddingLeft: 16 }}>Company</th>
                <th>Funding</th>
                <th>Roles</th>
                <th>Fit</th>
                <th style={{ paddingRight: 16 }}></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => (
                <Row
                  key={c.id}
                  c={c}
                  busy={busy.has(c.id)}
                  canSearch={hasKey && !phase}
                  onSearch={() => withBusy(c.id, async () => replace(await searchBoardAction(c.id)))}
                  onRetry={() => withBusy(c.id, async () => replace(await findBoardAction(c.id)))}
                  onTrack={() =>
                    withBusy(c.id, async () => {
                      const res = await trackAction(c.id);
                      if (res.ok) replace(res.company);
                      else setError(res.error);
                    })
                  }
                  onDismiss={(d) => withBusy(c.id, async () => replace(await dismissAction(c.id, d)))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Row({ c, busy, canSearch, onSearch, onRetry, onTrack, onDismiss }: {
  c: ScoutCompany;
  busy: boolean;
  canSearch: boolean;
  onSearch: () => void;
  onRetry: () => void;
  onTrack: () => void;
  onDismiss: (dismissed: boolean) => void;
}) {
  const board = c.boardUrl ?? c.careersUrl;
  return (
    <tr style={c.state === "dismissed" ? { opacity: 0.55 } : undefined}>
      <td style={{ paddingLeft: 16, maxWidth: 300 }}>
        {c.website ? <a href={c.website} target="_blank" rel="noreferrer"><b>{c.name}</b></a> : <b>{c.name}</b>}
        {c.aiReason && <div className="small">{c.aiReason}</div>}
        <div className="muted small">
          {c.status === "pending" && (busy ? "Finding job board…" : "Job board not checked yet")}
          {c.status === "found" && (
            <>
              <a href={board!} target="_blank" rel="noreferrer">{c.ats === "greenhouse" ? "Greenhouse" : c.ats === "ashby" ? "Ashby" : "Lever"} board ↗</a>
              {c.how === "search" && " · found by web search"}
            </>
          )}
          {c.status === "not_found" && (busy ? "Searching the web…" : c.searched ? "No careers page found" : "No supported job board found")}
          {c.status === "unsupported" && (
            <>
              {c.careersUrl && <a href={c.careersUrl} target="_blank" rel="noreferrer">Careers page ↗</a>} · uses a job board the tracker doesn't support
            </>
          )}
          {c.status === "error" && <span className="error">Couldn't check: {c.error}</span>}
        </div>
        {c.status === "found" && c.verified === false && (
          <div className="small" style={{ color: "var(--warn)" }}>Guessed from the name and may be a different company. Check the board.</div>
        )}
        {c.status !== "found" && c.status !== "error" && c.error && <div className="small muted">{c.error}</div>}
      </td>
      <td className="small">
        <div>{c.lastRound && c.stage !== "public" && c.lastRound.toLowerCase() !== stageLabel(c.stage).toLowerCase() ? `${stageLabel(c.stage)} (${c.lastRound})` : stageLabel(c.stage)}</div>
        {c.roundAmount && <div className="muted">Raised {c.roundAmount}</div>}
        {c.valuationUsd !== null && <div className="muted">Valued at {formatUsd(c.valuationUsd)}</div>}
        {c.announced && <div className="muted">{c.announced}</div>}
        {c.sources.length > 0 && (
          <div>
            {c.sources.map((s, i) => (
              <a key={s} href={s} target="_blank" rel="noreferrer" style={{ marginRight: 6 }}>source{c.sources.length > 1 ? ` ${i + 1}` : ""} ↗</a>
            ))}
          </div>
        )}
      </td>
      <td className="small">
        {c.status === "found" ? (
          <>
            <b>{c.matching}</b> of {c.openJobs} match your filters
            {c.topTitles.length > 0 && <div className="muted">{c.topTitles.slice(0, 3).join(" · ")}</div>}
            {c.topLocations.length > 0 && <div className="muted">{c.topLocations.join(" · ")}</div>}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="small" style={{ maxWidth: 220 }}>
        {c.fit && <span className={`chip ${c.fit === "strong" ? "good" : c.fit === "weak" ? "bad" : "warn"}`}>{c.fit}</span>}
        {c.fit && c.fitNote && <div>{c.fitNote}</div>}
      </td>
      <td style={{ paddingRight: 16, whiteSpace: "nowrap" }}>
        <div className="row" style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
          {c.state === "tracked" && <span className="chip good">Tracking</span>}
          {c.state === "new" && c.status === "found" && <button type="button" onClick={onTrack} disabled={busy}>{busy ? "Adding…" : "Track"}</button>}
          {c.state === "new" && c.status === "not_found" && !c.searched && canSearch && (
            <button type="button" className="secondary" onClick={onSearch} disabled={busy} title="A few web searches, about 3–5¢">Search for job board</button>
          )}
          {c.status === "error" && <button type="button" className="secondary" onClick={onRetry} disabled={busy}>Retry</button>}
          {c.state === "new" && <button type="button" className="danger" onClick={() => onDismiss(true)} disabled={busy}>Dismiss</button>}
          {c.state === "dismissed" && <button type="button" className="secondary" onClick={() => onDismiss(false)} disabled={busy}>Restore</button>}
        </div>
      </td>
    </tr>
  );
}
