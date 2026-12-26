/**
 * Invite-only sign-up, start to finish: every detail is asked once. The household is made when the emailed link is
 * opened, so the name and currency typed at sign-up used to be lost, the currency was asked again beside a second
 * password, and nothing said why. Runs with the V1.1 specs: real sign-up, link and password routes, the Auth stand-in.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";
import { outboxLink } from "../support/journey";

// Each test signs up from an address of its own (10 sign-ups per window per address).
test.use({ extraHTTPHeaders: async ({}, use) => use({ "x-forwarded-for": `203.0.${Math.floor(Math.random() * 250)}.${1 + Math.floor(Math.random() * 250)}` }) });
let db: Pool, email: string;

test.beforeEach(async () => {
  email = `v11-invited-${Date.now()}@example.test`;
  db = new Pool({ connectionString: process.env.DATABASE_URL });
  await db.query("insert into signup_invites (entry) values ($1)", [email]);
  await db.query("insert into site_settings (key, value) values ('signup_mode', 'invite') on conflict (key) do update set value = 'invite'");
});
test.afterEach(async () => {
  await db.query("delete from site_settings where key = 'signup_mode'");
  await db.query("delete from signup_invites where entry = $1", [email]);
  await db.end();
});

async function openTheLink(page: Page) {
  await page.goto("/signup");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#su-email")).toBeVisible();
  await expect(page.locator("#su-household, #su-currency")).toHaveCount(0);
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill("Harbour-Lane-2041");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
  await page.goto(await outboxLink(email));
  await page.waitForURL((u) => u.pathname === "/update-password");
  await page.waitForLoadState("networkidle");
}
const household = async (page: Page) => (await page.request.get("/api/household")).json();

test("An invited person gives each detail once, and lands on Home with nothing asked again", async ({ page }) => {
  await openTheLink(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Finish setting up");
  await expect(page.getByTestId("first-password-lead")).toContainText("Any password you typed before no longer works.");
  await expect(page.getByTestId("household-currency-prompt")).toHaveCount(0);
  const go = page.getByRole("button", { name: "Save and continue" });
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await expect(go).toBeDisabled(); // the currency is compulsory, and nothing is chosen for the person
  await expect(page.getByText("Choose your policy currency to continue.")).toBeVisible();
  await page.locator("#up-household").fill("The Rivera home");
  await page.locator("#up-currency").selectOption("USD");
  await go.click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("household-currency-prompt")).toHaveCount(0);
  expect(await household(page)).toMatchObject({ activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "USD" });

  await page.context().clearCookies();
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.locator("#dp-email").fill(email);
  await page.locator("#dp-password").fill("Orchard-Gate-7731");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/");
});

test("The details can't be saved at first: it says the password is saved, and the next press sends only the rest", async ({ page }) => {
  await openTheLink(page);
  let refuse = true, passwords = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/auth/update-password")) passwords++; });
  await page.route("**/api/household", (route) => (refuse && route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { error: "Database error" } }) : route.continue()));
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-household").fill("The Rivera home");
  await page.locator("#up-currency").selectOption("SGD");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.locator("form .alert.error")).toHaveText("Your password is saved, but we couldn’t save your household’s details. Please try again.");
  await expect(page.locator("#up-password")).toHaveAccessibleDescription("Saved.");
  await expect(page.locator("#up-password")).not.toBeEditable(); // already saved, so there is nothing to change here
  await page.locator("#up-currency").selectOption("USD"); // changed in between: the new choice is the one saved
  refuse = false;
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  expect(passwords).toBe(1);
  expect(await household(page)).toMatchObject({ activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "USD" });
});

// Test engineer, PR 1492: going Back and saving again renamed the household and changed how its amounts are read.
test("Once set up, opening the page again can't rename the household or change its currency", async ({ page }) => {
  await openTheLink(page);
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-household").fill("The Rivera home");
  await page.locator("#up-currency").selectOption("SGD");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname === "/");

  await page.goto("/update-password?first=1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set a new password");
  await expect(page.locator("#up-household, #up-currency")).toHaveCount(0);
  // The server holds to it too, whatever a page sends.
  const answer = await page.evaluate(async () => {
    const r = await fetch("/api/household", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ firstSetUp: true, currency: "USD", name: "Someone else" }) });
    return { status: r.status, body: await r.json() };
  });
  expect(answer).toEqual({ status: 200, body: { ok: true, applied: false } });
  expect(await household(page)).toMatchObject({ activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD" });
});

// The answer can be lost whole, or after its cookies arrived (the one-use pass is then already gone).
for (const cookiesArrive of [false, true]) test(`The password was saved but its answer was lost${cookiesArrive ? " after its cookies" : ""}: pressing again saves the rest`, async ({ page }) => {
  await openTheLink(page);
  let lose = true;
  await page.route("**/api/auth/update-password", async (route) => {
    if (!lose) return route.continue();
    lose = false;
    const before = await page.context().cookies();
    expect((await route.fetch()).status()).toBe(200); // it reaches the server and is saved
    if (!cookiesArrive) { await page.context().clearCookies(); await page.context().addCookies(before); }
    await route.abort();
  });
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-household").fill("The Rivera home");
  await page.locator("#up-currency").selectOption("SGD");
  const go = page.getByRole("button", { name: "Save and continue" });
  await go.click();
  await expect(page.locator("form .alert.error")).toBeVisible();
  const permission = async () => (await page.context().cookies()).filter((c) => c.name === "dp_set_password").length;
  if (!cookiesArrive) {
    // Only this second press ends the link's permission: someone resetting who first types their old password keeps it.
    const plain = await page.evaluate(() => fetch("/api/auth/update-password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: "Orchard-Gate-7731" }) }).then((r) => r.json()));
    expect(plain.reasonCode).toBe("SAME_PASSWORD");
    expect(await permission()).toBe(1);
  }
  await go.click();
  await page.waitForURL((u) => u.pathname === "/");
  expect(await household(page)).toMatchObject({ activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD" });
  expect(await permission(), "the link's permission ends with set-up").toBe(0);
});

test("The password was saved but its answer was lost, then another password is typed: that one is saved, with no false reason", async ({ page }) => {
  await openTheLink(page);
  let lose = true;
  await page.route("**/api/auth/update-password", async (route) => {
    if (!lose) return route.continue();
    lose = false;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort();
  });
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-currency").selectOption("SGD");
  const go = page.getByRole("button", { name: "Save and continue" });
  await go.click();
  await expect(page.locator("form .alert.error")).toBeVisible();
  await page.locator("#up-password").fill("Meadow-Bridge-5520");
  await go.click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.context().clearCookies();
  await page.goto("/login");
  await page.locator("#dp-email").fill(email);
  await page.locator("#dp-password").fill("Meadow-Bridge-5520");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/");
});

// Test engineer, PR 1492: the page went Home as if the changed currency had been saved.
for (const changed of [true, false]) test(`The details were saved but the answer was lost, then sent again ${changed ? "with another currency: says what was kept" : "unchanged: goes on"}`, async ({ page }) => {
  await openTheLink(page);
  let lose = true;
  await page.route("**/api/household", async (route) => {
    if (!lose || route.request().method() !== "PATCH") return route.continue();
    lose = false;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort();
  });
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-household").fill("The Rivera home");
  await page.locator("#up-currency").selectOption("SGD");
  const go = page.getByRole("button", { name: "Save and continue" });
  await go.click();
  await expect(page.locator("form .alert.error")).toContainText("so they may be saved too");
  if (changed) await page.locator("#up-currency").selectOption("USD");
  await go.click();
  if (changed) {
    await expect(page.getByTestId("setup-kept")).toContainText("already saved as “The Rivera home”, with this policy currency: Singapore dollar (S$)");
    await expect(page.getByRole("heading", { name: "You’re set up" })).toBeFocused();
    await expect(page.getByRole("link", { name: "Open Account settings" })).toHaveAttribute("href", "/household");
  } else await page.waitForURL((u) => u.pathname === "/");
  expect(await household(page)).toMatchObject({ activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD" });
});

test("A blank name keeps the name the household has", async ({ page }) => {
  await openTheLink(page);
  const before = (await household(page)).activeHouseholdName;
  expect(before).toBeTruthy();
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-household").fill("   ");
  await page.locator("#up-currency").selectOption("NONE");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  expect(await household(page)).toMatchObject({ activeHouseholdName: before, activeHouseholdCurrency: "NONE" });
});

test("The password never arrived and the link's time has run out: offers a new link, not a dead end", async ({ page }) => {
  await openTheLink(page);
  let lose = true;
  await page.route("**/api/auth/update-password", async (route) => {
    if (!lose) return route.continue();
    lose = false;
    await page.context().clearCookies({ name: "dp_set_password" });
    await route.abort();
  });
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-currency").selectOption("SGD");
  const go = page.getByRole("button", { name: "Save and continue" });
  await go.click();
  await expect(page.locator("form .alert.error")).toBeVisible();
  await go.click();
  await expect(page.locator("form .alert.error")).toContainText("the link you opened has run out");
  await expect(page.getByRole("link", { name: "Send a new link" })).toHaveAttribute("href", "/reset-password");
});

test("The link's time ran out before the first press: offers a new link, and never asks for a current password nobody has", async ({ page }) => {
  await openTheLink(page);
  await page.context().clearCookies({ name: "dp_set_password" });
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-currency").selectOption("SGD");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.locator("form .alert.error")).toContainText("the link you opened has run out");
  await expect(page.getByRole("link", { name: "Send a new link" })).toBeVisible();
  await expect(page.locator("#up-current")).toHaveCount(0);
});

test("A refusal for another reason after a lost press gives that reason, not a run-out link", async ({ page }) => {
  await openTheLink(page);
  let presses = 0;
  await page.route("**/api/auth/update-password", (route) => ++presses === 1 ? route.abort()
    : route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Password is too easy to guess." }) }));
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-currency").selectOption("SGD");
  const go = page.getByRole("button", { name: "Save and continue" });
  await go.click();
  await expect(page.locator("form .alert.error")).toBeVisible();
  await go.click();
  await expect(page.locator("form .alert.error")).toContainText("Password is too easy to guess.");
  await expect(page.getByText("has run out")).toHaveCount(0);
});

test("With sign-up open to anyone, a missing currency is still refused and makes no account", async ({ page, request }) => {
  await db.query("delete from site_settings where key = 'signup_mode'");
  await page.goto("/login");
  const answer = await page.evaluate(async (body) => {
    const r = await fetch("/api/auth/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, error: (await r.json()).error };
  }, { email, password: "Harbour-Lane-2041" });
  expect(answer).toEqual({ status: 400, error: "Choose the currency your policies are in." });
  expect((await request.get(`${process.env.SUPABASE_URL ?? "http://127.0.0.1:4020"}/__test/users?email=${encodeURIComponent(email)}`)).status()).toBe(404);
});

test("Sign-up opened to anyone while the invite-only form is on screen: the currency it now needs appears", async ({ page }) => {
  await page.goto("/signup");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#su-currency")).toHaveCount(0);
  await db.query("delete from site_settings where key = 'signup_mode'");
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill("Harbour-Lane-2041");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("#su-currency")).toBeFocused();
  await expect(page.locator("#su-email")).toHaveValue(email);
  await page.locator("#su-currency").selectOption("SGD");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
});

// The password typed at sign-up is replaced when the link is opened. Someone who left the next step without choosing one
// was signed in, and later refused with the password they remembered, with no word of why.
for (const linkRanOut of [false, true]) test(`Left before choosing a password${linkRanOut ? ", and the link's time ran out" : ""}: every page says so until one is chosen`, async ({ page }) => {
  await openTheLink(page);
  await expect(page.locator("nav.nav a, .nav-more-toggle")).toHaveCount(0); // a step to finish, not a page to browse from
  if (linkRanOut) await page.context().clearCookies({ name: "dp_set_password" });
  const said = page.getByTestId("no-password-yet");
  for (const path of ["/", "/household", "/learn"]) {
    await page.goto(path);
    await expect(said, path).toContainText("The password you typed when you signed up no longer works.");
  }
  await page.goto("/");
  await expect(said).toBeVisible();
  // The step it opens asks the currency too, so that is not asked twice on one page.
  await expect(page.getByTestId("household-currency-prompt")).toHaveCount(linkRanOut ? 1 : 0);
  if (linkRanOut) {
    await said.getByRole("link", { name: "Get a link" }).click();
    await page.waitForURL((u) => u.pathname === "/reset-password");
    const before = await outboxLink(email);
    await page.locator("#rp-email").fill(email);
    await page.locator("form button[type=submit]").click();
    let link = before;
    await expect.poll(async () => (link = await outboxLink(email))).not.toBe(before);
    await page.goto(link);
  } else await said.getByRole("link", { name: "Choose a password" }).click();
  await page.waitForURL((u) => u.pathname === "/update-password");
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  if (!linkRanOut) await page.locator("#up-currency").selectOption("SGD");
  await page.locator("form button[type=submit]").click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect.poll(async () => (await household(page)).activeHouseholdId).toBeTruthy();
  expect((await household(page)).choosePassword).toBeUndefined();
  await expect(said).toHaveCount(0);
});

/** An invitation from a household of its own, made straight in the database: only its link's token matters here. */
async function invitation(to: string) {
  const owner = randomUUID(), token = randomBytes(32).toString("base64url");
  const { rows } = await db.query("insert into accounts (id, name) values (gen_random_uuid(), 'The Example home') returning id");
  await db.query("insert into household_members (household_id, user_id, role) values ($1, $2, 'owner')", [rows[0].id, owner]);
  await db.query("insert into household_invitations (household_id, email, role, token_hash, invited_by, expires_at) values ($1, $2, 'member', $3, $4, now() + interval '7 days')", [rows[0].id, to, createHash("sha256").update(token).digest("hex"), owner]);
  return `/invite?token=${token}`;
}

// The reset email says nothing of the invitation, so the person ended in an empty household of their own.
test("Invited, but the password is forgotten: after a new one they go on to join", async ({ page }) => {
  await openTheLink(page);
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-currency").selectOption("SGD");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.context().clearCookies();

  const invite = await invitation(email);
  await page.goto(invite);
  await page.waitForURL((u) => u.pathname === "/login");
  await page.waitForLoadState("networkidle");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.waitForURL((u) => u.pathname === "/reset-password");
  await expect(page.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", `/login?next=${encodeURIComponent(invite)}`);
  const before = await outboxLink(email);
  await page.locator("#rp-email").fill(email);
  await page.locator("form button[type=submit]").click();
  let link = before;
  await expect.poll(async () => (link = await outboxLink(email))).not.toBe(before);
  await page.goto(link);
  await page.waitForURL((u) => u.pathname === "/update-password");
  await page.locator("#up-password").fill("Meadow-Bridge-5520");
  await page.locator("form button[type=submit]").click();
  await page.waitForURL((u) => u.pathname + u.search === invite);
  await page.getByRole("button", { name: "Join household" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect.poll(async () => (await household(page)).activeHouseholdName).toBe("The Example home");
  // Once: a later change of password goes Home.
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.invite"))).toBeNull();
});

test("Invited, and left before choosing a password: finishing from the reminder still goes on to join", async ({ page }) => {
  const invite = await invitation(email);
  await page.goto(`/signup?next=${encodeURIComponent(invite)}`);
  await page.waitForLoadState("networkidle");
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill("Harbour-Lane-2041");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
  await page.goto(await outboxLink(email));
  await page.waitForURL((u) => u.pathname === "/update-password");
  await page.waitForLoadState("networkidle");
  await page.goto("/");
  await page.getByTestId("no-password-yet").getByRole("link").click();
  await page.waitForURL((u) => u.pathname === "/update-password");
  await expect(page.locator("#up-household, #up-currency")).toHaveCount(0);
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname + u.search === invite);
  await page.getByRole("button", { name: "Join household" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  // Back to the set-up page afterwards does not keep the used invitation again (Test engineer 1, PR 1608).
  await page.goto(`/update-password?first=1&next=${encodeURIComponent(invite)}`);
  await page.waitForLoadState("networkidle");
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.invite"))).toBeNull();
});
