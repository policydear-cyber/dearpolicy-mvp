/**
 * The invited list for invite-only sign-up, kept in the database (sql/signup-invites.sql) and managed from the admin
 * console (/admin/invites). lib/auth/signup-gate.ts reads it alongside DEARPOLICY_INVITED_EMAILS.
 *
 * Called only after the admin allow-list check (page) or isAdminUser (server actions). Runs on the trusted server
 * connection. Every change is recorded (telemetry always; admin_audit_log when applied) with pseudonymised references
 * only, never the address.
 */
import { randomUUID } from "node:crypto";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { invitedEntries, isPublicMailDomain, signupMode, type SignupMode } from "@/lib/auth/signup-gate";
import { pseudonymizeId, recordEvent } from "@/lib/telemetry";
import type { AdminUser } from "@/lib/admin/access";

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
  /** False until sql/signup-invites.sql is applied. */
  stored: boolean;
  invites: StoredInvite[];
};

/** "Person@Example.com " -> "person@example.com"; "@Example.com" -> "@example.com"; anything else -> null. */
export function normaliseInviteEntry(raw: unknown): string | null {
  const e = String(raw ?? "").trim().toLowerCase();
  if (e.length > 254) return null;
  return /^([^\s@,;]+)?@[^\s@,;]+\.[^\s@,;]+$/.test(e) ? e : null;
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
  const view: InvitesView = { mode: signupMode(env), vercelEntries: invitedEntries(env), stored: false, invites: [] };
  if (!(await tablePresent())) return view;
  view.stored = true;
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
  if (parts.length > 100) return { ok: false, reason: "Add up to 100 at a time." };
  const entries = parts.map(normaliseInviteEntry);
  const bad = parts.filter((_, i) => !entries[i]);
  if (bad.length) return { ok: false, reason: `Not an email address: ${bad.slice(0, 3).join(", ")}${bad.length > 3 ? "…" : ""}` };
  const open = (entries as string[]).filter((e) => e.startsWith("@") && isPublicMailDomain(e));
  if (open.length) return { ok: false, reason: `${open[0]} is a public email service, so inviting it would let anyone in. Invite the person’s full address instead.` };
  if (!(await tablePresent().catch(() => false))) return { ok: false, reason: "The invite list isn’t set up in the database yet." };
  const unique = [...new Set(entries as string[])];
  try {
    for (const e of unique) {
      await query(
        `INSERT INTO signup_invites(entry, added_by_ref) VALUES ($1, $2)
         ON CONFLICT (entry) DO UPDATE SET removed_at = NULL, added_at = CASE WHEN signup_invites.removed_at IS NULL THEN signup_invites.added_at ELSE now() END, added_by_ref = EXCLUDED.added_by_ref`,
        [e, pseudonymizeId(admin.id)]);
    }
  } catch {
    await audit(admin, "add_invite", "failed", unique.length);
    return { ok: false, reason: "Couldn’t save just now. Try again." };
  }
  await audit(admin, "add_invite", "completed", unique.length);
  return { ok: true, message: unique.length === 1 ? `${unique[0]} is invited.` : `${unique.length} invited.` };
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

async function audit(admin: AdminUser, action: string, outcome: string, count: number) {
  const adminRef = pseudonymizeId(admin.id);
  await recordEvent({
    name: `admin.${action}`, correlationId: randomUUID(), status: outcome === "completed" ? "success" : outcome === "refused" ? "cancelled" : "failure",
    extra: { outcome, adminRef, count },
  }).catch(() => undefined);
  await query(`INSERT INTO admin_audit_log(action, admin_ref, target_ref, outcome, detail) VALUES ($1, $2, NULL, $3, $4::jsonb)`,
    [action, adminRef, outcome, JSON.stringify({ count })]).catch(() => undefined);
}
