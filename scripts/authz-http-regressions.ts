/**
 * HTTP-level, table-driven regression suite for the shared authorization
 * boundary every migrated route (all 34 pre-existing household-member/
 * household-owner routes, per PR #16) is now built on:
 * lib/auth/request-context.ts's requireHouseholdContext()/
 * routeErrorResponse(). Rather than repeating the same ~10 scenarios once
 * per route (340+ near-duplicate cases), this exercises the shared
 * mechanism itself through a small set of representative real routes --
 * every route delegates identity/household resolution to the same one
 * function, so proving that function's behavior here is what actually
 * gives assurance across all 34, not per-route repetition of the same
 * check.
 *
 * Representative routes used: app/api/ledger/route.ts (household-member,
 * GET/PATCH -- the richest of the household-member routes for this
 * purpose, since PATCH exercises the not-found/malformed-body paths too)
 * and app/api/household/invitations/route.ts (household-owner, GET --
 * whose owner-only enforcement is RLS itself, not an application-level
 * check, making it the clearest real proof that the RLS-scoped client, not
 * the service client, is what a route actually runs its queries through).
 *
 * Deliberately NOT covered here, with reasons (not silently skipped):
 *  - "Expired session": this codebase does not distinguish an expired
 *    session from no session at all -- lib/auth/session.ts's
 *    getCurrentUser() treats any failure of supabase.auth.getUser()
 *    (including a rejected/expired token) identically to nobody being
 *    signed in, and both become UnauthenticatedError -> 401. Scenario 9
 *    below verifies that mapping directly; there is no separate "expired"
 *    code path to exercise on top of it.
 *  - A true "no session" call through the REAL Supabase-backed branch of
 *    getCurrentUser(): that branch calls next/headers' cookies(), which
 *    throws when invoked outside Next's own request-dispatch (see
 *    lib/auth/request-context.ts's own doc comment for the identical
 *    reason requireHouseholdContext() itself was changed to take a
 *    NextRequest) -- there is no real Supabase project configured in this
 *    sandbox to authenticate against either way. Scenario 9 instead proves
 *    the UnauthenticatedError -> 401 mapping directly at the unit level,
 *    which is the exact contract every route relies on regardless of how
 *    the error was produced. Verifying the real Supabase-backed branch end
 *    to end needs a real project and belongs with the other staging-only
 *    verification already tracked in the PR description (RLS/storage).
 *  - A true request-scoped TOCTOU ("resource deleted between authorization
 *    and mutation"): that needs a hook into the route's own execution
 *    between its authorization check and its write, which this harness
 *    (or any harness invoking the handler as a single async call) cannot
 *    interject into. Scenario 6 covers the externally-equivalent and
 *    actually-more-common case -- acting on a resource id that is already
 *    gone by the time the request is authorized -- which exercises the
 *    same "the row vanished out from under a correctly-authorized request"
 *    code path (loadLedgerRow() returning null) that a real TOCTOU would
 *    also hit.
 *  - "Service role not used by ordinary requests" as a runtime spy: named
 *    ESM function exports cannot be reassigned from outside their module
 *    the way lib/db/client.ts's pool.query/pool.connect are monkey-patched
 *    elsewhere in this repo's test scripts. This is instead covered
 *    statically and unconditionally by
 *    scripts/import-boundary-regressions.ts (no app/ or components/ file
 *    may import createServiceSupabaseClient()/withServiceTransaction() at
 *    all), and, for the one route this suite runs whose data IS
 *    RLS-scoped (household/invitations), scenario 3 below is itself live
 *    proof the RLS client is what actually ran the query -- a member
 *    would see the invitation too if the service client (which bypasses
 *    RLS) had been used instead.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { pool } from "@/lib/db/client";
import { NextRequest } from "next/server";
import {
  requireHouseholdContext,
  routeErrorResponse,
  NoHouseholdError,
  ACTIVE_HOUSEHOLD_COOKIE,
} from "@/lib/auth/request-context";
import { UnauthenticatedError } from "@/lib/auth/session";
import { ForbiddenError, NotFoundError, ConflictError } from "@/lib/household/repo";

type Scenario = { name: string; run: () => Promise<void> };
const scenarios: Scenario[] = [];
function scenario(name: string, run: () => Promise<void>) {
  scenarios.push({ name, run });
}

function asUser(userId: string) {
  process.env.DEV_AUTH_ENABLED = "1";
  process.env.DEV_ACCOUNT_ID = userId;
}

function requestFor(url: string, opts: { household?: string; method?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (opts.household) headers["cookie"] = `${ACTIVE_HOUSEHOLD_COOKIE}=${opts.household}`;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return new NextRequest(url, {
    method: opts.method ?? "GET",
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

/** No stack frame, file path, or driver-internal detail should ever reach a
 * client -- every route's catch block is built on this being true. */
function assertNoInternalLeak(bodyText: string, context: string) {
  const suspicious = [/at \S+ \(/, /node_modules/, /\/home\/user/, /\.ts:\d+:\d+/, /ECONNREFUSED/, /PGlite/i];
  for (const pattern of suspicious) {
    assert.ok(!pattern.test(bodyText), `${context}: response body looks like it leaked internal detail (matched ${pattern}): ${bodyText}`);
  }
}

async function main() {
  const db = new PGlite({ extensions: { vector, pgcrypto } });
  await db.waitReady;
  await db.exec(await readFile(path.resolve("sql/schema.sql"), "utf8"));
  await db.exec(await readFile(path.resolve("sql/benefit-catalog.sql"), "utf8"));
  await db.exec(await readFile(path.resolve("sql/model-usage.sql"), "utf8"));
  await db.exec(await readFile(path.resolve("sql/coverage-ledger.sql"), "utf8"));
  await db.exec(await readFile(path.resolve("sql/household-rls.sql"), "utf8"));
  // Checkpoint 7: app/api/ledger/route.ts's family() now filters on
  // family_members.lifecycle_state via activePredicate() -- exec
  // sql/lifecycle.sql so that column exists here too.
  await db.exec(await readFile(path.resolve("sql/lifecycle.sql"), "utf8"));
  await db.exec("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;");

  // Mirrors scripts/system-database-regressions.ts's pool monkey-patch
  // exactly (connection mutex + exec-vs-query dispatch).
  let tail = Promise.resolve();
  const acquire = async () => {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    return release;
  };
  const execute = async (text: string, params: unknown[] = []) => {
    if (!params.length && text.includes(";")) {
      const results = await db.exec(text);
      const result = results.at(-1);
      return { rows: result?.rows ?? [], rowCount: result?.affectedRows ?? 0 };
    }
    const result = await db.query(text, params);
    return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
  };
  pool.query = (async (text: string, params: unknown[] = []) => {
    const release = await acquire();
    try {
      return await execute(text, params);
    } finally {
      release();
    }
  }) as typeof pool.query;
  pool.connect = (async () => {
    const release = await acquire();
    return { query: execute, release } as any;
  }) as typeof pool.connect;

  // Two independent households, so cross-household isolation is a real
  // property of seeded data, not an assumption.
  const accountA = "00000000-0000-0000-0000-0000000000a1";
  const accountB = "00000000-0000-0000-0000-0000000000b1";
  const ownerA = "00000000-0000-0000-0000-00000000a001";
  const memberA = "00000000-0000-0000-0000-00000000a002";
  const ownerB = "00000000-0000-0000-0000-00000000b001";

  await db.query("INSERT INTO accounts(id,name) VALUES($1,'Household A'),($2,'Household B')", [accountA, accountB]);
  await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')", [
    accountA,
    ownerA,
    memberA,
    accountB,
    ownerB,
  ]);
  await db.query(
    "INSERT INTO family_members(id,account_id,display_name,preferred_name,relationship) VALUES($1,$2,'Alice Household-A','Alice','self')",
    ["10000000-0000-4000-8000-00000000a001", accountA],
  );
  await db.query(
    "INSERT INTO family_members(id,account_id,display_name,preferred_name,relationship) VALUES($1,$2,'Bob Household-B','Bob','self')",
    ["10000000-0000-4000-8000-00000000b001", accountB],
  );
  await db.query(
    `INSERT INTO household_invitations(household_id,email,role,token_hash,invited_by,expires_at)
     VALUES($1,'invitee@example.com','member','deadbeef'||repeat('0',56),$2,now()+interval '7 days')`,
    [accountA, ownerA],
  );

  const { GET: getLedger, PATCH: patchLedger } = await import("@/app/api/ledger/route");
  const { GET: getInvitations } = await import("@/app/api/household/invitations/route");
  const { DELETE: deleteInvitation } = await import("@/app/api/household/invitations/[id]/route");
  const { GET: getHousehold, DELETE: deleteHousehold } = await import("@/app/api/household/route");

  scenario("1. valid household member sees their own household's data", async () => {
    asUser(memberA);
    const res = await getLedger(requestFor("http://localhost/api/ledger"));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.family.some((p: any) => p.display_name === "Alice Household-A"));
    assert.ok(!body.family.some((p: any) => p.display_name === "Bob Household-B"));
  });

  scenario("2. cross-household isolation -- a different household's owner never sees household A's data", async () => {
    asUser(ownerB);
    const res = await getLedger(requestFor("http://localhost/api/ledger"));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.family.some((p: any) => p.display_name === "Bob Household-B"));
    assert.ok(!body.family.some((p: any) => p.display_name === "Alice Household-A"));
  });

  scenario(
    "3. owner-only route (RLS-enforced, not app-level): owner sees the real invitation, a member of the SAME household sees none",
    async () => {
      asUser(ownerA);
      const ownerRes = await getInvitations(requestFor("http://localhost/api/household/invitations"));
      assert.equal(ownerRes.status, 200);
      const ownerBody = await ownerRes.json();
      assert.equal(ownerBody.invitations.length, 1, "the owner must see the pending invitation");

      asUser(memberA);
      const memberRes = await getInvitations(requestFor("http://localhost/api/household/invitations"));
      assert.equal(memberRes.status, 200, "a non-owner member still gets 200, not 403 -- RLS silently returns zero rows");
      const memberBody = await memberRes.json();
      assert.equal(memberBody.invitations.length, 0, "RLS's household_invitations_select policy must hide it from a non-owner member");
    },
  );

  scenario("4. a client-supplied foreign household cookie is never trusted", async () => {
    asUser(memberA); // a genuine member of A only, never a member of B
    const res = await getLedger(requestFor("http://localhost/api/ledger", { household: accountB }));
    assert.equal(res.status, 200);
    const body = await res.json();
    // resolveActiveHouseholdId() must ignore the forged cookie and fall back
    // to the caller's own real household (A), never grant B's data.
    assert.ok(body.family.some((p: any) => p.display_name === "Alice Household-A"));
    assert.ok(!body.family.some((p: any) => p.display_name === "Bob Household-B"));
  });

  scenario("4b. with no remembered household, an invited member opens the household they joined, not their own empty one", async () => {
    // Every account gets a household of its own at sign-up, BEFORE it accepts an invitation, so the member's own (empty)
    // household is their oldest membership. On a new device (no cookie) "the oldest" dropped them into it.
    const ownEmpty = "00000000-0000-0000-0000-0000000000c1";
    await db.query("INSERT INTO accounts(id,name) VALUES($1,'Member Own Household')", [ownEmpty]);
    await db.query("INSERT INTO household_members(household_id,user_id,role,created_at) VALUES($1,$2,'owner',now()-interval '30 days')", [ownEmpty, memberA]);
    try {
      asUser(memberA);
      const res = await getLedger(requestFor("http://localhost/api/ledger"));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(body.family.some((p: any) => p.display_name === "Alice Household-A"), "no cookie: the household with people on file opens");

      // The household they chose is still the one that opens: the rule only fills in when nothing is remembered.
      const chosen = await getLedger(requestFor("http://localhost/api/ledger", { household: ownEmpty }));
      assert.equal((await chosen.json()).family.length, 0, "their own household, once chosen, stays chosen");

      // A forged cookie for a household they are not in still falls back to one of their own, never to B.
      const forged = await getLedger(requestFor("http://localhost/api/ledger", { household: accountB }));
      const forgedBody = await forged.json();
      assert.ok(forgedBody.family.some((p: any) => p.display_name === "Alice Household-A"));
      assert.ok(!forgedBody.family.some((p: any) => p.display_name === "Bob Household-B"));

      // Account settings lists both of their households by name, and no one else's.
      const list = await (await getHousehold(requestFor("http://localhost/api/household"))).json();
      assert.deepEqual(list.households.map((h: any) => [h.name, h.role]).sort(), [["Household A", "member"], ["Member Own Household", "owner"]]);
      assert.equal(list.activeHouseholdId, accountA);

      // "Something on file" is an ACTIVE person or an ACTIVE document (Test engineer, PR 1367: neither half was pinned).
      // A person who was deleted does not count: the family's household still opens.
      const gone = "10000000-0000-4000-8000-00000000c002";
      await db.query("INSERT INTO family_members(id,account_id,display_name,preferred_name,relationship,lifecycle_state) VALUES($1,$2,'Dan Deleted','Dan','self','soft_deleted')", [gone, ownEmpty]);
      const deletedOnly = await (await getHousehold(requestFor("http://localhost/api/household"))).json();
      assert.equal(deletedOnly.activeHouseholdId, accountA, "a deleted person is not something on file");
      // A deleted document does not count either; a document on file does, even with no person shown.
      await db.query("INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,lifecycle_state) VALUES($1,$2,$3,'made-up.pdf','k/deleted','soft_deleted')", ["20000000-0000-4000-8000-00000000c001", ownEmpty, gone]);
      assert.equal((await (await getHousehold(requestFor("http://localhost/api/household"))).json()).activeHouseholdId, accountA, "a deleted document is not something on file");
      await db.query("INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key) VALUES($1,$2,$3,'made-up.pdf','k/active')", ["20000000-0000-4000-8000-00000000c002", ownEmpty, gone]);
      assert.equal((await (await getHousehold(requestFor("http://localhost/api/household"))).json()).activeHouseholdId, ownEmpty, "a document on file counts: the oldest household with something opens");
      await db.query("DELETE FROM policies WHERE account_id=$1", [ownEmpty]);

      // Once they add a person to their own household, both hold something: the oldest (their own) opens.
      await db.query("INSERT INTO family_members(id,account_id,display_name,preferred_name,relationship) VALUES($1,$2,'Carol Own-Household','Carol','self')", ["10000000-0000-4000-8000-00000000c001", ownEmpty]);
      const both = await (await getLedger(requestFor("http://localhost/api/ledger"))).json();
      assert.ok(both.family.some((p: any) => p.display_name === "Carol Own-Household"));
      // A household that was deleted holds nothing to open, whatever is still stored in it (Test engineer, PR 1382).
      await db.query("UPDATE accounts SET lifecycle_state='soft_deleted' WHERE id=$1", [ownEmpty]);
      assert.equal((await (await getHousehold(requestFor("http://localhost/api/household"))).json()).activeHouseholdId, accountA, "a deleted household's people are not something on file");
      await db.query("UPDATE accounts SET lifecycle_state='active' WHERE id=$1", [ownEmpty]);
    } finally {
      await db.query("DELETE FROM policies WHERE account_id=$1", [ownEmpty]);
      await db.query("DELETE FROM family_members WHERE account_id=$1", [ownEmpty]);
      await db.query("DELETE FROM household_members WHERE household_id=$1", [ownEmpty]);
      await db.query("DELETE FROM accounts WHERE id=$1", [ownEmpty]);
    }

    // One household: no list (and no extra read).
    asUser(ownerB);
    const single = await (await getHousehold(requestFor("http://localhost/api/household"))).json();
    assert.deepEqual(single.households, []);
  });

  scenario("5. a revoked member immediately loses access, even with a previously-valid cookie", async () => {
    asUser(memberA);
    const before = await getLedger(requestFor("http://localhost/api/ledger", { household: accountA }));
    assert.equal(before.status, 200, "sanity check: memberA has real access before revocation");

    await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, memberA]);

    const after = await getLedger(requestFor("http://localhost/api/ledger", { household: accountA }));
    assert.equal(after.status, 404, "with zero memberships left, resolveActiveHouseholdId() returns null -> NoHouseholdError -> 404");
    const body = await after.json();
    assert.equal(body.error, "No household");
    assertNoInternalLeak(JSON.stringify(body), "revoked-member response");
  });

  scenario("6. a guessed/already-gone resource id returns a safe 404, never a 500 or a leak", async () => {
    asUser(ownerA);
    const res = await patchLedger(
      requestFor("http://localhost/api/ledger", {
        household: accountA,
        method: "PATCH",
        body: { id: "99999999-9999-4999-8999-999999999999", status: "confirmed" },
      }),
    );
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, "Row not found");
    assertNoInternalLeak(JSON.stringify(body), "guessed-uuid response");
  });

  scenario("7. a malformed request body returns 400, never a 500", async () => {
    asUser(ownerA);
    const res = await patchLedger(
      requestFor("http://localhost/api/ledger", { household: accountA, method: "PATCH", body: { id: "not-a-uuid" } }),
    );
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "Could not update the row");
    assertNoInternalLeak(JSON.stringify(body), "malformed-body response");
  });

  scenario(
    "8. unit-level: routeErrorResponse() maps every recognized error class to its documented status, and hides everything else behind a generic message",
    async () => {
      const cases: [unknown, number, string][] = [
        [new UnauthenticatedError("irrelevant detail"), 401, "Not authenticated"],
        [new NoHouseholdError("irrelevant detail"), 404, "No household"],
        [new ForbiddenError("this household belongs to someone else"), 404, "Not found"],
        [new NotFoundError("row does not exist"), 404, "Not found"],
      ];
      for (const [error, status, message] of cases) {
        const res = routeErrorResponse(error);
        assert.equal(res.status, status, `${(error as Error).constructor.name} should map to ${status}`);
        const body = await res.json();
        assert.equal(body.error, message);
        // Foreign (Forbidden) and genuinely missing (NotFound) must be
        // indistinguishable -- neither may reveal which one actually happened.
      }

      const conflict = routeErrorResponse(new ConflictError("You already sent this household's last owner an exit door."));
      assert.equal(conflict.status, 409);
      assert.equal((await conflict.json()).error, "This request conflicts with the current state.");

      // An unrecognized error (a DB driver failure, a bug, anything not in
      // the list above) must NEVER leak its real message to the client --
      // this is the one branch every route's fallback message overrides,
      // but the underlying contract lives here.
      const unexpected = routeErrorResponse(new Error("password authentication failed for user \"postgres\" at 10.0.4.12:5432"));
      assert.equal(unexpected.status, 500);
      const unexpectedBody = await unexpected.json();
      assert.equal(unexpectedBody.error, "Database error");
      assert.ok(!JSON.stringify(unexpectedBody).includes("10.0.4.12"), "the real driver error text must never reach the response body");
    },
  );

  scenario(
    "9. revoking a well-formed but nonexistent invitation id returns a safe 404, never a 500 (Flow 8 follow-up fix to Flow 7's route)",
    async () => {
      asUser(ownerA);
      const res = await deleteInvitation(
        requestFor("http://localhost/api/household/invitations/00000000-0000-4000-8000-0000000000ff", {
          household: accountA,
          method: "DELETE",
        }),
        { params: Promise.resolve({ id: "00000000-0000-4000-8000-0000000000ff" }) },
      );
      assert.equal(res.status, 404, "requestInvitationRevocation()'s DeletionValidationError must map to 404, not fall through to routeErrorResponse()'s generic 500");
      const body = await res.json();
      assert.equal(body.error, "Not found");
      assertNoInternalLeak(JSON.stringify(body), "missing-invitation response");
    },
  );

  scenario(
    "10. GET /api/household returns the caller's real active household name (UI wiring for the household settings page), never another household's",
    async () => {
      asUser(ownerA);
      const res = await getHousehold(requestFor("http://localhost/api/household", { household: accountA }));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.activeHouseholdId, accountA);
      assert.equal(body.activeHouseholdName, "Household A");
      assert.ok(!JSON.stringify(body).includes("Household B"), "must never leak a different household's name");
    },
  );

  scenario(
    "11. a stale/expired session is refused for household deletion, even with a correct confirmName (recent-auth guard, Flow 8 sabotage-verified)",
    async () => {
      asUser(ownerA);
      process.env.DEV_LAST_SIGN_IN_AT = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      try {
        const res = await deleteHousehold(
          requestFor("http://localhost/api/household", {
            household: accountA,
            method: "DELETE",
            body: { confirmName: "Household A" },
          }),
        );
        assert.equal(res.status, 401, "a session that signed in 20 minutes ago must be refused before any deletion logic runs");
        const body = await res.json();
        assert.equal(body.error, "Please sign in again to confirm it's you before continuing.");
        assertNoInternalLeak(JSON.stringify(body), "stale-session household-deletion response");
      } finally {
        delete process.env.DEV_LAST_SIGN_IN_AT;
      }

      const stillThere = await db.query("select id from accounts where id = $1", [accountA]);
      assert.equal(stillThere.rows.length, 1, "the household must still exist -- a blocked deletion must never partially apply");
    },
  );

  scenario("12. sign-up skips the household currency only for a live invitation issued to that address", async () => {
    // app/api/auth/signup asks every new household for its currency, except a person joining someone else's household
    // from an invitation link. That exception rests on this check alone, so it must say no to everything else.
    const { invitationIsFor } = await import("@/lib/auth/signup-invited");
    const { createHash } = await import("node:crypto");
    const hash = (t: string) => createHash("sha256").update(t).digest("hex");
    const add = (token: string, email: string, extra = "now()+interval '7 days', null, null") =>
      db.query(`INSERT INTO household_invitations(household_id,email,role,token_hash,invited_by,expires_at,accepted_at,revoked_at) VALUES($1,$2,'member',$3,$4,${extra})`, [accountA, email, hash(token), ownerA]);
    const live = "live-token-" + "a".repeat(32), expired = "expired-token-" + "b".repeat(32), used = "used-token-" + "c".repeat(32), revoked = "revoked-token-" + "d".repeat(32);
    await add(live, "newcomer@example.com");
    await add(expired, "late@example.com", "now()-interval '1 minute', null, null");
    await add(used, "used@example.com", "now()+interval '7 days', now(), null");
    await add(revoked, "revoked@example.com", "now()+interval '7 days', null, now()");

    assert.equal(await invitationIsFor(live, "newcomer@example.com"), true);
    assert.equal(await invitationIsFor(live, "  Newcomer@Example.com "), true, "the address is compared the way acceptInvitation() compares it");
    assert.equal(await invitationIsFor(live, "someone-else@example.com"), false, "a real token with another address");
    assert.equal(await invitationIsFor(live, ""), false);
    assert.equal(await invitationIsFor("", "newcomer@example.com"), false);
    assert.equal(await invitationIsFor("not-a-token-" + "z".repeat(32), "newcomer@example.com"), false, "a well-shaped token nobody issued");
    assert.equal(await invitationIsFor(hash(live), "newcomer@example.com"), false, "the stored hash is not the token");
    assert.equal(await invitationIsFor(expired, "late@example.com"), false);
    assert.equal(await invitationIsFor(used, "used@example.com"), false);
    assert.equal(await invitationIsFor(revoked, "revoked@example.com"), false);
    // An invitation to a household that has since been deleted cannot be joined, so it does not skip the currency either.
    await db.query("UPDATE accounts SET lifecycle_state='soft_deleted' WHERE id=$1", [accountA]);
    try { assert.equal(await invitationIsFor(live, "newcomer@example.com"), false, "the inviting household is gone"); }
    finally { await db.query("UPDATE accounts SET lifecycle_state='active' WHERE id=$1", [accountA]); }
    assert.equal(await invitationIsFor(live, "newcomer@example.com"), true);
    // It only reads: the invitation is still there to be accepted.
    const after = await db.query<{ accepted_at: string | null }>("SELECT accepted_at FROM household_invitations WHERE token_hash=$1", [hash(live)]);
    assert.equal(after.rows[0].accepted_at, null);
    await db.query("DELETE FROM household_invitations WHERE token_hash = ANY($1)", [[live, expired, used, revoked].map(hash)]);
  });

  scenario("12b. the join page names the household only to the person the live invitation was sent to", async () => {
    const { acceptInvitation } = await import("@/lib/household/repo");
    const { invitedHousehold } = await import("@/lib/auth/signup-invited");
    const { POST: look } = await import("@/app/api/household/invitations/look/route");
    const { createHash } = await import("node:crypto");
    const hash = (t: string) => createHash("sha256").update(t).digest("hex");
    const live = "look-live-" + "f".repeat(33), expired = "look-old-" + "g".repeat(33), revoked = "look-off-" + "h".repeat(33);
    const name = (await db.query<{ name: string }>("SELECT name FROM accounts WHERE id=$1", [accountA])).rows[0].name;
    for (const [token, rest] of [[live, "now()+interval '7 days', null"], [expired, "now()-interval '1 minute', null"], [revoked, "now()+interval '7 days', now()"]]) {
      await db.query(`INSERT INTO household_invitations(household_id,email,role,token_hash,invited_by,expires_at,revoked_at) VALUES($1,$2,'member',$3,$4,${rest})`, [accountA, `${token.slice(0, 8)}@example.com`, hash(token), ownerA]);
    }
    const to = (token: string) => `${token.slice(0, 8)}@example.com`;
    try {
      assert.deepEqual(await invitedHousehold(live, ownerB, ` ${to(live).toUpperCase()} `), { household: name, joined: false });
      assert.equal(await invitedHousehold(live, ownerB, "someone-else@example.com"), null, "another address");
      assert.equal(await invitedHousehold(live, ownerB, ""), null);
      assert.equal(await invitedHousehold(hash(live), ownerB, to(live)), null, "the stored hash is not the token");
      assert.equal(await invitedHousehold(expired, ownerB, to(expired)), null);
      assert.equal(await invitedHousehold(revoked, ownerB, to(revoked)), null);
      await db.query("UPDATE accounts SET lifecycle_state='soft_deleted' WHERE id=$1", [accountA]);
      try { assert.equal(await invitedHousehold(live, ownerB, to(live)), null, "a deleted household is not named"); }
      finally { await db.query("UPDATE accounts SET lifecycle_state='active' WHERE id=$1", [accountA]); }
      await assert.rejects(() => invitedHousehold(live, ownerB, to(live), { connect: async () => { throw new Error("down"); } } as never), "no answer is not an answer of no");

      // The route: a real link held by the wrong account and a made-up one get the same words, and never the name.
      asUser(ownerB);
      const ask = async (token: string) => {
        const response = await look(new Request("http://localhost/api/household/invitations/look", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ token }) }));
        return { status: response.status, body: await response.text() };
      };
      const wrong = await ask(live), madeUp = await ask("nobody-issued-" + "z".repeat(30));
      assert.equal(wrong.status, 200);
      assert.deepEqual(wrong, madeUp);
      assert.equal(JSON.parse(wrong.body).forYou, false);
      assert.ok(!wrong.body.includes(name));

      // Nothing was used up by looking, and once joined the same person (and nobody else) is told they are in.
      assert.equal(await acceptInvitation(live, ownerB, to(live)), accountA);
      assert.deepEqual(await invitedHousehold(live, ownerB, to(live)), { household: name, joined: true });
      assert.equal(await invitedHousehold(live, ownerA, to(live)), null);
      await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      assert.equal(await invitedHousehold(live, ownerB, to(live)), null, "removed since: the used link names nothing");
    } finally {
      await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      await db.query("DELETE FROM household_invitations WHERE token_hash = ANY($1)", [[live, expired, revoked].map(hash)]);
    }
  });

  scenario("13. pressing Join again after joining lands that same account in the household, and tells nobody else anything", async () => {
    const { acceptInvitation, householdAlreadyJoined, ForbiddenError: Forbidden } = await import("@/lib/household/repo");
    const { createHash } = await import("node:crypto");
    const token = "join-twice-" + "e".repeat(32);
    const hash = createHash("sha256").update(token).digest("hex");
    await db.query("INSERT INTO household_invitations(household_id,email,role,token_hash,invited_by,expires_at) VALUES($1,'joiner@example.com','member',$2,$3,now()+interval '7 days')", [accountA, hash, ownerA]);
    try {
      assert.equal(await householdAlreadyJoined(token, ownerB), null, "not joined yet: nothing to say");
      assert.equal(await acceptInvitation(token, ownerB, "joiner@example.com"), accountA);
      // A second acceptance is still refused by acceptInvitation itself; nothing is granted twice.
      await assert.rejects(() => acceptInvitation(token, ownerB, "joiner@example.com"), Forbidden);
      assert.equal(await householdAlreadyJoined(token, ownerB), accountA, "the account that joined is taken to the household");
      assert.equal(await householdAlreadyJoined(token, ownerA), null, "another account holding the token learns nothing");
      assert.equal(await householdAlreadyJoined(hash, ownerB), null, "the stored hash is not the token");
      assert.equal(await householdAlreadyJoined("", ownerB), null);
      assert.equal(await householdAlreadyJoined(token, "not-a-user-id"), null);
      const members = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      assert.equal(members.rows[0].n, 1, "one membership, however many times Join is pressed");

      // The route answers the second press like the first: ok, with the household to open.
      const { POST: accept } = await import("@/app/api/household/invitations/accept/route");
      asUser(ownerB);
      const again = await accept(new Request("http://localhost/api/household/invitations/accept", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ token }) }));
      assert.equal(again.status, 200);
      assert.equal((await again.json()).householdId, accountA);
      // Someone else with the same link still gets the one generic refusal.
      asUser(ownerA);
      const other = await accept(new Request("http://localhost/api/household/invitations/accept", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost" }, body: JSON.stringify({ token }) }));
      assert.equal(other.status, 400);
      assert.match((await other.json()).error, /invalid or has expired/);

      // A household that has been deleted is not opened by the old link either.
      await db.query("UPDATE accounts SET lifecycle_state='soft_deleted' WHERE id=$1", [accountA]);
      try { assert.equal(await householdAlreadyJoined(token, ownerB), null, "a deleted household is not opened by pressing Join again"); }
      finally { await db.query("UPDATE accounts SET lifecycle_state='active' WHERE id=$1", [accountA]); }
      assert.equal(await householdAlreadyJoined(token, ownerB), accountA);

      // Removed from the household afterwards: the old link no longer takes them anywhere.
      await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      assert.equal(await householdAlreadyJoined(token, ownerB), null, "a removed member is not let back in by the old link");
    } finally {
      await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      await db.query("DELETE FROM household_invitations WHERE token_hash=$1", [hash]);
    }
  });

  scenario("14. inviting the same address again gives a new link and ends the earlier one, for that household only", async () => {
    const { POST: invite } = await import("@/app/api/household/invitations/route");
    const { acceptInvitation, createInvitation, ForbiddenError: Forbidden } = await import("@/lib/household/repo");
    const post = (email: string) => invite(requestFor("http://localhost/api/household/invitations", { method: "POST", body: { email }, household: accountA }));
    const pending = async (household: string, email: string) => (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM household_invitations WHERE household_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL", [household, email])).rows[0].n;
    const address = "lost-link@example.com";
    try {
      // Household B has its own outstanding invitation for the same address: A's owner must not touch it.
      const forB = await createInvitation(ownerB, accountB, address);
      asUser(ownerA);
      const first = await post(address);
      assert.equal(first.status, 201);
      const firstToken = (await first.json()).token as string;
      // The invitee lost the link; the owner invites the same address again (any letter case). This answered 500.
      const second = await post("Lost-Link@Example.com");
      assert.equal(second.status, 201, "inviting again is not an error");
      const secondToken = (await second.json()).token as string;
      assert.notEqual(secondToken, firstToken);
      assert.equal(await pending(accountA, address), 1, "one outstanding invitation for an address, not two");
      assert.equal(await pending(accountB, address), 1, "another household's invitation to that address is left alone");
      // An invitation that has run out is replaced the same way.
      await db.query("UPDATE household_invitations SET expires_at = now() - interval '1 day' WHERE household_id=$1 AND lower(email)=$2 AND revoked_at IS NULL", [accountA, address]);
      const third = await post(address);
      assert.equal(third.status, 201, "an expired invitation does not block a new one");
      const thirdToken = (await third.json()).token as string;
      assert.equal(await pending(accountA, address), 1);
      // Only the newest link lets anyone in.
      await assert.rejects(() => acceptInvitation(firstToken, ownerB, address), Forbidden);
      await assert.rejects(() => acceptInvitation(secondToken, ownerB, address), Forbidden);
      assert.equal(await acceptInvitation(thirdToken, ownerB, address), accountA);
      // B's invitation still works for B.
      assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM household_invitations WHERE household_id=$1 AND lower(email)=$2 AND revoked_at IS NOT NULL", [accountB, address])).rows[0].n, 0);
      assert.ok(forB.token);
      // A member cannot invite, and cannot end the owner's outstanding invitation by trying.
      asUser(ownerA);
      const kept = await post("kept@example.com");
      assert.equal(kept.status, 201);
      await assert.rejects(() => createInvitation(memberA, accountA, "kept@example.com"));
      assert.equal(await pending(accountA, "kept@example.com"), 1, "a member's attempt ends nothing");
    } finally {
      await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      await db.query("DELETE FROM household_invitations WHERE lower(email) = ANY($1)", [[address, "kept@example.com"]]);
    }
  });

  scenario("15. a removed member's outstanding invitation ends with the membership; a member who presses Join on a new link is simply let in", async () => {
    const { acceptInvitation, createInvitation, removeMember, ForbiddenError: Forbidden } = await import("@/lib/household/repo");
    const address = "came-and-went@example.com";
    const other = "someone-else@example.com";
    const rows = async (sql: string, params: unknown[]) => (await db.query<{ n: number }>(sql, params)).rows[0].n;
    const members = () => rows("SELECT count(*)::int AS n FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
    const pending = (email: string) => rows("SELECT count(*)::int AS n FROM household_invitations WHERE household_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL", [accountA, email]);
    try {
      const first = await createInvitation(ownerA, accountA, address);
      assert.equal(await acceptInvitation(first.token, ownerB, address), accountA);
      // The owner invites the same address again while the person is in the household. The invitation that was used
      // stays as it was (inviting again ends only outstanding ones), and so does an invitation to anyone else.
      const kept = await createInvitation(ownerA, accountA, other);
      const second = await createInvitation(ownerA, accountA, address);
      assert.equal(await rows("SELECT count(*)::int AS n FROM household_invitations WHERE household_id=$1 AND lower(email)=$2 AND accepted_by=$3 AND revoked_at IS NULL", [accountA, address, ownerB]), 1, "the invitation they joined with is left alone");
      assert.equal(await pending(other), 1, "another address's invitation is left alone");
      // Pressing Join on the new link while already in the household: let in, nothing added. This answered 500.
      assert.equal(await acceptInvitation(second.token, ownerB, address), accountA);
      assert.equal(await members(), 1, "still one membership");
      assert.equal((await db.query<{ role: string }>("SELECT role FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB])).rows[0].role, "member");
      await assert.rejects(() => acceptInvitation(second.token, ownerB, address), Forbidden, "that link is used up");
      // Someone else's link is never accepted by a member just because they are a member.
      await assert.rejects(() => acceptInvitation(kept.token, ownerB, address), Forbidden);
      assert.equal(await pending(other), 1);

      // A third invitation is outstanding when the owner removes the person: it ends with the membership, however the
      // owner typed the address. Another household's invitation to that same address is not this household's to end.
      const third = await createInvitation(ownerA, accountA, "Came-And-Went@Example.com");
      const elsewhere = await createInvitation(ownerB, accountB, address);
      const pendingInB = () => rows("SELECT count(*)::int AS n FROM household_invitations WHERE household_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL", [accountB, address]);
      await removeMember(ownerA, accountA, ownerB);
      assert.equal(await members(), 0);
      assert.equal(await pending(address), 0, "no outstanding invitation is left for the removed person");
      await assert.rejects(() => acceptInvitation(third.token, ownerB, address), Forbidden, "the removed person cannot come back with the old link");
      assert.equal(await members(), 0);
      assert.equal(await pending(other), 1, "removing one person ends nobody else's invitation");
      assert.equal(await pendingInB(), 1, "another household's invitation to the same address stays");
      assert.ok(elsewhere.token);

      // The owner can still choose to invite them back, and that new link works.
      const back = await createInvitation(ownerA, accountA, address);
      assert.equal(await acceptInvitation(back.token, ownerB, address), accountA);
      // Leaving on their own ends an outstanding invitation the same way.
      const fifth = await createInvitation(ownerA, accountA, address);
      await removeMember(ownerB, accountA, ownerB);
      assert.equal(await members(), 0);
      assert.equal(await pending(address), 0, "leaving ends the outstanding invitation too");
      assert.equal(await pendingInB(), 1, "leaving one household ends nothing in another");

      // Two presses of Join at the same moment take turns: one joins, the other is told the link is used; one row.
      const sixth = await createInvitation(ownerA, accountA, address);
      const both = await Promise.allSettled([acceptInvitation(sixth.token, ownerB, address), acceptInvitation(sixth.token, ownerB, address)]);
      assert.equal(both.filter((r) => r.status === "fulfilled").length, 1, "exactly one press joins");
      const refused = both.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.ok(refused.reason instanceof Forbidden, `the other is a plain refusal, not a database error: ${String(refused.reason)}`);
      assert.equal(await members(), 1);
      await assert.rejects(() => acceptInvitation(fifth.token, ownerB, address), Forbidden);
      assert.equal(await pending(other), 1);
    } finally {
      await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2", [accountA, ownerB]);
      await db.query("DELETE FROM household_invitations WHERE lower(email) = ANY($1)", [[address, other]]);
    }
  });

  let failures = 0;
  for (const { name, run } of scenarios) {
    try {
      await run();
      console.log(`PASS: ${name}`);
    } catch (error) {
      failures++;
      console.error(`FAIL: ${name}`);
      console.error(error);
    }
  }

  await db.close();

  if (failures > 0) {
    console.error(`\n${failures} of ${scenarios.length} authz-http scenarios failed.`);
    process.exitCode = 1;
  } else {
    console.log(`\nauthz-http regressions passed: all ${scenarios.length} scenarios.`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
