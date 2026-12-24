-- Invite-only sign-up list kept in the database, so the admin console (/admin/invites) can add and remove invited
-- addresses without a Vercel change and redeploy. Read by lib/auth/signup-gate.ts alongside DEARPOLICY_INVITED_EMAILS
-- (which keeps working) and pending in-app household invitations. It only matters while DEARPOLICY_SIGNUP_MODE=invite.
--
-- entry: a lower-case email address, or "@domain" for every address at that domain (as in DEARPOLICY_INVITED_EMAILS).
-- A removed entry keeps its row with removed_at set, so the list shows who was removed; adding it again clears it.
-- added_by_ref is the pseudonymised admin id, never an email. Additive and idempotent; the app works without it
-- (the first invite added in /admin/invites creates it; until then the gate reads only the Vercel list and household invitations).
CREATE TABLE IF NOT EXISTS signup_invites (
  entry text PRIMARY KEY CHECK (entry = lower(entry) AND entry ~ '^([^\s@,;]+)?@[^\s@,;]+\.[^\s@,;]+$'),
  added_at timestamptz NOT NULL DEFAULT now(),
  added_by_ref text,
  removed_at timestamptz
);
-- Service-only, like every other infrastructure table (sql/infrastructure-rls.sql).
ALTER TABLE signup_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS signup_invites_no_client_access ON signup_invites;
CREATE POLICY signup_invites_no_client_access ON signup_invites FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
REVOKE ALL ON signup_invites FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON signup_invites FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON signup_invites FROM authenticated'; END IF;
END $$;
