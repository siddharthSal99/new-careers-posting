import Link from "next/link";
import { activeSessionCount, requireUser } from "@/lib/auth";
import { encryptionProblem } from "@/lib/crypto";
import { getSettings } from "@/lib/db";
import { getResumeInfo } from "@/lib/resume";
import { ResumeSection } from "./resume-section";
import {
  changePasswordAction,
  deleteAccountAction,
  logOutEverywhereAction,
  logoutAction,
  removeAnthropicKeyAction,
  saveAnthropicKeyAction,
  saveSettingsAction,
} from "../actions";
import { ActionForm } from "../auth-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; welcome?: string }> }) {
  const user = await requireUser();
  const [s, { saved, welcome }, sessions, resume] = await Promise.all([
    getSettings(user.id),
    searchParams,
    activeSessionCount(user.id),
    getResumeInfo(user.id),
  ]);
  return (
    <>
      <h1>Settings</h1>
      <p className="muted small">Signed in as {user.email}</p>
      {welcome && <p className="notice">Welcome! Set your filters, upload your resume PDF, add an Anthropic API key for AI matching, then add companies.</p>}
      {saved && <p className="notice">Saved. Filter changes apply to future new jobs and to the Jobs page.</p>}

      <h2>Job preferences</h2>
      <form action={saveSettingsAction} className="panel">
        <label htmlFor="email" style={{ marginTop: 0 }}>Send the daily digest to</label>
        <input id="email" name="email" type="email" defaultValue={s.email ?? ""} />

        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 200px" }}>
            <label htmlFor="maxJobs">Jobs listed per email</label>
            <input id="maxJobs" name="maxJobs" type="number" min={1} max={100} defaultValue={s.maxJobs} />
            <p className="muted small">The best matches are listed; the rest are counted per company with a link to the app.</p>
          </div>
          <div style={{ flex: "1 1 200px" }}>
            <label htmlFor="minScore">Minimum fit score to email</label>
            <select id="minScore" name="minScore" defaultValue={String(s.minScore)}>
              {Array.from({ length: 11 }, (_, i) => (
                <option key={i} value={i}>{i === 0 ? "0 (list everything)" : `${i}/10`}</option>
              ))}
            </select>
            <p className="muted small">
              {s.anthropicKeyHint
                ? "Lower-scored new jobs stay on the Jobs page. No email is sent if none qualify."
                : "Applies once AI matching is on (add an API key below). Until then, jobs are listed newest first."}
            </p>
          </div>
        </div>

        <label htmlFor="titleInclude">Title must contain one of</label>
        <input id="titleInclude" name="titleInclude" type="text" defaultValue={s.titleInclude.join(", ")} />
        <p className="muted small">Comma-separated, whole words. Leave empty to allow any title.</p>

        <label htmlFor="titleExclude">Title must not contain</label>
        <input id="titleExclude" name="titleExclude" type="text" defaultValue={s.titleExclude.join(", ")} />
        <p className="muted small">e.g. sales, recruiter, manager, intern, staff, principal</p>

        <label htmlFor="locations">Locations</label>
        <input id="locations" name="locations" type="text" defaultValue={s.locations.join(", ")} placeholder="San Francisco, New York, Seattle" />
        <p className="muted small">A job matches if its location text contains any of these. Leave empty for anywhere.</p>
        <label className="inline" style={{ marginTop: 6 }}>
          <input type="checkbox" name="remoteOk" defaultChecked={s.remoteOk} /> Also include remote jobs
        </label>


        <p><button type="submit">Save preferences</button></p>
      </form>

      <h2>Resume</h2>
      <ResumeSection
        fileName={resume.fileName}
        pages={resume.pages}
        uploadedAt={resume.uploadedAt?.toISOString() ?? null}
        text={resume.text}
        checks={resume.checks}
        aiCheck={resume.aiCheck}
        hasKey={!!s.anthropicKeyHint}
        texName={resume.texName}
        texUploadedAt={resume.texUploadedAt?.toISOString() ?? null}
      />

      <h2>AI matching</h2>
      <div className="panel">
        <p style={{ marginTop: 0 }}>
          {s.anthropicKeyHint ? <>Using your Anthropic API key <code>{s.anthropicKeyHint}</code>.</> : "Add an Anthropic API key to score jobs against your resume."}{" "}
          <span className="muted small">
            Scoring uses Claude Haiku and typically costs well under $1/month; <Link href="/usage">Usage</Link> shows what every AI feature has cost. Create a key at{" "}
            <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>; a dedicated key with a spend limit is a good idea.
          </span>
        </p>
        {encryptionProblem() ? (
          <p className="error small">This server can't store API keys yet: {encryptionProblem()}</p>
        ) : (
          <ActionForm action={saveAnthropicKeyAction} submit={s.anthropicKeyHint ? "Replace key" : "Save key"} pendingText="Checking key…">
            <label htmlFor="apiKey">{s.anthropicKeyHint ? "New API key" : "API key"}</label>
            <input id="apiKey" name="apiKey" type="password" autoComplete="off" placeholder="sk-ant-…" required />
            {s.anthropicKeyHint && (
              <>
                <label htmlFor="keyPassword">Your current password</label>
                <input id="keyPassword" name="password" type="password" autoComplete="current-password" required />
              </>
            )}
            <p className="muted small">The key is checked with Anthropic, then stored encrypted. It's never shown again or sent back to your browser.</p>
          </ActionForm>
        )}
        {s.anthropicKeyHint && (
          <details style={{ marginTop: 8 }}>
            <summary className="small error">Remove key</summary>
            <ActionForm action={removeAnthropicKeyAction} submit="Remove key" pendingText="Removing…" danger>
              <label htmlFor="removePassword">Your current password</label>
              <input id="removePassword" name="password" type="password" autoComplete="current-password" required />
            </ActionForm>
          </details>
        )}
      </div>

      <h2>Account</h2>
      <div className="panel">
        <ActionForm action={changePasswordAction} submit="Change password" pendingText="Changing…">
          <label htmlFor="current" style={{ marginTop: 0 }}>Current password</label>
          <input id="current" name="current" type="password" autoComplete="current-password" required />
          <label htmlFor="next">New password</label>
          <input id="next" name="next" type="password" autoComplete="new-password" required />
          <label htmlFor="confirm">Confirm new password</label>
          <input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        </ActionForm>
        <p className="muted small">
          You stay signed in while you use the app; a device that isn't used for 7 days is signed out, and every sign-in ends after
          30 days. Signed in on {sessions} device{sessions === 1 ? "" : "s"} or browser{sessions === 1 ? "" : "s"}.
        </p>
        <div className="row">
          <form action={logoutAction}>
            <button type="submit" className="secondary">Log out</button>
          </form>
          <form action={logOutEverywhereAction}>
            <button type="submit" className="secondary">Sign out of all devices</button>
          </form>
        </div>
        <details style={{ marginTop: 16 }}>
          <summary className="small error">Delete account</summary>
          <ActionForm action={deleteAccountAction} submit="Delete my account" pendingText="Deleting…" danger>
            <p className="small">Deletes your account, tracked companies, scores and saved API key. This can't be undone.</p>
            <label htmlFor="delPassword">Password</label>
            <input id="delPassword" name="password" type="password" autoComplete="current-password" required />
            <label htmlFor="confirmText">Type "delete" to confirm</label>
            <input id="confirmText" name="confirmText" type="text" autoComplete="off" required />
          </ActionForm>
        </details>
      </div>
    </>
  );
}
