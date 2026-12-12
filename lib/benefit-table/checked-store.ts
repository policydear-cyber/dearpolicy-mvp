import { isDeepStrictEqual } from "node:util";
import type { CheckedReading } from "./check";
import { activePredicate } from "@/lib/lifecycle/scopes";

/**
 * A document's checked reading kept in the database (sql/benefit-checked-readings.sql), so a new server instance does not
 * work it out again. The memory service.ts already keeps (checkedCache) lives in one instance; this is the same answer shared.
 *
 * It cannot be stale, only absent: a row is used only when its key (a hash of everything the check came from, as service.ts
 * checkKey computes it) and its build (the deploy whose code worked it out) equal what this server computes now. Everything
 * here is best effort: a missing table, a failed query or a row that does not look right is ignored, and the check is worked
 * out as it always was.
 */

type Row = Record<string, unknown>;
type Db = (sql: string, params: unknown[]) => Promise<Row[]>;

/** The deploy this code runs as; with none (tests, a laptop) nothing is read or written, so a stored check is never used by
 * code it was not worked out by. */
export function buildId(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.VERCEL_DEPLOYMENT_ID?.trim();
  return id ? id.slice(0, 200) : null;
}

/** After a failed lookup (the table is not there yet, the database is busy) the store is left alone for a while, so a missing
 * table costs one failed query a minute and not one on every load. */
const RETRY_AFTER_MS = 60_000;
let pausedUntil = 0;
export function storeAvailable(now = Date.now()): boolean { return now >= pausedUntil; }
export function pauseStore(now = Date.now()): void { pausedUntil = now + RETRY_AFTER_MS; }
export function resumeStore(): void { pausedUntil = 0; }

/** The stored checks for these documents whose key and build are the ones asked for. Throws nothing: [] when it cannot say. */
export async function readChecked(db: Db, accountId: string, build: string, wanted: Map<string, string>): Promise<Map<string, CheckedReading>> {
  const found = new Map<string, CheckedReading>();
  if (wanted.size === 0) return found;
  try {
    const rows = await db(
      "SELECT policy_id, check_key, checked FROM benefit_checked_readings WHERE account_id=$1 AND build=$2 AND policy_id = ANY($3::uuid[])",
      [accountId, build, [...wanted.keys()]]);
    for (const r of rows) {
      const id = String(r.policy_id);
      if (wanted.get(id) !== String(r.check_key)) continue;
      const checked = (typeof r.checked === "string" ? JSON.parse(r.checked) : r.checked) as CheckedReading | null;
      if (!checked || typeof checked !== "object" || checked.documentId !== id) continue;
      found.set(id, checked);
    }
  } catch { pauseStore(); return new Map(); }
  return found;
}

/** Why a check would not be kept (writeChecked keeps only what JSON gives back unchanged), as a word and never its content:
 * "nul" (a NUL character jsonb cannot hold), "undefined" (a value JSON drops), "number" (NaN, an infinity or minus zero),
 * "other" (anything else JSON changes), or "ok". For measuring only (service.ts load marks). */
export function storableKind(checked: unknown): "ok" | "nul" | "undefined" | "number" | "other" {
  try {
    const json = JSON.stringify(checked);
    if (json.includes("\\u0000")) return "nul";
    if (isDeepStrictEqual(JSON.parse(json), checked)) return "ok";
  } catch { return "other"; }
  let undef = false, number = false;
  const walk = (v: unknown): void => {
    if (v === undefined) { undef = true; return; }
    if (typeof v === "number") { if (!Number.isFinite(v) || Object.is(v, -0)) number = true; return; }
    if (Array.isArray(v)) { for (const x of v) walk(x); return; }
    if (v && typeof v === "object") for (const x of Object.values(v as Record<string, unknown>)) walk(x);
  };
  walk(checked);
  return undef ? "undefined" : number ? "number" : "other";
}

/** Keeps these checks, only for a document that is still on file in this household (a document deleted and scrubbed since the load keeps nothing; the document's row is locked for the statement, so a delete in progress is waited for and then seen). Only a check that survives JSON unchanged is kept (nothing lost to undefined, NaN or a date), so what
 * is read back is exactly what was worked out. One statement; a failure pauses the store and is otherwise ignored. */
export async function writeChecked(db: Db, accountId: string, build: string, items: { policyId: string; key: string; checked: CheckedReading }[]): Promise<void> {
  const rows = items.flatMap((i) => {
    try {
      const copy = JSON.parse(JSON.stringify(i.checked));
      const json = JSON.stringify(i.checked);
      // jsonb cannot hold a NUL character: that one check is left out, so the rest of the load's checks are still stored.
      if (json.includes("\\u0000")) return [];
      return isDeepStrictEqual(copy, i.checked) ? [{ policy_id: i.policyId, check_key: i.key, checked: copy }] : [];
    } catch { return []; }
  });
  if (rows.length === 0) return;
  try {
    await db(
      `INSERT INTO benefit_checked_readings (policy_id, account_id, check_key, build, checked, stored_at)
       SELECT p.id, p.account_id, r->>'check_key', $3, r->'checked', now() FROM jsonb_array_elements($1::jsonb) r
         JOIN policies p ON p.id=(r->>'policy_id')::uuid AND p.account_id=$2::uuid AND ${activePredicate("p")}
         ORDER BY p.id FOR SHARE OF p
       ON CONFLICT (policy_id) DO UPDATE SET check_key=EXCLUDED.check_key, build=EXCLUDED.build, checked=EXCLUDED.checked, stored_at=now()
       WHERE benefit_checked_readings.account_id=EXCLUDED.account_id`,
      [JSON.stringify(rows), accountId, build]);
  } catch { pauseStore(); }
}
