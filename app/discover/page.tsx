import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/db";
import { listCompanies } from "@/lib/discover";
import { getScoutSettings } from "@/lib/scout";
import { monthSpendCents, recentScans } from "@/lib/scout-spend";
import { CompanyList, ScoutSettingsForm } from "./discover-client";

export const dynamic = "force-dynamic";
// Scans (several web searches with Claude) run as server actions in this page's function.
export const maxDuration = 300;

const TABS = { new: "New", tracked: "Tracked", dismissed: "Dismissed" } as const;
type Tab = keyof typeof TABS;

export default async function DiscoverPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser("/discover");
  const params = await searchParams;
  const tab: Tab = params.tab === "tracked" || params.tab === "dismissed" ? params.tab : "new";
  const [scout, settings, companies, monthCents, scans] = await Promise.all([
    getScoutSettings(user.id),
    getSettings(user.id),
    listCompanies(user.id),
    monthSpendCents(user.id),
    recentScans(user.id),
  ]);
  const counts = { new: 0, tracked: 0, dismissed: 0 };
  for (const c of companies) counts[c.state]++;
  const hasBackfilled = scans.some((s) => s.kind === "backfill" && !s.error) || companies.length > 0;

  return (
    <>
      <h1>Discover</h1>
      <p className="muted small" style={{ marginTop: -8 }}>
        Finds AI companies that match your funding criteria using Claude with web search, then finds each one's job board, checks its roles against your
        filters and rates the fit with your resume, so you can decide which to track. Searches use your Anthropic API key.
      </p>
      {!settings.anthropicKeyHint && (
        <p className="notice small">Add your Anthropic API key in <Link href="/settings">Settings</Link> to search for companies.</p>
      )}

      <ScoutSettingsForm
        settings={{ minStage: scout.minStage, minValuation: scout.minValuation, weekly: scout.weekly, monthlyCapCents: scout.monthlyCapCents }}
        monthCents={monthCents}
        lastScan={scans[0] ? { ...scans[0], startedAt: scans[0].startedAt.toISOString() } : null}
      />

      <div className="row small" style={{ gap: 16, margin: "20px 0 8px" }}>
        {(Object.keys(TABS) as Tab[]).map((t) =>
          t === tab ? (
            <b key={t}>{TABS[t]} ({counts[t]})</b>
          ) : (
            <Link key={t} href={t === "new" ? "/discover" : `/discover?tab=${t}`}>{TABS[t]} ({counts[t]})</Link>
          ),
        )}
      </div>
      <CompanyList
        key={tab}
        tab={tab}
        initial={companies.filter((c) => c.state === tab)}
        hasKey={!!settings.anthropicKeyHint}
        hasResume={!!settings.resume.trim()}
        hasBackfilled={hasBackfilled}
      />
    </>
  );
}
