/**
 * The other two ways to sign out: "Sign in with another email" on an invitation, and Sign out on the page shown after
 * a household is deleted. Both left for the sign-in page whatever the answer, so with no connection or a server error
 * the person looked signed out while still signed in. And a page that is not ours answering "OK" to Join (a guest
 * Wi-Fi's sign-in page) read as having joined. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-sign-out-other-pages
 */
import { test, expect, type Page, type Route } from "@playwright/test";

type How = "drop" | "wifi" | "ok" | number;
const NOT_REACHED = "DearPolicy couldn’t be reached. Check your connection and try again.";
const FAILED = "Signing out didn’t work. Try again in a moment.";
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const answer = (route: Route, how: How) => how === "drop" ? route.abort("internetdisconnected")
  : how === "wifi" ? route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Sign in to this Wi-Fi</body></html>" })
  : how === "ok" ? json(route, { ok: true }) : json(route, { error: "Something internal" }, how);

async function mock(page: Page, how: { signOut?: How; accept?: How; start?: How }) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/auth/signout") return answer(route, how.signOut ?? "ok");
    if (p === "/api/household/invitations/accept") return how.accept === undefined ? json(route, { error: "This invitation was sent to a different email address." }, 400) : answer(route, how.accept);
    if (p === "/api/household/start") return answer(route, how.start ?? "ok");
    // Whoever has just deleted theirs is in none; someone who has one goes on to it instead.
    if (p === "/api/household" && new URL(page.url()).pathname === "/household/deleted") return json(route, { activeHouseholdId: null, memberships: [] });
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    return json(route, {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  return errors;
}
const alert = (page: Page) => page.locator("main .alert.error, .page .alert.error").first();

for (const [how, sentence] of [["drop", NOT_REACHED], ["wifi", NOT_REACHED], [500, FAILED], [403, FAILED]] as const) {
  test(`Invitation: "Sign in with another email" answered ${how} says they are still signed in, then works`, async ({ page }) => {
    const state: { signOut: How } = { signOut: how };
    const errors = await mock(page, state);
    await page.goto("/invite?token=abc123");
    await page.evaluate(() => localStorage.setItem("dearpolicy.homeSeen", "1"));
    await page.getByRole("button", { name: "Join household" }).click();
    const other = page.getByRole("button", { name: "Sign in with another email" });
    await other.click();
    await expect(alert(page)).toHaveText(`You’re still signed in. ${sentence}`);
    await expect(page).toHaveURL(/\/invite/);
    await expect(other).toBeEnabled();
    expect(await page.evaluate(() => localStorage.getItem("dearpolicy.homeSeen"))).toBe("1");
    state.signOut = "ok";
    await other.click();
    await expect(page).toHaveURL(/\/login/);
    expect(errors).toEqual([]);
  });

  test(`Deleted household: Sign out answered ${how} says they are still signed in, then works`, async ({ page }) => {
    const state: { signOut: How } = { signOut: how };
    const errors = await mock(page, state);
    await page.goto("/household/deleted");
    const out = page.getByTestId("household-deleted").getByRole("button", { name: "Sign out" });
    await out.click();
    await expect(alert(page)).toHaveText(`You’re still signed in. ${sentence}`);
    await expect(page).toHaveURL(/\/household\/deleted/);
    await expect(out).toBeEnabled();
    state.signOut = "ok";
    await out.click();
    await expect(page).toHaveURL(/\/login/);
    expect(errors).toEqual([]);
  });
}

test("A sign-in that had already ended goes on to the sign-in page from both", async ({ page }) => {
  await mock(page, { signOut: 401 });
  await page.goto("/household/deleted");
  await page.getByTestId("household-deleted").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/invite?token=abc123");
  await page.getByRole("button", { name: "Join household" }).click();
  await page.getByRole("button", { name: "Sign in with another email" }).click();
  await expect(page).toHaveURL(/\/login/);
});

for (const how of ["drop", "wifi"] as const) {
  test(`Joining, answered ${how}: never read as joined, and the person can press again`, async ({ page }) => {
    const state: { accept: How } = { accept: how };
    const errors = await mock(page, state);
    await page.goto("/invite?token=abc123");
    const join = page.getByRole("button", { name: "Join household" });
    await join.click();
    await expect(alert(page)).toHaveText(NOT_REACHED);
    await expect(page).toHaveURL(/\/invite/);
    state.accept = "ok";
    await join.click();
    await expect(page).toHaveURL(/:\d+\/$/);
    expect(errors).toEqual([]);
  });
}

test("Starting a new household: a guest Wi-Fi page is never read as started, and the server's own reason is shown", async ({ page }) => {
  await mock(page, { start: "wifi" });
  await page.goto("/household/deleted");
  const start = page.getByRole("button", { name: "Start a new household" });
  await start.click();
  await expect(alert(page)).toHaveText(NOT_REACHED);
  await expect(page).toHaveURL(/\/household\/deleted/);
  // Invite-only sign-up: the server has emailed a link and says so. The page used to say "try again in a moment".
  const said = "Check your email. We sent you a link to confirm your address. Opening it signs you in.";
  await page.unroute("**/api/**");
  await page.route("**/api/**", (route) => json(route, { error: said, reasonCode: "CONFIRM_EMAIL_SENT" }, 403));
  await start.click();
  // A next step, not a failure: said as a notice, and the earlier error is gone.
  await expect(page.getByTestId("household-deleted").getByRole("status")).toHaveText(said);
  await expect(alert(page)).toHaveCount(0);
  // Any other refusal is still an error, and the notice goes.
  const closed = "DearPolicy is open by invitation only at the moment. If you were invited, use the email address the invitation was sent to.";
  await page.unroute("**/api/**");
  await page.route("**/api/**", (route) => json(route, { error: closed }, 403));
  await start.click();
  await expect(alert(page)).toHaveText(closed);
  await expect(page.getByTestId("household-deleted").getByRole("status")).toHaveCount(0);
  await expect(start).toBeEnabled();
});

for (const [name, url, press] of [["Join household", "/invite?token=made-up-invitation-code-000", "Join household"], ["Start a new household", "/household/deleted", "Start a new household"]] as const) {
  test(`${name}: keyboard focus comes back to the button after a press that did not go through`, async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("internetdisconnected"));
    await page.addInitScript(() => sessionStorage.setItem("dearpolicy.householdDeleted", "1")); // they have just deleted it
    await page.goto(url);
    const button = page.getByRole("button", { name: press });
    await expect(button).toBeEnabled();
    await page.waitForLoadState("networkidle");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(alert(page).filter({ hasText: NOT_REACHED })).toBeVisible();
    await expect(button).toBeFocused({ timeout: 5_000 });
  });
}

for (const [name, url, press] of [["Sign out on the household-deleted page", "/household/deleted", "Sign out"], ["Sign in with another email", "/invite?token=made-up-invitation-code-000", "Sign in with another email"]] as const) {
  test(`${name}: keyboard focus comes back to the button when the person is still signed in`, async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("internetdisconnected"));
    await page.addInitScript(() => sessionStorage.setItem("dearpolicy.householdDeleted", "1")); // they have just deleted it
    await page.goto(url);
    await page.waitForLoadState("networkidle");
    // The way to switch account is offered once Join has not worked.
    if (press !== "Sign out") await page.getByRole("button", { name: "Join household" }).click();
    const button = page.locator("main, .page").getByRole("button", { name: press, exact: true }).last();
    await expect(button).toBeEnabled();
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(alert(page).filter({ hasText: "You’re still signed in." }).first()).toBeVisible();
    await expect(button).toBeFocused({ timeout: 5_000 });
  });
}

// Test engineer 1, PR 1589: opened again later, it told someone with a household that theirs had been deleted.
test("The household-deleted page: someone with another household goes on to it, and reopened later it goes Home", async ({ page }) => {
  const mine = { memberships: [{ householdId: "h2", role: "member" }], activeHouseholdId: "h2", activeHouseholdName: "The Rivera home" };
  await page.route("**/api/**", (route) => json(route, new URL(route.request().url()).pathname === "/api/household" ? mine : {}));
  await page.goto("/login");
  await page.evaluate(() => sessionStorage.setItem("dearpolicy.householdDeleted", "1"));
  await page.goto("/household/deleted");
  const told = page.getByTestId("household-deleted");
  await expect(told).toContainText("Your household has been deleted.");
  await expect(told.getByRole("button", { name: "Start a new household" })).toHaveCount(0);
  await told.getByRole("link", { name: "Open “The Rivera home”" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  // The dev server runs the page's effect twice, so the first of two moves Home can be cut short by the second.
  // Read from the page, not with toHaveURL(function): that waits for a navigation and fails at once when one is cut short.
  await page.goto("/household/deleted", { waitUntil: "commit" });
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe("/");
});

test("The household-deleted page opened later says nothing until it knows, and never when it can't", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  let answer: { status: number; body: unknown } = { status: 200, body: { memberships: [], activeHouseholdId: null } };
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/household") { await held; return json(route, answer.body, answer.status); }
    return json(route, {});
  });
  await page.goto("/household/deleted");
  await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toBeVisible();
  await expect(page.getByTestId("household-deleted")).toHaveCount(0);
  release();
  await expect(page.getByTestId("household-deleted")).toContainText("Your household has been deleted.");

  answer = { status: 500, body: { error: "Database error" } };
  await page.goto("/household/deleted");
  await expect(page.getByTestId("household-load-failed")).toBeVisible();
  await expect(page.getByTestId("household-deleted")).toHaveCount(0);
});
