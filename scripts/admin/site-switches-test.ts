/**
 * Admin console: switching sign-up between open and invite only from Site settings (/admin/settings), stored in the
 * database (sql/site-settings.sql) with DEARPOLICY_SIGNUP_MODE as the fallback.
 *
 *   npm run -s admin:site-switches-test
 *
 * Offline: PGlite with the production schema, made-up addresses, no network, no keys. Covers:
 * - with nothing stored (no table, then no row) the Vercel setting decides, exactly as before;
 * - the first switch creates the table (same DDL as the sql file, service-only) and from then on the stored switch wins
 *   over the Vercel setting, both ways, for the sign-up gate itself and for the pages;
 * - a stored switch that can't be read is invite only (fails closed), and the gate never runs a failing statement;
 * - only "open" and "invite" are accepted, by the code and by the table; only admins can switch (server action);
 * - every switch is audited with pseudonymised references only.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

process.env.DEV_AUTH_ENABLED = "1";
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY|STRIPE/i.test(k)) delete process.env[k];
const ADMIN = { id: "71000000-0000-4000-8000-0000000000ab", email: "owner@example.com" };

let ready: Promise<import("@electric-sql/pglite").PGlite> | null = null;
async function database() {
  ready ??= (async () => {
    const { installDatabase } = await import("../r6/fixture");
    const db = await installDatabase();
    await db.exec(readFileSync(path.resolve("sql/admin-audit-log.sql"), "utf8")).catch(() => undefined);
    await db.exec(readFileSync(path.resolve("sql/signup-invites.sql"), "utf8"));
    return db;
  })();
  return ready;
}
const client = (db: import("@electric-sql/pglite").PGlite) => ({
  query: async (text: string, params: unknown[] = []) => { const r = await db.query(text, params); return { rows: r.rows as never[], rowCount: r.affectedRows ?? r.rows.length }; },
});
const OPEN = {} as Record<string, string | undefined>;
const INVITE = { DEARPOLICY_SIGNUP_MODE: "invite" } as Record<string, string | undefined>;
const strip = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").replace(/\s+/g, " ").trim();

test("nothing stored: the Vercel setting decides, as before, and a page view creates nothing", async () => {
  const db = await database();
  const { effectiveSignupMode, householdGate } = await import("@/lib/auth/signup-gate");
  const { currentSignupMode } = await import("@/lib/auth/current-signup-mode");
  const c = client(db);
  assert.deepEqual(await effectiveSignupMode(c, OPEN), { mode: "open", source: "vercel" });
  assert.deepEqual(await effectiveSignupMode(c, INVITE), { mode: "invite", source: "vercel" });
  assert.deepEqual(await currentSignupMode(INVITE), { mode: "invite", source: "vercel" });
  assert.equal(await householdGate("stranger@example.com", true, c, OPEN), "ok");
  assert.equal(await householdGate("stranger@example.com", true, c, INVITE), "not_invited");
  assert.equal(await effectiveSignupMode(null, INVITE).then((m) => m.mode), "invite", "no client: only the Vercel setting");
  assert.equal((await db.query<{ p: boolean }>("SELECT to_regclass('public.site_settings') IS NOT NULL AS p")).rows[0].p, false);
});

test("the first switch creates the table (as the sql file, service-only); the stored switch then wins both ways", async () => {
  const db = await database();
  const S = await import("@/lib/admin/site-switches");
  const { effectiveSignupMode, householdGate } = await import("@/lib/auth/signup-gate");
  const { currentSignupMode } = await import("@/lib/auth/current-signup-mode");
  const { siteSettings } = await import("@/lib/admin/settings");
  const c = client(db);
  assert.equal(strip(S.SITE_SETTINGS_DDL), strip(readFileSync("sql/site-settings.sql", "utf8")), "the code's DDL is the migration file's");

  assert.deepEqual(await S.setSignupMode("invite", ADMIN), { ok: true, message: "Sign-up is now invite only." });
  assert.equal((await db.query<{ r: boolean }>("SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'site_settings'")).rows[0].r, true, "created service-only, RLS on");
  assert.deepEqual(await effectiveSignupMode(c, OPEN), { mode: "invite", source: "admin" }, "stored invite wins over an open Vercel setting");
  assert.equal(await householdGate("stranger@example.com", true, c, OPEN), "not_invited", "the gate itself follows the switch");
  assert.deepEqual(await currentSignupMode(OPEN), { mode: "invite", source: "admin" }, "and so do the pages");
  const row = siteSettings(OPEN as NodeJS.ProcessEnv, await currentSignupMode(OPEN)).flatMap((g) => g.rows).find((r) => r.id === "signup")!;
  assert.equal(row.status, "Invite only");
  assert.deepEqual(row.control, { kind: "signup", mode: "invite" });
  assert.doesNotMatch(row.change, /Until you use it/, "once switched here, the page no longer says Vercel decides");
  assert.match(row.change, /DEARPOLICY_SIGNUP_MODE is ignored/, "and says the Vercel setting no longer counts");

  assert.deepEqual(await S.setSignupMode("open", ADMIN), { ok: true, message: "Sign-up is now open to anyone." });
  assert.deepEqual(await effectiveSignupMode(c, INVITE), { mode: "open", source: "admin" }, "stored open wins over an invite Vercel setting");
  assert.equal(await householdGate("stranger@example.com", true, c, INVITE), "ok");
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM site_settings")).rows[0].n, 1, "one row per switch");

  const audit = (await db.query<{ action: string; admin_ref: string; detail: unknown }>("SELECT action, admin_ref, detail FROM admin_audit_log WHERE action LIKE 'set_signup_mode_%' ORDER BY occurred_at")).rows;
  assert.deepEqual(audit.map((a) => a.action), ["set_signup_mode_invite", "set_signup_mode_open"]);
  assert.doesNotMatch(JSON.stringify(audit), /owner@example\.com|71000000-0000-4000-8000-0000000000ab/, "pseudonymised only");
  await S.setSignupMode("invite", ADMIN);
});

test("only open or invite; the table refuses anything else too", async () => {
  const db = await database();
  const S = await import("@/lib/admin/site-switches");
  for (const bad of ["", "closed", "OPEN", null, undefined, 1]) assert.equal((await S.setSignupMode(bad, ADMIN)).ok, false, String(bad));
  await assert.rejects(db.query("UPDATE site_settings SET value = 'closed' WHERE key = 'signup_mode'"));
  assert.equal((await db.query<{ value: string }>("SELECT value FROM site_settings WHERE key = 'signup_mode'")).rows[0].value, "invite", "a refused change leaves the switch as it was");
});

test("a stored switch that can't be read is invite only, and the gate runs no failing statement", async () => {
  const { effectiveSignupMode, householdGate } = await import("@/lib/auth/signup-gate");
  const broken = { query: async () => { throw new Error("connection lost"); } };
  assert.deepEqual(await effectiveSignupMode(broken, OPEN), { mode: "invite", source: "admin" }, "fails closed");
  assert.equal(await householdGate("stranger@example.com", true, broken, OPEN), "not_invited");
  const seen: string[] = [];
  const noTable = { query: async (text: string) => { seen.push(text); if (/to_regclass/.test(text)) return { rows: [{ present: false }] as never[], rowCount: 1 }; if (/site_settings|signup_invites/.test(text)) throw new Error("relation does not exist"); return { rows: [] as never[], rowCount: 0 }; } };
  assert.equal(await householdGate("stranger@example.com", true, noTable, OPEN), "ok");
  assert.equal(seen.some((t) => /from site_settings/.test(t)), false, "the table is never queried when it isn't there");
});

test("only admins can switch: the server action checks the allow-list itself; the page stays admin-only", () => {
  const src = readFileSync("app/admin/settings/actions.ts", "utf8");
  assert.match(src, /^"use server";/);
  assert.match(src, /export async function setSignupModeAction[\s\S]*?if \(!isAdminUser\(user\)\) return \{ result: \{ ok: false/);
  assert.match(readFileSync("app/admin/settings/page.tsx", "utf8"), /await requireAdminOrNotFound\(\)/);
  for (const f of ["app/api/auth/signup/route.ts", "app/api/auth/callback/route.ts", "app/signup/page.tsx", "lib/auth/signup-invited.ts", "app/admin/page.tsx"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /\bsignupMode\(\)/, `${f} reads the switch, not only the Vercel setting`);
  }
});


// Real local SQL control: the still-pending invite row can exist in a non-active account fixture. The production
// whole-household deletion currently cascades immediately; this is a defensive lifecycle-consistency regression.
test("only live invitations from active households count towards invite-only sign-up", async () => {
  const db = await database();
  const { householdGate, mayCreateHousehold } = await import("@/lib/auth/signup-gate");
  const c = client(db);
  const env = { ...INVITE, DEARPOLICY_INVITED_EMAILS: "" };
  const states = ["pending_deletion", "soft_deleted", "audit_tombstone", "active"] as const;
  const ids: string[] = [];
  const seeded = new Map<typeof states[number], { id: string; email: string }>();
  try {
    for (const state of states) {
      const id = randomUUID(), email = `synthetic-qa-${state}-${id}@example.test`;
      await db.query("INSERT INTO accounts(id,name,lifecycle_state) VALUES ($1,$2,$3)", [id, "Synthetic QA invitation", state]);
      ids.push(id);
      seeded.set(state, { id, email });
      await db.query("INSERT INTO household_invitations(household_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,'member',$3,$4,now()+interval '1 day')", [id, email.toUpperCase(), randomUUID(), randomUUID()]);
    }
    for (const state of states) {
      const { email } = seeded.get(state)!;
      const active = state === "active";
      assert.equal(await mayCreateHousehold(email, c, env), active, state);
      assert.equal(await householdGate(email, true, c, env), active ? "ok" : "not_invited", state);
      assert.equal(await householdGate(email, false, c, env), active ? "unproven" : "not_invited", state);
    }
    const inactive = seeded.get("soft_deleted")!, live = seeded.get("active")!;
    assert.equal(await householdGate(inactive.email, true, c, { ...env, DEARPOLICY_INVITED_EMAILS: inactive.email }), "ok", "independent allow list still qualifies");
    await db.query("INSERT INTO household_invitations(household_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,'member',$3,$4,now()+interval '1 day')", [live.id, inactive.email, randomUUID(), randomUUID()]);
    assert.equal(await householdGate(inactive.email, true, c, env), "ok", "another valid invitation still qualifies");
    await db.query("DELETE FROM accounts WHERE id=$1", [live.id]);
    assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM household_invitations WHERE household_id=$1", [live.id])).rows[0].n, 0, "hard deletion cascades");
    assert.equal(await householdGate(inactive.email, true, c, env), "not_invited", "inactive invitation alone again denied");
  } finally {
    for (const id of ids) await db.query("DELETE FROM accounts WHERE id=$1", [id]);
  }
});
