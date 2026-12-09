import { runWeeklyScouts } from "@/lib/scout";

export const dynamic = "force-dynamic";
// Each user's scan is a few web searches with Claude; finding job boards for the results takes a little longer.
export const maxDuration = 300;

/** Runs daily; each user's scan only runs when their weekly scan is on and due (see runWeeklyScouts). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await runWeeklyScouts());
}
