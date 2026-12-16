/**
 * Ask with uploads but nothing read (a blank scan, a locked PDF): no invitation to ask, the blank one "couldn't be read",
 * the locked one needs its password. Once something is read or being read, the invitation is back (new-household
 * score, 15 Dec). APIs mocked; the stored shape is processing_message "Analysis stopped" + the reason in processing_error.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-ask-nothing-readable
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const alex = { id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02" };
const doc = (id: string, over: Record<string, unknown>) => ({ id, original_filename: `${id}.pdf`, product_name: null, insurer: null, document_role: null, policy_number: null,
  processing_status: "failed", processing_message: "Analysis stopped", processing_error: null, quarantine_status: "scan_clean", ...over });
const BLANK = doc("blank-page", { processing_error: "DearPolicy could not find readable text in this document, so the insured people, benefits and amounts in it are not available. The original PDF or a clearer scan would let DearPolicy read it." });
const LOCKED = doc("locked-schedule", { processing_error: "This PDF is password protected and was uploaded without its password." });
const LOCKED2 = doc("locked-two", { processing_error: "This PDF is password protected and was uploaded without its password." });

async function mock(page: Page, policies: unknown[]) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/policies") return json(route, { policies });
    if (p === "/api/family") return json(route, { family: [alex] });
    if (p === "/api/chat/history") return json(route, { conversations: [], nextCursor: null });
    return json(route, {});
  });
}

test("a blank scan and a locked PDF: nothing can be answered yet, each said as what it is", async ({ page }) => {
  await mock(page, [BLANK, LOCKED]);
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome.getByTestId("chat-nothing-readable")).toContainText("Nothing can be answered yet.");
  await expect(welcome).not.toContainText("If something happened, say who and what");
  await expect(welcome).toContainText("One document couldn’t be read, so answers can’t use it.");
  await expect(welcome.getByTestId("chat-locked-note")).toContainText("One PDF needs its password before answers can use it.");
  await expect(welcome.getByTestId("chat-locked-note").getByRole("link")).toHaveAttribute("href", "/policies#doc-locked-schedule");
});

test("two locked PDFs: one plural line, and no \"couldn't be read\"", async ({ page }) => {
  await mock(page, [LOCKED, LOCKED2]);
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome.getByTestId("chat-locked-note")).toContainText("2 PDFs need their passwords before answers can use them.");
  await expect(welcome.getByTestId("chat-nothing-readable")).toContainText("none of yours has been read yet");
  await expect(welcome).not.toContainText("couldn’t be read");
});

test("one document still being read: the invitation stays", async ({ page }) => {
  await mock(page, [BLANK, doc("reading", { processing_status: "extracting", processing_message: null })]);
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome).toContainText("If something happened, say who and what");
  await expect(welcome.getByTestId("chat-nothing-readable")).toHaveCount(0);
});
