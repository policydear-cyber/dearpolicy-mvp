import { expect, test, type Page } from "@playwright/test";

/** A cover's own page says "Covered" only once it knows whether the cover has ended or is yet to start: a trip that was over
 * read "Covered" for its first seconds (live check, 26 Dec). Every answer is made up here; no server data. */
const MEMBER = "11111111-1111-4111-8111-111111111111";
const line = { id: "c1", amount: "5000", currency: "SGD", coverage_product_name: "Cancellation before the trip begins", notes: null, source_page: 1, evidence_text: "Trip cancellation: S$5,000", evidence_verified: true, policy_id: "p1",
  insurer: "Kestrel Insurance", product_name: "Kestrel Single Trip", policy_number: "KT-10022", document_role: "personal_schedule", document_authority_label: null, effective_date: null, original_filename: "a.pdf", endedText: "4 Oct 2026" };
const tile = { category: "Travel", status: "covered", reviewRequired: false, partial: false, amount: null, displayAmount: null, partialAmount: null, partialDisplay: null, currency: null, count: 1, policyNames: ["Kestrel Single Trip"], derived: false, fromTable: false, parts: null, known: null, sources: ["Kestrel Single Trip"] };

async function open(page: Page, dashboard: () => Promise<{ status?: number; json: unknown }>) {
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/dashboard") { const { status = 200, json } = await dashboard(); return route.fulfill({ status, json }); }
    const body: Record<string, unknown> = {
      "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "Aziz", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] },
      "/api/coverage": { member: { id: MEMBER, name: "Noor Aziz" }, category: "Travel", confirmed: [line], derived: [], reference: [], table: [], verdict: "covered", kind: null, notFullyRead: null },
    };
    return route.fulfill({ json: body[path] ?? {} });
  });
  await page.goto(`/coverage?member=${MEMBER}&category=Travel`);
  await expect(page.getByTestId("trip-ended-row")).toHaveText("This trip ended on 4 Oct 2026.");
}
const covered = (page: Page) => page.getByRole("heading", { name: "Covered", exact: true });

test("nothing says Covered while the dates load, then the page says when the trip ended", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await open(page, async () => { await held; return { json: { activeMember: { id: MEMBER }, coverages: [{ ...tile, endedText: "4 Oct 2026" }] } }; });
  await expect(page.getByRole("heading", { name: "Checking its dates…" })).toBeVisible();
  await expect(covered(page)).toHaveCount(0);
  await expect(page.getByText(/^Covered for/)).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { name: "Ended 4 Oct 2026" })).toBeVisible();
  await expect(page.getByText("Cover for Noor Aziz ended 4 Oct 2026, from the documents below.")).toBeVisible();
});

test("dates that can't be checked are said so, never Covered", async ({ page }) => {
  await open(page, async () => ({ status: 500, json: { error: "x" } }));
  await expect(page.getByText("On file for Noor Aziz, but DearPolicy couldn\u2019t check its dates. Refresh the page to try again.")).toBeVisible();
  await expect(covered(page)).toHaveCount(0);
});

test("a server that never answers stops saying it is checking after 30 seconds, and a late answer still counts", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.clock.install();
  await open(page, async () => { await held; return { json: { activeMember: { id: MEMBER }, coverages: [{ ...tile, endedText: "4 Oct 2026" }] } }; });
  await expect(page.getByRole("heading", { name: "Checking its dates…" })).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(page.getByText(/couldn\u2019t check its dates/)).toBeVisible();
  await expect(covered(page)).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { name: "Ended 4 Oct 2026" })).toBeVisible();
});

test("control: cover in force says Covered once its dates are in", async ({ page }) => {
  await open(page, async () => ({ json: { activeMember: { id: MEMBER }, coverages: [tile] } }));
  await expect(covered(page)).toBeVisible();
});

test("nothing is wider than a 320 pixel screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, async () => ({ json: { activeMember: { id: MEMBER }, coverages: [tile] } }));
  const right = await page.locator(".evidence-card, .evidence-card *").evaluateAll((all) => Math.max(...all.map((x) => x.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
