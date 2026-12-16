/**
 * New-household score round 22: a person whose only document is still being read had a Coverage card saying "No cover is
 * shown … yet" with "Something looks wrong? Tell us". The card now names their document as still being read, with no
 * "Tell us"; a person with nothing being read keeps the old card. The owner's own Home says "Your document". APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-coverage-still-reading
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const src = { documentId: "d1", document: "Certificate", page: 1, excerpt: "printed line" };
const table = {
  enabled: true,
  people: [
    { id: "p1", name: "Ann Example", scheduleLines: [], reading: [],
      covers: [{ personId: "p1", coverKey: "ci", product: "Critical Illness", cover: "Critical Illness", plan: null, riderOf: null, policyNumber: "SYN-1", sumInsured: 70000, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source: src }],
      rows: [{ coverKey: "ci", benefit: "Death Benefit", section: null, pays: "amount", figure: { kind: "printed", amount: 70000, currency: "SGD", unit: "lump_sum" }, qualifier: null, fromDay: null, maxDays: null, conditions: [], source: src }] },
    { id: "p2", name: "Lee Wei Ming", scheduleLines: [], reading: ["Shield Schedule"], covers: [], rows: [] },
    { id: "p3", name: "Kim Example", scheduleLines: [], reading: [], covers: [], rows: [] },
  ],
  documents: [{ id: "d1", name: "Certificate", state: "read" }, { id: "d2", name: "Shield Schedule", state: "waiting" }],
  unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [],
};

async function mock(page: Page) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/benefit-table") return json(route, table);
    if (p === "/api/ledger") return json(route, { rows: [], scheduleLines: [], family: [], reading: { pending: 1, inProgress: true } });
    if (p === "/api/benefits") return json(route, { benefits: [], documents: [] });
    return json(route, {});
  });
}

for (const width of [390, 320]) test(`Coverage names a person's document still being read, with no Tell us (${width}px, round 22)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await mock(page);
  await page.goto("/ledger");
  const wei = page.getByTestId("table-person").filter({ has: page.getByRole("heading", { name: "Lee Wei Ming" }) });
  await expect(wei.getByTestId("table-person-reading")).toHaveText("Lee Wei Ming’s Shield Schedule is still being read. Its cover shows here when DearPolicy has finished.");
  await expect(wei.getByTestId("table-person-none")).toHaveCount(0);
  await expect(wei.getByText("Tell us")).toHaveCount(0);
  // Nothing of Kim's is being read: the usual card, with its Tell us.
  const kim = page.getByTestId("table-person").filter({ has: page.getByRole("heading", { name: "Kim Example" }) });
  await expect(kim.getByTestId("table-person-none")).toContainText("No cover found for Kim Example yet.");
  await expect(kim.getByTestId("table-person-reading")).toHaveCount(0);
  await expect(kim.getByText("Tell us")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
