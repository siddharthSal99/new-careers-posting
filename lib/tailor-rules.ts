// Rules for applying suggested edits to a LaTeX resume. No server-only imports: the browser uses these
// too, to re-check an edit the user changes by hand before building the PDF.

export interface TailorEdit {
  id: string;
  kind: "summary" | "bullet" | "skills" | "cut" | "other";
  /** Where `original` starts in the .tex source. */
  index: number;
  /** The exact text being replaced. */
  original: string;
  replacement: string;
  reason: string;
  /** The resume line or note that supports the change. */
  evidence: string;
  /** Inferred rather than directly stated: the user must confirm it's true before accepting. */
  needsConfirmation: boolean;
  /** Something the app changed or noticed, e.g. escaped special characters. */
  note?: string;
}

// Commands that do more than format text (file access, definitions, raw PDF output). Never allowed in an edit.
const FORBIDDEN = /\\(input|include|write|immediate|openout|openin|read|catcode|def|edef|gdef|xdef|let|newcommand|renewcommand|providecommand|usepackage|RequirePackage|documentclass|special|directlua|csname|expandafter|newwrite|newread|pdfobj|pdfliteral|pdfximage|includegraphics|loop|jobname)(?![A-Za-z])/;

/** Net unescaped "{" minus "}" in a snippet. */
function braceBalance(s: string) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "\\") {
      i++;
      continue;
    }
    if (s[i] === "{") n++;
    else if (s[i] === "}") n--;
  }
  return n;
}

/** True if the snippet has `ch` without a backslash before it. */
function hasBare(s: string, ch: string) {
  return new RegExp(`(^|[^\\\\])\\${ch}`).test(s);
}

/**
 * Checks (and where safe, fixes) a replacement for a given original snippet.
 * Returns the replacement to use and any note, or an error if it can't be used.
 */
export function checkReplacement(original: string, replacement: string): { ok: true; replacement: string; note?: string } | { ok: false; error: string } {
  const bad = FORBIDDEN.exec(replacement);
  if (bad && !original.includes(bad[0])) return { ok: false, error: `Uses \\${bad[1]}, which isn't allowed in an edit.` };
  if (braceBalance(replacement) !== braceBalance(original)) return { ok: false, error: "Its { } braces don't balance the same way as the original text." };
  // Escape LaTeX special characters the model left bare, unless the original uses that character bare on purpose
  // (e.g. & between table columns).
  let fixed = replacement;
  const escaped: string[] = [];
  for (const ch of ["&", "%", "$", "#", "_"]) {
    if (hasBare(fixed, ch) && !hasBare(original, ch)) {
      fixed = fixed.replace(new RegExp(`(^|[^\\\\])\\${ch}`, "g"), `$1\\${ch}`);
      escaped.push(ch);
    }
  }
  return { ok: true, replacement: fixed, note: escaped.length ? `Escaped ${escaped.join(" ")} for LaTeX.` : undefined };
}

/** Applies accepted edits to the source. Each must still match its original text at its position. */
export function applyEdits(tex: string, edits: { index: number; original: string; replacement: string }[]): { ok: true; tex: string } | { ok: false; error: string } {
  const sorted = [...edits].sort((a, b) => b.index - a.index);
  // Check every edit against the untouched source first.
  let lastStart = Infinity;
  for (const e of sorted) {
    if (tex.slice(e.index, e.index + e.original.length) !== e.original) return { ok: false, error: "An edit no longer matches your .tex. Re-run the suggestions." };
    if (e.index + e.original.length > lastStart) return { ok: false, error: "Two accepted edits overlap." };
    lastStart = e.index;
  }
  // Apply from the end, so earlier positions stay valid.
  let out = tex;
  for (const e of sorted) out = out.slice(0, e.index) + e.replacement + out.slice(e.index + e.original.length);
  return { ok: true, tex: out };
}

/** Rough visible text of a LaTeX snippet, for estimating how much longer an edit makes the resume. */
export function visibleLength(s: string) {
  return s
    .replace(/%.*$/gm, "")
    .replace(/\\[A-Za-z]+\*?/g, "")
    .replace(/[{}\\]/g, "")
    .replace(/\s+/g, " ")
    .trim().length;
}

/** A short fingerprint of the .tex, to tell when saved suggestions were made for a different version. */
export function hashTex(tex: string) {
  let h = 0;
  for (let i = 0; i < tex.length; i++) h = (Math.imul(31, h) + tex.charCodeAt(i)) | 0;
  return String(h >>> 0);
}
