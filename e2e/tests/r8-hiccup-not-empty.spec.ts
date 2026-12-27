/**
 * Failed-answers walk, 25 Dec: when the server failed or the connection dropped, Documents told a household with
 * documents "No documents yet. Upload…", Household told its owner "You're not part of a household yet", both said
 * "Loading" for good on a lost connection, and Ask showed "Failed to fetch". Now each says it could not load. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-hiccup-not-empty
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const HOUSEHOLD = { activeHouseholdId: "h1", activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD", currencySettingAvailable: true, memberships: [{ householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-01-01" }], households: [] };
const FAMILY = { family: [{ id: "p1", display_name: "Alex Rivera", relationship: "self", date_of_birth: "1984-06-01", preferred_name: "Alex", sex: "unspecified", policy_count: 1 }] };
const DOCUMENT = { id: "d1", product_name: "Care Plan", original_filename: "care.pdf", insurer: "Example Insurer", policy_number: "SYN-1", group_policy_number: null, policy_type: null,
  document_role: "certificate", personal_coverage_confirmed: true, document_authority: 90, document_authority_label: null, needs_review: false, review_reason: null,
  processing_status: "ready", processing_stage: "ready", processing_progress: 100, processing_message: null, quarantine_status: "scan_clean", scan_result_detail: null, page_count: 4,
  processing_error: null, created_at: "2026-10-20T00:00:00Z", linked_people: [{ id: "p1", name: "Alex Rivera", source: "upload" }], detected_people: [], tier_options: [], named_tiers: [] };
type Failure = "error" | "lost" | null;

/** Answers every read, except those in `failing`, which get a server error or no connection. */
async function mock(page: Page, failing: { paths: string[]; how: Failure }) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (failing.how && failing.paths.includes(p)) return failing.how === "lost" ? route.abort("connectionfailed") : json(route, { error: "Database error" }, 500);
    if (p === "/api/chat/guided" && route.request().method() === "GET") return json(route, { enabled: false });
    if (p === "/api/household") return json(route, HOUSEHOLD);
    if (p === "/api/household/members") return json(route, { members: [{ householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-01-01", email: "alex@example.test", isSelf: true }] });
    if (p === "/api/family") return json(route, FAMILY);
    if (p === "/api/policies") return json(route, { policies: [DOCUMENT, { ...DOCUMENT, id: "d2", product_name: "Family Plan", policy_number: "SYN-2" }] });
    if (p === "/api/claims") return json(route, { claims: [] });
    if (p === "/api/chat/history") return json(route, { conversations: [], nextCursor: null });
    if (p === "/api/benefits") return json(route, { benefits: [], documents: [] });
    return json(route, {});
  });
}

for (const how of ["error", "lost"] as const) {
  const when = how === "lost" ? "with no connection" : "when the server fails";
  test(`Documents ${when}: says the list couldn't be loaded, never "No documents yet"`, async ({ page }) => {
    const failing = { paths: ["/api/policies"], how: how as Failure };
    await mock(page, failing);
    await page.goto("/policies");
    await expect(page.getByTestId("documents-load-failed")).toHaveText("Your documents couldn\u2019t be loaded. They are safe. Refresh the page in a moment.");
    await expect(page.getByText(/No documents yet|Loading your documents/)).toHaveCount(0);
    failing.how = null;
    await page.reload();
    await expect(page.locator('[data-policy-id="d1"]')).toBeVisible();
    await expect(page.getByTestId("documents-load-failed")).toHaveCount(0);
  });

  test(`Documents ${when} after a delete: the deleted one goes, the rest stay, and the list is marked as possibly out of date`, async ({ page }) => {
    const failing = { paths: ["/api/policies", "/api/family"], how: null as Failure };
    await mock(page, failing);
    await page.goto("/policies");
    const card = (id: string) => page.locator(`.document-card[data-policy-id="${id}"]`);
    await expect(card("d2")).toBeVisible();
    failing.how = how;
    await card("d1").getByRole("button", { name: "Delete" }).click();
    await card("d1").getByRole("button", { name: "Confirm delete" }).click();
    await expect(page.getByTestId("documents-load-failed")).toContainText("This list may be out of date.");
    await expect(card("d1")).toHaveCount(0);
    await expect(card("d2")).toBeVisible();
    await expect(page.getByText("No documents yet")).toHaveCount(0);
  });

  test(`Household ${when}: says it couldn't be loaded, never "not part of a household"`, async ({ page }) => {
    const failing = { paths: ["/api/household"], how: how as Failure };
    await mock(page, failing);
    await page.goto("/household");
    await expect(page.getByTestId("household-load-failed")).toHaveText("Your household couldn\u2019t be loaded. Nothing in it has changed. Refresh the page in a moment.");
    await expect(page.getByText(/not part of a household|Loading your household/)).toHaveCount(0);
    failing.how = null;
    await page.reload();
    await expect(page.locator("#hh-name")).toHaveValue("The Rivera home");
    await expect(page.getByTestId("household-load-failed")).toHaveCount(0);
  });

  test(`Household ${when} for the member list only: its owner is still the owner`, async ({ page }) => {
    await mock(page, { paths: ["/api/household/members"], how });
    await page.goto("/household");
    await expect(page.locator("#hh-name")).toBeEnabled();
    await expect(page.getByText("Only the household owner can change its name.")).toHaveCount(0);
  });

  test(`Household ${when} just after a new name was saved: never says nothing changed`, async ({ page }) => {
    const failing = { paths: ["/api/household"], how: null as Failure };
    await mock(page, failing);
    await page.route(/\/api\/household(\?household=h1)?$/, (route) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      failing.how = how;
      return json(route, { ok: true });
    });
    await page.goto("/household");
    await page.locator("#hh-name").fill("The Rivera house");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByTestId("name-status")).toHaveText("Household name saved.");
    await expect(page.getByTestId("household-load-failed")).toHaveText("This page may be out of date. Refresh the page in a moment.");
    await expect(page.locator("#hh-name")).toHaveValue("The Rivera house");
  });

  test(`Past events and benefits ${when}: the problem is not followed by "nothing yet"`, async ({ page }) => {
    await mock(page, { paths: ["/api/claims", "/api/benefits"], how });
    await page.goto("/claims");
    await expect(page.locator("main .alert.error")).toContainText("Your past events couldn\u2019t be loaded.");
    await expect(page.getByText("Nothing here yet.")).toHaveCount(0);
    await page.goto("/schedule");
    await expect(page.locator("main .alert.error")).toContainText("Your benefits couldn\u2019t be loaded.");
    await expect(page.getByText(/No benefits? /)).toHaveCount(0);
  });
}

test("Household: memberships with no open household is a failed read, not an account without one", async ({ page }) => {
  await mock(page, { paths: [], how: null });
  await page.route("**/api/household", (route) => json(route, { ...HOUSEHOLD, activeHouseholdId: null, activeHouseholdName: null }));
  await page.goto("/household");
  await expect(page.getByTestId("household-load-failed")).toBeVisible();
  await expect(page.getByText(/not part of a household/)).toHaveCount(0);
});

test("Household: an account that belongs to none is still told so", async ({ page }) => {
  await mock(page, { paths: [], how: null });
  await page.route("**/api/household", (route) => json(route, { memberships: [], activeHouseholdId: null, activeHouseholdName: null, households: [] }));
  for (const path of ["/", "/policies", "/family", "/ledger", "/schedule", "/records", "/chat", "/household", "/usage"]) {
    await page.goto(path);
    await expect(page.getByTestId("household-none")).toContainText("You’re not in a household now.");
    await expect(page.locator("main .alert.error")).toHaveCount(0);
  }
  await expect(page).toHaveTitle("Start a household · DearPolicy");
  // Learn needs no household.
  await page.goto("/learn");
  await page.waitForLoadState("networkidle");
  expect(new URL(page.url()).pathname).toBe("/learn");
});

test("An account removed from its only household is told that, not only that it has none", async ({ page }) => {
  await mock(page, { paths: [], how: null });
  await page.route("**/api/household", (route) => json(route, { memberships: [], activeHouseholdId: null, activeHouseholdName: null, households: [], lastOpenGone: true }));
  await page.goto("/policies");
  await expect(page.getByTestId("household-none")).toContainText("You’re no longer in the household you had open here.");
  await expect(page.getByRole("button", { name: "Start a new household" })).toBeVisible();
});

test("A household that could not be read never sends anyone to the page for having none", async ({ page }) => {
  await mock(page, { paths: [], how: null });
  for (const answer of [{ status: 500, body: { error: "Database error" } }, { status: 200, body: {} }, { status: 200, body: { ...HOUSEHOLD, activeHouseholdId: null } }]) {
    await page.route("**/api/household", (route) => json(route, answer.body, answer.status));
    await page.goto("/policies");
    await page.waitForLoadState("networkidle");
    expect(new URL(page.url()).pathname).toBe("/policies");
    // Nor does that page say it, opened from a bookmark or refreshed (Critic).
    await page.goto("/household/none");
    await expect(page.getByTestId("household-load-failed")).toContainText("Your household couldn’t be loaded.");
    await expect(page.getByTestId("household-none")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start a new household" })).toHaveCount(0);
  }
});

test("Ask says a lost connection and a server error in plain words", async ({ page }) => {
  const failing = { paths: ["/api/family"], how: "lost" as Failure };
  await mock(page, failing);
  await page.goto("/chat");
  await expect(page.locator("main .alert.error")).toContainText("DearPolicy couldn\u2019t be reached. Check your connection and try again.");
  await expect(page.getByText("Failed to fetch")).toHaveCount(0);
  failing.how = "error";
  await page.reload();
  await expect(page.locator("main .alert.error")).toContainText("DearPolicy couldn't load your family members. Please refresh the page.");
});
