/** Home asks for the policy dates at the same moment as its cards when it opens on the person last chosen here, once, and
 * never shows one person's dates under another (live check, 26 Dec: the list came seconds after the cards). APIs mocked. */
import { test, expect, type Route } from "@playwright/test";

const ALEX = "11111111-1111-4111-8111-111111111111", BEA = "22222222-2222-4222-8222-222222222222";
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const family = [{ id: ALEX, display_name: "Alex Tan", relationship: "self", policy_count: 1 }, { id: BEA, display_name: "Bea Tan", relationship: "spouse", policy_count: 1 }];
const dates = (id: string | null) => ({ memberId: id, canAnswer: true, policies: [{ key: `k-${id}`, name: id === BEA ? "Bea Home Plan" : "Alex Trip Plan", insurer: "Harbour General", state: "until", documentIds: ["d1"], endsOn: "2027-06-30", endsText: "30 Jun 2027",
  source: { documentId: "d1", page: 1 }, daysLeft: 180, startedOn: "2026-07-01", sooner: [], renewal: null, severalPolicies: false }] });

test("the dates are asked for before the cards answer, once, and follow the person chosen", async ({ page }) => {
  const asked: string[] = []; let release = () => {}; let held: Promise<void> | null = new Promise<void>((r) => { release = r; });
  await page.addInitScript((id) => { if (!localStorage.getItem("dearpolicy.lastPerson")) localStorage.setItem("dearpolicy.lastPerson", id); localStorage.setItem("dearpolicy.homeSeen", "1"); }, ALEX);
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (u.pathname === "/api/dashboard") {
      if (held) await held;
      return json(route, { family, activeMember: family.find((f) => f.id === u.searchParams.get("familyMemberId")) ?? family[0], coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } });
    }
    if (u.pathname === "/api/policies/dates") { asked.push(u.searchParams.get("member")!); return json(route, dates(u.searchParams.get("member"))); }
    return json(route, {});
  });
  await page.goto("/");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect(page.getByTestId("home-policy-dates")).toHaveCount(0);
  release(); held = null;
  const list = page.getByTestId("home-policy-dates");
  await expect(list).toContainText("Alex Trip Plan");
  expect(new Set(asked)).toEqual(new Set([ALEX]));
  await page.getByRole("button", { name: /Bea/ }).first().click();
  await expect(list).toContainText("Bea Home Plan");
  await expect(list).not.toContainText("Alex Trip Plan");
});

test("dates asked for while the first document was still being read are not shown once its cover is there", async ({ page }) => {
  let ready = false;
  const alex = { ...family[0], policy_count: 0 };
  await page.addInitScript((id) => { localStorage.setItem("dearpolicy.lastPerson", id); localStorage.setItem("dearpolicy.homeSeen", "1"); }, ALEX);
  await page.route("**/api/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (u.pathname === "/api/dashboard") {
      if (u.searchParams.get("poll")) ready = true;
      const who = ready ? family[0] : alex;
      return json(route, { family: [who, family[1]], activeMember: who, reading: ready ? 0 : 1, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: ready ? 1 : 0 } });
    }
    if (u.pathname === "/api/policies/dates") return json(route, ready ? dates(ALEX) : { memberId: ALEX, canAnswer: true, policies: [] });
    return json(route, {});
  });
  await page.goto("/");
  await expect(page.getByTestId("home-policy-dates")).toContainText("Alex Trip Plan", { timeout: 15_000 });
});
