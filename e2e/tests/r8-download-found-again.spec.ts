/**
 * "Prepare my download" said "Check back in a few minutes" and "for 24 hours", but leaving the page forgot the copy. And
 * the server hands a copy over only within minutes of signing in: the plain link then opened, or saved, its refusal as a
 * page of code. The copy is found again now, and a refusal says what to do. Mocked API, the clock moved on.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-download-found-again
 */
import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";

const HOUR = 3_600_000;
type Copy = { id: string; status: string; byteSize: number | null; requestedAt: string; expiresAt: string | null };
const copy = (status: string, askedAgo: number, more: Partial<Copy> = {}): Copy => ({ id: "e1", status, byteSize: status === "ready" ? 2048 : null, requestedAt: new Date(Date.now() - askedAgo).toISOString(), expiresAt: status === "ready" ? new Date(Date.now() - askedAgo + 24 * HOUR).toISOString() : null, ...more });

async function open(page: Page, state: { copies: Copy[]; download?: { status: number; body: string } }) {
  const asked: string[] = [];
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, m = route.request().method();
    asked.push(`${m} ${p}`);
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: "h1", activeHouseholdName: "The Tan family", activeHouseholdCurrency: "SGD", currencySettingAvailable: true, memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] } });
    if (p === "/api/household/members") return route.fulfill({ json: { members: [{ userId: "u1", role: "owner", email: "alex@example.test", isSelf: true }] } });
    if (p === "/api/household/export") return route.fulfill({ json: { exports: state.copies } });
    if (p === "/api/household/export/e1") return route.fulfill({ json: state.copies[0] });
    if (p === "/api/household/export/e1/download") return route.fulfill({ contentType: "application/json", ...(state.download ?? { status: 200, body: "{\"family\":[]}" }) });
    return route.fulfill({ json: {} });
  });
  await page.goto("/household");
  return { asked, panel: page.getByTestId("household-export"), link: page.getByTestId("household-export-download") };
}

test("A copy that is ready is there on coming back, and downloads", async ({ page }) => {
  const { panel, link } = await open(page, { copies: [copy("ready", 2 * HOUR)] });
  await expect(panel.getByText("Your download is ready.")).toBeVisible();
  await expect(panel).toContainText("Prepared ");
  const saving = page.waitForEvent("download");
  await link.click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe("household-export-e1.json");
  expect(readFileSync((await saved.path())!, "utf8")).toBe("{\"family\":[]}");
});

test("A copy still being prepared is waited for on coming back", async ({ page }) => {
  const state = { copies: [copy("running", 60_000)] };
  const { panel, link } = await open(page, state);
  await expect(panel.getByRole("button", { name: "Preparing…" })).toBeVisible();
  state.copies = [copy("ready", 60_000)];
  await expect(link).toBeVisible();
  await expect(panel.getByRole("button", { name: "Prepare my download" })).toBeEnabled();
});

for (const [name, copies] of [["none was asked for", []], ["the last one has run out", [copy("ready", 25 * HOUR)]], ["the last one expired", [copy("expired", 30 * HOUR)]], ["the last one failed", [copy("failed", HOUR)]], ["the last one was never finished", [copy("running", 3 * HOUR)]]] as [string, Copy[]][])
  test(`Nothing is shown when ${name}`, async ({ page }) => {
    const { asked, panel } = await open(page, { copies });
    await expect.poll(() => asked).toContain("GET /api/household/export");
    await page.waitForLoadState("networkidle");
    await expect(panel.getByTestId("household-export-status")).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Prepare my download" })).toBeEnabled();
  });

test("Signed in too long ago: the page stays, says so, and gives the way to sign in", async ({ page }) => {
  const { panel, link } = await open(page, { copies: [copy("ready", HOUR)], download: { status: 401, body: JSON.stringify({ error: "Please sign in again to confirm it's you before continuing." }) } });
  await link.click();
  await expect(panel.getByText("Please sign in again, then download it.")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/login?next=%2Fhousehold");
  await expect(page).toHaveURL(/\/household$/);
  await expect(link).toBeVisible();
});

test("A later copy that failed doesn't hide one that can still be downloaded", async ({ page }) => {
  const { link } = await open(page, { copies: [copy("failed", HOUR, { id: "e2" }), copy("ready", 2 * HOUR)] });
  await expect(link).toHaveAttribute("href", "/api/household/export/e1/download");
});

test("A copy of a household that is no longer the open one says so", async ({ page }) => {
  const { panel, link } = await open(page, { copies: [copy("ready", HOUR)], download: { status: 404, body: JSON.stringify({ error: "Not found" }) } });
  await link.click();
  await expect(panel.getByText("isn\u2019t in the household that\u2019s open now. Refresh the page.")).toBeVisible();
});

test("A copy that ran out while the page was open says so", async ({ page }) => {
  const { panel, link } = await open(page, { copies: [copy("ready", HOUR)], download: { status: 410, body: "{}" } });
  await link.click();
  await expect(panel.getByText("This download has expired. Prepare a new one.")).toBeVisible();
  await expect(link).toHaveCount(0);
});

test("After the wait has ended, coming back to the page looks again", async ({ page }) => {
  await page.clock.install();
  const state = { copies: [copy("running", 60_000)] };
  const { panel, link } = await open(page, state);
  await expect(async () => { await page.clock.runFor(33_000); await expect(panel.getByText("Still preparing. Check back in a few minutes.")).toBeVisible({ timeout: 100 }); }).toPass({ timeout: 30_000 });
  state.copies = [copy("ready", 60_000)];
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(link).toBeVisible();
  await expect(panel.getByText("Still preparing.")).toHaveCount(0);
});
