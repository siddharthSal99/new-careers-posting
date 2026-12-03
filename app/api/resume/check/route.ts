import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { keywordCoverage } from "@/lib/keywords";
import { extractResume, looksLikePdf, MAX_RESUME_BYTES } from "@/lib/resume-pdf";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Checks a tailored PDF built in the browser: the same readability checks as an uploaded resume, its page
 * count, and posting-keyword coverage compared with the current resume. Nothing is stored.
 * Multipart fields: "file" (the PDF), "keywords" (JSON array of strings).
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Log in again." }, { status: 401 });
  let file: File | null = null;
  let keywords: string[] = [];
  try {
    const form = await req.formData();
    const f = form.get("file");
    file = f instanceof File ? f : null;
    const k = JSON.parse(String(form.get("keywords") ?? "[]"));
    if (Array.isArray(k)) keywords = k.filter((x): x is string => typeof x === "string").slice(0, 30);
  } catch {
    return Response.json({ error: "Couldn't read the request." }, { status: 400 });
  }
  if (!file || file.size > MAX_RESUME_BYTES) return Response.json({ error: "Missing or oversized PDF." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikePdf(bytes)) return Response.json({ error: "That isn't a PDF." }, { status: 400 });

  const sql = await db();
  const [u] = await sql`select resume, resume_pdf_pages from users where id = ${user.id}`;
  try {
    const tailored = await extractResume(bytes);
    return Response.json({
      pages: tailored.pages,
      basePages: u?.resume_pdf_pages ?? null,
      checks: tailored.checks,
      coverageBefore: keywordCoverage(u?.resume ?? "", keywords),
      coverageAfter: keywordCoverage(tailored.text, keywords),
    });
  } catch (e) {
    return Response.json({ error: `Couldn't read the built PDF: ${(e as Error).message.slice(0, 120)}` }, { status: 400 });
  }
}
