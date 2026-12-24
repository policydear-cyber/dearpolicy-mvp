/**
 * Invited sign-up (arrived from an invitation link): the way out to an account of their own shows only when the server
 * refused the invitation itself, and it drops the invitation (plain /signup), so the person is then asked for their own
 * household's details (Test engineer + Critic, PR 1371). Signed out; the sign-up call is answered by the test, so no
 * account is made. Runs with the V1.1 specs because the sign-up page reads the sign-up switch from the database.
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

test("Invited sign-up: 'Create an account without this invitation' shows only for a refused invitation, and leaves it behind", async ({ page }) => {
  let answer: { status: number; body: unknown } = { status: 400, body: { error: "Password must be at least 8 characters." } };
  await page.route("**/api/auth/signup", (route) => json(route, answer.body, answer.status));
  await page.goto(`/signup?next=${encodeURIComponent(`/invite?token=${"a".repeat(43)}`)}`);
  await expect(page.getByTestId("signup-invited-lead")).toBeVisible();
  await page.locator("#su-email").fill("someone@example.test");
  await page.locator("#su-password").fill("made-up-pass-1");
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page.locator(".alert.error")).toContainText("Password must be at least 8 characters.");
  await expect(page.getByTestId("signup-without-invitation")).toHaveCount(0);

  answer = { status: 400, body: { error: "This invitation was sent to a different email address, or it has expired.", reasonCode: "INVITATION_NOT_FOR_EMAIL" } };
  await page.getByRole("button", { name: /create account/i }).click();
  const wayOut = page.getByTestId("signup-without-invitation").getByRole("link");
  await expect(wayOut).toHaveText("Create an account without this invitation");
  await expect(wayOut).toHaveAttribute("href", "/signup");

  // Trying again hides it until the server answers again.
  answer = { status: 500, body: { error: "Database error" } };
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page.getByTestId("signup-without-invitation")).toHaveCount(0);
});
