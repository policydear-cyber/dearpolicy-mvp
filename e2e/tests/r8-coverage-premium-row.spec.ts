/**
 * New-household score round 18: a certificate's reading included its premium line, so Coverage showed "1 cover ·
 * 2 benefits", listed "Critical Illness premium payable each month S$55 a month" as a benefit, and the card's sum insured
 * twice (the premium row stopped the only-row fold). A premium row is now a quiet line on the card, not a benefit; where
 * the card's own premium line already says it from the same page it is not said again. Rows that pay a premium back
 * ("Waiver of Premium") stay benefits. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-coverage-premium-row
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const src = (documentId: string, page = 1) => ({ documentId, document: "Certificate", page, excerpt: "printed line" });
const cover = (key: string, product: string, sum: number, documentId: string) => ({ personId: "p1", coverKey: key, product, cover: product, plan: null, riderOf: null,
  policyNumber: "SYN-1", sumInsured: sum, premium: null as number | null, premiumFrequency: null as string | null, startDate: null, endDate: null, currency: "SGD", source: src(documentId) });
const row = (key: string, benefit: string, amount: number, documentId: string, unit = "lump_sum", period: string | null = null) => ({ coverKey: key, benefit, section: null, pays: unit === "per_period" ? "per_period" : "amount",
  figure: { kind: "printed", amount, currency: "SGD", unit, period }, qualifier: null, fromDay: null, maxDays: null, conditions: [], source: src(documentId) });

const table = {
  enabled: true,
  people: [{ id: "p1", name: "Ann Example", scheduleLines: [],
    covers: [cover("ci", "Critical Illness", 150000, "d1"), { ...cover("life", "Harbour Life", 100000, "d2"), premium: 30, premiumFrequency: "a year" }],
    rows: [row("ci", "Critical Illness Sum Insured", 150000, "d1"), { ...row("ci", "Critical Illness premium payable each month", 55, "d1", "per_period", "month"), conditions: ["Premium rates are not guaranteed"] },
      row("life", "Annual Premium", 30, "d2", "per_period", "year"), row("life", "Waiver of Premium", 5000, "d2")] }],
  documents: [{ id: "d1", name: "Certificate", state: "read" }, { id: "d2", name: "Schedule", state: "read" }],
  unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [],
};

async function mock(page: Page) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/benefit-table") return json(route, table);
    if (p === "/api/ledger") return json(route, { rows: [], scheduleLines: [], family: [], reading: { pending: 0, inProgress: false } });
    if (p === "/api/benefits") return json(route, { benefits: [], documents: [] });
    return json(route, {});
  });
}

for (const width of [390, 1280]) test(`Coverage shows a premium row as a premium, not a benefit (${width}px, round 18)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await mock(page);
  await page.goto("/ledger");
  const cards = page.getByTestId("table-cover");
  await expect(cards).toHaveCount(2);
  // Two benefits: the sum row (folded into its card) and Waiver of Premium; the premiums charged are not benefits.
  await expect(page.locator(".cov-person-head")).toContainText("2 covers · 2 benefits");
  const ci = cards.filter({ hasText: "Critical Illness" });
  expect((await ci.innerText()).split("S$150,000").length - 1).toBe(1);
  await expect(ci.getByTestId("table-key")).toHaveCount(0);
  await expect(ci.getByTestId("table-premium-row")).toContainText("Critical Illness premium payable each month: S$55");
  // The label already says "each month": the figure does not say it again (round 26).
  await expect(ci.getByTestId("table-premium-row")).not.toContainText("S$55 a month");
  await expect(ci.getByTestId("table-premium-row").getByRole("link", { name: "Page 1 of Certificate" })).toBeVisible();
  await expect(ci.getByTestId("table-premium-row")).toContainText("Premium rates are not guaranteed");
  // The card's own premium line already says S$30 a year from the same page: not again; the waiver stays a benefit.
  const life = cards.filter({ hasText: "Harbour Life" });
  await expect(life.getByTestId("table-premium-row")).toHaveCount(0);
  await expect(life).not.toContainText("Annual Premium");
  await expect(life.getByTestId("table-row")).toContainText("Waiver of Premium");
});
