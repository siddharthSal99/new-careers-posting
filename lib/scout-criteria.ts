// Funding criteria for the company scout. Shared by the server and the Discover page, so no server imports here.

/** Funding stages in order. Choosing one as the minimum includes every later one. */
export const STAGES = [
  { key: "pre_seed", label: "Pre-seed" },
  { key: "seed", label: "Seed" },
  { key: "a", label: "Series A" },
  { key: "b", label: "Series B" },
  { key: "c", label: "Series C" },
  { key: "d", label: "Series D" },
  { key: "e", label: "Series E" },
  { key: "f_plus", label: "Series F or later" },
  { key: "public", label: "Public (post-IPO)" },
] as const;
export type Stage = (typeof STAGES)[number]["key"];

export const stageRank = (s: string | null | undefined) => STAGES.findIndex((x) => x.key === s);
export const stageLabel = (s: string | null | undefined) => STAGES.find((x) => x.key === s)?.label ?? "Stage unknown";
export const isStage = (s: unknown): s is Stage => typeof s === "string" && stageRank(s) >= 0;

/** Minimum valuation choices in US dollars. */
export const VALUATIONS = [100e6, 250e6, 500e6, 1e9, 2e9, 5e9, 10e9] as const;

export function formatUsd(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  if (n >= 1e9) return `$${+(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `$${Math.round(n / 1e6)}M`;
  return `$${Math.round(n / 1e3)}K`;
}

export interface ScoutCriteria {
  /** Minimum funding stage, or null to not use stage. */
  minStage: Stage | null;
  /** Minimum valuation in US dollars, or null to not use valuation. */
  minValuation: number | null;
}

/** A company qualifies if it meets at least one criterion in use: stage at or past the minimum, or valuation at or above it. */
export function qualifies(c: ScoutCriteria, stage: string | null, valuation: number | null) {
  const byStage = c.minStage !== null && stageRank(stage) >= stageRank(c.minStage);
  const byValuation = c.minValuation !== null && valuation !== null && valuation >= c.minValuation;
  return byStage || byValuation;
}

export function describeCriteria(c: ScoutCriteria) {
  const parts = [
    c.minStage && (c.minStage === "public" ? "public companies" : `${stageLabel(c.minStage)} or later`),
    c.minValuation !== null && `valued at ${formatUsd(c.minValuation)} or more`,
  ].filter(Boolean);
  return parts.join(", or ");
}
