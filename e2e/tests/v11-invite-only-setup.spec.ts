/**
 * Invite-only sign-up, start to finish: every detail is asked once. The household is made when the emailed link is
 * opened, so the name and currency typed at sign-up used to be lost, the currency was asked again beside a second
 * password, and nothing said why. Runs with the V1.1 specs: real sign-up, link and password routes, the Auth stand-in.
 */
import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";
import { outboxLink } from "../support/journey";

test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.253" } });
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
  await expect(page.getByTestId("first-password-lead")).toContainText("It replaces any password you typed before.");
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

test("The currency can't be saved at first: it says the password is saved, and the next press sends only the rest", async ({ page }) => {
  await openTheLink(page);
  let refuse = true, passwords = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/auth/update-password")) passwords++; });
  await page.route("**/api/household", (route) => (refuse && route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { error: "Database error" } }) : route.continue()));
  await page.locator("#up-password").fill("Orchard-Gate-7731");
  await page.locator("#up-household").fill("The Rivera home");
  await page.locator("#up-currency").selectOption("SGD");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.locator("form .alert.error")).toHaveText("Your password is saved, but we couldn’t save your policy currency. Please try again.");
  refuse = false;
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  expect(passwords).toBe(1);
  expect(await household(page)).toMatchObject({ activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD" });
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
