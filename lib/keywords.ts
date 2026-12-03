/** Whether `term` appears in `text` as a whole word or phrase (case-insensitive), e.g. "go" doesn't match "good". */
export function wholeWordIn(text: string, term: string) {
  const t = term.toLowerCase().trim();
  if (!t) return false;
  const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(text);
}

/** How many of `keywords` appear in `text`, and which don't. */
export function keywordCoverage(text: string, keywords: string[]) {
  const missing = keywords.filter((k) => !wholeWordIn(text, k));
  return { found: keywords.length - missing.length, total: keywords.length, missing };
}
