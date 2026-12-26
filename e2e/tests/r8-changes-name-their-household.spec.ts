/**
 * Someone who owns two households could change one from a page left open on the other. Every change on Family and Account
 * settings now says which household the page shows, so the server can refuse it. Made-up household; the server's answers
 * are given by the test (the refusal itself: v11-member-settings).
 */
import { test, expect, type Page } from "@playwright/test";

const OWNER = { householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-12-01", email: "alex@example.test", isSelf: true };
const ALEX = { id: "p1", display_name: "Alex Rivera", relationship: "self", date_of_birth: "1984-06-01", preferred_name: "Alex", sex: "unspecified", policy_count: 0 };
const REFUSED = "Nothing was changed, because this page shows a household that isn’t the one open now. Refresh the page.";

async function mock(page: Page): Promise<string[]> {
  const sent: string[] = [];
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url()), method = route.request().method();
    if (method !== "GET") {
      sent.push(`${method} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: REFUSED, reasonCode: "ANOTHER_HOUSEHOLD_OPEN" }) });
    }
    const answers: Record<string, unknown> = {
      "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD", currencySettingAvailable: true, households: [], memberships: [OWNER] },
      "/api/household/members": { members: [OWNER] },
      "/api/household/invitations": { invitations: [] },
      "/api/policies": { householdId: "h1", documentSafetyMode: "malware_scan", policies: [] },
      "/api/family": { family: [ALEX], profile: { sexField: true }, householdId: "h1" },
    };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answers[url.pathname] ?? {}) });
  });
  return sent;
}

test("Changing or removing a person names the household shown, and a refusal keeps them on the list", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/family");
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-p1-name").fill("Alex R Rivera");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(REFUSED).first()).toBeVisible();
  expect(sent).toEqual(["PATCH /api/family/p1?household=h1"]);
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
});

test("The household's name and currency are saved to the household shown", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/household");
  await page.locator("#hh-name").fill("Another name");
  await page.locator("#hh-name").press("Enter");
  await expect(page.getByText(REFUSED).first()).toBeVisible();
  await page.locator("#hh-currency").selectOption("USD");
  await page.locator("form", { has: page.locator("#hh-currency") }).getByRole("button").click();
  await expect(page.getByText(REFUSED)).toHaveCount(2);
  expect(sent).toEqual(["PATCH /api/household?household=h1", "PATCH /api/household?household=h1"]);
});

test("A document is uploaded to the household shown, and one refused is never sent and stays chosen", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/policies");
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toContainText(REFUSED);
  expect(sent).toEqual(["POST /api/policies/upload/start?household=h1"]);
  await expect(page.getByTestId("upload-drop")).toContainText("travel-schedule.pdf");
});

for (const changed of [false, true]) {
  test(`Add pressed again after its answer was lost, with another household open by then: nobody is said to be added${changed ? ", nor added there" : ""}`, async ({ page }) => {
    await mock(page);
    const adds: string[] = [];
    await page.route(/\/api\/family(\?.*)?$/, (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() === "POST") {
        adds.push(url.search);
        return adds.length === 1 ? route.abort() : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ member: { ...ALEX, id: "p9" } }) });
      }
      // The other household, opened in another tab after the first press, has a person of the same name and date.
      const sam = { ...ALEX, id: "p7", display_name: "Sam Rivera", relationship: "child", date_of_birth: "2014-06-01", preferred_name: "Sam" };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(adds.length ? { family: [sam], profile: { sexField: true }, householdId: "h2" } : { family: [ALEX], profile: { sexField: true }, householdId: "h1" }) });
    });
    await page.goto("/family");
    await page.locator("#fm-new-name").fill("Sam Rivera");
    await page.locator("#fm-new-relationship").selectOption("child");
    await page.locator("#fm-new-dob").fill("2014-06-01");
    await page.locator("#fm-new-sex").selectOption("unspecified");
    await page.locator("#fm-new-preferred").fill("Sam");
    const add = page.getByRole("button", { name: "Add person" });
    await add.click();
    await expect.poll(() => adds.length).toBe(1);
    await expect(add).toBeEnabled();
    if (changed) await page.locator("#fm-new-name").fill("Sam A Rivera");
    await add.click();
    await expect(page.getByText(REFUSED)).toBeVisible();
    expect(adds).toEqual(["?household=h1"]);
    await expect(page.locator("#fm-new-name")).toHaveValue(changed ? "Sam A Rivera" : "Sam Rivera");
  });
}

test("A document is uploaded to the household shown when the list of people failed to load", async ({ page }) => {
  const sent = await mock(page);
  await page.route(/\/api\/family(\?.*)?$/, (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.goto("/policies");
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toContainText(REFUSED);
  expect(sent).toEqual(["POST /api/policies/upload/start?household=h1"]);
});

test("A policy with a file is not made when another household is open, and what was chosen stays", async ({ page }) => {
  const sent = await mock(page);
  await page.route("**/api/policies/folders", (route) => route.request().method() === "GET"
    ? route.fulfill({ json: { ready: true, canManage: true, auto: false, handled: [], folders: [{ id: "f1", name: null, complete: true, people: [{ id: "p1", name: "Alex Rivera" }], documents: [] }] } })
    : route.fallback());
  await page.goto("/policies");
  const pdf = { name: "schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") };
  await page.getByTestId("create-policy").click();
  const form = page.getByTestId("create-policy-form");
  await form.getByLabel("Alex Rivera").check();
  await form.locator("input[type=file]").first().setInputFiles(pdf);
  await page.getByTestId("create-yes").click();
  await expect(page.getByTestId("folder-problem")).toHaveText(REFUSED);
  await expect(form.getByLabel("Alex Rivera")).toBeChecked();
  await expect(form).toContainText("schedule.pdf");
  // Nothing after the refused file is tried: no folder is made for a document that is not on file.
  expect(sent).toEqual(["POST /api/policies/upload/start?household=h1"]);
});

test("With neither the documents nor the people loaded, the page does not know its household and sends no file", async ({ page }) => {
  const sent = await mock(page);
  for (const path of ["family", "policies"]) await page.route(new RegExp(`/api/${path}(\\?.*)?$`), (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
  await page.goto("/policies");
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toContainText("Not uploaded. Your documents couldn’t be loaded. Refresh the page and try again.");
  expect(sent).toEqual([]);
});

test("Documents checking on its own never swaps to another household under a file already chosen", async ({ page }) => {
  const sent = await mock(page);
  let opened = false, checks = 0;
  const reading = {
    id: "d1", family_member_id: "p1", family_member_name: "Alex Rivera", linked_people: [{ id: "p1", name: "Alex Rivera", source: "upload" }], detected_people: [], tier_options: [], named_tiers: [],
    original_filename: "alex.pdf", product_name: "Alex Example Plan", insurer: "Example Insurer", document_type: "policy_document", document_type_label: "Policy document",
    document_authority: null, document_authority_label: null, needs_review: false, review_reason: null, quarantine_status: "scan_clean",
    processing_status: "extracting", processing_stage: "extracting", processing_progress: 40, created_at: "2026-12-01T00:00:00Z",
  };
  await page.route(/\/api\/policies(\?.*)?$/, (route) => {
    if (opened) checks += 1;
    return route.fulfill({ json: opened ? { householdId: "h2", documentSafetyMode: "malware_scan", policies: [{ ...reading, id: "d2", product_name: "Other Home Plan" }] } : { householdId: "h1", documentSafetyMode: "malware_scan", policies: [reading] } });
  });
  await page.goto("/policies");
  await expect(page.getByText("Alex Example Plan").first()).toBeVisible();
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  opened = true;
  await expect.poll(() => checks, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(page.getByText("Alex Example Plan").first()).toBeVisible();
  await expect(page.getByText("Other Home Plan")).toHaveCount(0);
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toContainText(REFUSED);
  expect(sent).toEqual(["POST /api/policies/upload/start?household=h1"]);
});

test("Documents never offers one household's people beside another's documents", async ({ page }) => {
  await mock(page);
  await page.route(/\/api\/family(\?.*)?$/, (route) => route.fulfill({ json: { householdId: "h2", family: [{ id: "p9", display_name: "Robin Example", relationship: "self", policy_count: 0 }], profile: { sexField: true } } }));
  await page.goto("/policies");
  await expect(page.getByTestId("documents-load-failed")).toBeVisible();
  await expect(page.getByText("Robin Example")).toHaveCount(0);
});

test("A list that loads only when Upload is pressed is shown first: nothing is sent, and the file stays chosen", async ({ page }) => {
  const sent = await mock(page);
  let down = true;
  for (const path of ["family", "policies"]) await page.route(new RegExp(`/api/${path}(\\?.*)?$`), (route) => down
    ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
    : route.fulfill({ json: path === "family" ? { householdId: "h2", family: [{ id: "p9", display_name: "Robin Example", relationship: "self", policy_count: 0 }] } : { householdId: "h2", documentSafetyMode: "malware_scan", policies: [] } }));
  await page.route("**/api/household", (route) => route.fulfill({ json: { activeHouseholdId: "h2", activeHouseholdName: "The Example home", activeHouseholdCurrency: "SGD", households: [], memberships: [OWNER, { ...OWNER, householdId: "h2" }] } }));
  await page.goto("/policies");
  await expect(page.getByTestId("documents-load-failed")).toBeVisible();
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  down = false; // the server is back, and another household has been opened in another tab
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toContainText("Not uploaded. You have “The Example home” open. If this document belongs there, press Upload and read again.");
  await expect(page.getByTestId("documents-load-failed")).toHaveCount(0);
  await expect(page.locator("form").filter({ has: page.locator("#up-file") })).toContainText("travel-schedule.pdf");
  expect(sent).toEqual([]);
  // A second press already on its way is not an answer to the message.
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await page.waitForTimeout(1100);
  expect(sent).toEqual([]);
  // Pressed again once it can have been read, it goes to the household they have now seen.
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect.poll(() => sent).toEqual(["POST /api/policies/upload/start?household=h2"]);
});

test("Someone with one household is not stopped when the list loads only as Upload is pressed", async ({ page }) => {
  const sent = await mock(page);
  let down = true;
  for (const path of ["family", "policies"]) await page.route(new RegExp(`/api/${path}(\\?.*)?$`), (route) => down ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.fallback());
  await page.goto("/policies");
  await expect(page.getByTestId("documents-load-failed")).toBeVisible();
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  down = false;
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect.poll(() => sent).toEqual(["POST /api/policies/upload/start?household=h1"]);
});
