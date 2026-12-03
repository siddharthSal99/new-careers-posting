"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AiResumeCheck } from "@/lib/resume";
import type { ResumeCheck } from "@/lib/resume-pdf";
import { compareResumeAction } from "../actions";

const ICON = { ok: "✓", warn: "!", error: "✗" } as const;
const CLS = { ok: "good", warn: "warn", error: "bad", high: "bad", medium: "warn", low: "" } as const;

export function ResumeSection({
  fileName,
  pages,
  uploadedAt,
  text,
  checks,
  aiCheck,
  hasKey,
  texName,
  texUploadedAt,
}: {
  fileName: string | null;
  pages: number | null;
  uploadedAt: string | null;
  text: string;
  checks: ResumeCheck[];
  aiCheck: AiResumeCheck | null;
  hasKey: boolean;
  texName: string | null;
  texUploadedAt: string | null;
}) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ai, setAi] = useState(aiCheck);
  const [aiError, setAiError] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [version, setVersion] = useState(uploadedAt ?? "");
  const [texUploading, setTexUploading] = useState(false);
  const [texError, setTexError] = useState<string | null>(null);

  async function uploadTex(file: File) {
    setTexError(null);
    setTexUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/resume/tex", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Upload failed (${res.status})`);
      router.refresh();
    } catch (e) {
      setTexError((e as Error).message);
    } finally {
      setTexUploading(false);
    }
  }

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/resume", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `Upload failed (${res.status})`);
      setAi(null);
      setVersion(String(Date.now()));
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="panel">
      {fileName ? (
        <p style={{ marginTop: 0 }}>
          Using <b>{fileName}</b> ({pages} page{pages === 1 ? "" : "s"}), uploaded {uploadedAt && new Date(uploadedAt).toLocaleString()}.{" "}
          <a href="/api/resume" target="_blank" rel="noreferrer">Open PDF ↗</a>
        </p>
      ) : text.trim() ? (
        <p className="notice small" style={{ marginTop: 0 }}>
          You're using resume text pasted in an earlier version of the app. Upload the PDF you send with applications so the app reads exactly what
          application systems read.
        </p>
      ) : (
        <p style={{ marginTop: 0 }}>Upload the resume PDF you send with applications. It's used for fit scores, essay drafts and explanations.</p>
      )}

      <label htmlFor="resumePdf">{fileName ? "Replace with a new PDF" : "Resume PDF"}</label>
      <input
        id="resumePdf"
        type="file"
        accept="application/pdf,.pdf"
        disabled={uploading}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
          e.target.value = "";
        }}
      />
      <p className="muted small">
        {uploading ? "Uploading and reading…" : "Up to 4 MB. The text is read the way application tracking systems read it, with no AI. Replacing the PDF updates your fit scores over the next runs."}
      </p>
      {error && <p className="error small">{error}</p>}

      <label htmlFor="resumeTex">LaTeX source (.tex) <span className="muted">(optional, for tailored resumes)</span></label>
      {texName && (
        <p className="small" style={{ margin: "2px 0 4px" }}>
          Using <b>{texName}</b>, uploaded {texUploadedAt && new Date(texUploadedAt).toLocaleString()}. <a href="/api/resume/tex">Download</a>
        </p>
      )}
      <input
        id="resumeTex"
        type="file"
        // No accept filter: iPadOS/iOS don't recognize .tex as a file type and grey it out in the picker.
        // The server checks the file is a LaTeX document (app/api/resume/tex).
        disabled={texUploading}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) uploadTex(f);
          e.target.value = "";
        }}
      />
      <p className="muted small">
        {texUploading
          ? "Uploading…"
          : "A single .tex file that compiles with pdfLaTeX. On a job page, Tailor resume suggests edits to it and builds a new PDF in your browser. Keep it in sync with the PDF above."}
      </p>
      {texError && <p className="error small">{texError}</p>}

      {checks.length > 0 && (
        <>
          <h3 style={{ fontSize: 15, marginBottom: 6 }}>How application systems will read it</h3>
          <ul className="resume-checks small">
            {checks.map((c, i) => (
              <li key={i}>
                <span className={`chip ${CLS[c.level]}`}>{ICON[c.level]}</span> {c.message}
              </li>
            ))}
          </ul>
        </>
      )}

      {fileName && (
        <>
          <div className="row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="secondary"
              disabled={!hasKey || checking || uploading}
              onClick={() =>
                startCheck(async () => {
                  setAiError(null);
                  const r = await compareResumeAction();
                  if (r.ok) setAi(r.check);
                  else setAiError(r.error);
                })
              }
            >
              {checking ? "Comparing… (about 20–40 seconds)" : ai ? "Compare again with AI" : "Compare pages with the text (AI)"}
            </button>
            <span className="muted small">
              {hasKey ? "Claude looks at the PDF pages and lists anything a reader sees that the text misses or garbles. About 1–2¢." : "Needs your Anthropic API key (below)."}
            </span>
          </div>
          {aiError && <p className="error small">{aiError}</p>}
          {ai && (
            <div style={{ marginTop: 8, opacity: checking ? 0.5 : 1 }}>
              <p className="small" style={{ marginBottom: 4 }}>{ai.summary}</p>
              {ai.issues.length === 0 ? (
                <p className="small" style={{ color: "var(--good)" }}>No differences found between the pages and the extracted text.</p>
              ) : (
                <table className="small">
                  <thead>
                    <tr><th></th><th>On the page</th><th>In the extracted text</th><th>Why it matters</th></tr>
                  </thead>
                  <tbody>
                    {ai.issues.map((x, i) => (
                      <tr key={i}>
                        <td><span className={`chip ${CLS[x.severity]}`}>{x.severity}</span></td>
                        <td>{x.on_page}</td>
                        <td>{x.in_text}</td>
                        <td>{x.explanation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="muted small">Checked {new Date(ai.checkedAt).toLocaleString()}</p>
            </div>
          )}
        </>
      )}

      {text.trim() && (
        <details style={{ marginTop: 12 }} open={!!fileName}>
          <summary className="small"><b>{fileName ? "Your PDF next to the text the app reads from it" : "Resume text in use"}</b></summary>
          <div className="resume-compare">
            {fileName && (
              <object data={`/api/resume?v=${encodeURIComponent(version)}`} type="application/pdf" className="resume-pdf" aria-label="Your resume PDF">
                <p className="small muted" style={{ padding: 12 }}>
                  Your browser can't show the PDF here. <a href="/api/resume" target="_blank" rel="noreferrer">Open it in a new tab</a>.
                </p>
              </object>
            )}
            <pre className="resume-text">{text}</pre>
          </div>
        </details>
      )}
    </div>
  );
}
