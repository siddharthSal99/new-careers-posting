import { isPublicHttpUrl } from "./ats/detect";
import { db } from "./db";

/** A company kept on the Companies page by its careers page only: its board isn't supported, so it isn't checked for jobs. */
export interface SavedCompany {
  id: number;
  name: string;
  careersUrl: string;
  createdAt: Date;
}

/** "acme.com/careers" -> "https://acme.com/careers"; null for anything that isn't a public web address. */
export function normalizeCareersUrl(raw: string): string | null {
  const s = raw.trim().slice(0, 500);
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return isPublicHttpUrl(u) ? u.href : null;
  } catch {
    return null;
  }
}

/** "https://www.acme.com/careers" -> "Acme": a starting point for the name when none was given. */
export function nameFromUrl(url: string): string {
  const host = new URL(url).hostname.replace(/^(www|careers|jobs)\./, "");
  const base = host.split(".")[0] ?? host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export async function listSavedCompanies(userId: number): Promise<SavedCompany[]> {
  const sql = await db();
  const rows = await sql`select id, name, careers_url, created_at from saved_companies where user_id = ${userId} order by lower(name)`;
  return rows.map((r) => ({ id: r.id, name: r.name, careersUrl: r.careers_url, createdAt: r.created_at }));
}

/** Saves (or renames, if the URL is already saved) a careers-page-only company. */
export async function saveCompany(userId: number, name: string, careersUrl: string) {
  const sql = await db();
  await sql`
    insert into saved_companies (user_id, name, careers_url) values (${userId}, ${name}, ${careersUrl})
    on conflict (user_id, careers_url) do update set name = excluded.name`;
}

export async function renameSavedCompany(userId: number, id: number, name: string) {
  const sql = await db();
  await sql`update saved_companies set name = ${name} where id = ${id} and user_id = ${userId}`;
}

export async function deleteSavedCompany(userId: number, id: number) {
  const sql = await db();
  await sql`delete from saved_companies where id = ${id} and user_id = ${userId}`;
}
