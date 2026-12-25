/**
 * V1.1 defect: "the login button sometimes required two clicks".
 *
 * Real sign-in through the app's own Supabase Auth code against the
 * test-only stand-in (no development identity). Synthetic user only.
 *
 * Each scenario gives the sign-in button exactly ONE real mouse click and
 * then requires the person to be signed in and on the page they asked for:
 *   1. credentials the browser filled in without typing (password-manager /
 *      Chrome autofill: the fields show values, but no input event reached
 *      the page yet) -- the owner's everyday case;
 *   2. credentials typed normally, three sign-ins in a row (navigation must
 *      not be lost after a successful sign-in);
 *   3. credentials typed while the page's scripts were still loading.
 * Screenshots (synthetic pages only) are written to e2e-results/v11-ux-shots.
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { adminCreateUser, emailFor, newPassword, hardenNavigation, outboxLink } from "../support/journey";

const SHOTS = path.resolve(process.env.V11_UX_SHOTS_DIR ?? "e2e-results/v11-ux-shots");
mkdirSync(SHOTS, { recursive: true });
const shot = (page: Page, label: string) => page.screenshot({ path: path.join(SHOTS, `login-${label}.png`), fullPage: true });

/** One physical click at the centre of the sign-in button -- what a person
 * does. (Playwright's locator.click() would wait for an enabled button and
 * so hide exactly the defect being tested.) */
async function clickSignInOnce(page: Page) {
  const button = page.getByRole("button", { name: /sign in/i });
  await expect(button).toBeVisible();
  const box = await button.boundingBox();
  if (!box) throw new Error("sign-in button has no box");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}
async function expectSignedInAt(page: Page, pathname: string) {
  await page.waitForURL((u) => u.pathname === pathname, { timeout: 45_000 });
  // Still there a moment later: a second navigation must not bounce the
  // person back to the sign-in page.
  await page.waitForTimeout(2500);
  expect(new URL(page.url()).pathname).toBe(pathname);
  await expect(page.getByRole("button", { name: "Sign out" }).first()).toBeVisible();
}
/** The page is interactive (hydrated): the form's controls respond to React. */
async function waitInteractive(page: Page) {
  await page.waitForLoadState("load");
  await page.waitForFunction(() => {
    const el = document.querySelector("#dp-email");
    return !!el && Object.keys(el).some((k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber"));
  }, undefined, { timeout: 60_000 });
}

test.describe("sign-in works on the first click", () => {
  test.setTimeout(300_000);
  const email = emailFor("ux-login");
  // One random password per run, created by the runner and handed to every
  // worker in memory (scripts/v11-ux-playwright.config.ts); never written out.
  const password = process.env.V11_UX_SYNTHETIC_PASSWORD ?? newPassword();

  // Each scenario is independent (one failing must not hide the others); a
  // restarted worker finds the synthetic user already there.
  test.beforeAll(async () => {
    try { await adminCreateUser(email, password); }
    catch (error) { if (!/already|exists|registered/i.test(String(error))) throw error; }
  });

  test("browser-filled credentials: one click signs in", async ({ page, context }) => {
    hardenNavigation(page);
    await context.clearCookies();
    await page.goto("/login?next=%2Fhousehold");
    await waitInteractive(page);
    // What autofill does before the person interacts: values appear in the
    // fields, but no input/change event has been delivered to the page.
    await page.evaluate(({ email, password }) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(document.querySelector("#dp-email"), email);
      set.call(document.querySelector("#dp-password"), password);
    }, { email, password });
    await shot(page, "autofill-before-click");
    await clickSignInOnce(page);
    try {
      await expectSignedInAt(page, "/household");
    } finally {
      await shot(page, "autofill-after-one-click");
    }
  });

  test("typed credentials: one click signs in, three times in a row", async ({ page, context }) => {
    hardenNavigation(page);
    for (let round = 1; round <= 3; round++) {
      await context.clearCookies();
      await page.goto("/login?next=%2Ffamily");
      await waitInteractive(page);
      await page.locator("#dp-email").fill(email);
      await page.locator("#dp-password").fill(password);
      await clickSignInOnce(page);
      try {
        await expectSignedInAt(page, "/family");
      } finally {
        if (round === 1) await shot(page, "typed-after-one-click");
      }
    }
  });

  test("typed before the page finished loading: one click signs in", async ({ page, context }) => {
    hardenNavigation(page);
    await context.clearCookies();
    // Hold back the page's scripts until the person has typed (not its styles: the form isn't drawn without them, and this
    // test then waited 30 s and typed late, testing nothing).
    let release!: () => void;
    const released = new Promise<void>((r) => { release = r; });
    await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => { await released; await route.continue(); });
    await page.goto("/login?next=%2Fhousehold", { waitUntil: "commit" });
    const emailField = page.locator("#dp-email");
    const rendered = await emailField.waitFor({ state: "visible", timeout: 30_000 }).then(() => true).catch(() => false);
    if (rendered) {
      await emailField.pressSequentially(email, { delay: 5 });
      await page.locator("#dp-password").pressSequentially(password, { delay: 5 });
    }
    release();
    await waitInteractive(page);
    if (!rendered) {
      // The form is only rendered once scripts run (production static
      // rendering): nothing could be typed early -- type now.
      await page.locator("#dp-email").fill(email);
      await page.locator("#dp-password").fill(password);
    }
    await shot(page, "early-typing-before-click");
    await clickSignInOnce(page);
    await expectSignedInAt(page, "/household");
  });

  test("wrong password: one click shows a plain message and keeps the person on the page", async ({ page, context }) => {
    hardenNavigation(page);
    await context.clearCookies();
    await page.goto("/login");
    await waitInteractive(page);
    await page.locator("#dp-email").fill(email);
    await page.locator("#dp-password").fill(password + "-wrong");
    await clickSignInOnce(page);
    await expect(page.locator(".alert.error")).toContainText("Incorrect email or password.");
    expect(new URL(page.url()).pathname).toBe("/login");
    // Nothing typed ever lands in the address bar.
    expect(page.url()).not.toContain("password");
    await shot(page, "wrong-password");
  });
});

// 24 Dec 2026 (new-household phone walk): Account settings had no way to change a password; the only
// route was "Forgot your password?" by email. Its own synthetic user, so the scenarios above keep theirs.
test.describe("a signed-in person changes their password from Account settings", () => {
  test.setTimeout(300_000);
  const email = emailFor("ux-change-password");
  const first = newPassword();
  const second = newPassword();

  test.beforeAll(async () => {
    try { await adminCreateUser(email, first); }
    catch (error) { if (!/already|exists|registered/i.test(String(error))) throw error; }
  });

  test("the new password signs in, the old one no longer does, and they are told it changed", async ({ page, context }) => {
    hardenNavigation(page);
    await context.clearCookies();
    await page.goto("/login?next=%2Fhousehold");
    await waitInteractive(page);
    await page.locator("#dp-email").fill(email);
    await page.locator("#dp-password").fill(first);
    await clickSignInOnce(page);
    await expectSignedInAt(page, "/household");

    const signIn = page.getByTestId("account-sign-in");
    await expect(signIn).toContainText(`You're signed in as ${email}.`);
    await expect(page.getByTestId("password-changed")).toHaveCount(0);
    await signIn.getByRole("link", { name: "Change password" }).click();
    await page.waitForURL((u) => u.pathname === "/update-password");
    await expect(page.getByTestId("update-password-back")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Change your password");

    // Without the current password nothing can be saved; a wrong one changes nothing.
    await page.locator("#up-password").fill(second);
    await expect(page.getByRole("button", { name: "Save new password" })).toBeDisabled();
    await page.locator("#up-current").fill(first + "-wrong");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.locator(".alert.error")).toContainText("Your current password isn't right. Check it and try again.");
    expect(new URL(page.url()).pathname).toBe("/update-password");

    // The same password again is refused in plain words, and the person stays on the form.
    await page.locator("#up-current").fill(first);
    await page.locator("#up-password").fill(first);
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.locator(".alert.error")).toContainText("New password should be different from the old password.");
    expect(new URL(page.url()).pathname).toBe("/update-password");

    await page.locator("#up-password").fill(second);
    await page.getByRole("button", { name: "Save new password" }).click();
    await page.waitForURL((u) => u.pathname === "/household");
    await expect(page.getByTestId("password-changed")).toHaveText("Your password has been changed.");
    await shot(page, "password-changed");
    // Said once: opening settings again does not repeat it.
    await page.reload();
    await expect(page.getByTestId("account-sign-in")).toBeVisible();
    await expect(page.getByTestId("password-changed")).toHaveCount(0);

    // The server, not the page, requires the current password (Test engineer, PR 1379): the same signed-in session
    // sending only a new password changes nothing, with or without the settings page in between.
    const bare = await page.evaluate(async (pw) => {
      const r = await fetch("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
      return { status: r.status, body: await r.json() };
    }, first + "-bare");
    expect(bare.status).toBe(400);
    expect(bare.body.reasonCode).toBe("CURRENT_PASSWORD_REQUIRED");
    // Opened by its address (no ?from=settings): the form asks for the current password as soon as the server does.
    await page.goto("/update-password");
    await expect(page.locator("#up-current")).toHaveCount(0);
    await page.locator("#up-password").fill(first + "-bare");
    await page.getByRole("button", { name: "Save new password" }).click();
    await expect(page.locator(".alert.error")).toContainText("Enter your current password to change it.");
    await expect(page.locator("#up-current")).toBeFocused();
    await expect(page.getByTestId("update-password-forgot").getByRole("link")).toHaveAttribute("href", "/reset-password");
    await expect(page.getByRole("button", { name: "Save new password" })).toBeDisabled();
    expect(new URL(page.url()).pathname).toBe("/update-password");

    // Guessing the current password through the route stops: wrong guesses are refused, then limited (10 in 15 minutes
    // per person, 3 used above), and the password is still the one they chose.
    const statuses = await page.evaluate(async (guess) => {
      const seen: number[] = [];
      for (let i = 0; i < 9; i++) {
        const r = await fetch("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: guess + "-new", currentPassword: guess + i }) });
        seen.push(r.status);
      }
      return seen;
    }, first);
    expect(statuses.slice(0, 7)).toEqual([400, 400, 400, 400, 400, 400, 400]);
    expect(statuses.slice(7)).toEqual([429, 429]);

    // Signed out: the old password no longer signs in, and the one they chose still does after all of the above.
    await context.clearCookies();
    await page.goto("/login");
    await waitInteractive(page);
    await page.locator("#dp-email").fill(email);
    await page.locator("#dp-password").fill(first);
    await clickSignInOnce(page);
    await expect(page.locator(".alert.error")).toContainText("Incorrect email or password.");
    await page.locator("#dp-password").fill(second);
    await clickSignInOnce(page);
    await expectSignedInAt(page, "/");
  });

  test("a reset link from the email sets a new password without the current one, once", async ({ page, context }) => {
    hardenNavigation(page);
    const resetEmail = emailFor("ux-reset-password");
    const old = newPassword();
    const chosen = newPassword();
    try { await adminCreateUser(resetEmail, old); }
    catch (error) { if (!/already|exists|registered/i.test(String(error))) throw error; }
    await context.clearCookies();
    await page.goto("/reset-password");
    await page.waitForLoadState("load");
    await page.getByLabel("Email").fill(resetEmail);
    // Wait for THIS request's email (a restarted worker may find an older, spent link for the same address).
    const earlier = await outboxLink(resetEmail).catch(() => "");
    await page.getByRole("button", { name: /send/i }).click();
    await expect.poll(async () => { const link = await outboxLink(resetEmail).catch(() => ""); return link !== earlier && /type=recovery&/.test(link); }, { timeout: 30_000 }).toBe(true);
    await page.goto(await outboxLink(resetEmail));
    await page.waitForURL((u) => u.pathname === "/update-password");
    // No current password is asked: the emailed link is the proof, and the server issued its pass with the redirect.
    const pass = (await context.cookies()).find((c) => c.name === "dp_set_password");
    expect(pass?.httpOnly).toBe(true);
    await expect(page.locator("#up-current")).toHaveCount(0);
    await page.locator("#up-password").fill(chosen);
    await page.getByRole("button", { name: "Save new password" }).click();
    await page.waitForURL((u) => u.pathname === "/");
    // One use: the pass is gone, and the same session now needs the current password like any other.
    expect((await context.cookies()).find((c) => c.name === "dp_set_password")).toBeUndefined();
    const again = await page.evaluate(async (pw) => (await fetch("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) })).status, chosen + "-again");
    expect(again).toBe(400);

    // The password chosen from the link is the account's password now: it is accepted as the current one.
    const proof = await page.evaluate(async ([cur, next]) => (await fetch("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: next, currentPassword: cur }) })).status, [chosen, chosen + "-next"]);
    expect(proof).toBe(200);
  });

  for (const cookiesArrive of [false, true]) test(`a reset that was saved but whose answer was lost${cookiesArrive ? " after its cookies" : ""} finishes on the next press`, async ({ page, context }) => {
    hardenNavigation(page);
    // An address of its own: five reset emails an hour are sent per address, and this file already asks for one.
    await context.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}` });
    const resetEmail = emailFor(`ux-reset-lost-${cookiesArrive ? "b" : "a"}`), chosen = newPassword();
    try { await adminCreateUser(resetEmail, newPassword()); }
    catch (error) { if (!/already|exists|registered/i.test(String(error))) throw error; }
    await context.clearCookies();
    await page.goto("/reset-password");
    await page.waitForLoadState("load");
    await page.getByLabel("Email").fill(resetEmail);
    const earlier = await outboxLink(resetEmail).catch(() => "");
    await page.getByRole("button", { name: /send/i }).click();
    await expect.poll(async () => { const link = await outboxLink(resetEmail).catch(() => ""); return link !== earlier && /type=recovery&/.test(link); }, { timeout: 30_000 }).toBe(true);
    await page.goto(await outboxLink(resetEmail));
    await page.waitForURL((u) => u.pathname === "/update-password");
    let lose = true;
    await page.route("**/api/auth/update-password", async (route) => {
      if (!lose) return route.continue();
      lose = false;
      const before = await context.cookies();
      expect((await route.fetch()).status()).toBe(200); // it reaches the server and is saved
      if (!cookiesArrive) { await context.clearCookies(); await context.addCookies(before); }
      await route.abort();
    });
    await page.locator("#up-password").fill(chosen);
    const save = page.getByRole("button", { name: "Save new password" });
    await save.click();
    await expect(page.locator("form .alert.error")).toBeVisible();
    await save.click();
    await page.waitForURL((u) => u.pathname === "/");
    expect((await context.cookies()).find((c) => c.name === "dp_set_password"), "the link's permission is used up").toBeUndefined();
    // It is the account's password: accepted as the current one.
    const proof = await page.evaluate(async ([cur, next]) => (await fetch("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: next, currentPassword: cur }) })).status, [chosen, chosen + "-next"]);
    expect(proof).toBe(200);
  });
});
