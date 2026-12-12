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
      const checked = unwrapped(typeof r.checked === "string" ? JSON.parse(r.checked) : r.checked) as CheckedReading | null;
      if (!checked || typeof checked !== "object" || checked.documentId !== id) continue;
      found.set(id, checked);
    }
  } catch { pauseStore(); return new Map(); }
  return found;
}

/** jsonb cannot hold a NUL character, and a check can carry one (measured on the live site, 12 Dec: one document's check
 * did, so it was worked out again on every load; check.ts marks a long list of table headings as cut short with one).
 * Such a check is kept with every NUL written as a stand-in character, in a
 * wrapper that says so ({ nulAs, checked }), and is given back with the NULs restored: what is read back is exactly what was
 * worked out. A check that already holds the stand-in character is not kept, as before. */
const NUL = "\u0000", STAND_IN = "\uE000";
/** Every string in a JSON value (keys too) with `from` written as `to`; a new value, the input untouched. */
function swapped(v: unknown, from: string, to: string): unknown {
  if (typeof v === "string") return v.includes(from) ? v.split(from).join(to) : v;
  if (Array.isArray(v)) return v.map((x) => swapped(x, from, to));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Row).map(([k, x]) => [swapped(k, from, to) as string, swapped(x, from, to)]));
  return v;
}
/** Whether any string in a JSON value (keys too) holds `ch`. */
function holds(v: unknown, ch: string): boolean {
  if (typeof v === "string") return v.includes(ch);
  if (Array.isArray(v)) return v.some((x) => holds(x, ch));
  if (v && typeof v === "object") return Object.entries(v as Row).some(([k, x]) => k.includes(ch) || holds(x, ch));
  return false;
}
/** What is stored for a check, or null when it cannot be kept and read back exactly. */
function storedForm(checked: unknown): unknown | null {
  try {
    const copy = JSON.parse(JSON.stringify(checked));
    if (!isDeepStrictEqual(copy, checked)) return null;
    if (!holds(copy, NUL)) return copy;
    if (holds(copy, STAND_IN)) return null;
    const wrapped = { nulAs: STAND_IN, checked: swapped(copy, NUL, STAND_IN) };
    return isDeepStrictEqual(unwrapped(JSON.parse(JSON.stringify(wrapped))), checked) ? wrapped : null;
  } catch { return null; }
}
/** A stored value as the check it holds: the wrapper's check with its NULs restored, or the value itself. */
function unwrapped(stored: unknown): unknown {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return stored;
  const o = stored as Row;
  // Only the one stand-in this code writes is undone: a row saying any other character is not a wrapper.
  if (o.nulAs !== STAND_IN || !("checked" in o) || "documentId" in o) return stored;
  return swapped(o.checked, STAND_IN, NUL);
}

/** Why a check would not be kept (writeChecked keeps only what JSON gives back unchanged), as a word and never its content:
 * "nul" (a NUL character together with the stand-in character it would be written as), "undefined" (a value JSON drops), "number" (NaN, an infinity or minus zero),
 * "other" (anything else JSON changes), or "ok". For measuring only (service.ts load marks). */
export function storableKind(checked: unknown): "ok" | "nul" | "undefined" | "number" | "other" {
  try {
    if (storedForm(checked) !== null) return "ok";
    if (holds(JSON.parse(JSON.stringify(checked)), NUL)) return "nul";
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

/** Keeps these checks, only for a document that is still on file in this household (a document deleted and scrubbed since the
 * load keeps nothing; the document's row is locked for the statement, so a delete in progress is waited for and then seen).
 * Only a check that can be read back exactly as it was worked out is kept (storedForm: nothing lost to undefined or NaN, a
 * NUL written as a stand-in). One statement; a failure pauses the store and is otherwise ignored. */
export async function writeChecked(db: Db, accountId: string, build: string, items: { policyId: string; key: string; checked: CheckedReading }[]): Promise<void> {
  const rows = items.flatMap((i) => {
    const stored = storedForm(i.checked);
    return stored === null ? [] : [{ policy_id: i.policyId, check_key: i.key, checked: stored }];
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
