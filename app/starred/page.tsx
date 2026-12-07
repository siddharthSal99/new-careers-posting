import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listStarred } from "@/lib/stars";
import { age } from "@/lib/views";
import { StarButton } from "../star-button";

export const dynamic = "force-dynamic";

export default async function StarredPage() {
  const user = await requireUser("/starred");
  const jobs = await listStarred(user.id);

  return (
    <>
      <h1>Starred jobs</h1>
      <p className="muted small">
        Jobs you've starred, most recent first. Star a job with ☆ on the <Link href="/jobs">Jobs</Link> list or a job's page.
        Starred jobs stay here after they close.
      </p>
      {jobs.length === 0 ? (
        <div className="panel muted">No starred jobs yet.</div>
      ) : (
        <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th style={{ paddingLeft: 16, width: 1 }}></th>
                <th>Job</th>
                <th>Posted</th>
                <th style={{ paddingRight: 16 }}>Fit</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => {
                const posted = j.postedAt ?? j.firstSeenAt;
                return (
                  <tr key={j.id} style={j.removedAt ? { opacity: 0.55 } : undefined}>
                    <td style={{ paddingLeft: 16 }}>
                      <StarButton jobId={j.id} starred />
                    </td>
                    <td>
                      <Link href={`/jobs/${j.id}`}>{j.title}</Link>{" "}
                      {j.removedAt && <span className="chip bad">closed</span>}
                      <div className="muted small">{[j.company, j.department, j.location].filter(Boolean).join(" · ")}</div>
                      {j.reason && <div className="small">{j.reason}</div>}
                      {j.blockers && j.blockers.length > 0 && <div className="small error">Blockers: {j.blockers.join("; ")}</div>}
                    </td>
                    <td className="small" title={posted.toISOString().slice(0, 10)}>{age(posted)}</td>
                    <td className="small" style={{ paddingRight: 16 }}>
                      {j.score !== null ? (
                        <span className={`chip ${j.verdict === "strong" ? "good" : j.verdict === "skip" ? "bad" : "warn"}`}>{j.score}/10</span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
