import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * The live injury-chat defect, replayed in a real browser against the local
 * synthetic stack (seed: e2e/support/seed-injury-fixture.ts). Josephine's
 * synthetic personal-accident plan has a permanent-loss "Loss of arm" row, a
 * genuine "Fracture of arm" benefit and accident medical reimbursement.
 * Writes a transcript and per-turn screenshots of synthetic pages only.
 *
 * Runs in its own disposable household because the fixture adds members
 * to household A, which the other journeys do not expect. A missing seed fails:
 *   node --import tsx e2e/support/seed-injury-fixture.ts
 *   npx playwright test -c e2e/playwright.injury.config.ts
 */
const OUT = path.resolve("e2e-results/injury-chat");
const MONEY = /S\$\s?\d|SGD\s?\d|US\$\s?\d/;
const INTERNAL = /Not applicable here|benefit rules? read|\b\d+ benefit rules?\b|policy_benefits|storage_key|job[_ ]id|gpt-|gemini|openai:/i;
if (process.env.E2E_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } });

const transcript: { turn: number; user: string; answer: string; ms: number }[] = [];

async function send(page: Page, turn: number, text: string) {
  const answers = page.locator(".message.assistant:not(:has(.thinking))");
  const before = await answers.count();
  const started = Date.now();
  await page.getByLabel("Message to DearPolicy").fill(text);
  await page.getByRole("button", { name: /send/i }).click();
  await expect(answers).toHaveCount(before + 1, { timeout: 180_000 });
  await expect(page.locator(".message-body.thinking")).toHaveCount(0, { timeout: 180_000 });
  const answer = answers.last();
  const visible = (await answer.innerText()).trim();
  transcript.push({ turn, user: text, answer: visible, ms: Date.now() - started });
  await page.screenshot({ path: path.join(OUT, `turn-${turn}.png`), fullPage: true });
  return { answer, visible };
}

const SEED = path.resolve(process.env.E2E_INJURY_SEED_FILE || ".e2e-injury-seed.json");
test.beforeAll(() => {
  expect(existsSync(SEED), "mandatory injury fixture not seeded").toBe(true);
});

test("broken arm: fracture kept, permanent loss never shown, one question at a time", async ({ page }) => {
  await mkdir(OUT, { recursive: true });
  await page.goto("/chat");
  const seed = JSON.parse(readFileSync(SEED, "utf8")) as { household: string; josephine: string; other: string; josephinePolicy: string; otherPolicy: string };
  const historyBefore = await page.request.get("/api/chat/history?scope=all");
  expect(historyBefore.ok()).toBe(true);
  expect((await historyBefore.json()).householdId).toBe(seed.household);
  expect((await historyBefore.json()).conversations).toHaveLength(0);
  const policies = await page.request.get("/api/policies");
  expect(policies.ok()).toBe(true);
  const docs = (await policies.json()).policies as { id: string; family_member_id: string; quarantine_status: string; processing_status: string }[];
  expect(docs).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: seed.josephinePolicy, family_member_id: seed.josephine, quarantine_status: "scan_clean", processing_status: "ready" }),
    expect.objectContaining({ id: seed.otherPolicy, family_member_id: seed.other, quarantine_status: "scan_clean", processing_status: "ready" }),
  ]));
  await page.getByRole("button", { name: "New chat" }).click().catch(() => undefined);

  const t1 = await send(page, 1, "Josephine broke her arm.");
  expect(t1.visible).toMatch(/accident|illness/i);
  expect(t1.visible).not.toMatch(/loss of arm/i);
  expect(t1.visible).not.toMatch(MONEY);
  expect(t1.visible).not.toMatch(INTERNAL);
  await expect(t1.answer.locator(".fact-question > strong")).toHaveCount(1);
  await expect(t1.answer.locator(".claim-item, .claim-card")).toHaveCount(0);

  const t2 = await send(page, 2, "An accident.");
  expect(t2.visible).toMatch(/where did the accident happen/i);
  expect(t2.visible).toMatch(/not the same as permanent loss/i);
  expect(t2.visible).not.toMatch(/loss of arm/i);
  expect(t2.visible).not.toMatch(MONEY);
  expect(t2.visible).not.toMatch(INTERNAL);
  await expect(t2.answer.locator(".fact-question > strong")).toHaveCount(1);
  expect(await t2.answer.locator(".claim-item, .claim-card").count()).toBe(0);
  expect(await page.locator(".potential-totals, [data-testid=potential-totals]").count()).toBe(0);

  const t3 = await send(page, 3, "Singapore");
  expect(t3.visible).toMatch(/when did/i);
  // The explanation is said once; later turns acknowledge and ask.
  expect(t3.visible).toMatch(/Thanks, noted\./);
  expect(t3.visible).not.toMatch(/may relate to/i);
  expect(t3.visible).not.toMatch(/loss of arm/i);
  expect(t3.visible).not.toMatch(MONEY);
  expect(t3.visible).not.toMatch(INTERNAL);
  await expect(t3.answer.locator(".fact-question > strong")).toHaveCount(1);
  await expect(t3.answer.locator(".claim-item, .claim-card")).toHaveCount(0);
  const expectedQuestion = (await t3.answer.locator(".fact-question > strong").innerText()).trim();
  const actualConversation = new URL(page.url()).searchParams.get("conversation");
  expect(actualConversation).toBeTruthy();

  // Reopen: the saved chat restores the same facts and the same next question.
  await page.reload();
  const history = await page.evaluate(async () => (await (await fetch("/api/chat/history?scope=all")).json()) as { conversations: { id: string; revision: string | number }[] });
  expect(history.conversations).toHaveLength(1);
  expect(history.conversations[0].id).toBe(actualConversation);
  expect(Number(history.conversations[0].revision)).toBe(3);
  const details = page.locator("details.chat-history");
  await expect(details).toBeAttached();
  await details.evaluate(d => { (d as HTMLDetailsElement).open = true; });
  const saved = page.locator(".history-open");
  await expect(saved).toHaveCount(1, { timeout: 30_000 });
  await saved.click();
  const reopened = page.locator(".message.assistant:not(:has(.thinking))");
  await expect(reopened).toHaveCount(3, { timeout: 60_000 });
  await expect(reopened.last()).toContainText(expectedQuestion);
  expect((await reopened.last().innerText()).trim()).toBe(t3.visible);
  await expect(reopened.last().locator(".fact-question > strong")).toHaveCount(1);
  await expect(page).toHaveURL(new RegExp(`[?&]conversation=${actualConversation}(?:&|$)`));
  await page.screenshot({ path: path.join(OUT, "reopened.png"), fullPage: true });

  await writeFile(path.join(OUT, "transcript.json"), JSON.stringify(transcript, null, 2));
});
