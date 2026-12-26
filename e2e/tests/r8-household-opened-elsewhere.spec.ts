/**
 * Someone in two households opens the other one in a second tab. The first tab went on showing the first household's
 * people and cover with no word of it. It now says so, and changes over when asked. Mocked API; two tabs of one browser.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-household-opened-elsewhere
 */
import { test, expect, type BrowserContext } from "@playwright/test";

const RIVERA = "11111111-1111-4111-8111-111111111111", TAN = "22222222-2222-4222-8222-222222222222";
const HOUSEHOLDS = [{ householdId: RIVERA, name: "The Rivera home", role: "owner", empty: false }, { householdId: TAN, name: "The Tan home", role: "member", empty: false }];

/** One browser, one open household, as the server's cookie has it. */
async function serve(context: BrowserContext) {
  const state = { open: RIVERA };
  await context.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/household/switch") { state.open = route.request().postDataJSON().householdId; return route.fulfill({ json: { ok: true, activeHouseholdId: state.open } }); }
    if (path === "/api/household/invitations/accept") { state.open = TAN; return route.fulfill({ json: { ok: true, householdId: TAN } }); }
    if (path === "/api/household") return route.fulfill({ json: { activeHouseholdId: state.open, activeHouseholdName: HOUSEHOLDS.find((h) => h.householdId === state.open)!.name, activeHouseholdCurrency: "SGD", currencySettingAvailable: true, households: HOUSEHOLDS, memberships: HOUSEHOLDS.map((h) => ({ householdId: h.householdId, userId: "u1", role: h.role })) } });
    return route.fulfill({ json: {} });
  });
  return state;
}
const said = "You opened another household in another tab. This page still shows \u201cThe Rivera home\u201d.";

test("A page open in another tab says it shows the household from before, and changes over when asked", async ({ context }) => {
  await serve(context);
  const first = await context.newPage();
  await first.setViewportSize({ width: 320, height: 640 });
  const known = first.waitForResponse("**/api/household");
  await first.goto("/ledger?member=33333333-3333-4333-8333-333333333333");
  await known;
  const notice = first.getByTestId("opened-elsewhere");

  const second = await context.newPage();
  await second.goto("/household");
  await expect(notice).toHaveCount(0);
  await second.getByTestId("your-households").getByRole("button").first().click();
  await expect(notice).toContainText(said);
  expect(await first.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(second).toHaveURL(/3200\/$|:\d+\/$/);
  await expect(second.getByTestId("opened-elsewhere")).toHaveCount(0);

  await notice.getByRole("button", { name: "Show the one open now" }).click();
  await expect(first).toHaveURL(/\/ledger$/);
  await expect(notice).toHaveCount(0);
});

test("Joining a household from an invitation in another tab is said too", async ({ context }) => {
  await serve(context);
  const first = await context.newPage();
  const known = first.waitForResponse("**/api/household");
  await first.goto("/family");
  await known;
  const second = await context.newPage();
  await second.goto(`/invite?token=${"Ab3_-".repeat(8)}xyz`);
  await second.getByRole("button", { name: /Join household|Open household/ }).click();
  await expect(first.getByTestId("opened-elsewhere")).toContainText(said);
});

test("Opening the household this page already shows says nothing", async ({ context }) => {
  await serve(context);
  const first = await context.newPage();
  const known = first.waitForResponse("**/api/household");
  await first.goto("/family");
  await known;
  const second = await context.newPage();
  await second.goto("/learn");
  await second.evaluate((id) => localStorage.setItem("dearpolicy.householdOpened", id), TAN);
  await expect(first.getByTestId("opened-elsewhere")).toBeVisible();
  await second.evaluate((id) => localStorage.setItem("dearpolicy.householdOpened", id), RIVERA);
  await expect(first.getByTestId("opened-elsewhere")).toHaveCount(0);
});

test("A household opened while this page is still asking which one is open is said too", async ({ context }) => {
  await serve(context);
  const first = await context.newPage();
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  // The server answered for the household open then; the answer is slow to arrive.
  await first.route("**/api/household", async (route) => {
    await held;
    await route.fulfill({ json: { activeHouseholdId: RIVERA, activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD", currencySettingAvailable: true, households: HOUSEHOLDS, memberships: HOUSEHOLDS.map((h) => ({ householdId: h.householdId, userId: "u1", role: h.role })) } });
  });
  const asking = first.waitForRequest("**/api/household");
  await first.goto("/family");
  await asking;
  const second = await context.newPage();
  await second.goto("/learn");
  await second.evaluate((id) => localStorage.setItem("dearpolicy.householdOpened", id), TAN);
  answer();
  await expect(first.getByTestId("opened-elsewhere")).toContainText(said);
});
