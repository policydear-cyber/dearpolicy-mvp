/**
 * Home's first load says what is loading and, after a few seconds, that it is still going (Live tester, 14 Dec: a cold
 * load sat on a bare "Loading…" for several seconds). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-home-loading
 */
import { test, expect, type Route } from "@playwright/test";

const T0 = new Date("2026-12-14T09:00:00Z").getTime();
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

test("A slow first load says what is loading, then that it is still loading", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await new Promise((r) => setTimeout(r, 8000)); return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  const loading = page.getByTestId("home-loading");
  await expect(loading).toHaveText("Loading your cover…");
  await expect(loading).toHaveText("Still loading your cover. On a slow connection this can take a few more seconds.", { timeout: 7000 });
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await expect(loading).toHaveCount(0);
});

test("The still-loading words come only after five seconds, stay one status, and go when the data arrives (clock)", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  // Paused before the page loads, so only runFor moves the clock: the five-second boundary is exact (4999 ms vs 5000 ms).
  await page.clock.install({ time: T0 });
  await page.clock.pauseAt(T0 + 1000);
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await ready; return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  const loading = page.getByTestId("home-loading");
  await expect(loading).toHaveText("Loading your cover…");
  await expect(loading).toHaveAttribute("role", "status");
  await page.clock.runFor(2000);
  await expect(loading).toHaveText("Loading your cover…");
  await page.clock.runFor(2999);
  await expect(loading).toHaveText("Loading your cover…");
  await page.clock.runFor(1);
  await expect(loading).toHaveText("Still loading your cover. On a slow connection this can take a few more seconds.");
  await expect(loading).toHaveAttribute("role", "status");
  release();
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await expect(loading).toHaveCount(0);
});

test("A load that finishes before five seconds never shows the still-loading words (clock)", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  // Paused before the page loads, so only runFor moves the clock: the five-second boundary is exact (4999 ms vs 5000 ms).
  await page.clock.install({ time: T0 });
  await page.clock.pauseAt(T0 + 1000);
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await ready; return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  await expect(page.getByTestId("home-loading")).toHaveText("Loading your cover…");
  await page.clock.runFor(3000);
  release();
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await page.clock.runFor(5000);
  await expect(page.getByText("Still loading your cover", { exact: false })).toHaveCount(0);
});

// First-use phone walk, 24 Dec: a new household's very first Home showed the returning household's heading ("Your
// family's protection") with Add person and Upload while it loaded, then swapped to the getting-started steps.
const EMPTY = { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } };
const FILLED = { ...EMPTY, family: [{ id: "11111111-1111-4111-8111-111111111111", display_name: "Lim Ah Kow", preferred_name: "Ah Kow", relationship: "self" }],
  activeMember: { id: "11111111-1111-4111-8111-111111111111", display_name: "Lim Ah Kow", preferred_name: "Ah Kow", relationship: "self" }, quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } };

async function slowHome(page: import("@playwright/test").Page, body: unknown) {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  await page.unroute("**/api/**").catch(() => undefined);
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await ready; return json(route, body); }
    return json(route, {});
  });
  return release;
}

test("A new household's first Home shows only the loading card, never the returning household's heading and buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const release = await slowHome(page, EMPTY);
  await page.goto("/");
  await expect(page.getByTestId("home-loading")).toHaveText("Loading your cover…");
  await expect(page.getByText("Your family’s protection")).toBeHidden();
  await expect(page.locator(".member-pill.add:visible")).toHaveCount(0);
  await expect(page.locator(".home-cards-head")).toBeHidden();
  // The page still has one heading for a screen reader while it loads.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Home");
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Let’s read your first policy.");
  await expect(page.getByTestId("empty-portfolio")).toBeVisible();
});

test("Once this browser has shown the household's cover, a later load keeps the heading while it loads; an empty household never counts", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release = await slowHome(page, FILLED);
  await page.goto("/");
  await expect(page.getByTestId("home-loading")).toBeVisible();
  await expect(page.locator(".home-cards-head")).toBeHidden();
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ah Kow’s protection");
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.homeSeen"))).toBe("1");

  // The heading, people and Upload are in place from the first paint, so nothing moves when the page wakes up
  // (Test engineer, PR 1375: they used to appear late and push the loading card down, layout shift 0.159).
  await page.addInitScript(() => {
    const w = window as unknown as { __shift: number };
    w.__shift = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.__shift += (e as unknown as { value: number }).value; }).observe({ type: "layout-shift", buffered: true });
  });
  release = await slowHome(page, FILLED);
  await page.reload();
  await expect(page.getByTestId("home-loading")).toHaveText("Loading your cover…");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your family’s protection");
  await expect(page.getByTestId("home-first-load")).toBeHidden();
  await expect(page.locator(".member-pill.add")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-home-seen"))).toBe("1");
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBeLessThan(0.02);
  release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ah Kow’s protection");

  // A household that is still empty never sets the flag.
  await page.evaluate(() => localStorage.removeItem("dearpolicy.homeSeen"));
  release = await slowHome(page, EMPTY);
  await page.reload();
  await expect(page.getByTestId("home-loading")).toBeVisible();
  await expect(page.locator(".home-cards-head")).toBeHidden();
  release();
  await expect(page.getByTestId("empty-portfolio")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.homeSeen"))).toBeNull();
});

test("Tapping another person shows their name and that their cover is loading, never the last person's cards", async ({ page }) => {
  let release!: () => void;
  const ready = new Promise<void>((r) => { release = r; });
  const family = [["m1", "Ada Vale", "self"], ["m2", "Bram Vale", "spouse"]].map(([id, display_name, relationship]) => ({ id, display_name, relationship, policy_count: 1, cover_count: 1 }));
  const card = (category: string) => ({ category, status: "covered", reviewRequired: false, amount: null, displayAmount: null, currency: null, count: 1, policyNames: ["Wren Plan"], derived: false });
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (url.pathname === "/api/dashboard") {
      const second = url.searchParams.get("familyMemberId") === "m2";
      if (second) await ready;
      return json(route, { family, activeMember: family[second ? 1 : 0], coverages: [card(second ? "Dental" : "Travel")], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } });
    }
    return json(route, {});
  });
  await page.goto("/");
  const cards = page.getByTestId("home-cards"), loading = page.getByTestId("home-loading"), pill = (name: string) => page.locator(".member-pill", { hasText: name });
  await expect(cards).toContainText("Travel");
  await pill("Bram Vale").click();
  await expect(page.locator("#home-cards-title")).toHaveText("Bram Vale\u2019s protection");
  await expect(pill("Bram Vale")).toHaveAttribute("aria-pressed", "true");
  await expect(pill("Ada Vale")).toHaveAttribute("aria-pressed", "false");
  await expect(loading).toHaveText("Loading Bram Vale\u2019s cover\u2026");
  await expect(cards).toHaveCount(0);
  release();
  await expect(cards).toContainText("Dental");
  await expect(loading).toHaveCount(0);
  await expect(cards).not.toContainText("Travel");
});
