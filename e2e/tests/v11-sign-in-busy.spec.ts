/**
 * When a household can't be opened in time (another request holds it past the 15 s limit in lib/household/repo.ts), the
 * two ways in that have no script to explain it, an emailed link and a form sent before the page's scripts loaded, go
 * to sign-in with a plain sentence. They ended on a bare error page, the link already used (Test engineer, PR 1455).
 * The lock is really held here, on the test database.
 */
import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { authUserId, emailFor, newPassword, outboxLink, signUpThroughUi } from "../support/journey";

test.use({ extraHTTPHeaders: { "x-forwarded-for": "198.51.100.252" } });
const BUSY = "We couldn’t finish signing you in just now. Wait a moment, then sign in below.";

test("A household that can't be opened in time: the link and the plain form say so, and the next try works", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const email = emailFor(`v11-busy-${Date.now()}`), password = newPassword();
  await signUpThroughUi(page, { email, password, household: "Busy" });
  const userId = await authUserId(email);
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const holder = await db.connect();
  try {
    // As if the household had not been made yet, with another request in the middle of making it.
    await db.query("delete from household_members where user_id = $1", [userId]);
    await holder.query("begin");
    await holder.query("select pg_advisory_xact_lock(hashtextextended('ensure-default-household:' || $1::text, 0))", [userId]);

    await page.goto(await outboxLink(email), { timeout: 40_000 });
    await expect(page).toHaveURL(/\/login\?error=try_again/);
    await expect(page.locator(".alert.error")).toHaveText(BUSY);

    const plain = await (await browser.newContext({ javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": "198.51.100.252" } })).newPage();
    await plain.goto(new URL("/login", page.url()).href);
    await plain.locator("#dp-email").fill(email);
    await plain.locator("#dp-password").fill(password);
    await plain.getByRole("button", { name: "Sign in", exact: true }).click({ timeout: 40_000 });
    await expect(plain).toHaveURL(/\/login\?error=try_again/, { timeout: 40_000 });
    expect((await plain.request.get("/api/household")).status(), "not left half signed in").toBe(401);
    await plain.context().close();

    await holder.query("rollback");
    await page.locator("#dp-email").fill(email);
    await page.locator("#dp-password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((u) => u.pathname !== "/login");
    const made = await db.query("select count(*)::int n from household_members where user_id = $1", [userId]);
    expect(made.rows[0].n).toBe(1);
  } finally {
    await holder.query("rollback").catch(() => undefined);
    holder.release();
    await db.end();
  }
});
