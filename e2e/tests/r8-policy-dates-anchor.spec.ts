/**
 * Life stages' "Answer under Policy dates on Home" lands on Home's Policy dates: the page waits for the dates to load
 * (no jump to a section that is not there yet), then shows the heading clear of any sticky header, and takes the
 * "#policy-dates" off the address so it happens once. APIs mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-policy-dates-anchor
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const family = [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 2 }];
const dashboard = { family, activeMember: family[0], coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 2 } };
const passed = { key: "p1", name: "Business Single Trip", insurer: "Harbour General", state: "renewal_due", documentIds: ["d1"], endsOn: "2026-06-30", endsText: "30 Jun 2026",
  source: { documentId: "d1", page: 1 }, daysLeft: -160, startedOn: "2026-06-01", sooner: [], renewal: null, severalPolicies: false };

for (const [label, viewport] of [["phone", { width: 390, height: 600 }], ["desktop", { width: 1280, height: 600 }]] as const) {
  test(`${label}: no jump before the dates load, then the heading is in view once and the hash is gone`, async ({ page }) => {
    await page.setViewportSize(viewport);
    let release!: () => void;
    const ready = new Promise<void>((r) => { release = r; });
    await page.route("**/api/**", async (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
      if (p === "/api/dashboard") return json(route, dashboard);
      if (p === "/api/policies/dates") { await ready; return json(route, { policies: [passed], canAnswer: true }); }
      return json(route, {});
    });
    await page.goto("/?familyMemberId=m1#policy-dates");
    await expect(page.getByTestId("home-no-cards").or(page.getByTestId("home-cards"))).toBeVisible();
    // Before the dates arrive: nothing to jump to, and the page has not moved.
    await expect(page.getByTestId("home-policy-dates")).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Make the page tall enough that the section has to be scrolled to.
    await page.addStyleTag({ content: ".page-header, .home-hero, section.section:first-of-type { min-height: 900px; }" });
    release();
    const heading = page.getByRole("heading", { name: "Policy dates" });
    await expect(heading).toBeInViewport();
    // Clear of a sticky header: nothing else sits on top of the heading's middle.
    const covered = await heading.evaluate((h) => { const r = h.getBoundingClientRect(); const top = document.elementFromPoint(r.left + 4, r.top + r.height / 2); return !(top && (top === h || h.contains(top))); });
    expect(covered).toBe(false);
    await expect(page).toHaveURL(/\/\?familyMemberId=m1$/);
  });
}
