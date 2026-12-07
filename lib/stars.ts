import { db } from "./db";

/**
 * Stars or unstars a job for a user. Only jobs on boards the user tracks can be starred.
 * Returns false if the job isn't one of theirs.
 */
export async function setStarred(userId: number, jobId: number, starred: boolean): Promise<boolean> {
  const sql = await db();
  const [ok] = await sql`
    select 1 from jobs j join subscriptions s on s.company_id = j.company_id and s.user_id = ${userId}
    where j.id = ${jobId}`;
  if (!ok) return false;
  if (starred) {
    await sql`
      insert into user_jobs (user_id, job_id, starred_at) values (${userId}, ${jobId}, now())
      on conflict (user_id, job_id) do update set starred_at = coalesce(user_jobs.starred_at, now())`;
  } else {
    await sql`update user_jobs set starred_at = null where user_id = ${userId} and job_id = ${jobId}`;
  }
  return true;
}

export interface StarredJob {
  id: number;
  subscriptionId: number;
  company: string;
  title: string;
  department: string | null;
  location: string;
  postedAt: Date | null;
  firstSeenAt: Date;
  removedAt: Date | null;
  starredAt: Date;
  score: number | null;
  verdict: string | null;
  reason: string | null;
  blockers: string[] | null;
}

/** A user's starred jobs on boards they still track, open or closed, most recently starred first. */
export async function listStarred(userId: number): Promise<StarredJob[]> {
  const sql = await db();
  const rows = await sql`
    select j.id, s.id as sub_id, s.name as company, j.title, j.department, j.location, j.posted_at, j.first_seen_at,
           j.removed_at, uj.starred_at, uj.score, uj.verdict, uj.reason, uj.blockers
    from user_jobs uj
    join jobs j on j.id = uj.job_id
    join subscriptions s on s.company_id = j.company_id and s.user_id = ${userId}
    where uj.user_id = ${userId} and uj.starred_at is not null
    order by uj.starred_at desc`;
  return rows.map((r) => ({
    id: r.id,
    subscriptionId: r.sub_id,
    company: r.company,
    title: r.title,
    department: r.department,
    location: r.location,
    postedAt: r.posted_at,
    firstSeenAt: r.first_seen_at,
    removedAt: r.removed_at,
    starredAt: r.starred_at,
    score: r.score,
    verdict: r.verdict,
    reason: r.reason,
    blockers: r.blockers,
  }));
}
