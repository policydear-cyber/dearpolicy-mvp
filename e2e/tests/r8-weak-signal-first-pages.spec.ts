/**
 * On weak phone signal a request can go unanswered without failing. Home stayed on its loading card for good, the
 * currency question on "Saving…", and "Prepare my download" on "Preparing…" (or, with the connection dropped, showed
 * nothing at all). Each now gives up by itself, says so, and works on the next press. APIs mocked, the clock moved on.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-weak-signal-first-pages
 */
import { test, expect, type Page } from "@playwright/test";

const HOUSEHOLD = "5b0c1111-1111-4111-8111-111111111111";
const NO_CONNECTION = "DearPolicy couldn’t be reached. Check your connection and try again.";
type Lost = "quiet" | "drop" | null;

async function mock(page: Page, lost: (method: string, path: string) => Lost, currency: string | null = "SGD") {
  const asked: string[] = [];
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, m = route.request().method();
    asked.push(`${m} ${p}`);
    const how = lost(m, p);
    if (how === "quiet") return; // never answered
    if (how === "drop") return route.abort("internetdisconnected");
    if (p === "/api/household" && m === "GET") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, activeHouseholdName: "The Tan family", activeHouseholdCurrency: currency, currencySettingAvailable: true, memberships: [{ householdId: HOUSEHOLD, userId: "u1", role: "owner" }] } });
    if (p === "/api/household/members") return route.fulfill({ json: { members: [{ userId: "u1", role: "owner", email: "alex@example.test", isSelf: true }] } });
    if (p === "/api/household/export") return route.fulfill({ json: { id: "e1", status: "pending", byteSize: null, expiresAt: null } });
    if (p === "/api/household/export/e1") return route.fulfill({ json: { id: "e1", status: "ready", byteSize: 2048, expiresAt: null } });
    return route.fulfill({ json: {} });
  });
  return asked;
}

test("Home: a first load that is never answered ends with Try again, and that works", async ({ page }) => {
  await page.clock.install();
  let quiet = true;
  const asked = await mock(page, (_, p) => (quiet && p === "/api/dashboard" ? "quiet" : null));
  await page.goto("/");
  await expect.poll(() => asked.filter((a) => a.endsWith("/api/dashboard")).length).toBeGreaterThan(0);
  const failed = page.getByText("couldn’t load your family’s cover just now");
  await page.clock.runFor(100_000);
  await expect(failed).toHaveCount(0); // a slow answer is still waited for
  await page.clock.runFor(25_000);
  await expect(failed).toBeVisible();
  quiet = false;
  await page.getByTestId("home-try-again").click();
  await expect(failed).toHaveCount(0);
});

test("The currency question: a save that is never answered says so, keeps the choice, and works on the next press", async ({ page }) => {
  await page.clock.install();
  let quiet = true;
  await mock(page, (m, p) => (quiet && m === "PATCH" && p === "/api/household" ? "quiet" : null), null);
  await page.goto("/family");
  const box = page.getByTestId("household-currency-prompt");
  await box.getByLabel("Policy currency").selectOption("SGD");
  await box.getByRole("button", { name: "Use this currency" }).click();
  await expect(box.getByRole("button", { name: "Saving…" })).toBeVisible();
  await page.clock.runFor(35_000);
  await expect(box.getByRole("alert")).toHaveText(NO_CONNECTION);
  await expect(box.getByLabel("Policy currency")).toHaveValue("SGD");
  quiet = false;
  await box.getByRole("button", { name: "Use this currency" }).click();
  await expect(page.getByTestId("household-currency-saved")).toBeVisible();
});

test("Prepare my download: a lost connection is said, and a check that fails half-way does not end it", async ({ page }) => {
  let start: Lost = "drop", checks = 0;
  const keys: string[] = [];
  page.on("request", (r) => { const key = r.headers()["idempotency-key"]; if (key) keys.push(key); });
  await mock(page, (m, p) => p === "/api/household/export" && m === "POST" ? start : p === "/api/household/export/e1" && ++checks === 1 ? "drop" : null);
  await page.goto("/household");
  const panel = page.getByTestId("household-export");
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect(panel.getByText(NO_CONNECTION)).toBeVisible();
  start = null;
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect(panel.getByTestId("household-export-download")).toBeVisible();
  expect(checks).toBe(2);
  // The unanswered start and the one after it ask for the same copy; a later press asks for a new one.
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect.poll(() => keys.length).toBe(3);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test("Prepare my download: after a gateway's error page, pressing again asks for the same copy", async ({ page }) => {
  await mock(page, () => null);
  const keys: string[] = [];
  await page.route("**/api/household/export*", (route) => { keys.push(route.request().headers()["idempotency-key"]); return route.fulfill(keys.length === 1 ? { status: 504, contentType: "text/html", body: "<h1>Gateway Timeout</h1>" } : { json: { id: "e1", status: "ready", byteSize: 2048, expiresAt: null } }); });
  await page.goto("/household");
  const panel = page.getByTestId("household-export");
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect(panel.getByText("The download could not be started. Please try again.")).toBeVisible();
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect(panel.getByTestId("household-export-download")).toBeVisible();
  expect(keys[1]).toBe(keys[0]);
});

test("Prepare my download: checks that are never answered end after about five minutes", async ({ page }) => {
  await page.clock.install();
  await mock(page, (_, p) => (p === "/api/household/export/e1" ? "quiet" : null));
  await page.goto("/household");
  const panel = page.getByTestId("household-export");
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect(panel.getByRole("button", { name: "Preparing…" })).toBeVisible();
  await expect(async () => { await page.clock.runFor(33_000); await expect(panel.getByText("Still preparing. Check back in a few minutes.")).toBeVisible({ timeout: 100 }); }).toPass({ timeout: 20_000 });
  expect(await page.evaluate(() => performance.now())).toBeLessThan(9 * 60_000);
});

for (const [path, api, waits, loading, failed] of [
  ["/ledger", "/api/benefit-table", 100_000, "Loading your coverage…", "Your coverage could not be loaded."],
  ["/life-stages", "/api/policies/life-stages", 40_000, "Loading life stages…", "couldn’t load this page just now"],
] as const) test(`${path}: a load that is never answered ends with what to do`, async ({ page }) => {
  await page.clock.install();
  // The browser's own timer for a request does not follow the test's clock.
  await page.addInitScript(() => { AbortSignal.timeout = (ms: number) => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException("late", "TimeoutError")), ms); return c.signal; }; });
  const asked = await mock(page, (_, p) => (p === api ? "quiet" : null));
  await page.goto(path);
  await expect(page.getByText(loading)).toBeVisible();
  await expect.poll(() => asked.filter((a) => a.endsWith(api)).length).toBeGreaterThan(0);
  await page.clock.runFor(waits);
  await expect(page.getByText(loading)).toBeVisible();
  await page.clock.runFor(25_000);
  await expect(page.getByText(failed)).toBeVisible();
  await expect(page.getByText(loading)).toHaveCount(0);
});

test("Prepare my download: a copy that got ready while the phone was locked is shown on waking", async ({ page }) => {
  await page.clock.install();
  let ready = false;
  await mock(page, () => null);
  await page.route("**/api/household/export/e1", (route) => route.fulfill({ json: { id: "e1", status: ready ? "ready" : "running", byteSize: 2048, expiresAt: null } }));
  await page.goto("/household");
  const panel = page.getByTestId("household-export");
  await panel.getByRole("button", { name: "Prepare my download" }).click();
  await expect(panel.getByText("Preparing your download…")).toBeVisible();
  await page.clock.runFor(4_000);
  // Asleep for ten minutes, then one timer fires; not ready on the first look, only on the next.
  await page.clock.fastForward(600_000);
  await page.clock.runFor(4_000);
  await expect(panel.getByRole("button", { name: "Preparing…" })).toBeVisible();
  ready = true;
  await expect(async () => { await page.clock.runFor(2_100); await expect(panel.getByTestId("household-export-download")).toBeVisible({ timeout: 200 }); }).toPass({ timeout: 10_000 });
});

for (const [how, reply] of [["a gateway's page", { status: 504, contentType: "text/html", body: "<h1>Gateway Timeout</h1>" }], ["our own error", { status: 500, contentType: "application/json", body: JSON.stringify({ error: "Could not load your coverage" }) }]] as const) test(`Coverage: ${how} never brings up the older view`, async ({ page }) => {
  const asked = await mock(page, () => null);
  await page.route("**/api/benefit-table", (route) => route.fulfill(reply));
  await page.goto("/ledger");
  await expect(page.getByText("Your coverage could not be loaded.")).toBeVisible();
  expect(asked.filter((a) => a.endsWith("/api/ledger"))).toEqual([]);
});
