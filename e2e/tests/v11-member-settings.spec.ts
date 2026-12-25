/**
 * What an invited family member meets in Account settings (new-household walk, 25 Dec): the household of their own that
 * came with the account is explained, not just listed, and a family list with nobody on it yet says so. Real sign-up,
 * invitation and join on the owner/reviewer stack.
 */
import { randomInt } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const AUTH = process.env.SUPABASE_URL ?? "http://127.0.0.1:4020";
const PASSWORD = "Harbour-Lane-2041";
test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${randomInt(1, 250)}` } });

const emailedLink = async (email: string): Promise<string> =>
  (await (await fetch(`${AUTH}/__test/outbox?email=${encodeURIComponent(email)}`)).json()).latest.link;

async function signUp(page: Page, email: string) {
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email");
  await page.goto(await emailedLink(email));
}

/** Sent from the page itself, so it carries the site's own origin as a real press does. */
const post = (page: Page, path: string, body: unknown) => page.evaluate(async ([url, data]) => {
  const res = await fetch(url as string, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  return { ok: res.ok, text: await res.text() };
}, [path, body]);

test("An invited member is told what their own empty household is, and that nobody is on the family list yet", async ({ page: owner, browser }) => {
  const run = Date.now();
  await owner.goto("/signup");
  await owner.locator("#su-household").fill("The Rivera home");
  await owner.locator("#su-currency").selectOption("SGD");
  await signUp(owner, `owner-${run}@example.test`);
  await owner.waitForURL((u) => u.pathname === "/");
  const memberEmail = `member-${run}@example.test`;
  const invited = await post(owner, "/api/household/invitations", { email: memberEmail });
  expect(invited.ok, invited.text).toBe(true);
  const token = /"token":"([\w-]{43})"|token=([\w-]{43})/.exec(invited.text)?.slice(1).find(Boolean);
  expect(token, "the invitation carries its link").toBeTruthy();

  const member = await (await browser.newContext({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-forwarded-for": `198.51.100.${randomInt(1, 250)}` } })).newPage();
  await member.goto(`/signup?next=${encodeURIComponent(`/invite?token=${token}`)}`);
  await signUp(member, memberEmail);
  await member.getByRole("button", { name: /join/i }).click();
  await member.waitForURL((u) => u.pathname === "/");

  await member.goto("/household");
  const list = member.getByTestId("your-households");
  await expect(list).toContainText("The one you own came with your account.");
  await expect(list.locator("li").filter({ hasText: "You are the owner" })).toContainText("Nothing in it yet");
  await expect(list.locator("li").filter({ hasText: "The Rivera home" })).toHaveText(/You are a memberOpen now$/);
  // At 320 px the whole currency name fits beside the arrow.
  const width = await member.locator("#hh-currency").evaluate((el: HTMLSelectElement) => {
    const alone = el.cloneNode(false) as HTMLSelectElement; // the same box holding only this choice, as wide as it asks to be
    alone.append(new Option(el.selectedOptions[0].text)); alone.style.width = "max-content"; alone.style.maxWidth = "none"; alone.style.position = "absolute";
    el.after(alone); const needed = alone.getBoundingClientRect().width; alone.remove();
    return { needed, has: el.getBoundingClientRect().width };
  });
  expect(width.has, `the box needs ${width.needed}px`).toBeGreaterThanOrEqual(width.needed);

  await member.goto("/family");
  await expect(member.getByTestId("family-none-yet")).toHaveText("No one has been added yet. The people the household owner adds will show here.");

  // Someone is added: the line goes.
  const alex = { displayName: "Alex Rivera", relationship: "self", dateOfBirth: "1984-06-01", preferredName: "Alex", sex: "unspecified" };
  const added = await post(owner, "/api/family", alex);
  expect(added.ok, added.text).toBe(true);
  await member.reload();
  await expect(member.getByTestId("profile-card")).toContainText("Alex Rivera");
  await expect(member.getByTestId("family-none-yet")).toHaveCount(0);

  // The member starts using their own household: it is no longer called empty.
  await member.goto("/household");
  await list.getByRole("button", { name: /^Open/ }).click();
  await member.waitForURL((u) => u.pathname === "/");
  const own = await post(member, "/api/family", { ...alex, displayName: "Jo Rivera", preferredName: "Jo" });
  expect(own.ok, own.text).toBe(true);
  await member.goto("/household");
  await expect(list.locator("li").filter({ hasText: "You are the owner" })).toHaveText(/You are the ownerOpen now$/);
  await expect(list).not.toContainText("came with your account");

  // They go back to the household they joined and leave it: its family goes from the screen, and their own is there.
  await list.getByRole("button", { name: /^Open/ }).click();
  await member.waitForURL((u) => u.pathname === "/");
  await member.goto("/family");
  await expect(member.getByTestId("profile-card")).toContainText("Alex Rivera");
  await member.getByRole("button", { name: "Leave" }).click();
  await member.getByRole("button", { name: "Confirm" }).click();
  await expect(member.getByTestId("left-household")).toHaveText("You left the household.");
  await expect(member.getByTestId("profile-card")).toContainText("Jo Rivera");
  await expect(member.getByText("Alex Rivera")).toHaveCount(0);
  await member.context().close();
});
