-- Site switches the owner changes from the admin console (/admin/settings) instead of a Vercel setting and redeploy.
-- One row per switch. Today only signup_mode ('open' or 'invite'), read by lib/auth/signup-gate.ts: a row here wins over
-- DEARPOLICY_SIGNUP_MODE, which stays the fallback while there is no row (or no table).
-- updated_by_ref is the pseudonymised admin id, never an email. Additive and idempotent; the app creates it itself the
-- first time an admin changes a switch (lib/admin/site-switches.ts), so applying this file by hand is optional.
CREATE TABLE IF NOT EXISTS site_settings (
  key text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  value text NOT NULL CHECK (key <> 'signup_mode' OR value IN ('open', 'invite')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by_ref text
);
-- Service-only, like every other infrastructure table (sql/infrastructure-rls.sql).
ALTER TABLE site_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS site_settings_no_client_access ON site_settings;
CREATE POLICY site_settings_no_client_access ON site_settings FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
REVOKE ALL ON site_settings FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON site_settings FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON site_settings FROM authenticated'; END IF;
END $$;
