/**
 * What an invited family member meets in Account settings (new-household walk, 25 Dec): the household of their own that
 * came with the account is explained, not just listed, and a family list with nobody on it yet says so. Real sign-up,
 * invitation and join on the owner/reviewer stack.
 */
import { randomInt } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";

const AUTH = process.env.SUPABASE_URL ?? "http://127.0.0.1:4020";
const PASSWORD = "Harbour-Lane-2041";
/** Sign-up allows 10 tries from one address in 15 minutes, counted across every spec in the run: a wide range keeps two from sharing one. */
const address = () => `203.0.${randomInt(0, 250)}.${randomInt(1, 250)}`;
test.use({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-forwarded-for": address() } });

const emailedLink = async (email: string): Promise<string> =>
  (await (await fetch(`${AUTH}/__test/outbox?email=${encodeURIComponent(email)}`)).json()).latest.link;

async function signUp(page: Page, email: string) {
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  // Any answer, so that a refusal is named when this fails.
  await expect(page.locator("form .alert").first()).toContainText("Check your email");
  await expect(page.locator("form .alert[role=status]")).toBeVisible();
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

  // Nothing the owner presses on a page showing another household is done to this one.
  const other = "?household=00000000-0000-4000-8000-000000000001", someone = "/api/household/members/00000000-0000-4000-8000-000000000002";
  expect((await post(owner, `/api/household/invitations${other}`, { email: `no-one-${run}@example.test` })).text).toContain("ANOTHER_HOUSEHOLD_OPEN");
  const person = "/api/family/00000000-0000-4000-8000-000000000004", folder = "/api/policies/folders/00000000-0000-4000-8000-000000000005";
  for (const [method, path] of [["PATCH", someone], ["DELETE", someone], ["PATCH", "/api/household"], ["DELETE", "/api/household"], ["POST", "/api/family"], ["PATCH", person], ["DELETE", person], ["POST", "/api/policies/upload/start"], ["POST", "/api/policies/folders"], ["PATCH", folder], ["DELETE", folder], ["POST", "/api/household/export"], ["PUT", "/api/household/reading-choice"]]) {
    const refused = await owner.evaluate(async ([url, how]) => (await fetch(url, { method: how, headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "owner", name: "Renamed", confirmName: "The Rivera home", filename: "schedule.pdf", mimeType: "application/pdf", byteSize: 900 }) })).json(), [path + other, method]);
    expect(refused.reasonCode, `${method} ${path}`).toBe("ANOTHER_HOUSEHOLD_OPEN");
  }
  // A question, and "Delete all chats": the Ask page names its household in the body.
  const elsewhere = "00000000-0000-4000-8000-000000000001";
  for (const [method, path, body] of [["POST", "/api/chat", { question: "What is my hospital cover?", familyMemberId: null, scope: "family", household: elsewhere }], ["DELETE", "/api/chat/history", { scope: "all", household: elsewhere }]] as const) {
    const refused = await owner.evaluate(async ([url, how, sent]) => { const r = await fetch(url, { method: how, headers: { "content-type": "application/json" }, body: sent }); return { status: r.status, text: await r.text() }; }, [path, method, JSON.stringify(body)]);
    expect(refused.status, `${method} ${path}: ${refused.text}`).toBe(409);
    expect(refused.text.toLowerCase(), `${method} ${path}`).toContain("another_household_open");
  }
  const mine = (await (await owner.request.get("/api/household")).json());
  expect(mine.activeHouseholdName).toBe("The Rivera home");

  const member = await (await browser.newContext({ viewport: { width: 320, height: 740 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-forwarded-for": address() } })).newPage();
  await member.goto(`/signup?next=${encodeURIComponent(`/invite?token=${token}`)}`);
  await signUp(member, memberEmail);
  // The link says whose household it is before Join is pressed; in the owner's own account it says it isn't for them.
  await expect(member.getByRole("heading", { level: 1 })).toHaveText("Join “The Rivera home”");
  await owner.goto(`/invite?token=${token}`);
  await expect(owner.getByRole("heading", { level: 1 })).toHaveText("This invitation can’t be opened here");
  await expect(owner.getByTestId("invite-lead")).not.toContainText("Rivera");
  await member.getByRole("button", { name: /join/i }).click();
  await member.waitForURL((u) => u.pathname === "/");
  await member.goto(`/invite?token=${token}`);
  await expect(member.getByRole("heading", { level: 1 })).toHaveText("You’re already in “The Rivera home”");
  await member.getByRole("button", { name: "Open household" }).click();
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
  // The same upload, from a page showing the household that is open, is taken.
  const taken = await post(owner, `/api/policies/upload/start?household=${mine.activeHouseholdId}`, { filename: "schedule.pdf", mimeType: "application/pdf", byteSize: 900 });
  expect(taken.ok, taken.text).toBe(true);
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

// "Leave" acted on whichever household was open at that moment, not on the one the page showed.
test("Leave, on a page left open while another household was joined, never leaves that other household", async ({ browser }) => {
  test.setTimeout(120_000);
  const run = Date.now(), memberEmail = `two-homes-${run}@example.test`;
  const phone = async () => (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-forwarded-for": address() } })).newPage();
  const invitationFrom = async (name: string, n: number) => {
    const owner = await phone();
    await owner.goto("/signup");
    await owner.locator("#su-household").fill(name);
    await owner.locator("#su-currency").selectOption("SGD");
    await signUp(owner, `home-${n}-${run}@example.test`);
    await owner.waitForURL((u) => u.pathname === "/");
    const invited = await post(owner, "/api/household/invitations", { email: memberEmail });
    await owner.context().close();
    return /"token":"([\w-]{43})"|token=([\w-]{43})/.exec(invited.text)!.slice(1).find(Boolean)!;
  };
  const first = await invitationFrom("The Rivera home", 1), second = await invitationFrom("The Tan home", 2);
  const page = await phone();
  await page.goto(`/signup?next=${encodeURIComponent(`/invite?token=${first}`)}`);
  await signUp(page, memberEmail);
  await page.getByRole("button", { name: /join/i }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await page.goto("/family");
  await expect(page.getByRole("button", { name: "Leave" })).toBeVisible();

  const tab = await page.context().newPage();
  await tab.goto(`/invite?token=${second}`);
  await tab.getByRole("button", { name: /join/i }).click();
  await tab.waitForURL((u) => u.pathname === "/");
  const homes = async () => ((await (await tab.request.get("/api/household")).json()).households as { name: string }[]).map((h) => h.name);
  expect(await homes()).toEqual(expect.arrayContaining(["The Rivera home", "The Tan home"]));

  await page.getByRole("button", { name: "Leave" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("access-status")).toHaveText("Nothing was changed, because this page shows a household that isn’t the one open now. Refresh the page.");
  expect(await homes()).toEqual(expect.arrayContaining(["The Rivera home", "The Tan home"]));
  await page.context().close();
});

test("Someone the owner removed is told so once, and the next person on that browser is not", async ({ page: owner, browser }) => {
  const run = Date.now(), email = `removed-${run}@example.test`;
  await owner.goto("/signup");
  await owner.locator("#su-household").fill("The Rivera home");
  await owner.locator("#su-currency").selectOption("SGD");
  await signUp(owner, `remover-${run}@example.test`);
  await owner.waitForURL((u) => u.pathname === "/");
  const invited = await post(owner, "/api/household/invitations", { email });
  const token = /"token":"([\w-]{43})"|token=([\w-]{43})/.exec(invited.text)!.slice(1).find(Boolean);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-forwarded-for": address() } });
  const member = await context.newPage();
  await member.goto(`/signup?next=${encodeURIComponent(`/invite?token=${token}`)}`);
  await signUp(member, email);
  await member.getByRole("button", { name: /join/i }).click();
  await member.waitForURL((u) => u.pathname === "/");
  await member.waitForLoadState("networkidle");
  const told = member.getByTestId("last-household-gone");
  await expect(told).toHaveCount(0);

  await owner.goto("/family");
  await owner.getByRole("button", { name: "Remove", exact: true }).click();
  await owner.getByRole("button", { name: "Confirm" }).click();
  await expect(owner.getByTestId("access-status")).toHaveText("Member removed.");

  await member.goto("/policies");
  await expect(told).toContainText("You’re no longer in the household you had open here");
  // Another person signing in on this browser was never in it.
  const cookies = await context.cookies(), mark = cookies.find((c) => c.name === "dp_household_for")!;
  expect(mark.httpOnly).toBe(true);
  await context.addCookies([{ ...mark, value: "00000000-0000-4000-8000-000000000003" }]);
  await member.reload();
  await expect(member.getByTestId("household-currency-prompt")).toBeVisible();
  await expect(told).toHaveCount(0);
  await context.addCookies([mark]);
  await member.reload();
  const kept = member.waitForResponse((r) => r.url().endsWith("/api/household/switch"));
  await expect(told).toBeVisible();
  if (process.env.SHOT) await member.screenshot({ path: process.env.SHOT });
  await told.getByRole("button", { name: "OK" }).click();
  await expect(told).toHaveCount(0);
  await kept;
  await member.reload();
  await expect(member.getByTestId("household-currency-prompt")).toBeVisible();
  await expect(told).toHaveCount(0);

  // They delete the empty household of their own too, and come back later still signed in: one page says so and starts
  // a new one. Every page used to say its list couldn't be loaded, for good.
  const own = await (await member.request.get("/api/household")).json();
  const deleted = await member.evaluate(async (name) => (await fetch("/api/household", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmName: name }) })).status, own.activeHouseholdName);
  expect(deleted).toBe(200);
  for (const path of ["/", "/policies", "/household"]) {
    await member.goto(path);
    await expect(member.getByRole("heading", { level: 1 })).toHaveText("You’re not in a household now.");
    expect(new URL(member.url()).pathname).toBe("/household/none");
  }
  await member.getByRole("button", { name: "Start a new household" }).click();
  await member.waitForURL((u) => u.pathname === "/family");
  await expect(member.getByTestId("household-currency-prompt")).toBeVisible();
  await expect(member.locator("main .alert.error")).toHaveCount(0);
  // With a household again, that page has nothing to say.
  await member.goto("/household/none");
  await member.waitForURL((u) => u.pathname === "/");
  await context.close();
});

// The file was on its way when another household was opened: it was refused as "expired".
test("A document sent to one household is filed in neither when another is opened before it arrives", async ({ page: owner, browser }) => {
  test.setTimeout(120_000);
  const run = Date.now(), nextEmail = `next-owner-${run}@example.test`;
  await owner.goto("/signup");
  await owner.locator("#su-household").fill("The Rivera home");
  await owner.locator("#su-currency").selectOption("SGD");
  await signUp(owner, `first-owner-${run}@example.test`);
  await owner.waitForURL((u) => u.pathname === "/");
  const added = await post(owner, "/api/family", { displayName: "Alex Rivera", relationship: "self", dateOfBirth: "1984-06-01", preferredName: "Alex", sex: "unspecified" });
  expect(added.ok, added.text).toBe(true);
  const token = /"token":"([\w-]{43})"|token=([\w-]{43})/.exec((await post(owner, "/api/household/invitations", { email: nextEmail })).text)!.slice(1).find(Boolean);
  const next = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": address() } })).newPage();
  await next.goto(`/signup?next=${encodeURIComponent(`/invite?token=${token}`)}`);
  await signUp(next, nextEmail);
  await next.getByRole("button", { name: /join/i }).click();
  await next.waitForURL((u) => u.pathname === "/");
  // They take over the household they joined, and still own the empty one their account came with.
  const members = (await (await owner.request.get("/api/household/members")).json()).members as { userId: string; isSelf: boolean }[];
  const handed = await owner.evaluate(async (id) => (await fetch(`/api/household/members/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: "owner" }) })).status, members.find((m) => !m.isSelf)!.userId);
  expect(handed).toBe(200);
  const homes = (await (await next.request.get("/api/household")).json());
  const shown = homes.activeHouseholdId as string, other = (homes.households as { householdId: string }[]).map((h) => h.householdId).find((id) => id !== shown)!;

  const bytes = "%PDF-1.4 synthetic";
  const start = JSON.parse((await post(next, `/api/policies/upload/start?household=${shown}`, { filename: "schedule.pdf", mimeType: "application/pdf", byteSize: bytes.length })).text);
  const sent = await next.evaluate(async ([url, key, body]) => (await fetch(`${url}?offset=0`, { method: "PUT", headers: { "x-upload-token": key }, body })).status, [start.partUrl, start.token, bytes]);
  expect(sent).toBe(200);
  expect((await post(next, "/api/household/switch", { householdId: other })).ok).toBe(true);
  const late = await next.evaluate(async ([url, key, body]) => (await fetch(`${url}?offset=0`, { method: "PUT", headers: { "x-upload-token": key }, body })).text(), [start.partUrl, start.token, bytes]);
  expect(late, "a piece of the file sent after the switch").toContain("ANOTHER_HOUSEHOLD_OPEN");
  const stranger = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": address() } })).newPage();
  await stranger.goto("/signup");
  await stranger.locator("#su-household").fill("The Example home");
  await stranger.locator("#su-currency").selectOption("SGD");
  await signUp(stranger, `stranger-${run}@example.test`);
  await stranger.waitForURL((u) => u.pathname === "/");
  const notTheirs = await post(stranger, "/api/policies/upload/finalize", { token: start.token });
  await stranger.context().close();
  expect(notTheirs.ok || notTheirs.text.includes("ANOTHER_HOUSEHOLD_OPEN"), "another person's upload is refused, and says nothing about households").toBe(false);
  const refused = await post(next, "/api/policies/upload/finalize", { token: start.token });
  expect(refused.text, JSON.stringify(refused)).toContain("ANOTHER_HOUSEHOLD_OPEN");
  const onFile = async () => ((await (await next.request.get("/api/policies")).json()).policies as unknown[]).length;
  expect(await onFile()).toBe(0);
  // Back in the first household nothing was filed either, and the file is still whole: that household can finish it.
  expect((await post(next, "/api/household/switch", { householdId: shown })).ok).toBe(true);
  expect(await onFile()).toBe(0);
  expect((await post(next, "/api/policies/upload/finalize", { token: start.token })).text).toContain('"status":"queued"');
  expect(await onFile()).toBe(1);
  await next.context().close();
});
