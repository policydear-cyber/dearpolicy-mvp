/**
 * The invited list for invite-only sign-up, kept in the database (sql/signup-invites.sql) and managed from the admin
 * console (/admin/invites). lib/auth/signup-gate.ts reads it alongside DEARPOLICY_INVITED_EMAILS.
 *
 * Called only after the admin allow-list check (page) or isAdminUser (server actions). Runs on the trusted server
 * connection. Every change is recorded (telemetry always; admin_audit_log when applied) with pseudonymised references
 * only, never the address.
 */
import { randomUUID } from "node:crypto";
import { pool, query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { currentSignupMode } from "@/lib/auth/current-signup-mode";
import { invitedEntries, isPublicMailDomain, isPublicSuffixLike, type SignupMode } from "@/lib/auth/signup-gate";
import { pseudonymizeId, recordEvent } from "@/lib/telemetry";
import type { AdminUser } from "@/lib/admin/access";

export const MAX_PER_PASTE = 2000;

export type StoredInvite = {
  entry: string;
  domain: boolean;
  addedAt: string;
  removedAt: string | null;
  /** Exact address: whether an account with it exists. Domain: how many accounts at it. Null when sign-ins can't be read. */
  accounts: number | null;
  /** Exact address: the household it belongs to, if any. */
  householdId: string | null;
};

export type InvitesView = {
  mode: SignupMode;
  /** Entries in DEARPOLICY_INVITED_EMAILS (Vercel). Shown read-only. */
  vercelEntries: string[];
  /** False until the first invite is added (that creates the table). */
  stored: boolean;
  /** Newest 1,000 entries for the page; activeTotal counts every current invite. */
  invites: StoredInvite[];
  activeTotal: number;
};

/** "Person@Example.com " -> "person@example.com"; "@Example.com" -> "@example.com"; anything else -> null. */
export function normaliseInviteEntry(raw: unknown): string | null {
  const e = String(raw ?? "").trim().toLowerCase();
  if (e.length > 254) return null;
  return /^([^\s@,;]+)?@[^\s@,;]+\.[^\s@,;]+$/.test(e) ? e : null;
}

/**
 * The invite list's table, as sql/signup-invites.sql (scripts/admin/invites-test.ts checks the two match). The first
 * invite an admin adds creates it, so inviting needs no database step from anyone; a page view never does (it only
 * reads). Additive and idempotent, under an advisory lock, the way lib/ai/ledger.ts sets up model_usage.
 */
export const SIGNUP_INVITES_DDL = `CREATE TABLE IF NOT EXISTS signup_invites (
  entry text PRIMARY KEY CHECK (entry = lower(entry) AND entry ~ '^([^\\s@,;]+)?@[^\\s@,;]+\\.[^\\s@,;]+$'),
  added_at timestamptz NOT NULL DEFAULT now(),
  added_by_ref text,
  removed_at timestamptz
);
ALTER TABLE signup_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS signup_invites_no_client_access ON signup_invites;
CREATE POLICY signup_invites_no_client_access ON signup_invites FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
REVOKE ALL ON signup_invites FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON signup_invites FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON signup_invites FROM authenticated'; END IF;
END $$;`;

async function ensureInviteTable(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(73499407)");
    await client.query(SIGNUP_INVITES_DDL);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function tablePresent(): Promise<boolean> {
  const { rows } = await query<{ present: boolean }>(`SELECT to_regclass('public.signup_invites') IS NOT NULL AS present`);
  return rows[0]?.present === true;
}

async function authUsersPresent(): Promise<boolean> {
  const { rows } = await query<{ present: boolean }>(`SELECT to_regclass('auth.users') IS NOT NULL AS present`).catch(() => ({ rows: [] as { present: boolean }[] }));
  return rows[0]?.present === true;
}

export async function readInvites(env: Record<string, string | undefined> = process.env): Promise<InvitesView> {
  const view: InvitesView = { mode: (await currentSignupMode(env)).mode, vercelEntries: invitedEntries(env), stored: false, invites: [], activeTotal: 0 };
  if (!(await tablePresent())) return view;
  view.stored = true;
  const total = await query<{ n: string }>(`SELECT count(*)::text AS n FROM signup_invites WHERE removed_at IS NULL`);
  view.activeTotal = Number(total.rows[0]?.n ?? 0);
  const auth = await authUsersPresent();
  const { rows } = await query<{ entry: string; added_at: string; removed_at: string | null; accounts: string | null; household_id: string | null }>(
    `SELECT i.entry, i.added_at::text AS added_at, i.removed_at::text AS removed_at,
            ${auth ? `(SELECT count(*) FROM auth.users u WHERE CASE WHEN left(i.entry, 1) = '@' THEN lower(u.email) LIKE '%' || i.entry ELSE lower(u.email) = i.entry END)::text` : "NULL"} AS accounts,
            ${auth ? `(SELECT hm.household_id::text FROM auth.users u JOIN household_members hm ON hm.user_id = u.id
                        JOIN accounts a ON a.id = hm.household_id AND ${activePredicate("a")}
                        WHERE left(i.entry, 1) <> '@' AND lower(u.email) = i.entry ORDER BY hm.created_at LIMIT 1)` : "NULL"} AS household_id
       FROM signup_invites i
      ORDER BY (i.removed_at IS NULL) DESC, i.added_at DESC
      LIMIT 1000`);
  view.invites = rows.map((r) => ({
    entry: r.entry, domain: r.entry.startsWith("@"), addedAt: r.added_at, removedAt: r.removed_at,
    accounts: r.accounts == null ? null : Number(r.accounts), householdId: r.household_id,
  }));
  return view;
}

export type InviteChange = { ok: true; message: string } | { ok: false; reason: string };

export async function addInvites(raw: string, admin: AdminUser): Promise<InviteChange> {
  const parts = String(raw ?? "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { ok: false, reason: "Type an email address." };
  // No limit on how many people can be invited; one paste is capped only so a single request stays small.
  if (parts.length > MAX_PER_PASTE) return { ok: false, reason: `Paste up to ${MAX_PER_PASTE.toLocaleString("en-GB")} addresses at a time, then add the rest.` };
  const entries = parts.map(normaliseInviteEntry);
  const bad = parts.filter((_, i) => !entries[i]);
  if (bad.length) return { ok: false, reason: `Not an email address: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? "…" : ""}` };
  const open = (entries as string[]).filter((e) => e.startsWith("@") && isPublicMailDomain(e));
  if (open.length) return { ok: false, reason: `${open[0]} is a public email service, so inviting it would let anyone in. Invite the person’s full address instead.` };
  const shared = (entries as string[]).filter((e) => e.startsWith("@") && isPublicSuffixLike(e));
  if (shared.length) return { ok: false, reason: `${shared[0]} isn’t one company’s domain, so inviting it would let too many people in. Use the company’s own domain, like @company.com.sg.` };
  const unique = [...new Set(entries as string[])];
  let already = 0;
  try {
    if (!(await tablePresent())) await ensureInviteTable();
    const { rows } = await query<{ n: string }>(`SELECT count(*)::text AS n FROM signup_invites WHERE removed_at IS NULL AND entry = ANY($1::text[])`, [unique]);
    already = Number(rows[0]?.n ?? 0);
    await query(
      `INSERT INTO signup_invites(entry, added_by_ref) SELECT e, $2 FROM unnest($1::text[]) AS e
       ON CONFLICT (entry) DO UPDATE SET removed_at = NULL, added_at = CASE WHEN signup_invites.removed_at IS NULL THEN signup_invites.added_at ELSE now() END, added_by_ref = EXCLUDED.added_by_ref`,
      [unique, pseudonymizeId(admin.id)]);
  } catch {
    await audit(admin, "add_invite", "failed", unique.length);
    return { ok: false, reason: "Couldn’t save just now. Try again." };
  }
  await audit(admin, "add_invite", "completed", unique.length);
  const added = unique.length - already;
  if (unique.length === 1) return { ok: true, message: already ? `${unique[0]} was already invited.` : `${unique[0]} is invited.` };
  const tail = already ? ` ${already.toLocaleString("en-GB")} ${already === 1 ? "was" : "were"} already invited.` : "";
  return { ok: true, message: `${added.toLocaleString("en-GB")} invited.${tail}` };
}

export async function removeInvite(raw: string, admin: AdminUser): Promise<InviteChange> {
  const e = normaliseInviteEntry(raw);
  if (!e) return { ok: false, reason: "Not an email address." };
  try {
    const { rowCount } = await query(`UPDATE signup_invites SET removed_at = now() WHERE entry = $1 AND removed_at IS NULL`, [e]);
    await audit(admin, "remove_invite", rowCount ? "completed" : "refused", rowCount ?? 0);
    return rowCount ? { ok: true, message: `${e} is no longer invited.` } : { ok: false, reason: "That address isn’t on the list." };
  } catch {
    await audit(admin, "remove_invite", "failed", 0);
    return { ok: false, reason: "Couldn’t save just now. Try again." };
  }
}

export async function audit(admin: AdminUser, action: string, outcome: string, count: number) {
  const adminRef = pseudonymizeId(admin.id);
  await recordEvent({
    name: `admin.${action}`, correlationId: randomUUID(), status: outcome === "completed" ? "success" : outcome === "refused" ? "cancelled" : "failure",
    extra: { outcome, adminRef, count },
  }).catch(() => undefined);
  await query(`INSERT INTO admin_audit_log(action, admin_ref, target_ref, outcome, detail) VALUES ($1, $2, NULL, $3, $4::jsonb)`,
    [action, adminRef, outcome, JSON.stringify({ count })]).catch(() => undefined);
}
