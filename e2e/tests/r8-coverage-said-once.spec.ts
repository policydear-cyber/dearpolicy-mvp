/**
 * New-household score round 14: Coverage showed a cover's sum insured on its card, then the same figure again in its only
 * row ("Critical Illness - Sum Insured for <person>", same page). It is now said once, on the card; a row that names
 * anything else, or prints another figure or page, stays. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-coverage-said-once
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const src = (documentId: string, page = 1) => ({ documentId, document: "Certificate", page, excerpt: "printed line" });
const cover = (key: string, product: string, sum: number, documentId: string) => ({ personId: "p1", coverKey: key, product, cover: product, plan: null, riderOf: null,
  policyNumber: "SYN-1", sumInsured: sum, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source: src(documentId) });
const row = (key: string, benefit: string, amount: number, documentId: string, page = 1) => ({ coverKey: key, benefit, section: null, pays: "amount",
  figure: { kind: "printed", amount, currency: "SGD", unit: "lump_sum" }, qualifier: null, fromDay: null, maxDays: null, conditions: [], source: src(documentId, page) });

const LONG = "The sum insured is paid only where the diagnosis is made by a registered specialist and confirmed by the tests the policy wording lists";
const table = {
  enabled: true,
  people: [{ id: "p1", name: "Ann Example", scheduleLines: [],
    covers: [cover("ci", "Critical Illness", 70000, "d1"), cover("life", "Harbour Life", 150000, "d2"), cover("acc", "Accident Guard", 50000, "d3"),
      { ...cover("tpd", "Disability Shield", 80000, "d4"), premium: 120, premiumFrequency: "yearly", premiumSource: { ...src("d4", 3), document: "Disability" } },
      cover("wait", "Early Illness", 90000, "d5")],
    rows: [row("ci", "Critical Illness - Sum Insured for Ann Example", 70000, "d1"), row("life", "Death Benefit", 150000, "d2"),
      row("acc", "Accident Guard Sum Insured", 50000, "d3", 2), row("tpd", "Disability Shield Sum Insured", 80000, "d4"),
      { ...row("wait", "Early Illness Sum Insured", 90000, "d5"), conditions: ["A waiting period of 90 days applies", LONG] }] }],
  documents: [{ id: "d1", name: "Certificate", state: "read" }, { id: "d2", name: "Schedule", state: "read" }, { id: "d3", name: "Accident", state: "read" }, { id: "d4", name: "Disability", state: "read" }, { id: "d5", name: "Early", state: "read" }],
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

for (const width of [390, 1280]) test(`Coverage says a cover's sum insured once when its only row restates it; other rows stay (${width}px, round 14)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await mock(page);
  await page.goto("/ledger");
  const cards = page.getByTestId("table-cover");
  await expect(cards).toHaveCount(5);
  const ci = cards.filter({ hasText: "Critical Illness" });
  await expect(ci).toContainText("S$70,000");
  await expect(ci.getByTestId("table-key")).toHaveCount(0);
  await expect(ci).not.toContainText("Sum Insured for Ann Example");
  expect((await ci.innerText()).split("S$70,000").length - 1).toBe(1);
  // A row that says what it pays keeps its line, beside the card's figure.
  const life = cards.filter({ hasText: "Harbour Life" });
  await expect(life.getByTestId("table-row")).toContainText("Death Benefit");
  // The same figure on another page is not the card's own line: it stays.
  const acc = cards.filter({ hasText: "Accident Guard" });
  await expect(acc.getByTestId("table-row")).toContainText("Accident Guard Sum Insured");
  // With its premium printed on another page, the sum keeps its own page link once its row is left out (Critic #885).
  const tpd = cards.filter({ hasText: "Disability Shield" });
  await expect(tpd.getByTestId("table-key")).toHaveCount(0);
  await expect(tpd.getByTestId("table-sum-page").getByRole("link", { name: "Page 1 of Certificate" })).toBeVisible();
  await expect(tpd.getByRole("link", { name: "Page 3 of Disability" })).toBeVisible();
  await expect(ci.getByTestId("table-sum-page")).toHaveCount(0);
  // A row that differs only by its conditions folds too, and its conditions stay on the card, every word (round 15).
  const wait = cards.filter({ hasText: "Early Illness" });
  await expect(wait.getByTestId("table-key")).toHaveCount(0);
  expect((await wait.innerText()).split("S$90,000").length - 1).toBe(1);
  await expect(wait.getByTestId("table-sum-conditions")).toContainText("A waiting period of 90 days applies");
  await wait.getByTestId("table-long-conditions").locator("summary").click();
  await expect(wait.getByTestId("table-long-conditions")).toContainText(LONG);
  await expect(ci.getByTestId("table-sum-conditions")).toHaveCount(0);
});
