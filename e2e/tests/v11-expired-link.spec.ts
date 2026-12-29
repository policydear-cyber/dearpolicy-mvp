/**
 * The way back in when the emailed link was never opened or has expired: signing in with the right password sends a new
 * link and says so. It used to say "Incorrect email or password", with no way to get another link. Runs with the V1.1
 * specs: the real sign-up, sign-in and callback routes, the test-only Auth stand-in, no development identity.
 */
import { test, expect, type Page } from "@playwright/test";
import { Pool } from "pg";

const AUTH = process.env.SUPABASE_URL ?? "http://127.0.0.1:4020";
const PASSWORD = "Harbour-Lane-2041";
// These sign-ins count against an address of their own, not the one the other specs share (20 per 15 minutes).
test.use({ extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${1 + Math.floor(Math.random() * 250)}` } });
const EXPIRED = "That link has expired or has already been used. Sign in below with your email and password. If your email still needs confirming, we’ll send you a new link.";
const SENT = "Your email isn’t confirmed yet. We just sent you a new link. Open that one to finish and sign in.";
const address = (tag: string) => `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
const outbox = async (email: string): Promise<{ count: number; latest: { link: string } | null }> => (await fetch(`${AUTH}/__test/outbox?email=${encodeURIComponent(email)}`)).json();

async function signUp(page: Page, email: string) {
  await page.goto("/signup");
  await page.waitForLoadState("networkidle");
  await page.locator("#su-currency").selectOption("SGD");
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
}
async function signIn(page: Page, email: string, password: string) {
  await page.locator("#dp-email").fill(email);
  await page.locator("#dp-password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("An expired link: signing in sends a new one, and that one lets the person in", async ({ page }) => {
  const email = address("expired");
  await signUp(page, email);
  const first = (await outbox(email)).latest!.link;

  await page.goto("/login?error=invalid_or_expired_link");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".alert.error")).toHaveText(EXPIRED);

  // A wrong password says what it says for anyone, and sends nothing.
  await signIn(page, email, "Not-the-password-1");
  await expect(page.locator("form .alert.error")).toHaveText("Incorrect email or password.");
  expect((await outbox(email)).count).toBe(1);

  await signIn(page, email, PASSWORD);
  await expect(page.locator("form .alert[role=status]")).toHaveText(SENT);
  await expect(page.locator(".alert.error")).toHaveCount(0);
  const mail = await outbox(email);
  expect(mail.count).toBe(2);
  expect(mail.latest!.link).not.toBe(first);

  await page.goto(mail.latest!.link);
  await page.waitForURL((u) => u.port !== "4020" && !u.pathname.startsWith("/api/"));
  expect(new URL(page.url()).pathname).not.toBe("/login");
  expect((await page.request.get("/api/household")).status()).toBe(200);
});

test("Before the page's scripts load, the same sign-in says the same thing", async ({ page, browser }) => {
  const email = address("noscript");
  await signUp(page, email);
  const context = await browser.newContext({ javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": "198.51.100.251" } });
  const plain = await context.newPage();
  await plain.goto(new URL("/login", page.url()).href);
  await signIn(plain, email, PASSWORD);
  await expect(plain).toHaveURL(/error=new_link_sent/);
  expect((await outbox(email)).count).toBe(2);
  await context.close();
  // The sentence itself is drawn by the page's scripts.
  await page.goto("/login?error=new_link_sent");
  await expect(page.locator(".alert[role=status]")).toHaveText(SENT);
  await expect(page.locator(".alert.error")).toHaveCount(0);
});

test("Signing up again with an address that has an account: no stray household, and the way to sign in is said", async ({ page }) => {
  const email = address("hidden");
  await signUp(page, email);
  await page.goto((await outbox(email)).latest!.link);
  await page.waitForURL((u) => u.port !== "4020" && !u.pathname.startsWith("/api/"));
  await page.context().clearCookies();

  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const households = async () => Number((await db.query("select count(*) n from accounts where name = $1", [`${email.split("@")[0]}'s household`])).rows[0].n);
  try {
    expect(await households()).toBe(1);
    await signUp(page, email);
    await expect(page.locator("form .alert[role=status]")).toContainText("If you already have an account with this email, sign in instead.");
    expect((await outbox(email)).count).toBe(1);
    expect(await households()).toBe(1);
  } finally { await db.end(); }
});

const SENT_EARLIER = "Your email isn’t confirmed yet. We sent you a link less than a minute ago. Open it to finish and sign in.";
const opened = (page: Page) => page.waitForURL((u) => u.port !== "4020" && !u.pathname.startsWith("/api/"));

// The auth service sends one email a minute; the stand-in does so for addresses starting "strict-". Asking again too soon
// said "we just sent you a new link" and broke the first one (Test engineer, PR 1455).
test("Signing in within a minute of signing up: says a link was just sent, and that link still works", async ({ page }) => {
  const email = address("strict");
  await signUp(page, email);
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await signIn(page, email, PASSWORD);
  await expect(page.locator("form .alert[role=status]")).toHaveText(SENT_EARLIER);
  const mail = await outbox(email);
  expect(mail.count).toBe(1);
  await page.goto(mail.latest!.link);
  await opened(page);
  expect(new URL(page.url()).pathname).not.toBe("/login");
  expect((await page.request.get("/api/household")).status()).toBe(200);
});

test("Create account pressed again within a minute: the first link still works", async ({ page }) => {
  const email = address("strict-twice");
  await signUp(page, email);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert.error")).toContainText("just sent an email to this address");
  await page.goto((await outbox(email)).latest!.link);
  await opened(page);
  expect((await page.request.get("/api/household")).status()).toBe(200);
});

test("Signing in from an invitation: the new link comes back to the invitation", async ({ page }) => {
  const email = address("invited"), invite = `/invite?token=${"a".repeat(43)}`;
  await signUp(page, email);
  await page.goto(`/login?next=${encodeURIComponent(invite)}`);
  await page.waitForLoadState("networkidle");
  await signIn(page, email, PASSWORD);
  await expect(page.locator("form .alert[role=status]")).toHaveText(SENT);
  await page.goto((await outbox(email)).latest!.link);
  await page.waitForURL((u) => u.pathname === "/invite");
  expect(new URL(page.url()).searchParams.get("token")).toBe("a".repeat(43));
});

test("A made-up name in the address shows no message and no broken page", async ({ page }) => {
  for (const name of ["__proto__", "constructor", "toString", "made_up"]) {
    await page.goto(`/login?error=${name}&notice=${name}`);
    await expect(page.locator("#dp-email")).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await page.goto(`/reset-password?error=${name}`);
    await expect(page.locator("#rp-email")).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  }
  // The names that are ours still say their sentence.
  await page.goto("/reset-password?error=expired");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("This reset link expired or was used. Request a new one.");
});

test("Reset password asked for twice within a minute: the first link still works", async ({ page }) => {
  const email = address("strict-reset");
  await signUp(page, email);
  // An hour-old sign-up as far as the one-a-minute rule goes, with its address confirmed.
  await page.goto((await outbox(email)).latest!.link);
  await opened(page);
  await page.context().clearCookies();
  await fetch(`${AUTH}/__test/age-mail?email=${encodeURIComponent(email)}`, { method: "POST" });
  for (const time of [1, 2]) {
    await page.goto("/reset-password");
    await page.waitForLoadState("networkidle");
    await page.locator("#rp-email").fill(email);
    await page.locator("form button[type=submit]").click();
    await expect(page.locator("#rp-email")).toHaveCount(0);
    expect((await outbox(email)).count, `press ${time}`).toBe(2);
  }
  await page.goto((await outbox(email)).latest!.link);
  await page.waitForURL((u) => u.pathname === "/update-password");
});

// Invite only: an invited person with no household yet is emailed a link that proves the address. Signing out before
// asking for it threw away this browser's half of the link sent a moment earlier (Critic, PR 1455).
test("Invite only: an invited person presses Sign in twice within a minute, and the first link still works", async ({ page }) => {
  const email = address("strict-invited");
  await signUp(page, email);
  await page.goto((await outbox(email)).latest!.link);
  await opened(page);
  await page.context().clearCookies();
  await fetch(`${AUTH}/__test/age-mail?email=${encodeURIComponent(email)}`, { method: "POST" });
  const { id } = await (await fetch(`${AUTH}/__test/users?email=${encodeURIComponent(email)}`)).json();
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await db.query("delete from household_members where user_id = $1", [id]);
    await db.query("insert into signup_invites (entry) values ($1)", [email]);
    await db.query("insert into site_settings (key, value) values ('signup_mode', 'invite') on conflict (key) do update set value = 'invite'");
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    for (const time of [1, 2]) {
      const answer = page.waitForResponse((r) => r.url().endsWith("/api/auth/signin"));
      await signIn(page, email, PASSWORD);
      expect((await answer).status(), `press ${time}`).toBe(403);
      await expect(page.locator("form .alert[role=status]")).toHaveText("Check your email. We sent you a link to confirm your address. Opening it signs you in.");
      expect((await outbox(email)).count, `press ${time}`).toBe(2);
      expect((await page.request.get("/api/household")).status(), "no session before the link is opened").toBe(401);
    }
    await page.goto((await outbox(email)).latest!.link);
    await page.waitForURL((u) => u.pathname === "/update-password");
  } finally {
    await db.query("delete from site_settings where key = 'signup_mode'");
    await db.query("delete from signup_invites where entry = $1", [email]);
    await db.end();
  }
});
