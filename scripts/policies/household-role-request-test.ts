/** The household role (components/household-role.tsx) is asked for once per page load, however many parts of the page
 * need it and whenever they mount: a role the server confirmed is shared for a few seconds (Test engineer #710: Coverage
 * made 3 requests). A role that could not be read is never kept, so the next part asks again. Made-up households; the
 * network is a counter. No database.
 *   node --import tsx scripts/policies/household-role-request-test.ts */
import assert from "node:assert/strict";
import { loadHouseholdRole, ROLE_SHARED_MS } from "../../components/household-role";

let calls = 0; let answer: () => Response = () => new Response("{}", { status: 500 });
globalThis.fetch = (async () => { calls++; return answer(); }) as typeof fetch;
const household = (role: string) => () => new Response(JSON.stringify({ activeHouseholdId: "h1", memberships: [{ householdId: "h2", role: "owner" }, { householdId: "h1", role }] }), { status: 200 });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let passed = 0;
  // 1. Not readable: nothing is kept, each later caller asks again.
  assert.equal(await loadHouseholdRole(), null);
  await wait(5);
  assert.equal(await loadHouseholdRole(), null);
  assert.equal(calls, 2, "a role that could not be read is asked for again");
  passed++;
  // 2. Confirmed member: callers in the same tick and callers that mount later share one request.
  await wait(5); calls = 0; answer = household("member");
  const [a, b] = await Promise.all([loadHouseholdRole(), loadHouseholdRole()]);
  await wait(50);
  const c = await loadHouseholdRole();
  assert.deepEqual([a, b, c], ["member", "member", "member"], "the role of the ACTIVE household");
  assert.equal(calls, 1, "one request for the page");
  passed++;
  // 3. It is not kept for good: after the share time the server is asked again, and a changed role is seen.
  assert.ok(ROLE_SHARED_MS >= 1000 && ROLE_SHARED_MS <= 10000, "a few seconds, never minutes");
  answer = household("owner");
  await wait(ROLE_SHARED_MS + 100);
  assert.equal(await loadHouseholdRole(), "owner");
  assert.equal(calls, 2);
  passed++;
  // 4. An unknown role value is not a role, and is not kept.
  await wait(ROLE_SHARED_MS + 100); calls = 0; answer = household("viewer");
  assert.equal(await loadHouseholdRole(), null);
  await wait(5);
  assert.equal(await loadHouseholdRole(), null);
  assert.equal(calls, 2);
  passed++;
  console.log(`household-role-request: ${passed} passed`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
