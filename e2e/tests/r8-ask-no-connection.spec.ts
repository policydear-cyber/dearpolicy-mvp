/**
 * Ask when the connection fails. A list of previous chats that could not load said nothing at all, one of the wrong shape
 * crashed the page, a question whose send never came back waited with no word, and one lost check while an answer was on its
 * way gave the answer up (Test engineer, PR 1512). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-ask-no-connection
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const CHAT = { id: "c1", title: "Is dental covered?", family_member_id: "m1", display_name: "Alex Tan", updated_at: "2026-12-20T00:00:00Z" };
const ANSWER = { mode: "answer", summary: "Dental is covered up to S$500.", bottomLine: "Dental is covered up to S$500.", details: [], claimItems: [], nextSteps: [], confidence: null, citations: [], claimSessionId: null,
  questions: [], knownFacts: [], missingFacts: [], disclaimer: "", policyStatedLimits: [], potentialPayoutTotals: [], payoutQualifiers: [], conversationId: "c1", conversationRevision: 1 };

/** `special` answers a request itself (true), or leaves it to the working app (false). */
async function open(page: Page, special: (route: Route, method: string, path: string) => boolean | Promise<boolean>) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, m = route.request().method();
    if (await special(route, m, p)) return;
    if (p === "/api/family") return json(route, { family: [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 1 }] });
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", activeHouseholdName: "The Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }], households: [] });
    if (p === "/api/policies") return json(route, { policies: [{ id: "p1", policy_name: "Family Shield", insurer_name: "Cedar Mutual", processing_status: "ready", linked_people: [] }] });
    if (p === "/api/chat/history") return json(route, { conversations: [CHAT], nextCursor: null });
    if (p === "/api/chat" && m === "POST") return json(route, { jobId: "j1", conversationId: "c1", conversationRevision: 1, familyMemberId: "m1" }, 202);
    if (p === "/api/chat/jobs/j1") return json(route, { job: { status: "complete" }, result: { answer: ANSWER }, replaced: [] });
    return json(route, {});
  });
  await page.goto("/chat");
  return errors;
}
async function ask(page: Page) {
  await page.locator(".chat-composer textarea, form textarea").first().fill("Is dental covered?");
  await page.getByRole("button", { name: "Send" }).click();
}

for (const [name, lose] of [
  ["no connection", (r: Route) => r.abort("internetdisconnected")],
  ["a gateway's error page", (r: Route) => r.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad gateway</html>" })],
  ["an answer of the wrong shape", (r: Route) => json(r, { hello: "there" })],
] as const) test(`Previous chats that cannot load (${name}) say so, and Try again brings them back`, async ({ page }) => {
  let lost = true;
  const errors = await open(page, async (route, _m, p) => { if (!lost || p !== "/api/chat/history") return false; await lose(route); return true; });
  const failed = page.getByTestId("history-failed");
  await expect(failed).toContainText("DearPolicy couldn't load your previous chats.");
  await expect(page.locator("form textarea").first()).toBeVisible();
  lost = false;
  await failed.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Previous chats · 1")).toBeVisible();
  await expect(failed).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("A household with no previous chats sees no message about them", async ({ page }) => {
  await open(page, async (route, _m, p) => { if (p !== "/api/chat/history") return false; await json(route, { conversations: [], nextCursor: null }); return true; });
  await ask(page);
  await expect(page.getByText("Dental is covered up to S$500.").first()).toBeVisible();
  await expect(page.getByTestId("history-failed")).toHaveCount(0);
});

test("A question that is never answered says so and goes back in the box", async ({ page }) => {
  await page.clock.install();
  await open(page, (_route, m, p) => m === "POST" && p === "/api/chat");
  await ask(page);
  await expect(page.locator(".message.user")).toHaveCount(1);
  await page.clock.fastForward(61_000);
  await expect(page.getByTestId("chat-may-have-arrived")).toHaveText("No answer yet. It may still arrive. Refresh this page in a minute and look in your previous chats before you ask again.");
  // One message, not two that say opposite things (Test engineer, PR 1550).
  await expect(page.locator(".chat-window")).not.toContainText("go through");
  await expect(page.locator(".chat-window")).not.toContainText("ready to send again");
  await expect(page.locator("form textarea").first()).toHaveValue("Is dental covered?");
});

test("A connection lost for a moment while the answer is on its way still shows the answer", async ({ page }) => {
  let checks = 0;
  await open(page, async (route, _m, p) => { if (p !== "/api/chat/jobs/j1" || ++checks > 2) return false; await route.abort("internetdisconnected"); return true; });
  await ask(page);
  await expect(page.getByText("Dental is covered up to S$500.").first()).toBeVisible();
  expect(checks).toBeGreaterThan(2);
});

test("One gateway error page while the answer is on its way still shows the answer", async ({ page }) => {
  let checks = 0;
  await open(page, async (route, _m, p) => { if (p !== "/api/chat/jobs/j1" || ++checks > 1) return false; await route.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad gateway</html>" }); return true; });
  await ask(page);
  await expect(page.getByText("Dental is covered up to S$500.").first()).toBeVisible();
});

test("A connection that stays lost says the question is saved, and does not offer to send it twice", async ({ page }) => {
  await page.clock.install();
  await open(page, async (route, _m, p) => { if (p !== "/api/chat/jobs/j1") return false; await route.abort("internetdisconnected"); return true; });
  await ask(page);
  await expect(page.locator(".message.user")).toHaveCount(1);
  for (let i = 0; i < 40; i++) { await page.clock.runFor(2_100); await page.waitForTimeout(20); }
  await expect(page.locator(".chat-window")).toContainText("Your question is saved, and the answer may still arrive.");
  await expect(page.locator("form textarea").first()).toHaveValue("");
});
