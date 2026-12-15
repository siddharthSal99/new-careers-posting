import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ATS_LABEL } from "@/lib/ats";
import { db, getSettings, listSubscriptions } from "@/lib/db";
import { listSavedCompanies } from "@/lib/saved-companies";
import { age, openJobs } from "@/lib/views";
import { AddCompany, DepartmentPicker } from "./add-company";
import { deleteCompanyAction, deleteSavedCompanyAction, renameSavedCompanyAction, updateDepartmentsAction } from "./actions";
import { RunNow } from "./run-now";

export const dynamic = "force-dynamic";
// "Run daily check now" runs inside this page's server function.
export const maxDuration = 300;

export default async function Home() {
  const user = await requireUser();
  const sql = await db();
  const [companies, saved, jobs, settings, deptRows] = await Promise.all([
    listSubscriptions(user.id),
    listSavedCompanies(user.id),
    openJobs(user.id),
    getSettings(user.id),
    sql`select j.company_id, coalesce(j.department, '(none)') as name, count(*)::int as count
        from jobs j join subscriptions s on s.company_id = j.company_id and s.user_id = ${user.id}
        where j.removed_at is null group by 1, 2 order by 3 desc`,
  ]);
  const weekAgo = Date.now() - 7 * 86_400_000;
  // Tracked companies and careers-page-only ones in one list, by name.
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  const rows = [
    ...companies.map((c) => ({ kind: "tracked" as const, name: c.name, c })),
    ...saved.map((s) => ({ kind: "saved" as const, name: s.name, s })),
  ].sort(byName);

  const setup: string[] = [];
  if (!settings.email) setup.push("add your email address");
  if (!settings.resume.trim()) setup.push("upload your resume PDF (for AI matching)");
  if (!settings.anthropicKeyHint) setup.push("add an Anthropic API key (for AI matching)");
  if (!settings.locations.length) setup.push("set the locations you want");

  return (
    <>
      <h1>Companies</h1>
      {setup.length > 0 && (
        <p className="notice">
          In <Link href="/settings">Settings</Link>: {setup.join(", ")}.
        </p>
      )}
      <AddCompany />

      {rows.length > 0 && (
        <>
          <h2>
            Your companies ({rows.length})
            {saved.length > 0 && <span className="muted small" style={{ fontWeight: 400 }}> · {companies.length} tracked, {saved.length} careers page only</span>}
          </h2>
          <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th style={{ paddingLeft: 16 }}>Company</th>
                  <th>Open</th>
                  <th>Matching</th>
                  <th>New (7d)</th>
                  <th className="hide-sm">Last check</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  if (row.kind === "saved") {
                    const s = row.s;
                    return (
                      <tr key={`saved-${s.id}`}>
                        <td style={{ paddingLeft: 16 }}>
                          <a href={s.careersUrl} target="_blank" rel="noreferrer">{s.name} ↗</a>
                          <div className="muted small">
                            Careers page only · {new URL(s.careersUrl).hostname.replace(/^www\./, "")} · its job board isn't supported, so jobs aren't checked
                          </div>
                          <details className="small" style={{ marginTop: 4 }}>
                            <summary className="muted">Edit</summary>
                            <form action={renameSavedCompanyAction}>
                              <input type="hidden" name="id" value={s.id} />
                              <label htmlFor={`sn${s.id}`}>Name</label>
                              <input id={`sn${s.id}`} name="name" type="text" defaultValue={s.name} />
                              <p><button type="submit">Save</button></p>
                            </form>
                          </details>
                        </td>
                        <td className="muted">—</td>
                        <td className="muted">—</td>
                        <td className="muted">—</td>
                        <td className="hide-sm muted small">not checked</td>
                        <td>
                          <form action={deleteSavedCompanyAction}>
                            <input type="hidden" name="id" value={s.id} />
                            <button type="submit" className="danger small">Remove</button>
                          </form>
                        </td>
                      </tr>
                    );
                  }
                  const c = row.c;
                  const cj = jobs.filter((j) => j.subscriptionId === c.id);
                  const matching = cj.filter((j) => j.matches);
                  const fresh = matching.filter((j) => !j.isBaseline && j.firstSeenAt.getTime() > weekAgo);
                  return (
                    <tr key={c.id}>
                      <td style={{ paddingLeft: 16 }}>
                        <Link href={`/jobs?company=${c.id}`}>{c.name}</Link>
                        <div className="muted small">
                          {ATS_LABEL[c.ats]} · {c.boardToken} · {c.departments.length ? `${c.departments.length} departments` : "all departments"} ·{" "}
                          <a href={c.sourceUrl} target="_blank" rel="noreferrer">careers page ↗</a>
                        </div>
                        {c.lastError && <div className="small error">Failing ({c.consecutiveFailures}×): {c.lastError}</div>}
                        <details className="small" style={{ marginTop: 4 }}>
                          <summary className="muted">Edit</summary>
                          <form action={updateDepartmentsAction}>
                            <input type="hidden" name="id" value={c.id} />
                            <label htmlFor={`n${c.id}`}>Name</label>
                            <input id={`n${c.id}`} name="name" type="text" defaultValue={c.name} />
                            <DepartmentPicker
                              departments={deptRows.filter((d) => d.company_id === c.boardId).map((d) => ({ name: d.name, count: d.count }))}
                              selected={c.departments}
                            />
                            <button type="submit">Save</button>
                          </form>
                        </details>
                      </td>
                      <td>{cj.length}</td>
                      <td><Link href={`/jobs?company=${c.id}`}>{matching.length}</Link></td>
                      <td>{fresh.length}</td>
                      <td className="hide-sm muted small">{c.lastSuccessAt ? (age(c.lastSuccessAt) === "today" ? "today" : `${age(c.lastSuccessAt)} ago`) : "never"}</td>
                      <td>
                        <form action={deleteCompanyAction}>
                          <input type="hidden" name="id" value={c.id} />
                          <button type="submit" className="danger small">Remove</button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {companies.length > 0 && (
            <>
              <h2>Daily check</h2>
              <p className="muted small">
                Runs once a day for everyone. This button checks just your companies now. AI matching is{" "}
                {settings.anthropicKeyHint ? "on" : <>off (<Link href="/settings">add an API key</Link>)</>}.
              </p>
              <RunNow />
            </>
          )}
        </>
      )}
    </>
  );
}
