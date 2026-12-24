/**
 * Admin console control pages: the invite list kept in the database (/admin/invites, sql/signup-invites.sql) and the
 * Site settings page (/admin/settings).
 *
 *   npm run -s admin:invites-test
 *
 * Offline: PGlite with the production schema, made-up addresses, no network, no keys. Covers:
 * - entries are normalised (case, spaces) and anything that isn't an address or "@domain" is refused, also by the table;
 * - adding, re-adding after removal and removing; a removed entry stays listed as removed;
 * - the sign-up gate: in invite mode an address (or its domain) on the stored list may make a household, a removed one
 *   may not; open mode is unchanged; without the table the gate still works (no failing statement in the transaction);
 * - only admins can change the list (the server actions check the allow-list themselves);
 * - Site settings works each status out from the app's own switches and never shows a secret's value.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";

process.env.DEV_AUTH_ENABLED = "1";
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY|STRIPE/i.test(k)) delete process.env[k];
const ADMIN = { id: "71000000-0000-4000-8000-0000000000aa", email: "owner@example.com" };

let ready: Promise<import("@electric-sql/pglite").PGlite> | null = null;
async function database(withTable = true) {
  ready ??= (async () => {
    const { installDatabase } = await import("../r6/fixture");
    const db = await installDatabase();
    await db.exec(readFileSync(path.resolve("sql/admin-audit-log.sql"), "utf8")).catch(() => undefined);
    if (withTable) await db.exec(readFileSync(path.resolve("sql/signup-invites.sql"), "utf8"));
    return db;
  })();
  return ready;
}
const client = (db: import("@electric-sql/pglite").PGlite) => ({
  query: async (text: string, params: unknown[] = []) => { const r = await db.query(text, params); return { rows: r.rows as never[], rowCount: r.affectedRows ?? r.rows.length }; },
});

test("entries are normalised; anything that isn't an address or @domain is refused", async () => {
  const { normaliseInviteEntry } = await import("@/lib/admin/invites");
  assert.equal(normaliseInviteEntry("  Aunt.May@Example.COM "), "aunt.may@example.com");
  assert.equal(normaliseInviteEntry("@Acme-Insure.com"), "@acme-insure.com");
  for (const bad of ["", "aunt", "aunt@", "@", "@localhost", "a b@example.com", "a@b@example.com", "x".repeat(250) + "@e.com"]) assert.equal(normaliseInviteEntry(bad), null, bad);
  const db = await database();
  await assert.rejects(db.query("INSERT INTO signup_invites(entry) VALUES ('Upper@Example.com')"), "the table refuses upper case too");
  await assert.rejects(db.query("INSERT INTO signup_invites(entry) VALUES ('not-an-address')"));
});

test("add, re-add and remove; removed entries stay listed as removed", async () => {
  await database();
  const I = await import("@/lib/admin/invites");
  const added = await I.addInvites(" Aunt.May@example.com, @acme-insure.com;aunt.may@example.com ", ADMIN);
  assert.deepEqual(added, { ok: true, message: "2 invited." }, "duplicates collapse");
  const refused = await I.addInvites("good@example.com, nope", ADMIN);
  assert.equal(refused.ok, false, "one bad entry refuses the whole batch");
  for (const open of ["@gmail.com", "@GMAIL.com", "@mail.yahoo.com", "@yahoo.co.uk", "@hotmail.sg", "@icloud.com"]) {
    const r = await I.addInvites(open, ADMIN);
    assert.equal(r.ok, false, `${open} is refused: it would invite anyone`);
  }
  assert.equal((await I.addInvites("friend@gmail.com", ADMIN)).ok, true, "a full address at a public service is fine");
  let view = await I.readInvites({ DEARPOLICY_SIGNUP_MODE: "invite", DEARPOLICY_INVITED_EMAILS: "Old@Example.org" });
  assert.equal(view.stored, true);
  assert.equal(view.mode, "invite");
  assert.deepEqual(view.vercelEntries, ["old@example.org"]);
  assert.deepEqual(view.invites.filter((i) => !i.removedAt).map((i) => i.entry).sort(), ["@acme-insure.com", "aunt.may@example.com", "friend@gmail.com"]);
  assert.equal(view.invites.every((i) => i.accounts === null), true, "no auth.users here: 'can't tell', never a made-up 'not yet'");
  assert.deepEqual(await I.removeInvite("AUNT.MAY@example.com", ADMIN), { ok: true, message: "aunt.may@example.com is no longer invited." });
  assert.equal((await I.removeInvite("aunt.may@example.com", ADMIN)).ok, false, "removing twice says it isn't on the list");
  view = await I.readInvites({});
  assert.equal(view.mode, "open");
  assert.ok(view.invites.find((i) => i.entry === "aunt.may@example.com")?.removedAt, "kept as removed");
  assert.equal((await I.addInvites("aunt.may@example.com", ADMIN)).ok, true);
  view = await I.readInvites({});
  assert.equal(view.invites.find((i) => i.entry === "aunt.may@example.com")?.removedAt, null, "adding again restores it");
});

test("the sign-up gate reads the stored list in invite mode only; removed entries don't count", async () => {
  const db = await database();
  const { householdGate } = await import("@/lib/auth/signup-gate");
  const I = await import("@/lib/admin/invites");
  const invite = { DEARPOLICY_SIGNUP_MODE: "invite" };
  const c = client(db);
  await I.addInvites("cousin@example.com", ADMIN);
  assert.equal(await householdGate("Cousin@Example.com", true, c, invite), "ok");
  assert.equal(await householdGate("cousin@example.com", false, c, invite), "unproven", "an invited address must still be proven");
  assert.equal(await householdGate("anyone@acme-insure.com", true, c, invite), "ok", "an @domain entry covers its addresses");
  assert.equal(await householdGate("anyone@sub.acme-insure.com", true, c, invite), "not_invited", "not a sub-domain");
  assert.equal(await householdGate("stranger@example.com", true, c, invite), "not_invited");
  await db.query("INSERT INTO signup_invites(entry) VALUES ('@gmail.com')");
  assert.equal(await householdGate("anyone@gmail.com", true, c, invite), "not_invited", "a public mail domain in the table never opens sign-up");
  assert.equal(await householdGate("friend@gmail.com", true, c, invite), "ok", "its invited full address still works");
  await db.query("INSERT INTO signup_invites(entry) VALUES ('@com.sg')");
  assert.equal(await householdGate("anyone@com.sg", true, c, invite), "not_invited", "a registry level in the table never opens sign-up");
  await I.removeInvite("cousin@example.com", ADMIN);
  assert.equal(await householdGate("cousin@example.com", true, c, invite), "not_invited", "a removed invite stops sign-up");
  assert.equal(await householdGate("stranger@example.com", false, c, {}), "ok", "open mode is unchanged");
  assert.equal(await householdGate("cousin@example.com", true, null, invite), "not_invited", "no database: fails closed");
});

test("without the table, the gate runs no failing statement inside the household transaction", async () => {
  const { householdGate } = await import("@/lib/auth/signup-gate");
  const seen: string[] = [];
  const fake = { query: async (text: string) => { seen.push(text); if (/to_regclass/.test(text)) return { rows: [{ present: false }] as never[], rowCount: 1 }; if (/signup_invites/.test(text)) throw new Error("relation does not exist"); return { rows: [] as never[], rowCount: 0 }; } };
  assert.equal(await householdGate("a@example.com", true, fake, { DEARPOLICY_SIGNUP_MODE: "invite", DEARPOLICY_INVITED_EMAILS: "a@example.com" }), "ok", "the Vercel list still works");
  assert.equal(await householdGate("b@example.com", true, fake, { DEARPOLICY_SIGNUP_MODE: "invite" }), "not_invited");
  assert.equal(seen.some((t) => /from signup_invites/.test(t)), false, "the table is never queried when it isn't there");
});

test("inviting needs no database step: the first invite creates the table, matching sql/signup-invites.sql", async () => {
  const db = await database();
  const I = await import("@/lib/admin/invites");
  const strip = (sql: string) => sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").replace(/\s+/g, " ").trim();
  assert.equal(strip(I.SIGNUP_INVITES_DDL), strip(readFileSync("sql/signup-invites.sql", "utf8")), "the code's DDL is the migration file's");
  await db.exec("DROP TABLE signup_invites");
  const before = await I.readInvites({});
  assert.equal(before.stored, false, "a page view doesn't create it");
  assert.equal((await db.query<{ p: boolean }>("SELECT to_regclass('public.signup_invites') IS NOT NULL AS p")).rows[0].p, false);
  const many = Array.from({ length: 1500 }, (_, i) => `guest${i}@example.com`).join("\n");
  assert.deepEqual(await I.addInvites(many, ADMIN), { ok: true, message: "1,500 invited." }, "a long pasted list, one per line, all in one go");
  const after = await I.readInvites({});
  assert.equal(after.stored, true);
  assert.deepEqual(await I.addInvites("guest1@example.com, guest2@example.com, new.one@example.com", ADMIN), { ok: true, message: "1 invited. 2 were already invited." }, "the count is only new addresses");
  assert.deepEqual(await I.addInvites("guest3@example.com", ADMIN), { ok: true, message: "guest3@example.com was already invited." });
  for (const shared of ["@com.sg", "@co.uk", "@gov.au", "@sg", "@com"]) {
    const r = await I.addInvites(`ok@example.com, ${shared}`, ADMIN);
    assert.equal(r.ok, false, `${shared} is a registry level, not a company`);
  }
  assert.equal((await I.addInvites("@acme.com.sg, @nhs.uk", ADMIN)).ok, true, "a company's own domain under a country code is fine");
  await db.exec("DELETE FROM signup_invites WHERE entry IN ('new.one@example.com', '@acme.com.sg', '@nhs.uk')");
  assert.equal(after.activeTotal, 1500, "the count is every invite, not just the rows shown");
  assert.equal(after.invites.length, 1000, "the page shows the newest 1,000");
  const rls = (await db.query<{ r: boolean }>("SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'signup_invites'")).rows[0];
  assert.equal(rls.r, true, "created service-only, RLS on");
  assert.equal((await I.addInvites(Array.from({ length: I.MAX_PER_PASTE + 1 }, (_, i) => `x${i}@example.com`).join(","), ADMIN)).ok, false, "one paste is capped; the list is not");
});

test("only admins can change the list: the server actions check the allow-list themselves", () => {
  const src = readFileSync("app/admin/invites/actions.ts", "utf8");
  assert.match(src, /^"use server";/);
  assert.match(src, /isAdminUser\(user\)/);
  for (const fn of ["addInvitesAction", "removeInviteAction"]) assert.match(src, new RegExp(`export async function ${fn}[\\s\\S]*?const who = await admin\\(\\);\\s*if \\(!who\\) return`), fn);
  for (const f of ["app/admin/invites/page.tsx", "app/admin/settings/page.tsx"]) assert.match(readFileSync(f, "utf8"), /await requireAdminOrNotFound\(\)/, f);
});

test("Site settings: statuses come from the app's own switches; secret values never appear", async () => {
  const { siteSettings, liveVersion } = await import("@/lib/admin/settings");
  const row = (groups: ReturnType<typeof siteSettings>, id: string) => groups.flatMap((g) => g.rows).find((r) => r.id === id)!;
  const open = siteSettings({ ADMIN_EMAILS: "owner@example.com" } as unknown as NodeJS.ProcessEnv);
  assert.equal(row(open, "signup").status, "Open to anyone");
  assert.equal(row(open, "payments").status, "Off");
  assert.equal(row(open, "limits").status, "Not enforced");
  assert.equal(row(open, "figure-check").status, "Off");
  assert.deepEqual(row(open, "admins").list, ["owner@example.com"]);
  const secrets = { STRIPE_SECRET_KEY: "sk_SECRET-MARKER", STRIPE_WEBHOOK_SECRET: "whsec_SECRET-MARKER", DEARPOLICY_ANTHROPIC_KEY: "SECRET-MARKER" };
  const env = { ...secrets, DEARPOLICY_SIGNUP_MODE: "invite", DEARPOLICY_INVITED_EMAILS: "a@example.com @acme.com", DEARPOLICY_BILLING: "on", DEARPOLICY_PLAN_LIMITS: "on",
    DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_FIGURE_GUARDS_ALL_ACCOUNTS: "1", BAIDU_OCR_VIA: "off", VERCEL_GIT_COMMIT_SHA: "ABCDEF1234567", VERCEL_GIT_COMMIT_MESSAGE: "Fix thing\nmore" } as unknown as NodeJS.ProcessEnv;
  const on = siteSettings(env);
  assert.equal(row(on, "signup").status, "Invite only");
  assert.deepEqual(row(on, "invited").list, ["a@example.com", "@acme.com"]);
  assert.equal(row(on, "payments").status, "Switched on, but not fully set up", "billing on without every Stripe price takes no payment");
  assert.equal(row(on, "limits").status, "Enforced");
  assert.equal(row(on, "figure-check").status, "Page-image check, every household");
  assert.equal(row(on, "ocr").status, "Direct");
  assert.doesNotMatch(JSON.stringify(on), /SECRET-MARKER/);
  const prod = siteSettings({ ...env, VERCEL_ENV: "production" } as unknown as NodeJS.ProcessEnv);
  assert.equal(row(prod, "figure-check").status, "Not on for new households", "production refuses it without its production switch");
  assert.deepEqual(liveVersion(env), { commit: "abcdef1234567", message: "Fix thing", environment: null, branch: null });
  assert.equal(liveVersion({ VERCEL_GIT_COMMIT_SHA: "<script>" } as unknown as NodeJS.ProcessEnv).commit, null);
});
