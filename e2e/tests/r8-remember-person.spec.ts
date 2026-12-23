/**
 * Home and Life stages open on the person last chosen on Home on this device, not always on the household's opening
 * person: a member (a spouse who signs in) otherwise lands on the owner every visit (TE2 round 97 #1). An id that is no
 * one in the household falls back to the opening person, never "This person isn't in your household". APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-remember-person
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const RAHUL = "00000000-0000-4000-8000-000000000001", GRACE = "00000000-0000-4000-8000-000000000002", GONE = "00000000-0000-4000-8000-000000000009";
const family = [{ id: RAHUL, display_name: "Rahul Menon", relationship: "self" }, { id: GRACE, display_name: "Grace Menon", relationship: "spouse" }];
const stages = (id: string | null) => ({ member: id ? { id, name: family.find((m) => m.id === id)!.display_name } : null, policies: [], stages: [], renewalDue: [], notRenewed: [], noDates: [], age: null });

async function mock(page: Page, remembered: string | null, asked: string[]) {
  if (remembered) await page.addInitScript((id) => localStorage.setItem("dearpolicy.lastPerson", id), remembered);
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()), p = url.pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "member" }] });
    if (p === "/api/policies/life-stages") {
      const m = url.searchParams.get("member") ?? "";
      asked.push(`life:${m}`);
      return json(route, stages(m ? (family.some((f) => f.id === m) ? m : null) : RAHUL));
    }
    if (p === "/api/dashboard") {
      asked.push(`home:${url.searchParams.get("familyMemberId") ?? ""}`);
      return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } });
    }
    return json(route, {});
  });
}

test("Life stages with no person asked for opens on the person last chosen on this device", async ({ page }) => {
  const asked: string[] = [];
  await mock(page, GRACE, asked);
  await page.goto("/life-stages");
  await expect(page.locator("main")).toContainText("Grace Menon");
  expect([...new Set(asked)]).toEqual([`life:${GRACE}`]); // dev mode may run the effect twice
});

test("a remembered person no longer in the household falls back to the opening person, never 'isn't in your household'", async ({ page }) => {
  const asked: string[] = [];
  await mock(page, GONE, asked);
  await page.goto("/life-stages");
  await expect(page.locator("main")).toContainText("Rahul Menon");
  await expect(page.locator("main")).not.toContainText("isn’t in your household");
  expect([...new Set(asked)]).toEqual([`life:${GONE}`, "life:"]);
});

test("a person asked for in the link wins over the remembered one", async ({ page }) => {
  const asked: string[] = [];
  await mock(page, GRACE, asked);
  await page.goto(`/life-stages?member=${RAHUL}`);
  await expect(page.locator("main")).toContainText("Rahul Menon");
  expect([...new Set(asked)]).toEqual([`life:${RAHUL}`]);
});

test("Home asks for the remembered person first; with nothing remembered it asks for no one", async ({ page, context }) => {
  const asked: string[] = [];
  await mock(page, GRACE, asked);
  await page.goto("/");
  await expect.poll(() => asked[0]).toBe(`home:${GRACE}`);
  const fresh = await context.newPage(), freshAsked: string[] = [];
  await page.close();
  await fresh.addInitScript(() => localStorage.removeItem("dearpolicy.lastPerson"));
  await mock(fresh, null, freshAsked);
  await fresh.goto("/");
  await expect.poll(() => freshAsked[0]).toBe("home:");
});
