/**
 * Ask left open on one household while another is opened in another tab. A question with no person chosen was answered from, and
 * saved to, the other household, and "clear all" would have cleared the other one's chats (Critic 2, PR 1556). APIs mocked, with
 * the server's refusal as app/api/chat writes it.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-ask-other-household
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const REFUSED = "Your question wasn\u2019t sent, because this page shows a household that isn\u2019t the one open now. Refresh the page, then ask again.";
const chats = (household: string) => ({ householdId: household, conversations: [{ id: `c-${household}`, title: `Chat of ${household}`, family_member_id: null, display_name: null, updated_at: "2026-12-20T00:00:00Z" }], nextCursor: null });

async function open(page: Page, chatListFails = false) {
  const state = { openNow: "h1", asked: [] as (string | null | undefined)[], deleted: [] as (string | null | undefined)[] };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, m = route.request().method();
    if (p === "/api/chat/guided" && m === "GET") return json(route, { enabled: false });
    if (p === "/api/family") return json(route, { family: [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 1 }], householdId: state.openNow });
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", activeHouseholdName: "The Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }], households: [] });
    if (p === "/api/policies") return json(route, { policies: [{ id: "p1", policy_name: "Family Shield", insurer_name: "Cedar Mutual", processing_status: "ready", linked_people: [] }] });
    if (p === "/api/chat/history" && m === "DELETE") { state.deleted.push(route.request().postDataJSON().household); return json(route, { error: "Nothing was changed, because this page shows a household that isn\u2019t the one open now. Refresh the page.", reasonCode: "ANOTHER_HOUSEHOLD_OPEN" }, 409); }
    if (p === "/api/chat/history" && chatListFails) return json(route, { error: "Failed" }, 500);
    if (p === "/api/chat/history") return json(route, chats(state.openNow));
    if (p === "/api/chat" && m === "POST") { const h = route.request().postDataJSON().household; state.asked.push(h); return h === state.openNow ? json(route, { error: "Something else" }, 500) : json(route, { error: REFUSED, code: "another_household_open" }, 409); }
    return json(route, {});
  });
  const family = page.waitForResponse("**/api/family");
  await page.goto("/chat");
  await (await family).finished();
  if (!chatListFails) await expect(page.getByText("Previous chats · 1")).toBeVisible();
  else await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  return state;
}

test("A question names the household the page shows, and a refusal says why and keeps the words", async ({ page }) => {
  const state = await open(page);
  state.openNow = "h2";
  await page.locator("form textarea").first().fill("Is dental covered?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".chat-window")).toContainText(REFUSED);
  expect(state.asked).toEqual(["h1"]);
  await expect(page.locator("form textarea").first()).toHaveValue("Is dental covered?");
  await expect(page.locator(".chat-window")).not.toContainText("another tab");
});

test("Clearing all chats names the household too", async ({ page }) => {
  const state = await open(page);
  state.openNow = "h2";
  await page.getByText("Previous chats · 1").click();
  const clear = page.getByRole("button", { name: /clear|delete all/i }).first();
  await clear.click();
  await page.getByRole("button", { name: /clear|delete all|yes/i }).first().click();
  await expect.poll(() => state.deleted).toEqual(["h1"]);
  await expect(page.locator("body")).toContainText("Nothing was changed, because this page shows a household");
  await expect(page.locator("body")).not.toContainText("Chat of h2");
});

// The chat list is not the only thing that says whose page it is (Test engineer, PR 1566).
test("With the chat list failed, a question still names the household", async ({ page }) => {
  const state = await open(page, true);
  state.openNow = "h2";
  await page.locator("form textarea").first().fill("Is dental covered?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".chat-window")).toContainText(REFUSED);
  expect(state.asked).toEqual(["h1"]);
});

test("With both lists failed, nothing is sent and the words are kept", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/chat/guided" && route.request().method() === "GET") return json(route, { enabled: false });
    if (p === "/api/chat" && route.request().method() === "POST") { asked++; return json(route, { error: "Something else" }, 500); }
    if (p === "/api/family" || p === "/api/chat/history") return json(route, { error: "Failed" }, 500);
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", activeHouseholdName: "The Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }], households: [] });
    return json(route, p === "/api/policies" ? { policies: [{ id: "p1", policy_name: "Family Shield", insurer_name: "Cedar Mutual", processing_status: "ready", linked_people: [] }] } : {});
  });
  await page.goto("/chat");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.locator("form textarea").first().fill("Is dental covered?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".chat-window")).toContainText("Is dental covered?");
  // It says so, never "Your message is saved": nothing was sent (Test engineer, PR 1578).
  await expect(page.locator(".chat-window")).toContainText("your question wasn't sent");
  await expect(page.locator(".chat-window")).not.toContainText("is saved");
  await expect(page.locator("form textarea").first()).toHaveValue("Is dental covered?");
  expect(asked).toBe(0);
});
