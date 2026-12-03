import { getDocumentProxy } from "unpdf";

export const MAX_RESUME_BYTES = 4 * 1024 * 1024;

export interface ResumeCheck {
  level: "ok" | "warn" | "error";
  message: string;
}

export interface ExtractedResume {
  text: string;
  pages: number;
  checks: ResumeCheck[];
}

export function looksLikePdf(bytes: Uint8Array) {
  return bytes.length > 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
}

/**
 * Pulls the text layer out of a PDF the way application tracking systems do: in the PDF's own content
 * order, with no OCR and no AI. What comes out here is what a parser sees, so problems show up as-is
 * (e.g. two columns read across each other, text inside images missing).
 */
export async function extractResume(bytes: Uint8Array): Promise<ExtractedResume> {
  // The bundled PDF.js no longer compiles code from fonts (no eval / new Function), so parsing is data-only.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    let page = "";
    for (const item of content.items) {
      if (!("str" in item)) continue;
      page += item.str;
      if (item.hasEOL) page += "\n";
    }
    pages.push(page);
  }
  const text = pages
    .join("\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, pages: pdf.numPages, checks: checkResumeText(text, pdf.numPages) };
}

/** Free, deterministic checks on the extracted text for problems that trip up application systems. */
export function checkResumeText(text: string, pages: number): ResumeCheck[] {
  const out: ResumeCheck[] = [];
  const words = text.split(/\s+/).filter(Boolean);

  if (words.length < 30) {
    out.push({
      level: "error",
      message:
        words.length === 0
          ? "No text could be read. The PDF is probably a scanned image or exported as pictures, so application systems will see a blank resume. Export it from your editor as a PDF with selectable text."
          : `Only ${words.length} words could be read. Much of the resume may be images or outlined text that application systems can't read.`,
    });
    return out;
  }
  out.push({ level: "ok", message: `Read ${words.length} words across ${pages} page${pages === 1 ? "" : "s"}.` });

  const email = /[\w.+-]+@[\w-]+\.[\w.-]+/.exec(text);
  out.push(
    email
      ? { level: "ok", message: `Email found: ${email[0]}` }
      : { level: "warn", message: "No email address found in the text. If it's on the page, it may be in an image or a header that isn't part of the text layer." },
  );
  const phone = /(\+?\d[\d\s().-]{8,}\d)/.exec(text);
  out.push(
    phone
      ? { level: "ok", message: `Phone number found: ${phone[1].trim()}` }
      : { level: "warn", message: "No phone number found in the text." },
  );

  const sections: [string, RegExp][] = [
    ["Experience", /^\s*(work |professional )?experience\b|^\s*employment\b/im],
    ["Education", /^\s*education\b/im],
    ["Skills", /^\s*(technical )?skills\b/im],
  ];
  const missing = sections.filter(([, re]) => !re.test(text)).map(([n]) => n);
  out.push(
    missing.length
      ? { level: "warn", message: `No "${missing.join('", "')}" heading on a line of its own. Many systems look for standard section headings to split a resume.` }
      : { level: "ok", message: "Standard section headings found (Experience, Education, Skills)." },
  );

  const garbled = text.match(/[�-]/g)?.length ?? 0;
  if (garbled) out.push({ level: "error", message: `${garbled} character${garbled === 1 ? "" : "s"} couldn't be decoded (shown as � or blanks). Usually a font that isn't embedded properly; try re-exporting the PDF or a standard font.` });
  const ligatures = text.match(/[ﬀ-ﬆ]/g)?.length ?? 0;
  if (ligatures) out.push({ level: "warn", message: `${ligatures} ligature character${ligatures === 1 ? "" : "s"} (like "ﬁ" for "fi"), which can break keyword matching for words like "configured" or "workflow".` });
  const spaced = text.match(/\b(?:[A-Za-z] ){4,}[A-Za-z]\b/g);
  if (spaced) out.push({ level: "warn", message: `Letter-spaced text reads as separate letters, e.g. "${spaced[0]}". Systems won't match it as a word.` });
  const emptyLabels = text.split("\n").filter((l) => /^\s*[•◦▪‣\-*·]?\s*:\s+\S/.test(l));
  if (emptyLabels.length) {
    out.push({
      level: "warn",
      message: `${emptyLabels.length} line${emptyLabels.length === 1 ? " starts" : "s start"} with a bare ":", which usually means a bold title before it is missing from the text, e.g. "${emptyLabels[0].trim().slice(0, 60)}".`,
    });
  }
  return out;
}
