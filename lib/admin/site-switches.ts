/**
 * Site switches the owner changes from the admin console (/admin/settings) instead of a Vercel setting and redeploy.
 * Today: the sign-up mode (open or invite only), kept in site_settings (sql/site-settings.sql) and read by
 * lib/auth/signup-gate.ts, where a stored switch wins over DEARPOLICY_SIGNUP_MODE.
 *
 * Called only after isAdminUser (server action). Runs on the trusted server connection. The table is created the first
 * time a switch is changed (as lib/admin/invites.ts does for the invite list); a page view never runs DDL. Every change
 * is recorded (telemetry always; admin_audit_log when applied) with pseudonymised references only.
 */
import { pool, query } from "@/lib/db/client";
import type { SignupMode } from "@/lib/auth/signup-gate";
import { pseudonymizeId } from "@/lib/telemetry";
import { audit } from "@/lib/admin/invites";
import type { AdminUser } from "@/lib/admin/access";

/** The switches' table, as sql/site-settings.sql (scripts/admin/site-switches-test.ts checks the two match). */
export const SITE_SETTINGS_DDL = `CREATE TABLE IF NOT EXISTS site_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  value text NOT NULL CHECK (key <> 'signup_mode' OR value IN ('open', 'invite')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_ref text
);
ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS site_settings_no_client_access ON site_settings;
CREATE POLICY site_settings_no_client_access ON site_settings FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
REVOKE ALL ON site_settings FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON site_settings FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON site_settings FROM authenticated'; END IF;
END $$;`;

async function ensureSiteSettingsTable(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(73499408)");
    await client.query(SITE_SETTINGS_DDL);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export type SwitchChange = { ok: true; message: string } | { ok: false; reason: string };

/** Sets the sign-up mode for the whole site. Takes effect on the next sign-up, with no redeploy. */
export async function setSignupMode(raw: unknown, admin: AdminUser): Promise<SwitchChange> {
  const mode: SignupMode | null = raw === "open" ? "open" : raw === "invite" ? "invite" : null;
  if (!mode) return { ok: false, reason: "Choose open or invite only." };
  try {
    const { rows } = await query<{ present: boolean }>(`SELECT to_regclass('public.site_settings') IS NOT NULL AS present`);
    if (rows[0]?.present !== true) await ensureSiteSettingsTable();
    await query(
      `INSERT INTO site_settings(key, value, updated_by_ref) VALUES ('signup_mode', $1, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by_ref = EXCLUDED.updated_by_ref`,
      [mode, pseudonymizeId(admin.id)]);
  } catch {
    await audit(admin, `set_signup_mode_${mode}`, "failed", 0);
    return { ok: false, reason: "Couldn’t save just now. Nothing changed. Try again." };
  }
  await audit(admin, `set_signup_mode_${mode}`, "completed", 1);
  return { ok: true, message: mode === "invite" ? "Sign-up is now invite only." : "Sign-up is now open to anyone." };
}
