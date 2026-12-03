import { currentUser } from "@/lib/auth";
import { getResumePdf, saveResumePdf } from "@/lib/resume";
import { looksLikePdf, MAX_RESUME_BYTES } from "@/lib/resume-pdf";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Upload the resume PDF (multipart field "file"). The extracted text replaces the resume used everywhere. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Log in again." }, { status: 401 });
  let file: File | null = null;
  try {
    const f = (await req.formData()).get("file");
    file = f instanceof File ? f : null;
  } catch {
    return Response.json({ error: "Couldn't read the upload." }, { status: 400 });
  }
  if (!file) return Response.json({ error: "Choose a PDF file." }, { status: 400 });
  if (file.size > MAX_RESUME_BYTES) return Response.json({ error: "That PDF is over 4 MB. Export a smaller one (e.g. without high-resolution images)." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  // Check the file itself, not just its name or type.
  if (!looksLikePdf(bytes)) return Response.json({ error: "That file isn't a PDF." }, { status: 400 });
  try {
    const r = await saveResumePdf(user.id, file.name || "resume.pdf", bytes);
    return Response.json({ ok: true, words: r.text.split(/\s+/).filter(Boolean).length });
  } catch (e) {
    console.error(`resume upload failed for user ${user.id}:`, (e as Error).message);
    return Response.json({ error: `Couldn't read that PDF (${(e as Error).message.slice(0, 120)}). Is it password-protected or damaged?` }, { status: 400 });
  }
}

/** The user's own resume PDF, for the side-by-side preview. */
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const pdf = await getResumePdf(user.id);
  if (!pdf) return new Response("No resume uploaded", { status: 404 });
  return new Response(new Uint8Array(pdf.bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${pdf.name.replace(/[^\w.-]+/g, "_")}"`,
      "cache-control": "private, no-store",
      // Browsers show PDFs in their own isolated viewer; nosniff stops the file being treated as anything else.
      "x-content-type-options": "nosniff",
    },
  });
}
