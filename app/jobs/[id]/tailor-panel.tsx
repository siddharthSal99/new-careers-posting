"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { keywordCoverage } from "@/lib/keywords";
import type { ResumeCheck } from "@/lib/resume-pdf";
import type { Tailoring } from "@/lib/tailor";
import { applyEdits, checkReplacement, hashTex, visibleLength } from "@/lib/tailor-rules";
import { tailorAction } from "../../actions";

type Decision = { accepted: boolean; confirmed: boolean; replacement: string };
type BuildCheck = {
  pages: number;
  basePages: number | null;
  checks: ResumeCheck[];
  coverageBefore: { found: number; total: number };
  coverageAfter: { found: number; total: number; missing: string[] };
};

const KIND: Record<string, string> = { summary: "Summary", bullet: "Bullet", skills: "Skills", cut: "Cut", other: "Edit" };
const ICON = { ok: "✓", warn: "!", error: "✗" } as const;
const CLS = { ok: "good", warn: "warn", error: "bad" } as const;

function initialDecisions(t: Tailoring | null): Record<string, Decision> {
  return Object.fromEntries((t?.edits ?? []).map((e) => [e.id, { accepted: !e.needsConfirmation, confirmed: false, replacement: e.replacement }]));
}

export function TailorPanel({
  jobId,
  company,
  initial,
  initialTex,
  cantReason,
}: {
  jobId: number;
  company: string;
  initial: Tailoring | null;
  /** The user's current .tex (null if not uploaded). */
  initialTex: string | null;
  cantReason: string | null;
}) {
  const [open, setOpen] = useState(!!initial);
  const [t, setT] = useState(initial);
  const [tex, setTex] = useState(initialTex);
  const [decisions, setDecisions] = useState(() => initialDecisions(initial));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [building, setBuilding] = useState<string | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [check, setCheck] = useState<BuildCheck | null>(null);

  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const stale = !!t && !!tex && t.texHash !== hashTex(tex);
  const set = (id: string, patch: Partial<Decision>) => {
    setDecisions((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
    setPdfUrl(null);
    setCheck(null);
  };

  // Accepted edits, each re-checked (the user may have changed the replacement).
  const accepted = useMemo(() => {
    if (!t) return [];
    return t.edits
      .filter((e) => decisions[e.id]?.accepted && (!e.needsConfirmation || decisions[e.id].confirmed))
      .map((e) => ({ edit: e, result: checkReplacement(e.original, decisions[e.id].replacement) }));
  }, [t, decisions]);
  const invalid = accepted.filter((a) => !a.result.ok);
  const applied = useMemo(() => {
    if (!tex || invalid.length) return null;
    return applyEdits(
      tex,
      accepted.map((a) => ({ index: a.edit.index, original: a.edit.original, replacement: a.result.ok ? a.result.replacement : a.edit.original })),
    );
  }, [tex, accepted, invalid.length]);

  const lengthDelta = accepted.reduce((n, a) => n + (a.result.ok ? visibleLength(a.result.replacement) : 0) - visibleLength(a.edit.original), 0);
  const covBefore = t && tex ? keywordCoverage(tex, t.keywords) : null;
  const covAfter = t && applied?.ok ? keywordCoverage(applied.tex, t.keywords) : null;

  const suggest = () =>
    start(async () => {
      setError(null);
      setPdfUrl(null);
      setCheck(null);
      const r = await tailorAction(jobId);
      if (!r.ok) return setError(r.error);
      setT(r.tailoring);
      setTex(r.tex);
      setDecisions(initialDecisions(r.tailoring));
    });

  async function build() {
    if (!applied?.ok) return;
    setBuildError(null);
    setCheck(null);
    setBuilding("Loading the LaTeX compiler… (the first build downloads it; later builds are quick)");
    try {
      const { compileLatex } = await import("@/lib/latex-client");
      const pdf = await compileLatex(applied.tex, (stage, detail) => setBuilding(`${stage}${detail ? `: ${detail}` : ""}`));
      const blob = new Blob([pdf as BlobPart], { type: "application/pdf" });
      setPdfUrl(URL.createObjectURL(blob));
      setBuilding("Checking how the PDF reads…");
      const form = new FormData();
      form.append("file", blob, "tailored.pdf");
      form.append("keywords", JSON.stringify(t?.keywords ?? []));
      const res = await fetch("/api/resume/check", { method: "POST", body: form });
      const body = await res.json();
      if (res.ok) setCheck(body);
    } catch (e) {
      setBuildError((e as Error).message.slice(0, 1500));
    } finally {
      setBuilding(null);
    }
  }

  const fileBase = `resume-${company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  // Made on click, so no object URL is left behind for every change.
  const downloadTex = () => {
    if (!applied?.ok) return;
    const url = URL.createObjectURL(new Blob([applied.tex], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileBase}.tex`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!open) {
    return (
      <div style={{ margin: "8px 2px" }}>
        <button type="button" className="secondary" onClick={() => setOpen(true)}>Tailor resume</button>
        <span className="muted small"> Suggested edits to your .tex for this job, built into a new PDF.</span>
      </div>
    );
  }

  return (
    <div className="panel" style={{ margin: "12px 0" }}>
      <h3 style={{ margin: 0, fontSize: 16 }}>Tailor your resume for this job</h3>
      {cantReason ? (
        <p className="small">{cantReason} <Link href="/settings">Settings</Link></p>
      ) : (
        <>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" onClick={suggest} disabled={pending || !!building}>
              {pending ? "Suggesting edits… (about 30–60 seconds)" : t ? "Suggest again" : "Suggest edits"}
            </button>
            <span className="muted small">Uses Claude Opus with your API key, about 5–10¢. Edits only rephrase what's in your resume.</span>
          </div>
          {error && <p className="error small">{error}</p>}
        </>
      )}

      {t && (
        <div style={{ opacity: pending ? 0.5 : 1 }}>
          {stale && <p className="notice small">You've uploaded a new .tex since these suggestions. Suggest again to update them.</p>}
          <p style={{ marginBottom: 4 }}>{t.summary}</p>
          <p className="small muted" style={{ marginTop: 0 }}>
            {t.edits.length} suggested edit{t.edits.length === 1 ? "" : "s"}
            {t.dropped > 0 && ` (${t.dropped} more were discarded because they didn't match your .tex or broke a LaTeX rule)`}. Suggested{" "}
            {new Date(t.createdAt).toLocaleString()}.
          </p>

          {t.questions.length > 0 && (
            <div className="notice small">
              <b>Worth adding if true</b> (the app won't write these in for you):
              <ul style={{ margin: "4px 0 0" }}>
                {t.questions.map((q, i) => <li key={i}>{q}</li>)}
              </ul>
            </div>
          )}

          {!stale &&
            t.edits.map((e) => {
              const d = decisions[e.id];
              const chk = checkReplacement(e.original, d.replacement);
              return (
                <div key={e.id} className={`tailor-edit ${d.accepted ? "" : "rejected"}`}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <span className="small">
                      <span className="chip">{KIND[e.kind]}</span> {e.reason}
                    </span>
                    <label className="inline small">
                      <input type="checkbox" checked={d.accepted} onChange={(ev) => set(e.id, { accepted: ev.target.checked })} /> Accept
                    </label>
                  </div>
                  <div className="small muted" style={{ margin: "4px 0" }}>Based on: “{e.evidence}”</div>
                  {e.needsConfirmation && (
                    <label className="inline small" style={{ color: "var(--warn)", marginBottom: 4 }}>
                      <input type="checkbox" checked={d.confirmed} onChange={(ev) => set(e.id, { confirmed: ev.target.checked, accepted: ev.target.checked || d.accepted })} />
                      This goes beyond what your resume says. Tick only if it's true.
                    </label>
                  )}
                  <div className="tailor-diff">
                    <pre className="tailor-before">{e.original}</pre>
                    {e.kind === "cut" ? (
                      <div className="tailor-after small muted">Removed</div>
                    ) : (
                      <textarea className="tailor-after" value={d.replacement} onChange={(ev) => set(e.id, { replacement: ev.target.value })} aria-label="Replacement LaTeX" />
                    )}
                  </div>
                  {e.note && <div className="small muted">{e.note}</div>}
                  {!chk.ok && <div className="small error">{chk.error}</div>}
                </div>
              );
            })}

          {!stale && (
            <div className="tailor-summary">
              <div className="small">
                {accepted.length} edit{accepted.length === 1 ? "" : "s"} accepted
                {covBefore && covAfter && <> · posting keywords in your resume: {covBefore.found} → <b>{covAfter.found}</b> of {covAfter.total}</>}
                {lengthDelta !== 0 && (
                  <span style={lengthDelta > 250 ? { color: "var(--warn)" } : undefined}>
                    {" "}· {lengthDelta > 0 ? "+" : ""}{lengthDelta} characters{lengthDelta > 250 ? " (may push it onto another page)" : ""}
                  </span>
                )}
              </div>
              {invalid.length > 0 && <p className="error small">Fix or untick the edits marked in red before building.</p>}
              {applied && !applied.ok && <p className="error small">{applied.error}</p>}
              <div className="row" style={{ marginTop: 8 }}>
                <button type="button" onClick={build} disabled={!applied?.ok || !!building || pending}>
                  {building ? "Building…" : pdfUrl ? "Rebuild PDF" : "Build PDF"}
                </button>
                {applied?.ok && <button type="button" className="secondary" onClick={downloadTex}>Download .tex</button>}
                <span className="muted small">Compiled in your browser; your .tex isn't sent anywhere.</span>
              </div>
              {building && <p className="muted small">{building}</p>}
              {buildError && (
                <div className="notice small">
                  <b className="error">The PDF didn't compile.</b> If you changed an edit by hand, check it, or untick edits to find the one causing it. You
                  can still download the .tex and compile it in Overleaf.
                  <pre className="tailor-log">{buildError}</pre>
                </div>
              )}
            </div>
          )}

          {pdfUrl && (
            <div style={{ marginTop: 12 }}>
              <div className="row">
                <a className="button" href={pdfUrl} download={`${fileBase}.pdf`}>Download tailored PDF</a>
                {check && (
                  <span className="small">
                    {check.pages} page{check.pages === 1 ? "" : "s"}
                    {check.basePages && check.pages > check.basePages && <span className="error"> (your current resume is {check.basePages}; trim or untick edits)</span>}
                    {" "}· keywords {check.coverageBefore.found} → <b>{check.coverageAfter.found}</b> of {check.coverageAfter.total} (as read from the PDF)
                  </span>
                )}
              </div>
              {check && (
                <ul className="resume-checks small" style={{ marginTop: 8 }}>
                  {check.checks.map((c, i) => (
                    <li key={i}><span className={`chip ${CLS[c.level]}`}>{ICON[c.level]}</span> {c.message}</li>
                  ))}
                </ul>
              )}
              <object data={pdfUrl} type="application/pdf" className="resume-pdf" style={{ marginTop: 8 }} aria-label="Tailored resume PDF">
                <p className="small muted" style={{ padding: 12 }}>Your browser can't preview the PDF here. Use the download button.</p>
              </object>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
