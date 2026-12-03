import { currentUser } from "@/lib/auth";
import { getResumeTex, MAX_TEX_BYTES, saveResumeTex, texProblem } from "@/lib/resume";

export const dynamic = "force-dynamic";

/** Upload the resume's LaTeX source (multipart field "file"). Used to build tailored PDFs. */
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
  if (!file) return Response.json({ error: "Choose a .tex file." }, { status: 400 });
  if (file.size > MAX_TEX_BYTES) return Response.json({ error: "That file is over 300 KB, which is very large for a resume's .tex." }, { status: 400 });
  let tex: string;
  try {
    tex = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    return Response.json({ error: "That file isn't UTF-8 text. Upload the .tex source, not the PDF." }, { status: 400 });
  }
  const problem = texProblem(tex);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  await saveResumeTex(user.id, file.name || "resume.tex", tex);
  return Response.json({ ok: true });
}

/** Download the uploaded .tex. */
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const tex = await getResumeTex(user.id);
  if (!tex) return new Response("No .tex uploaded", { status: 404 });
  return new Response(tex.tex, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${tex.name.replace(/[^\w.-]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
