/**
 * Coverage, the benefits page, Premiums and Life stages for an owner whose only uploads were not read: they say so and point to Documents,
 * never "Nothing here yet. Upload…" / "No covers yet. Upload…" as if nothing was uploaded. With no uploads at all, the
 * upload invitation stays (new-household score round 3, 15 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-unread-uploads-empty-pages
 */
import { test, expect, type Page, type Route } from "@playwright/test";
import { DOCUMENT_READING_SERVICE_MESSAGE, READING_LIMIT_REACHED_MESSAGE } from "../../lib/documents/processing-errors";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const failed = (id: string) => ({ id, original_filename: `${id}.pdf`, processing_status: "failed", processing_message: "Analysis stopped", quarantine_status: "scan_clean" });

const NO_PREMIUM = { items: [], oneOff: [], missing: [], countedElsewhere: [], totals: [] };

async function mock(page: Page, opts: { table: boolean; policies: unknown[]; role?: "owner" | "member"; onFile?: number; noPeople?: boolean }) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: opts.role ?? "owner" }] });
    if (p === "/api/premiums/summary") return json(route, { people: opts.noPeople ? [] : [{ id: "m1", display_name: "Wei Ming", premiums: NO_PREMIUM }] });
    if (p === "/api/premiums") return json(route, { records: [] });
    if (p === "/api/policies/life-stages") return json(route, { member: { id: "m1", name: "Wei Ming" }, policies: [], stages: [], renewalDue: [], notRenewed: [], noDates: [], age: 41, ...(opts.onFile ? { onFile: opts.onFile } : {}) });
    if (p === "/api/policies") return json(route, { policies: opts.policies });
    if (p === "/api/benefit-table") return opts.table
      ? json(route, { enabled: true, people: [], documents: opts.policies.map((d) => ({ id: (d as { id: string }).id, name: "Uploaded document", state: "not_readable" })), unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] })
      : json(route, { enabled: false });
    if (p === "/api/ledger") return json(route, { rows: [], lines: [], family: [], reading: { pending: 0, inProgress: false } });
    if (p === "/api/benefits") return json(route, { benefits: [], conditions: [], documentKinds: {} });
    if (p === "/api/benefits/index") return json(route, { all: [], unread: [], documents: [] });
    if (p === "/api/family") return json(route, { family: [] });
    return json(route, {});
  });
}

test("Coverage (benefit table): two unread uploads, no invitation to upload as if none were made", async ({ page }) => {
  await mock(page, { table: true, policies: [failed("a"), failed("b")] });
  await page.goto("/coverage");
  await expect(page.getByTestId("table-empty-unread")).toHaveText("No covers are shown yet.");
  // The step is on the notice that names them, once (TE2 round 33 #2).
  await expect(page.getByTestId("table-not-readable").getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/policies");
  await expect(page.locator("main")).not.toContainText("No covers yet. Upload");
});

test("Coverage (ledger view): one unread upload is said, with the way to Documents", async ({ page }) => {
  await mock(page, { table: false, policies: [failed("a")] });
  await page.goto("/coverage");
  const line = page.getByTestId("unread-uploads-line");
  await expect(line).toContainText("Your upload couldn’t be read, so nothing shows here.");
  await expect(line.getByRole("link", { name: "Open Documents" })).toHaveAttribute("href", "/policies");
  await expect(page.getByTestId("coverage-upload-first")).toHaveCount(0);
});

test("Benefits page: two unread uploads are said; with no uploads the invitation stays", async ({ page }) => {
  await mock(page, { table: false, policies: [failed("a"), failed("b")] });
  await page.goto("/schedule");
  await expect(page.getByTestId("unread-uploads-line")).toContainText("2 of your uploads couldn’t be read, so nothing shows here.");
  await page.unroute("**/api/**");
  await mock(page, { table: false, policies: [] });
  await page.goto("/schedule");
  await expect(page.locator("main")).toContainText("No benefits yet. Upload a policy schedule or certificate");
  await expect(page.getByTestId("unread-uploads-line")).toHaveCount(0);
});

test("on a phone, the Open Documents link stays inside its sentence (inline, like the other in-sentence links)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page, { table: false, policies: [failed("a"), failed("b")] });
  await page.goto("/coverage");
  const link = page.getByTestId("unread-uploads-line").getByRole("link", { name: "Open Documents" });
  await expect(link).toBeVisible();
  expect(await link.evaluate((a) => getComputedStyle(a).display)).toBe("inline");
});

test("Premiums: unread uploads are said once, with the way to Documents; with no uploads the invitation stays", async ({ page }) => {
  await mock(page, { table: false, policies: [failed("a"), failed("b")] });
  await page.goto("/records");
  const note = page.getByTestId("no-premiums-next-step");
  await expect(note.getByTestId("unread-uploads-line")).toContainText("2 of your uploads couldn’t be read, so nothing shows here.");
  await expect(note).not.toContainText("Upload a policy schedule");
  // Nothing found for anyone and no records: the empty card above says it, so there is no payment records block repeating it
  // (TE2 round 88 #4), and no receipt ask beside it (new-household score round 6).
  await expect(page.getByTestId("no-premiums-yet")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Payment records");
  await expect(page.locator("main")).not.toContainText("No payment records yet.");
  await expect(page.locator("main")).not.toContainText("Upload the latest receipt");
  await page.unroute("**/api/**");
  await mock(page, { table: false, policies: [] });
  await page.goto("/records");
  await expect(page.getByTestId("no-premiums-next-step")).toContainText("Upload a policy schedule, renewal notice or receipt");
  // The upload ask is said once, in the card above (TE2 round 44 #4); no payment records block repeats the empty state (TE2 round 88 #4).
  await expect(page.locator("main")).not.toContainText("No payment records yet.");
  await expect(page.locator("main")).not.toContainText("Upload the latest receipt");
  await expect(page.getByTestId("unread-uploads-line")).toHaveCount(0);
});

test("Life stages: a person with nothing on file and an unread upload is told so; a member gets the household's form", async ({ page }) => {
  await mock(page, { table: false, policies: [failed("a")] });
  await page.goto("/life-stages");
  const line = page.getByTestId("unread-uploads-line");
  await expect(line).toContainText("Your upload couldn’t be read, so nothing shows here.");
  await expect(line.getByRole("link", { name: "Open Documents" })).toHaveAttribute("href", "/policies");
  await expect(page.locator("main")).not.toContainText("No policies on file for Wei Ming yet.");
  await page.unroute("**/api/**");
  // A member is told too, in the household's words with the owner acting (new-household score round 7).
  await mock(page, { table: false, policies: [failed("a")], role: "member" });
  await page.goto("/life-stages");
  await expect(page.getByTestId("unread-uploads-line")).toContainText("The household’s upload couldn’t be read, so nothing shows here. The household owner can see what to do for it on Documents.");
  await expect(page.locator("main")).not.toContainText("Upload a policy schedule");
});

test("a PDF waiting for its password keeps 'hasn't been read yet' on the empty pages: a password still lets it be read", async ({ page }) => {
  const waiting = { ...failed("l"), processing_error: "This PDF is password protected and was uploaded without its password." };
  for (const path of ["/life-stages", "/schedule", "/records"]) {
    await mock(page, { table: false, policies: [waiting] });
    await page.goto(path);
    await expect(page.getByTestId("unread-uploads-line"), path).toContainText("Your upload hasn’t been read yet, so nothing shows here. Documents shows what to do for it.");
    await page.unroute("**/api/**");
    // A reading that stopped on DearPolicy's side (the reading service, the month's reading limit) can still be read too.
    for (const error of [DOCUMENT_READING_SERVICE_MESSAGE, READING_LIMIT_REACHED_MESSAGE]) {
      await mock(page, { table: false, policies: [{ ...failed("s"), processing_error: error }] });
      await page.goto(path);
      await expect(page.getByTestId("unread-uploads-line"), path).toContainText("Your upload hasn’t been read yet, so nothing shows here.");
      await page.unroute("**/api/**");
    }
    // One broken file beside it: still "haven't been read yet", since one of the two can be.
    await mock(page, { table: false, policies: [waiting, failed("a")] });
    await page.goto(path);
    await expect(page.getByTestId("unread-uploads-line"), path).toContainText("2 of your uploads haven’t been read yet, so nothing shows here.");
    await page.unroute("**/api/**");
  }
});

test("on a phone, the Premiums line's Open Documents link stays inside its sentence", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page, { table: false, policies: [failed("a")] });
  await page.goto("/records");
  const link = page.getByTestId("unread-uploads-line").getByRole("link", { name: "Open Documents" });
  await expect(link).toBeVisible();
  expect(await link.evaluate((a) => getComputedStyle(a).display)).toBe("inline");
});

test("on a phone, the benefit-table Coverage notice's Documents link stays inside its sentence", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page, { table: true, policies: [failed("a"), failed("b")] });
  await page.goto("/coverage");
  const link = page.getByTestId("table-not-readable").getByRole("link", { name: "Documents" });
  await expect(link).toBeVisible();
  expect(await link.evaluate((a) => getComputedStyle(a).display)).toBe("inline");
});

test("Life stages: once any upload was read, a person with nothing on file keeps the usual line (the unread upload may be someone else's)", async ({ page }) => {
  await mock(page, { table: false, policies: [{ id: "r", original_filename: "r.pdf", processing_status: "ready", quarantine_status: "scan_clean" }, failed("a")] });
  await page.goto("/life-stages");
  await expect(page.locator("main")).toContainText("No policies on file for Wei Ming yet.");
  await expect(page.getByTestId("unread-uploads-line")).toHaveCount(0);
});

test("on a phone, a Coverage notice's Documents page link stays inside its sentence (every notice, not only the unread line)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/benefit-table") return json(route, { enabled: true, people: [], documents: [{ id: "s", name: "Example Schedule", state: "table_unread" }], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] });
    return json(route, {});
  });
  await page.goto("/coverage");
  const link = page.getByTestId("table-unread").getByRole("link", { name: "Documents page" });
  await expect(link).toBeVisible();
  expect(await link.evaluate((a) => getComputedStyle(a).display)).toBe("inline");
});

test("Coverage (benefit table): a PDF waiting for its password is said to need it, never called unreadable", async ({ page }) => {
  const locked = { ...failed("l"), processing_error: "This PDF is password protected and was uploaded without its password." };
  await mock(page, { table: true, policies: [failed("a"), locked] });
  await page.goto("/coverage");
  const lockedNote = page.getByTestId("table-locked");
  await expect(lockedNote).toContainText("One PDF needs its password before it can be read.");
  await expect(lockedNote.getByRole("link", { name: "Documents page" })).toHaveAttribute("href", "/policies");
  await expect(page.getByTestId("table-not-readable")).toContainText("One document could not be read.");
  await page.unroute("**/api/**");
  await mock(page, { table: true, policies: [locked] });
  await page.goto("/coverage");
  await expect(page.getByTestId("table-locked")).toBeVisible();
  await expect(page.getByTestId("table-not-readable")).toHaveCount(0);
});

const ready = (id: string) => ({ id, original_filename: `${id}.pdf`, processing_status: "ready", quarantine_status: "scan_clean" });

test("Premiums: read documents with no confirmed premium are said, not blamed on the unread ones, and no upload ask (TE2 round 78 #3)", async ({ page }) => {
  await mock(page, { table: false, policies: [ready("r1"), ready("r2"), failed("a")] });
  await page.goto("/records");
  const note = page.getByTestId("no-premiums-next-step");
  await expect(note).toHaveText("No premium could be confirmed in the 2 documents read so far, and 1 upload couldn’t be read. Documents shows what to do for it.");
  await expect(page.locator("main")).not.toContainText("nothing shows here");
  await expect(page.getByRole("link", { name: "Upload a document" })).toHaveCount(0);
});

test("Life stages: a person whose read documents gave no dates is told that, not asked to upload (TE2 round 78 #3)", async ({ page }) => {
  await mock(page, { table: false, policies: [ready("r1"), ready("r2")], onFile: 2 });
  await page.goto("/life-stages");
  await expect(page.getByTestId("life-read-no-dates")).toHaveText("Wei Ming’s 2 documents are on file, but no end, premium or maturity date in them could be confirmed yet.");
  await expect(page.locator("main")).not.toContainText("No policies on file");
  await expect(page.locator("main")).not.toContainText("Upload a policy schedule");
});

test("Premiums: a household whose only read papers are a claim letter and a wording keeps the upload ask (Critic on #1189)", async ({ page }) => {
  await mock(page, { table: false, policies: [{ ...ready("l"), document_role: "claim_decision" }, { ...ready("w"), document_role: "policy_wording" }] });
  await page.goto("/records");
  await expect(page.getByTestId("no-premiums-next-step")).toContainText("Upload a policy schedule, renewal notice or receipt");
  await expect(page.getByRole("link", { name: "Upload a document" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("could be confirmed");
});

test("Premiums with no one added yet: no payment records block under the empty card (TE2 round 88 #4)", async ({ page }) => {
  await mock(page, { table: false, policies: [], noPeople: true });
  await page.goto("/records");
  await expect(page.getByTestId("no-people")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("No payment records yet.");
  await expect(page.locator("main")).not.toContainText("Payment records");
});
