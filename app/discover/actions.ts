"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { findBoard, rateFit, searchBoard, setDismissed, trackCompany, type ScoutCompany } from "@/lib/discover";
import { runScan, saveScoutSettings, type ScanMode } from "@/lib/scout";
import { isStage, VALUATIONS } from "@/lib/scout-criteria";

export type SettingsState = { error?: string; ok?: string } | null;

export async function saveScoutSettingsAction(_prev: SettingsState, formData: FormData): Promise<SettingsState> {
  const user = await requireUser();
  const stage = String(formData.get("minStage") ?? "");
  const valuation = Number(formData.get("minValuation") ?? "");
  const cap = Number(String(formData.get("cap") ?? "").replace(/^\$/, ""));
  const minStage = isStage(stage) ? stage : null;
  const minValuation = (VALUATIONS as readonly number[]).includes(valuation) ? valuation : null;
  if (!minStage && minValuation === null) return { error: "Choose a minimum stage, a minimum valuation, or both." };
  if (!Number.isFinite(cap) || cap < 0 || cap > 100) return { error: "The monthly limit must be between $0 and $100." };
  await saveScoutSettings(user.id, { minStage, minValuation, weekly: formData.get("weekly") === "on", monthlyCapCents: Math.round(cap * 100) });
  revalidatePath("/discover");
  return { ok: "Saved." };
}

export type ScanActionResult = { ok: true; added: ScoutCompany[]; found: number; searches: number; cents: number } | { ok: false; error: string };

/** Runs a scan with the user's key: "recent" (newly funded) or "backfill" (companies already at their level). */
export async function scanAction(mode: ScanMode): Promise<ScanActionResult> {
  const user = await requireUser();
  const m: ScanMode = mode === "backfill" ? "backfill" : "recent";
  const r = await runScan(user.id, m, m);
  if (!r.ok) return { ok: false, error: r.error ?? "The scan failed." };
  return { ok: true, added: r.added, found: r.found, searches: r.searches, cents: r.cents };
}

/** Free: finds one company's job board and checks its roles against the user's filters. */
export async function findBoardAction(id: number): Promise<ScoutCompany | null> {
  const user = await requireUser();
  return findBoard(user.id, Number(id));
}

/** Paid (a few web searches): finds a job board the free step missed. */
export async function searchBoardAction(id: number): Promise<ScoutCompany | null> {
  const user = await requireUser();
  return searchBoard(user.id, Number(id));
}

export async function rateFitAction(): Promise<{ rated: number; error?: string }> {
  const user = await requireUser();
  return rateFit(user.id);
}

export async function trackAction(id: number): Promise<{ ok: true; company: ScoutCompany } | { ok: false; error: string }> {
  const user = await requireUser();
  const res = await trackCompany(user.id, Number(id));
  revalidatePath("/");
  return res;
}

export async function dismissAction(id: number, dismissed: boolean): Promise<ScoutCompany | null> {
  const user = await requireUser();
  return setDismissed(user.id, Number(id), Boolean(dismissed));
}
