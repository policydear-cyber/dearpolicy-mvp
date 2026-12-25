/**
 * One press, one request. On a slow phone connection a double tap on "+ Add person" sent the request twice and the
 * person was added twice; the same held for Save (a person), Create invitation link, Save name and Save currency
 * (Test engineer, PR 1397). A second press while the first is unanswered now does nothing, and the button works again
 * once the answer is in. An answer with nothing in it is not shown as an invitation link. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-one-press-one-request
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const me = { notes: null, policy_count: 0, id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02", sex: "unspecified", preferred_name: "Alex" };

/** Every changing request is counted and answered slowly, as on a weak connection. */
async function mock(page: Page, opts: { emptyInvitation?: boolean; neverAnswer?: () => boolean; savedAnyway?: boolean; listDown?: () => boolean } = {}) {
  const sent: Record<string, number> = {};
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let family: unknown[] = [me];
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname, m = req.method();
    if (m !== "GET") {
      sent[`${m} ${p}`] = (sent[`${m} ${p}`] ?? 0) + 1;
      // The signal went mid-request: no answer ever comes. With savedAnyway the server did get it, and saved it.
      if (opts.neverAnswer?.()) {
        if (opts.savedAnyway && p === "/api/family") family = [...family, { ...me, id: `m${family.length + 1}`, display_name: "Ben Tan", date_of_birth: "2015-03-02", relationship: "child", preferred_name: "Ben" }];
        return;
      }
      await new Promise((r) => setTimeout(r, 600));
    }
    if (p === "/api/household" && m === "GET") return json(route, { activeHouseholdId: "h1", activeHouseholdName: "The Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }], households: [] });
    if (p === "/api/household" && m === "PATCH") return json(route, { ok: true });
    if (p === "/api/household/members") return json(route, { members: [{ userId: "u1", role: "owner", createdAt: "2026-12-01T00:00:00Z", email: "alex@example.test", isSelf: true }] });
    if (p === "/api/household/invitations" && m === "GET") return json(route, { invitations: [] });
    if (p === "/api/household/invitations" && m === "POST") return opts.emptyInvitation ? route.fulfill({ status: 200, body: "" }) : json(route, { token: "t".repeat(43), expiresAt: "2026-12-31T00:00:00Z" }, 201);
    if (p === "/api/family" && m === "GET") { if (opts.listDown?.()) return route.abort("internetdisconnected"); return json(route, { family, profile: { sexField: true } }); }
    if (p === "/api/family" && m === "POST") {
      const sentBody = req.postDataJSON() as { displayName?: string; dateOfBirth?: string };
      family = [...family, { ...me, id: `m${family.length + 1}`, display_name: sentBody.displayName ?? "Ben Tan", date_of_birth: sentBody.dateOfBirth ?? "2015-03-02", relationship: "child", preferred_name: "Ben" }];
      return json(route, { member: { id: "m2" } });
    }
    if (p.startsWith("/api/family/") && m === "PATCH") return json(route, { ok: true });
    return json(route, {});
  });
  return { sent, errors };
}

/** Two presses with nothing between them, as a double tap is: the second lands before the first is answered. */
async function doubleTap(page: Page, name: string, exact = false) {
  const button = page.getByRole("button", { name, exact });
  await button.evaluate((el: HTMLElement) => { el.click(); el.click(); });
}

test("Family: a double tap on Add person adds the person once, and the button works again afterwards", async ({ page }) => {
  const { sent, errors } = await mock(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  const fill = async () => {
    await page.locator("#fm-new-name").fill("Ben Tan");
    await page.locator("#fm-new-relationship").selectOption("child");
    await page.locator("#fm-new-dob").fill("2015-03-02");
    await page.locator("#fm-new-sex").selectOption("unspecified");
    await page.locator("#fm-new-preferred").fill("Ben");
  };
  await fill();
  await doubleTap(page, "+ Add person");
  // A third press a moment later, still unanswered.
  await page.waitForTimeout(150);
  // While it is out the button says so in words, and stays in place (not disabled, so it keeps focus).
  const adding = page.getByRole("button", { name: "Adding…" });
  await expect(adding).toHaveAttribute("aria-busy", "true");
  await expect(adding).toBeEnabled();
  await adding.click();
  await expect(page.locator(".profile-add-panel .upload-status")).toHaveText("Family member added.");
  expect(sent["POST /api/family"]).toBe(1);
  await expect(page.getByRole("button", { name: "+ Add person" })).not.toHaveAttribute("aria-busy", "true");
  // A second person, added on purpose, still goes through.
  await fill();
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect.poll(() => sent["POST /api/family"]).toBe(2);
  expect(errors).toEqual([]);
});

test("Family: a double tap on Save and on Create invitation link each send one request", async ({ page }) => {
  const { sent, errors } = await mock(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.getByRole("button", { name: "Edit details" }).first().click();
  await page.locator("#fm-m1-details input").first().fill("Alexander Tan");
  await doubleTap(page, "Save", true);
  await expect(page.locator(".profile-status")).toContainText("Saved");
  expect(sent["PATCH /api/family/m1"]).toBe(1);
  await page.locator("input[type=email]").last().fill("gran@example.test");
  await doubleTap(page, "Create invitation link");
  await expect(page.getByText("/invite?token=")).toBeVisible();
  expect(sent["POST /api/household/invitations"]).toBe(1);
  expect(errors).toEqual([]);
});

test("Account settings: a double tap on Save name and on Save currency each send one request", async ({ page }) => {
  const { sent, errors } = await mock(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/household");
  await page.locator("#hh-name").fill("The Tans");
  await doubleTap(page, "Save name");
  await expect(page.getByTestId("name-status")).toHaveText("Household name saved.");
  expect(sent["PATCH /api/household"]).toBe(1);
  await page.locator("#hh-currency").selectOption("MYR");
  await doubleTap(page, "Save currency");
  await expect(page.getByTestId("currency-status")).toContainText("Saved.");
  expect(sent["PATCH /api/household"]).toBe(2);
  expect(errors).toEqual([]);
});

test("Family: an answer with no invitation in it is a problem, never a link that opens nothing", async ({ page }) => {
  const { errors } = await mock(page, { emptyInvitation: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.locator("input[type=email]").last().fill("gran@example.test");
  await page.getByRole("button", { name: "Create invitation link" }).click();
  await expect(page.getByTestId("invite-error")).toHaveText("Could not create this invitation. Please try again in a moment.");
  await expect(page.getByText("token=undefined")).toHaveCount(0);
  await expect(page.locator("input[type=email]").last()).toHaveValue("gran@example.test");
  expect(errors).toEqual([]);
});

test("Family: a request that is never answered ends with the not-reached line, and the next press sends again", async ({ page }) => {
  let dead = true;
  const { sent, errors } = await mock(page, { neverAnswer: () => dead });
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.locator("#fm-new-name").fill("Ben Tan");
  await page.locator("#fm-new-relationship").selectOption("child");
  await page.locator("#fm-new-dob").fill("2015-03-02");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Ben");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.getByRole("button", { name: "Adding…" })).toBeVisible();
  // Twenty seconds in it is still waiting; a press does nothing.
  await page.clock.fastForward(20_000);
  await page.getByRole("button", { name: "Adding…" }).click();
  expect(sent["POST /api/family"]).toBe(1);
  // Past the limit the person is told, the form is kept and the button is itself again.
  await page.clock.fastForward(11_000);
  await expect(page.locator(".profile-add-panel .upload-status.error")).toHaveText("DearPolicy couldn’t be reached. Check your connection and try again.");
  await expect(page.locator("#fm-new-name")).toHaveValue("Ben Tan");
  dead = false;
  await page.getByRole("button", { name: "+ Add person" }).click();
  await page.clock.fastForward(1_000);
  await expect(page.locator(".profile-add-panel .upload-status")).toHaveText("Family member added.");
  expect(sent["POST /api/family"]).toBe(2);
  expect(errors).toEqual([]);
});

test("Family: an Add that timed out but did reach the server is not sent again; the person shows once", async ({ page }) => {
  // The answer was lost, not the request. Pressing again used to add the same person twice (Test engineer, PR 1409).
  let dead = true, listDown = false;
  const { sent, errors } = await mock(page, { neverAnswer: () => dead, savedAnyway: true, listDown: () => listDown });
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.locator("#fm-new-name").fill("Ben Tan");
  await page.locator("#fm-new-relationship").selectOption("child");
  await page.locator("#fm-new-dob").fill("2015-03-02");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Ben");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.getByRole("button", { name: "Adding…" })).toBeVisible();
  await page.clock.fastForward(31_000);
  const status = page.locator(".profile-add-panel .upload-status");
  await expect(status).toHaveText("DearPolicy couldn’t be reached. Check your connection and try again.");
  // Still no connection: the list cannot be read, so nothing is sent and the person is told again.
  dead = false; listDown = true;
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.getByRole("button", { name: "+ Add person" })).not.toHaveAttribute("aria-busy", "true");
  await expect(status).toHaveText("DearPolicy couldn’t be reached. Check your connection and try again.");
  await expect(status).toHaveClass(/error/);
  expect(sent["POST /api/family"]).toBe(1);
  // Connection back: the list shows Ben was added the first time. Said so, form cleared, one card, no second request.
  listDown = false;
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(status).toHaveText("Family member added.");
  await expect(page.locator("#fm-new-name")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Delete Ben Tan" })).toHaveCount(1);
  expect(sent["POST /api/family"]).toBe(1);
  expect(errors).toEqual([]);
});

test("Family: after a timed-out Add that reached the server, a different person typed next is sent, never called added unsent", async ({ page }) => {
  // Ben's Add timed out but was saved. The person then types Cara instead: Cara must be sent, and both show (Critic, PR 1409).
  let dead = true;
  const { sent, errors } = await mock(page, { neverAnswer: () => dead, savedAnyway: true });
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.locator("#fm-new-name").fill("Ben Tan");
  await page.locator("#fm-new-relationship").selectOption("child");
  await page.locator("#fm-new-dob").fill("2015-03-02");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Ben");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.getByRole("button", { name: "Adding…" })).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(page.locator(".profile-add-panel .upload-status")).toHaveText("DearPolicy couldn’t be reached. Check your connection and try again.");
  dead = false;
  await page.locator("#fm-new-name").fill("Cara Tan");
  await page.locator("#fm-new-dob").fill("2017-06-09");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await page.clock.fastForward(1_000);
  await expect(page.locator(".profile-add-panel .upload-status")).toHaveText("Family member added.");
  expect(sent["POST /api/family"]).toBe(2);
  await expect(page.getByRole("button", { name: "Delete Ben Tan" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Delete Cara Tan" })).toHaveCount(1);
  expect(errors).toEqual([]);
});
