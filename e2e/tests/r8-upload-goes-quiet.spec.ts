/**
 * On weak phone signal a request can go unanswered without failing. The file being sent, and every button on Documents
 * that saves something, then comes back by itself with what to do. APIs mocked, the browser's clock moved on.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-upload-goes-quiet
 */
import { test, expect } from "@playwright/test";

const HOUSEHOLD = "5b0c1111-1111-4111-8111-111111111111";

test("A file that stops half-way: after minutes of silence the page says so, keeps the file and lets it be sent again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  let sends = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return route.fulfill({ json: { family: [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 0 }], householdId: HOUSEHOLD } });
    if (p === "/api/policies") return route.fulfill({ json: { policies: [], householdId: HOUSEHOLD } });
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, activeHouseholdName: "Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/upload/start") return route.fulfill({ json: { token: "t", mode: "signed-url", uploadUrl: "/api/quiet-storage", method: "PUT" } });
    if (p === "/api/quiet-storage") { sends++; return; } // never answered
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  await page.waitForLoadState("networkidle"); // a file chosen before the page listens is not held
  await page.locator('input[type="file"]').first().setInputFiles({ name: "made-up.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 made up") });
  await page.getByRole("button", { name: "Upload and read" }).click();
  await expect.poll(() => sends).toBe(1);
  const button = page.locator('form button[type="submit"]', { hasText: /Upload/ });
  await page.clock.runFor(110_000);
  await expect(button).toBeDisabled();
  await page.clock.runFor(90_000); // up to three minutes when the browser has already handed the whole file over
  await expect(page.getByText("The upload took too long and stopped, so your file wasn't saved. Nothing is wrong with your file. Upload it again in a moment.")).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
  await expect.poll(() => sends).toBe(2);
});

const alex = { id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 0 }, mei = { id: "m2", display_name: "Mei Tan", relationship: "spouse", policy_count: 0 };
const doc = (people: { id: string; display_name: string }[]) => ({ id: "d1", product_name: "Family Shield", original_filename: "family-shield.pdf", insurer: "Example Insurer", policy_number: null, group_policy_number: null,
  policy_type: null, document_role: "group_booklet", personal_coverage_confirmed: false, document_authority: 0, document_authority_label: null, needs_review: false, review_reason: null,
  processing_status: "ready", processing_stage: null, processing_progress: 100, processing_message: null, quarantine_status: "clean", scan_result_detail: null, page_count: 8, processing_error: null,
  created_at: "2026-10-20T00:00:00Z", detected_people: [], tier_options: [], named_tiers: [], linked_people: people.map((m) => ({ id: m.id, name: m.display_name, relationship: "self", source: "manual" })) });

// Test engineer 1, PR 1610: the server had saved Alex, the page still showed Alex as off, and tapping Mei sent a list of
// Mei only, which took Alex off again.
test("Who a document covers: after a lost answer the saved people are shown before the next tap counts", async ({ page }) => {
  let saved = [] as (typeof alex)[], drop = true, listFails = false;
  const sent: string[][] = [];
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return route.fulfill({ json: { family: [alex, mei], householdId: HOUSEHOLD } });
    if (p === "/api/policies") return listFails ? route.abort("internetdisconnected") : route.fulfill({ json: { policies: [doc(saved)], householdId: HOUSEHOLD } });
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/link-person") {
      const ids = (route.request().postDataJSON().assignments as { familyMemberId: string }[]).map((a) => a.familyMemberId);
      sent.push(ids); saved = [alex, mei].filter((m) => ids.includes(m.id));
      return drop ? route.abort("connectionreset") : route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  const picker = page.getByTestId("covers-picker");
  await picker.getByRole("button", { name: "Choose" }).click();
  const chip = (name: string) => picker.getByRole("button", { name });
  await chip("Alex Tan").click();
  await expect(picker.getByRole("alert")).toContainText("This page now shows what is saved.");
  await expect(chip("Alex Tan")).toHaveAttribute("aria-pressed", "true");

  // Offline altogether: the list can't be read again, so the next tap reads it first and sends nothing.
  listFails = true;
  await chip("Mei Tan").click();
  await expect(picker.getByRole("alert")).toContainText("couldn’t be reached");
  expect(sent).toEqual([["m1"], ["m1", "m2"]]);
  listFails = false; drop = false;
  await chip("Alex Tan").click();
  await expect(chip("Mei Tan")).toHaveAttribute("aria-pressed", "true");
  expect(sent).toHaveLength(2);
  await chip("Alex Tan").click();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2]).toEqual(["m2"]);
});

// Test engineer 1, PR 1610 (retest): the save worked, but the list read after it didn't, or a gateway gave up first.
for (const how of ["the list after a save can't be read", "a gateway gives up on the save", "our own error comes after the save"] as const) {
  test(`Who a document covers: when ${how}, the next tap never takes off the person just added`, async ({ page }) => {
    let saved = [] as (typeof alex)[], broken = true, listFails = false;
    const sent: string[][] = [];
    await page.route("**/api/**", async (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === "/api/family") return route.fulfill({ json: { family: [alex, mei], householdId: HOUSEHOLD } });
      if (p === "/api/policies") return listFails ? route.fulfill({ status: 500, json: { error: "x" } }) : route.fulfill({ json: { policies: [doc(saved)], householdId: HOUSEHOLD } });
      if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
      if (p === "/api/policies/link-person") {
        const ids = (route.request().postDataJSON().assignments as { familyMemberId: string }[]).map((a) => a.familyMemberId);
        sent.push(ids); saved = [alex, mei].filter((m) => ids.includes(m.id));
        if (!broken) return route.fulfill({ json: { ok: true } });
        if (how.startsWith("a gateway")) return route.fulfill({ status: 504, contentType: "text/html", body: "<h1>Gateway Timeout</h1>" });
        if (how.startsWith("our own")) return route.fulfill({ status: 500, json: { error: "Could not save that" } });
        listFails = true;
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto("/policies");
    const picker = page.getByTestId("covers-picker");
    await picker.getByRole("button", { name: "Choose" }).click();
    const chip = (name: string) => picker.getByRole("button", { name });
    await chip("Alex Tan").click();
    if (how.startsWith("the list")) {
      await expect(picker.getByTestId("covers-saved-line")).toBeVisible();
      await expect(chip("Mei Tan")).toBeEnabled();
      listFails = false;
      await chip("Mei Tan").click();
      await expect(picker.getByRole("alert")).toContainText("This page was out of date, so that change wasn't sent.");
      expect(sent).toHaveLength(1);
    } else await expect(picker.getByRole("alert")).toContainText(how.startsWith("a gateway") ? "This page now shows what is saved." : "Could not save that");
    await expect(chip("Alex Tan")).toHaveAttribute("aria-pressed", "true");
    broken = false;
    await chip("Mei Tan").click();
    await expect.poll(() => sent.at(-1)).toEqual(["m1", "m2"]);
    await expect(chip("Mei Tan")).toHaveAttribute("aria-pressed", "true");
  });
}

// Test engineer 1, PR 1619: the "Saved" line came in above the list and moved the buttons under the next tap.
test("Who a document covers: a save moves none of the people's buttons, and says what was saved under them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let saved = [] as (typeof alex)[], held: Promise<void> | null = null, answer = () => {};
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/policies/link-person" && held) await held;
    if (p === "/api/family") return route.fulfill({ json: { family: [alex, mei], householdId: HOUSEHOLD } });
    if (p === "/api/policies") return route.fulfill({ json: { policies: [doc(saved)], householdId: HOUSEHOLD } });
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/link-person") { const ids = (route.request().postDataJSON().assignments as { familyMemberId: string }[]).map((a) => a.familyMemberId); saved = [alex, mei].filter((m) => ids.includes(m.id)); return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  const picker = page.getByTestId("covers-picker");
  await picker.getByRole("button", { name: "Choose" }).click();
  const chip = (name: string) => picker.getByRole("button", { name }), line = picker.getByTestId("covers-saved-line");
  const before = (await chip("Mei Tan").boundingBox())!.y;
  await chip("Alex Tan").click();
  await expect(line).toHaveText("Saved — Family Shield covers Alex Tan. Its benefits will now be used in answers for that person.");
  await expect(chip("Alex Tan")).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs((await chip("Mei Tan").boundingBox())!.y - before)).toBeLessThan(1);
  expect((await line.boundingBox())!.y).toBeGreaterThan((await chip("Mei Tan").boundingBox())!.y);
  await expect(page.getByTestId("library-notice")).toHaveCount(0);
  // While the next save runs, the last one's line is not repeated.
  held = new Promise<void>((resolve) => { answer = resolve; });
  await chip("Mei Tan").click();
  await expect(line).toHaveCount(0);
  answer();
  await expect(line).toContainText("Alex Tan, Mei Tan");
  await picker.getByRole("button", { name: "Done" }).click();
  await expect(line).toHaveCount(0);
});

test("Who a document covers: another household opened right after a save is said as that, not as a lost connection", async ({ page }) => {
  let open = HOUSEHOLD, sends = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return route.fulfill({ json: { family: [alex, mei], householdId: open } });
    if (p === "/api/policies") return route.fulfill({ json: { policies: [doc([])], householdId: open } });
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/link-person") { sends++; open = "5b0c2222-2222-4222-8222-222222222222"; return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  const picker = page.getByTestId("covers-picker");
  await picker.getByRole("button", { name: "Choose" }).click();
  await picker.getByRole("button", { name: "Alex Tan" }).click();
  await expect(picker.getByTestId("covers-saved-line")).toBeVisible();
  await picker.getByRole("button", { name: "Mei Tan" }).click();
  await expect(picker.getByRole("alert")).toContainText("this page shows a household that isn’t the one open now");
  expect(sends).toBe(1);
});

test("Who a document covers: a check that was already on its way when the answer was lost never passes for what is saved", async ({ page }) => {
  await page.clock.install();
  const reading = { ...doc([]), id: "d2", product_name: "Other Plan", processing_status: "processing", processing_progress: 20, processing_stage: "reading" };
  const waiting: ((how: "old" | "lost") => Promise<void>)[] = [];
  let lists = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return route.fulfill({ json: { family: [alex, mei], householdId: HOUSEHOLD } });
    if (p === "/api/policies") {
      const old = { json: { policies: [doc([]), reading], householdId: HOUSEHOLD } };
      if (++lists <= 1) return route.fulfill(old);
      return new Promise<void>((done) => { waiting.push(async (how) => { await (how === "old" ? route.fulfill(old) : route.abort("internetdisconnected")); done(); }); });
    }
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/link-person") return route.abort("connectionreset"); // saved, and the answer lost
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  const picker = page.getByTestId("covers-picker").first();
  await picker.getByRole("button", { name: "Choose" }).click();
  await expect(async () => { await page.clock.runFor(2_000); expect(waiting.length).toBe(1); }).toPass(); // the check on Other Plan
  await picker.getByRole("button", { name: "Alex Tan" }).click();
  await expect.poll(() => waiting.length).toBe(2);
  await waiting[0]("old");
  await page.waitForTimeout(300);
  await waiting[1]("lost");
  await expect(picker.getByRole("alert")).toContainText("couldn’t be reached");
});

test("Delete: after a lost answer the list shows whether the document is still there", async ({ page }) => {
  let gone = false;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return route.fulfill({ json: { family: [alex], householdId: HOUSEHOLD } });
    if (p === "/api/policies") return route.fulfill({ json: { policies: gone ? [] : [doc([alex])], householdId: HOUSEHOLD } });
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/d1") { gone = true; return route.abort("connectionreset"); }
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  const card = page.locator(".document-list").getByText("Family Shield").first();
  await expect(card).toBeVisible();
  const press = () => page.locator(".document-list").getByRole("button", { name: /delete/i }).first();
  await press().click();
  await press().click();
  await expect(page.getByTestId("library-notice")).toContainText("This page now shows what is saved.");
  await expect(card).toHaveCount(0);
});
