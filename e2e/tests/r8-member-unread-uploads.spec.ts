/**
 * An invited member in a household whose uploads were not read (a blank scan, a locked PDF): every page says the
 * household's uploads haven't been read and that the owner acts on them, never "Nothing has been uploaded yet", never
 * "Upload…" and never "Enter it in Documents" (new-household score round 7, 15 Dec). The owner's pages are unchanged.
 * APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-member-unread-uploads
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const failed = (id: string) => ({ id, original_filename: `${id}.pdf`, processing_status: "failed", processing_message: "Analysis stopped", quarantine_status: "scan_clean" });
const locked = (id: string) => ({ ...failed(id), processing_error: "This PDF is password protected and was uploaded without its password." });
const NO_PREMIUM = { items: [], oneOff: [], missing: [], countedElsewhere: [], totals: [] };
const alex = { id: "m1", display_name: "Wei Ming", relationship: "self", date_of_birth: "1985-03-02" };
const emptyHome = (uploadsNotRead: number) => ({ family: [alex], activeMember: alex, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 }, uploadsNotRead });

async function mock(page: Page, opts: { role: "owner" | "member"; policies: unknown[]; table?: boolean; tableLocked?: boolean }) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/chat/guided" && route.request().method() === "GET") return json(route, { enabled: false });
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: opts.role }] });
    if (p === "/api/dashboard") return json(route, emptyHome(opts.policies.length));
    if (p === "/api/premiums/summary") return json(route, { people: [{ id: "m1", display_name: "Wei Ming", premiums: NO_PREMIUM }] });
    if (p === "/api/premiums") return json(route, { records: [] });
    if (p === "/api/policies/life-stages") return json(route, { member: { id: "m1", name: "Wei Ming" }, policies: [], stages: [], renewalDue: [], notRenewed: [], noDates: [], age: 41 });
    if (p === "/api/policies") return json(route, { policies: opts.policies });
    if (p === "/api/benefit-table") return opts.table
      ? json(route, { enabled: true, people: [], documents: opts.policies.map((d) => ({ id: (d as { id: string }).id, name: "Locked Schedule", state: "not_readable" })), unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] })
      : json(route, { enabled: false });
    if (p === "/api/ledger") return json(route, { rows: [], lines: [], family: [], reading: { pending: 0, inProgress: false } });
    if (p === "/api/benefits") return json(route, { benefits: [], conditions: [], documentKinds: {} });
    if (p === "/api/benefits/index") return json(route, { all: [], unread: [], documents: [] });
    if (p === "/api/family") return json(route, { family: [alex] });
    if (p === "/api/chat/history") return json(route, { conversations: [], nextCursor: null });
    return json(route, {});
  });
}

test("Home: a member is told the household's uploads haven't been read, not that nothing was uploaded", async ({ page }) => {
  await mock(page, { role: "member", policies: [failed("a"), failed("b")] });
  await page.goto("/");
  const note = page.getByTestId("member-nothing-yet");
  await expect(note.getByRole("heading", { name: "Nothing has been read yet." })).toBeVisible();
  await expect(note).toContainText("2 of the household’s uploads haven’t been read yet. The household owner can see what to do for each one on Documents.");
  await expect(note.getByRole("link", { name: "Open Documents" })).toHaveAttribute("href", "/policies");
  await expect(note).not.toContainText("Nothing has been uploaded yet.");
  await expect(page.getByTestId("empty-portfolio")).toHaveCount(0);
});

test("Home: a member is told the household's uploads couldn't be read when none of them can still be read", async ({ page }) => {
  await mock(page, { role: "member", policies: [failed("a"), failed("b")] });
  await page.route("**/api/dashboard", (route) => json(route, { ...emptyHome(2), uploadsBroken: true }));
  await page.goto("/");
  const note = page.getByTestId("member-nothing-yet");
  await expect(note).toContainText("2 of the household’s uploads couldn’t be read. The household owner can see what to do for each one on Documents.");
  await expect(note).not.toContainText("haven’t been read yet");
});

test("Home: a member with nothing uploaded keeps 'Nothing has been uploaded yet.'", async ({ page }) => {
  await mock(page, { role: "member", policies: [] });
  await page.goto("/");
  await expect(page.getByTestId("member-nothing-yet")).toContainText("Nothing has been uploaded yet.");
  await expect(page.getByTestId("member-uploads-not-read")).toHaveCount(0);
});

test("Coverage (ledger), benefits, Premiums and Life stages: a member gets the household's unread line, no upload ask", async ({ page }) => {
  for (const path of ["/coverage", "/schedule", "/records", "/life-stages"]) {
    await mock(page, { role: "member", policies: [failed("a"), failed("b")] });
    await page.goto(path);
    const line = page.getByTestId("unread-uploads-line");
    await expect(line, path).toContainText("2 of the household’s uploads couldn’t be read, so nothing shows here. The household owner can see what to do for each one on Documents.");
    await expect(line.getByRole("link", { name: "Open Documents" }), path).toHaveAttribute("href", "/policies");
    await expect(page.locator("main"), path).not.toContainText(/Upload a policy schedule|The household owner can upload/);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("Life stages: a member with nothing uploaded is told who uploads, not asked to upload", async ({ page }) => {
  await mock(page, { role: "member", policies: [] });
  await page.goto("/life-stages");
  await expect(page.locator("main")).toContainText("No policies on file for Wei Ming yet. The household owner can upload a policy schedule, and its dates show here.");
  await expect(page.locator("main").getByRole("link", { name: "Upload a policy schedule" })).toHaveCount(0);
});

test("Coverage (benefit table): a member is told the owner can add a locked PDF's password, and whose uploads weren't read", async ({ page }) => {
  await mock(page, { role: "member", policies: [locked("a")], table: true });
  await page.goto("/coverage");
  await expect(page.getByTestId("table-locked")).toContainText("Locked Schedule. The household owner can enter it on the Documents page.");
  await expect(page.getByTestId("table-locked")).not.toContainText("You can add");
  await expect(page.getByTestId("table-empty-unread")).toHaveText("No covers are shown yet.");
  await expect(page.getByTestId("table-empty-member")).toHaveCount(0);
});

test("Coverage (benefit table): the owner keeps 'You can add it'", async ({ page }) => {
  await mock(page, { role: "owner", policies: [locked("a")], table: true });
  await page.goto("/coverage");
  await expect(page.getByTestId("table-locked")).toContainText("Locked Schedule. You can enter it on the Documents page.");
  await expect(page.getByTestId("table-empty-unread")).toHaveText("No covers are shown yet.");
});

test("Coverage (benefit table): a locked PDF and a file that couldn't be read: each notice carries its own step, the empty line none (TE2, PR 942; round 33 #2)", async ({ page }) => {
  await mock(page, { role: "owner", policies: [locked("a"), failed("b")], table: true });
  await page.goto("/coverage");
  await expect(page.getByTestId("table-empty-unread")).toHaveText("No covers are shown yet.");
  await expect(page.getByTestId("table-not-readable")).toContainText("Documents shows what to do.");
  await expect(page.getByTestId("table-not-readable").getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/policies");
  await expect(page.getByTestId("table-locked")).toContainText("You can enter it on the Documents page.");
});

test("Coverage (benefit table): a member reads who acts on a file that couldn't be read", async ({ page }) => {
  await mock(page, { role: "member", policies: [failed("b")], table: true });
  await page.goto("/coverage");
  await expect(page.getByTestId("table-empty-unread")).toHaveText("No covers are shown yet.");
  await expect(page.getByTestId("table-not-readable")).toContainText("The household owner can see what to do on Documents.");
  await expect(page.getByTestId("table-not-readable")).not.toContainText("Documents shows what to do");
});

test("Ask: a member is told the owner enters a locked PDF's password, not to enter it", async ({ page }) => {
  await mock(page, { role: "member", policies: [locked("a"), failed("b")] });
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome.getByTestId("chat-nothing-readable")).toHaveText("Nothing can be answered yet.");
  await expect(welcome.getByTestId("chat-locked-note")).toContainText("The household owner can enter it on Documents.");
  await expect(welcome).not.toContainText("Enter it in Documents");
});

test("Ask: the owner keeps 'Enter it in Documents'", async ({ page }) => {
  await mock(page, { role: "owner", policies: [locked("a"), failed("b")] });
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome.getByTestId("chat-locked-note")).toContainText("Enter it in Documents");
  await expect(welcome.getByTestId("chat-nothing-readable")).toHaveText("Nothing can be answered yet.");
});

// While the unread count loads, no page offers an upload step it then swaps for the unread line (Test engineer, PR 848).
for (const role of ["owner", "member"] as const) {
  test(`${role}: while the upload list loads, Premiums, Coverage, benefits and Life stages say no upload step first`, async ({ page }) => {
    for (const [path, ready] of [["/records", "no-premiums-yet"], ["/coverage", null], ["/schedule", null], ["/life-stages", null]] as const) {
      await mock(page, { role, policies: [failed("a"), failed("b")] });
      let release!: () => void;
      const held = new Promise<void>((r) => { release = r; });
      await page.route("**/api/policies", async (route) => { await held; await route.fallback(); });
      await page.goto(path);
      if (ready) await expect(page.getByTestId(ready), path).toBeVisible();
      else await expect(page.locator("main"), path).toContainText(/Nothing here yet\.|No benefits yet\.|No policies on file for Wei Ming yet\./);
      await expect(page.locator("main"), path).not.toContainText(/Upload a|can upload/);
      await expect(page.getByTestId("coverage-upload-first"), path).toHaveCount(0);
      release();
      await expect(page.getByTestId("unread-uploads-line"), path).toBeVisible();
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });
}
