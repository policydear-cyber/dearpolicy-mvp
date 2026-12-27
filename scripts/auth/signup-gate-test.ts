/**
 * Invite-only sign-up (lib/auth/signup-gate.ts). Off by default: with DEARPOLICY_SIGNUP_MODE unset anyone can sign up,
 * exactly as before. With DEARPOLICY_SIGNUP_MODE=invite a new household is made only for an invited email (on
 * DEARPOLICY_INVITED_EMAILS, an "@domain" entry, or a pending in-app household invitation), and it fails closed: no email,
 * or an error while checking invitations, means no household. The email must also be proven by this code itself
 * (an emailed link, or a confirmation stamped well after sign-up), whatever the auth service's "Confirm email" setting
 * is. A person already in a household is never affected.
 * Made-up people and domains; a fake database; no network.
 *   npm run auth:signup-gate-test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
let fetches = 0;
globalThis.fetch = (() => { fetches++; throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failed: string[] = [];
const t = async (name: string, fn: () => Promise<void> | void) => { try { await fn(); passed++; console.log("  ok  " + name); } catch (e) { failed.push(name); console.error("  FAIL " + name + ": " + (e instanceof Error ? e.message.split("\n")[0] : String(e))); } };

type Db = { member?: string; invitation?: boolean; invitationHouseholdState?: "active" | "pending_deletion" | "soft_deleted" | "audit_tombstone"; invitationError?: boolean; stored?: "open" | "invite" };
function fakePool(db: Db) {
  const log: string[] = [];
  const client = {
    async query(text: string, params: unknown[] = []) {
      log.push(text.trim().split(/\s+/).slice(0, 4).join(" "));
      if (/to_regclass\('public\.site_settings'\)/.test(text)) return { rows: [{ present: db.stored != null }] };
      if (/from site_settings/.test(text)) return { rows: db.stored ? [{ value: db.stored }] : [] };
      if (/from household_members/.test(text)) return { rows: db.member ? [{ household_id: db.member }] : [] };
      if (/from household_invitations/.test(text)) {
        if (db.invitationError) throw new Error("relation is not reachable");
        assert.match(text, /accepted_at is null/); assert.match(text, /revoked_at is null/); assert.match(text, /expires_at > now\(\)/);
        assert.equal(params[0], String(params[0]).toLowerCase());
        // Model the SQL visibility, not the expected answer: the old query would return an inactive account's invite.
        const requiresActiveHousehold = /join accounts a on a\.id = i\.household_id and a\.lifecycle_state='active'/i.test(text);
        const matched = db.invitation && (!requiresActiveHousehold || !db.invitationHouseholdState || db.invitationHouseholdState === "active");
        return { rows: matched ? [{ "?column?": 1 }] : [] };
      }
      if (/^insert into accounts/.test(text.trim())) return { rows: [{ id: "hh-new" }] };
      return { rows: [] };
    },
    release() {},
  };
  return { pool: { connect: async () => client }, log, created: () => log.some((l) => l.startsWith("insert into accounts")) };
}

/** A made-up auth service: accounts with a password, and sessions that can be signed out. */
function fakeAuth() {
  const users = new Map<string, { id: string; password: string }>();
  const sessions = new Map<number, { email: string; live: boolean }>();
  let next = 1;
  const open = (email: string) => { const sid = next++; sessions.set(sid, { email, live: true }); return sid; };
  return {
    signUp(email: string, password: string) { users.set(email, { id: `00000000-0000-4000-8000-00000000000${users.size + 2}`, password }); return open(email); },
    linkSession(email: string) { assert.ok(users.has(email)); return open(email); },
    signIn(email: string, password: string) { const u = users.get(email); return u && u.password === password ? open(email) : null; },
    valid(sid: number) { return sessions.get(sid)?.live === true; },
    userId(email: string) { return users.get(email)!.id; },
    on(sid: number) {
      return {
        async updateUser({ password }: { password: string }) { const s = sessions.get(sid)!; if (!s.live) return { error: new Error("no session") }; users.get(s.email)!.password = password; return { error: null }; },
        async signOut({ scope }: { scope: "others" }) { assert.equal(scope, "others"); const me = sessions.get(sid)!; for (const [id, s] of sessions) if (id !== sid && s.email === me.email) s.live = false; return { error: null }; },
      };
    },
  };
}

async function main() {
  const { signupMode, onInvitedList, mayCreateHousehold, SignupClosedError, secureFirstProof } = await import("@/lib/auth/signup-gate");
  const { ensureDefaultHousehold } = await import("@/lib/household/repo");
  const setEnv = (mode: string | undefined, list?: string) => {
    if (mode === undefined) delete process.env.DEARPOLICY_SIGNUP_MODE; else process.env.DEARPOLICY_SIGNUP_MODE = mode;
    if (list === undefined) delete process.env.DEARPOLICY_INVITED_EMAILS; else process.env.DEARPOLICY_INVITED_EMAILS = list;
  };
  const ensure = (db: Db, email: string | null | undefined, emailProven = true) => {
    const f = fakePool(db);
    return { f, run: ensureDefaultHousehold("00000000-0000-4000-8000-000000000001", "Lim household", f.pool as never, { email, emailProven }) };
  };

  await t("off by default: unset or 'open' is open; any other value is invite-only (fails closed)", () => {
    for (const v of [undefined, "", " ", "open", " OPEN "]) assert.equal(signupMode({ DEARPOLICY_SIGNUP_MODE: v }), "open", String(v));
    for (const v of ["invite", "Invite", "invite-only", "closed", "true", "opn"]) assert.equal(signupMode({ DEARPOLICY_SIGNUP_MODE: v }), "invite", v);
  });
  await t("open mode: a new household is made exactly as before, even with no email given", async () => {
    setEnv(undefined);
    const { f, run } = ensure({}, undefined, false);
    assert.equal(await run, "hh-new"); assert.ok(f.created());
    assert.ok(!f.log.some((l) => /household_invitations/.test(l)), "open mode checks nothing");
  });
  await t("invite mode: an email that is not invited gets no household, and nothing is written", async () => {
    setEnv("invite", "nur.aisyah@contoh.my, @family-lim.sg");
    const { f, run } = ensure({}, "stranger@example.org");
    await assert.rejects(run, SignupClosedError); assert.ok(!f.created());
  });
  await t("invite mode: an invited address (any case) or an invited domain gets a household", async () => {
    setEnv("invite", "nur.aisyah@contoh.my;\n@family-lim.sg");
    for (const email of ["Nur.Aisyah@Contoh.MY", "wei.jie@family-lim.sg"]) {
      const { f, run } = ensure({}, email);
      assert.equal(await run, "hh-new", email); assert.ok(f.created());
    }
  });
  await t("a domain entry covers only that exact domain, never a lookalike or a subdomain", () => {
    const env = { DEARPOLICY_INVITED_EMAILS: "@family-lim.sg" };
    assert.equal(onInvitedList("a@family-lim.sg", env), true);
    for (const e of ["a@evil-family-lim.sg", "a@x.family-lim.sg", "a@family-lim.sg.evil.com", "family-lim.sg", "@family-lim.sg", "", null])
      assert.equal(onInvitedList(e, env), false, String(e));
  });
  await t("invite mode: a pending in-app household invitation lets that email sign up", async () => {
    setEnv("invite", "");
    const { f, run } = ensure({ invitation: true }, "Tan.Mei.Ling@Example.COM");
    assert.equal(await run, "hh-new"); assert.ok(f.created());
  });
  await t("a pending invitation from an inactive household cannot qualify an address for sign-up or a new household", async () => {
    const { invitedToSignUp } = await import("@/lib/auth/signup-invited");
    setEnv("invite", "");
    const email = "synthetic-qa-invite@example.test";
    for (const invitationHouseholdState of ["pending_deletion", "soft_deleted", "audit_tombstone"] as const) {
      const db = { invitation: true, invitationHouseholdState };
      assert.equal(await invitedToSignUp(email, fakePool(db).pool as never), false, invitationHouseholdState);
      const { f, run } = ensure(db, email);
      await assert.rejects(run, (e: unknown) => e instanceof SignupClosedError && e.reason === "not_invited");
      assert.ok(!f.created(), invitationHouseholdState);
    }
    const active = ensure({ invitation: true, invitationHouseholdState: "active" }, email);
    assert.equal(await active.run, "hh-new");
    setEnv("invite", email);
    const independentlyInvited = ensure({ invitation: true, invitationHouseholdState: "soft_deleted" }, email);
    assert.equal(await independentlyInvited.run, "hh-new", "an independent valid allow-list entry still qualifies");
  });
  await t("fails closed: an error while checking invitations, or no email, means no household", async () => {
    setEnv("invite", "nur.aisyah@contoh.my");
    const a = ensure({ invitationError: true }, "invited.maybe@example.com");
    await assert.rejects(a.run, SignupClosedError); assert.ok(!a.f.created());
    for (const email of [null, undefined, "", "not-an-email"]) {
      const b = ensure({ invitation: true }, email);
      await assert.rejects(b.run, SignupClosedError, String(email)); assert.ok(!b.f.created());
    }
    assert.equal(await mayCreateHousehold("someone@example.com", null), false, "no database to check: no");
  });
  await t("invite mode: an invited address that is not proven to be the person's gets no household (whatever 'Confirm email' is set to)", async () => {
    setEnv("invite", "nur.aisyah@contoh.my, @family-lim.sg");
    for (const email of ["nur.aisyah@contoh.my", "anyone@family-lim.sg"]) {
      const { f, run } = ensure({}, email, false);
      await assert.rejects(run, (e: unknown) => e instanceof SignupClosedError && e.reason === "unproven", email); assert.ok(!f.created());
    }
    const stranger = ensure({}, "stranger@example.org", false);
    await assert.rejects(stranger.run, (e: unknown) => e instanceof SignupClosedError && e.reason === "not_invited");
  });
  await t("pre-registered address: when its owner proves it by link, the squatter's password stops working and their session is signed out", async () => {
    setEnv("invite", "victim.tan@family-lim.sg");
    const auth = fakeAuth();
    const squatter = auth.signUp("victim.tan@family-lim.sg", "squatter-password");      // before the owner ever opens the link
    const owner = auth.linkSession("victim.tan@family-lim.sg");                          // the owner opens the emailed link
    const f = fakePool({});
    await ensureDefaultHousehold(auth.userId("victim.tan@family-lim.sg"), "Tan household", f.pool as never, {
      email: "victim.tan@family-lim.sg", emailProven: true, beforeCreate: () => secureFirstProof(auth.on(owner)),
    });
    assert.ok(f.created(), "the owner's household is made");
    assert.equal(auth.valid(squatter), false, "the squatter's session is signed out");
    assert.equal(auth.signIn("victim.tan@family-lim.sg", "squatter-password"), null, "the squatter's password no longer signs in");
    assert.equal(auth.valid(owner), true, "the owner stays signed in, to set their own password");
  });
  await t("the first-proof reset follows the gate's decision: a switch stored as invite secures the account even with Vercel open", async () => {
    for (const [env, stored, runs] of [[undefined, "invite", true], ["invite", "open", false], ["invite", undefined, true], [undefined, undefined, false]] as const) {
      setEnv(env, "victim.tan@family-lim.sg");
      const auth = fakeAuth();
      const squatter = auth.signUp("victim.tan@family-lim.sg", "squatter-password");
      const owner = auth.linkSession("victim.tan@family-lim.sg");
      const f = fakePool({ stored });
      let ran = false;
      await ensureDefaultHousehold(auth.userId("victim.tan@family-lim.sg"), "Tan household", f.pool as never, {
        email: "victim.tan@family-lim.sg", emailProven: true, beforeInviteOnlyCreate: async () => { ran = true; await secureFirstProof(auth.on(owner)); },
      });
      const label = `Vercel ${env ?? "unset"}, stored ${stored ?? "none"}`;
      assert.ok(f.created(), label + ": household made");
      assert.equal(ran, runs, label);
      assert.equal(auth.valid(squatter), !runs, label + (runs ? ": squatter signed out" : ": open mode leaves sessions alone"));
    }
  });
  await t("fails closed: if the old password cannot be replaced or other sessions cannot be signed out, no household is made", async () => {
    setEnv("invite", "victim.tan@family-lim.sg");
    for (const broken of ["updateUser", "signOut", "throws"] as const) {
      const auth = fakeAuth();
      auth.signUp("victim.tan@family-lim.sg", "squatter-password");
      const owner = auth.linkSession("victim.tan@family-lim.sg");
      const real = auth.on(owner);
      const failing = {
        updateUser: broken === "updateUser" ? async () => ({ error: new Error("rejected") }) : broken === "throws" ? async () => { throw new Error("network"); } : real.updateUser,
        signOut: broken === "signOut" ? async () => ({ error: new Error("rejected") }) : real.signOut,
      };
      const f = fakePool({});
      await assert.rejects(ensureDefaultHousehold(auth.userId("victim.tan@family-lim.sg"), "Tan household", f.pool as never, {
        email: "victim.tan@family-lim.sg", emailProven: true, beforeCreate: () => secureFirstProof(failing),
      }), broken);
      assert.ok(!f.created(), broken + ": no household");
    }
  });
  await t("only the emailed-link callback proves an address, and it secures the account first; a password or a session proves nothing", () => {
    // 18 Nov 2026: the callback's proof steps moved, unchanged, to lib/auth/finish-email-link.ts, shared with the
    // any-browser emailed link (app/api/auth/confirm). Same checks, on the shared file, plus: both routes use it.
    const callback = readFileSync("lib/auth/finish-email-link.ts", "utf8");
    assert.match(callback, /emailProven: true/);
    assert.match(callback, /beforeInviteOnlyCreate: async \(\) => \{ proofTried = true; await secureFirstProof\(auth\); made = true; \}/);
    assert.doesNotMatch(callback, /signupMode\(\)/, "the proof step follows the gate's own decision, not only the Vercel setting");
    assert.match(callback, /if \(made\) return "\/update-password/, "the owner sets their own password next");
    for (const f of ["app/api/auth/callback/route.ts", "app/api/auth/confirm/route.ts"]) {
      assert.match(readFileSync(f, "utf8"), /await finishEmailLink\(supabase\.auth, data\.user, /, f + " proves the address only after the auth service accepted the link");
    }
    for (const f of ["app/api/auth/signup/route.ts", "app/api/auth/signin/route.ts", "app/api/household/start/route.ts"]) {
      const src = readFileSync(f, "utf8");
      assert.doesNotMatch(src, /emailProven/, f + " never takes the address as proven");
      // 13 Nov 2026: the link may also carry an invitation's join page (`${carry}`, lib/auth/invite-return.ts) so an invited
      // person returns to join; it still goes to the callback, and still makes no account.
      assert.match(src, /signInWithOtp\(\{ email[^}]*emailRedirectTo: `\$\{[^`]*\}\/api\/auth\/callback(?:\$\{carry\})?`, shouldCreateUser: false \} \}\)/, f + " emails a link that proves the address and makes no account");
    }
    for (const f of ["app/api/auth/signup/route.ts", "app/api/auth/signin/route.ts"]) assert.match(readFileSync(f, "utf8"), /signOut\(/, f + " leaves no session for an unproven address");
  });
  await t("\"we sent you a link\" is said only when the link was sent, or a first one is already on its way", async () => {
    const { LINK_NOT_SENT_MESSAGE } = await import("@/lib/auth/confirm-link");
    const { sendConfirmLink } = await import("@/lib/auth/send-link");
    assert.equal(await sendConfirmLink(() => Promise.resolve({ error: null })), "sent");
    assert.equal(await sendConfirmLink(() => Promise.resolve({ error: { message: "For security purposes, you can only request this after 29 seconds." } })), "earlier");
    assert.equal(await sendConfirmLink(() => Promise.resolve({ error: { message: "Email rate limit exceeded" } })), "failed");
    assert.equal(await sendConfirmLink(() => Promise.resolve({ error: {} })), "failed");
    assert.equal(await sendConfirmLink(() => Promise.reject(new Error("mail is down"))), "failed");
    for (const f of ["app/api/auth/signup/route.ts", "app/api/auth/signin/route.ts", "app/api/household/start/route.ts"]) {
      const src = readFileSync(f, "utf8");
      assert.match(src, /await sendConfirmLink\((?:\(\) =>|async \(\) => \{\s*await supabase\.auth\.signOut\(\)\.catch\(\(\) => \{\}\);\s*return) supabase\.auth\.signInWithOtp\(/, f);
      assert.doesNotMatch(src, /signOut\(\)\.catch\(\(\) => \{\}\);\s*(?:if \(e\.reason === "unproven"\)|const sent)/, `${f}: signing out first would drop the half of a link sent moments ago`);
      assert.match(src, /if \(sent === "failed"\)[\s\S]{0,120}?LINK_NOT_SENT(?:_AFTER_SIGNUP)?_MESSAGE/, f + " says so when it was not sent");
    }
    assert.ok(readFileSync("app/login/page.tsx", "utf8").includes(`confirm_email_failed: "${LINK_NOT_SENT_MESSAGE}"`), "the form without scripts says the same");
  });
  await t("two requests at once take turns: the household is looked for again after the per-person lock", async () => {
    setEnv("open", "");
    const { ensureDefaultHousehold } = await import("@/lib/household/repo");
    const seen: string[] = [];
    let locked = false;
    const client = { async query(text: string) {
      seen.push(text);
      if (/pg_advisory_xact_lock/.test(text)) { locked = true; return { rows: [] }; }
      // The other request made the household while this one waited.
      if (/from household_members/.test(text)) return { rows: locked ? [{ household_id: "hh-first" }] : [] };
      return { rows: [] };
    }, release() {} };
    assert.equal(await ensureDefaultHousehold("00000000-0000-4000-8000-000000000009", "x", { connect: async () => client } as never, { email: "a@example.org" }), "hh-first");
    assert.ok(!seen.some((q) => /insert into accounts/.test(q)), "no second household");
  });
  await t("a person already in a household is never affected by invite mode", async () => {
    setEnv("invite", "");
    const { f, run } = ensure({ member: "hh-existing" }, "stranger@example.org");
    assert.equal(await run, "hh-existing"); assert.ok(!f.created());
    assert.ok(!f.log.some((l) => /household_invitations/.test(l)));
  });
  await t("every place that creates a household passes the person's verified email and turns a closed sign-up into a clear refusal", () => {
    for (const f of ["app/api/auth/signup/route.ts", "app/api/auth/signin/route.ts", "lib/auth/finish-email-link.ts", "app/api/household/start/route.ts"]) {
      const src = readFileSync(f, "utf8");
      assert.match(src, /ensureDefaultHousehold\([^;]*\{\s*(?:\/\/[^\n]*\n\s*)*email:/, f + " passes the email");
      assert.match(src, /SignupClosedError/, f + " handles a closed sign-up");
    }
    const signup = readFileSync("app/api/auth/signup/route.ts", "utf8");
    assert.ok(signup.indexOf("invitedToSignUp(") > 0 && signup.indexOf("invitedToSignUp(") < signup.indexOf("auth.signUp("), "sign-up checks the invitation before any account is made");
    assert.match(signup, /invitedToSignUp\(email\)\.catch\(\(\) => false\)/, "an error while checking is a no");
    for (const f of ["app/api/auth/signin/route.ts", "lib/auth/finish-email-link.ts"]) assert.match(readFileSync(f, "utf8"), /signOut\(/, f + " leaves no session behind");
    assert.match(readFileSync("app/login/page.tsx", "utf8"), /invite_only:/);
  });
  await t("the sign-up pre-check fails closed too: a database that cannot be reached means no account", async () => {
    const { invitedToSignUp } = await import("@/lib/auth/signup-invited");
    setEnv("invite", "");
    const broken = { connect: async () => { throw new Error("connection refused"); } };
    assert.equal(await invitedToSignUp("someone@example.com", broken as never), false);
    assert.equal(await invitedToSignUp("someone@example.com", fakePool({ invitationError: true }).pool as never), false);
    assert.equal(await invitedToSignUp("invited@example.com", fakePool({ invitation: true }).pool as never), true);
    setEnv(undefined);
    // The mode can now be switched from the admin console and is stored in the database, so with the database out of
    // reach it can't be known whether sign-up was switched to invite only: that is a no too (stricter than before).
    assert.equal(await invitedToSignUp("anyone@example.com", broken as never), false, "open in Vercel, but the stored switch can't be read: no");
    assert.equal(await invitedToSignUp("anyone@example.com", fakePool({}).pool as never), true, "open, and nothing stored: anyone, as before");
  });
  await t("no request left this machine", () => assert.equal(fetches, 0));

  console.log(`\nsignup gate: ${passed} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
