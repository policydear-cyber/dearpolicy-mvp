/**
 * Round 8: chat answers DISPLAY cleanly on a phone (375x812) and a desktop
 * (1280x800). Every answer here is a real answer the backend produced for
 * the two fixture households (scripts/r6/fixture.ts, scripts/r7/fixture.ts)
 * through the batteries (scripts/r6/battery.ts, scripts/r7/battery.ts,
 * scripts/r7/claims-battery.ts), recorded in e2e/support/r8-answers.json,
 * plus a few synthetic edge cases (x*-: very long names, Chinese and Malay
 * text, 14 citations, a deleted document, an indicative estimate card).
 *
 * The real chat page is driven in Chromium -- typed question, Send, pending
 * state, answer -- with only the household APIs answered from the recording,
 * so the page needs nothing but the Next.js app (no database, worker or
 * model). Asserted for each answer at both sizes:
 *   no horizontal page scroll; no raw markdown, HTML entities or escaped
 *   "\n"; no console errors or hydration warnings; every control at least
 *   44px (phone) / 24px (desktop); no empty or duplicated cards; every
 *   control named; WCAG AA text contrast; Chinese text drawn with real
 *   glyphs; the new answer's first line scrolled into view.
 *
 * Fixed set by default; R8_RENDER_FULL=1 runs all recorded answers and
 * R8_RENDER_SHOTS=<dir> keeps a screenshot of each.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts
 * (app started with DEV_AUTH_ENABLED=true, as in .github/workflows/browser-e2e.yml)
 */
import { test, expect, type Page, type Route } from "@playwright/test";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { collectRenderIssues, type RenderIssue } from "../support/r8-render-checks";
import type { ChatAnswer } from "../../types";

type Case = { id: string; question: string; answer: ChatAnswer; restore?: boolean };
const ALL: Case[] = JSON.parse(readFileSync(path.join(__dirname, "../support/r8-answers.json"), "utf8"));
const FIXED = ["00-short", "02-greeting", "04-refusal", "07-bilingual", "08-bilingual", "09-notfound", "13-renewal", "16-premium", "19-tier", "21-multi-person", "27-portfolio",
  "30-citations", "32-limits", "35-person-choice", "38-fact-question-choice", "40-fact-question-date", "42-fact-question-text", "44-factfinding-plan", "50-claim-conclusion",
  "53-death", "57-review-partial", "71-claim-items-many", "73-conditions", "75-ff-documents", "x1-long-names", "x2-chinese", "x3-many-citations", "x4-invalidated", "x5-composition", "x6-currency-unknown"];
const CASES = process.env.R8_RENDER_FULL === "1" ? ALL : ALL.filter((c) => FIXED.includes(c.id));
const SHOTS = process.env.R8_RENDER_SHOTS ? path.resolve(process.env.R8_RENDER_SHOTS) : null;
const REPORT = process.env.R8_RENDER_REPORT ? path.resolve(process.env.R8_RENDER_REPORT) : null;
if (process.env.E2E_CHROMIUM_PATH) test.use({ launchOptions: { executablePath: process.env.E2E_CHROMIUM_PATH } });

const FAMILY = [
  { id: "m-self", display_name: "Tan Mei Ling", relationship: "self", policy_count: 4 },
  { id: "m-spouse", display_name: "Lim Wei Jie", relationship: "spouse", policy_count: 5 },
  { id: "m-child", display_name: "Lim Xin Yi", relationship: "child", policy_count: 2 },
  { id: "m-long", display_name: "Muhammad Abdul Rahman bin Mohamed Iskandar Shah Alauddin", relationship: "parent", policy_count: 1 },
];
const HISTORY = [
  { id: "c-old-1", family_member_id: "m-spouse", title: "Wei Jie broke his arm at the playground — what can we claim under the PA plan and the shield plan?", updated_at: "2026-09-29T08:00:00Z", revision: "3" },
  { id: "c-old-2", family_member_id: null, title: "我们的保单什么时候续保？", updated_at: "2026-09-12T08:00:00Z", revision: "1" },
];
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

type Script = { answer?: ChatAnswer; post?: { status: number; body: unknown }; pendingPolls?: number; job?: (poll: number) => { status: number; body: unknown }; restore?: { messages: unknown[]; pendingJob?: unknown } };
async function mockHousehold(page: Page, script: Script) {
  let polls = 0;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname, method = route.request().method();
    if (p === "/api/health") return json(route, { ok: true, hosted: true });
    if (p === "/api/family") return json(route, { family: FAMILY });
    if (p === "/api/chat/guided") return json(route, { enabled: false });
    if (p === "/api/chat/history" && method === "GET") return json(route, { conversations: HISTORY, nextCursor: null });
    if (p.startsWith("/api/chat/history/")) return json(route, { conversation: { id: "c-restore", revision: 2, family_member_id: null }, messages: script.restore?.messages ?? [], pendingJob: script.restore?.pendingJob ?? null, nextCursor: null });
    if (p === "/api/chat" && method === "POST") {
      if (script.post) return json(route, script.post.body, script.post.status);
      return json(route, { conversationId: "c-new", conversationRevision: 1, jobId: "job-1", familyMemberId: null });
    }
    if (p.startsWith("/api/chat/jobs/")) {
      if (method === "DELETE") return json(route, { ok: true });
      polls++;
      if (script.job) { const r = script.job(polls); return json(route, r.body, r.status); }
      if (polls <= (script.pendingPolls ?? 1)) return json(route, { job: { status: "running", progress: { stage: "Checking your policies…", completed: polls, total: 4 } } });
      return json(route, { job: { status: "complete" }, result: { answer: { ...script.answer, conversationId: "c-new", conversationRevision: 2 } } });
    }
    return json(route, {});
  });
}

function watchConsole(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || (m.type() === "warning" && /hydrat|did not match|Each child in a list/i.test(m.text()))) errors.push(m.type() + ": " + m.text().slice(0, 300)); });
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message.slice(0, 300)));
  return errors;
}

async function openChat(page: Page, url = "/chat") {
  await page.goto(url);
  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
}
async function ask(page: Page, question: string) {
  await page.getByLabel("Message to DearPolicy").fill(question);
  await page.getByRole("button", { name: /^Send/ }).click();
}
async function issues(page: Page, minTarget: number, extra: RenderIssue[] = []) {
  // Colours are read once running transitions have finished (a button re-enabled after a failed answer fades its
  // background in; read mid-fade it measured 1.36:1 or 4.42:1 instead of its settled colour).
  // A looping animation (a spinner) never finishes, so only animations with an end are waited for.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime))).map((a) => a.finished.catch(() => undefined))));
  const found = await page.evaluate(collectRenderIssues, { root: ".chat-page", minTarget });
  return [...found, ...extra].map((i) => `${i.kind}: ${i.detail}`);
}
async function newestAnswerInView(page: Page): Promise<RenderIssue[]> {
  await page.waitForTimeout(700); // smooth scroll settles
  const top = await page.locator(".message.assistant").last().evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, vh: window.innerHeight }; });
  return top.top >= -1 && top.top < top.vh - 80 ? [] : [{ kind: "scroll", detail: `newest answer starts at y=${Math.round(top.top)} of ${top.vh}` }];
}
const shot = async (page: Page, size: string, id: string) => {
  if (!SHOTS) return;
  mkdirSync(path.join(SHOTS, size), { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, size, `${id}.png`), fullPage: true });
  const answer = page.locator(".message.assistant").last();
  if (await answer.count()) await answer.screenshot({ path: path.join(SHOTS, size, `${id}-answer.png`) });
};

const SIZES = [
  { name: "phone", viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, minTarget: 44, dark: false, cases: CASES },
  { name: "desktop", viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, minTarget: 24, dark: false, cases: CASES },
  // Dark theme on a phone: the same answers, checked for contrast and stray light-only colours.
  { name: "phone-dark", viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, minTarget: 44, dark: true, cases: ALL.filter((c) => FIXED.includes(c.id)) },
];
for (const size of SIZES) {
  test.describe(`chat render · ${size.name}`, () => {
    test.use({ viewport: size.viewport, isMobile: size.isMobile, hasTouch: size.hasTouch, deviceScaleFactor: 1 });
    if (size.dark) test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("dearpolicy-theme", "dark"); } catch { /* ignore */ } }); });

    test("returning chat shortcuts fill a draft without sending", async ({ page }) => {
      await mockHousehold(page, {});
      await page.route("**/api/policies", (route) => json(route, { policies: [{ id: "doc-1", processing_status: "ready", quarantine_status: "scan_clean" }] }));
      let sent = 0;
      page.on("request", req => { if (new URL(req.url()).pathname === "/api/chat" && req.method() === "POST") sent++; });
      await openChat(page);
      const cover = page.getByRole("button", { name: "Cover on file" });
      await expect(cover).toBeVisible();
      await expect(page.getByRole("button", { name: "Premiums", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Help with a claim" })).toBeVisible();
      expect(await issues(page, size.minTarget)).toEqual([]);
      await cover.click();
      await expect(page.getByLabel("Message to DearPolicy")).toHaveValue("What cover is shown in the documents?");
      await expect(page.getByRole("button", { name: /^Send/ })).toBeEnabled();
      await expect(cover).toBeDisabled();
      expect(sent).toBe(0);
    });

    test("policy limits group exact benefit titles without merging people or evidence", async ({ page }) => {
      const base = ALL.find(c => c.id === "32-limits")!;
      const limits = base.answer.policyStatedLimits!;
      expect(limits.length).toBeGreaterThan(1);
      await mockHousehold(page, { answer: base.answer });
      await openChat(page);
      await ask(page, base.question);
      const section = page.getByTestId("policy-stated-limits");
      await expect(section).toBeVisible({ timeout: 20_000 });
      await expect(section.locator(".policy-limit-group")).toHaveCount(new Set(limits.map(l => l.benefitTitle)).size);
      await expect(section.getByTestId("policy-limit-row")).toHaveCount(limits.length);
      await expect(section.getByText("This is the maximum or benefit amount stated in the policy. It is not an estimate of what the insurer will pay for this event.", { exact: true })).toHaveCount(1);
      for (const [index, limit] of limits.entries()) {
        const group = section.locator(".policy-limit-group").filter({ has: page.getByRole("heading", { name: limit.benefitTitle, exact: true }) });
        const sameBefore = limits.slice(0, index).filter(l => l.benefitTitle === limit.benefitTitle).length;
        const row = group.getByTestId("policy-limit-row").nth(sameBefore);
        await expect(row.locator(".policy-limit-figure strong")).toHaveText(limit.amountText);
        if (limit.ownerName) await expect(row.locator(".policy-limit-person")).toHaveText(limit.ownerName);
        const source = group.locator(".policy-limit-source");
        const sameTitle = limits.filter(l => l.benefitTitle === limit.benefitTitle);
        await expect(source).toHaveCount(1);
        await expect(source.getByTestId("policy-limit-evidence")).toHaveCount(sameTitle.length);
        await expect(source.getByTestId("policy-limit-evidence").nth(sameBefore)).not.toBeVisible();
        await source.locator("summary").click();
        const evidence=source.getByTestId("policy-limit-evidence").nth(sameBefore);
        await expect(evidence).toBeVisible();
        await expect(evidence).toContainText(limit.citation.policyName);
        await expect(evidence).toContainText(limit.amountText);
        if(limit.ownerName)await expect(evidence).toContainText(limit.ownerName);
        await expect(evidence.locator("blockquote")).toHaveText(limit.quote);
        await source.locator("summary").click();
      }
      await expect(section.locator("details[open]")).toHaveCount(0);
      expect(await issues(page, size.minTarget)).toEqual([]);
      await shot(page, size.name, "limits-collapsed");
    });

    test("same benefit title retains distinct original policy sources", async ({ page }) => {
      const base = ALL.find(c => c.id === "32-limits")!;
      const initial = base.answer.policyStatedLimits![0];
      const errors = watchConsole(page);
      // Preserve the old contradictory input. The second quote still cites
      // the first policy's excerpt and must not become another payable row.
      const conflicting = { ...initial, citation: { ...initial.citation, policyId: "other-demo-policy", policyName: "Other example policy", pageStart: 7, pageEnd: 7 }, quote: "Different original policy passage." };
      const script: Script = { answer: { ...base.answer, policyStatedLimits: [initial, conflicting] } };
      await mockHousehold(page, script);
      await openChat(page);
      await ask(page, base.question);
      const held = page.getByTestId("policy-stated-limits");
      await expect(held).toBeVisible();
      await expect(held.getByTestId("policy-limit-row")).toHaveCount(1);
      await expect(held.locator(".policy-limit-figure strong")).toHaveText(initial.amountText);
      await held.locator(".policy-limit-source summary").click();
      const retained = held.getByTestId("policy-limit-evidence");
      await expect(retained).toHaveCount(1);
      await expect(retained.locator("small")).toHaveText("TravelSafe Annual Family · p. 3");
      await expect(retained.locator("blockquote")).toHaveText(initial.quote);
      await expect(held).not.toContainText(conflicting.quote);
      await expect(held).not.toContainText(conflicting.citation.policyName);

      // A separate synthetic schedule independently prints the same benefit
      // and amount. Its page, passage and chunk belong to the second policy.
      const otherPage = "Travel delay (for every full 6 hours of delay): S$100";
      const altered = { ...initial, quote: otherPage, citation: {
        policyId: "other-demo-policy", policyName: "Other example policy", chunkId: "other-demo-policy-p7-delay",
        pageStart: 7, pageEnd: 7, personalEvidence: true, excerpt: otherPage,
      } };
      script.answer = { ...base.answer, citations: [initial.citation, altered.citation], policyStatedLimits: [initial, altered] };
      await openChat(page);
      await ask(page, base.question);
      const section=page.getByTestId("policy-stated-limits");
      await expect(section).toBeVisible({ timeout: 20_000 });
      await expect(section.locator(".policy-limit-group")).toHaveCount(1);
      const rows = section.getByTestId("policy-limit-row");
      await expect(rows).toHaveCount(2);
      await expect(rows.locator(".policy-limit-figure strong")).toHaveText([initial.amountText, initial.amountText]);
      await expect(rows.nth(0).locator(".policy-limit-row-source")).toContainText(initial.citation.policyName);
      await expect(rows.nth(1).locator(".policy-limit-row-source")).toHaveText("Other example policy · p. 7");
      const source = section.locator(".policy-limit-source");
      await expect(source).toHaveCount(1);
      await expect(source).not.toHaveAttribute("open", "");
      expect(await issues(page, size.minTarget)).toEqual([]);
      await shot(page, size.name, "equal-figures-different-policies");
      await source.locator("summary").click();
      await expect(source.getByTestId("policy-limit-evidence")).toHaveCount(2);
      await expect(source.getByTestId("policy-limit-evidence").nth(0)).toContainText(initial.citation.policyName);
      await expect(source.getByTestId("policy-limit-evidence").nth(0).locator("blockquote")).toHaveText(initial.quote);
      await expect(source.getByTestId("policy-limit-evidence").nth(1)).toContainText("Other example policy");
      await expect(source.getByTestId("policy-limit-evidence").nth(1).locator("blockquote")).toHaveText(altered.quote);
      expect(errors).toEqual([]);
    });

    test("completed preliminary claim puts the status and evidence action before the full original explanation", async ({ page }) => {
      const base = ALL.find(c => c.id === "50-claim-conclusion")!;
      await mockHousehold(page, { answer: base.answer });
      await openChat(page);
      await ask(page, base.question);
      const body=page.locator(".message.assistant .message-body:not(.thinking)");
      const notice=body.getByTestId("preliminary-assessment");
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await expect(body.getByText("Preliminary claim assessment: DearPolicy has not reviewed claim evidence for this event, so it does not estimate what the insurer will pay. It lists the benefits that may be relevant, their conditions, and the facts and documents still needed.", { exact: true })).toHaveCount(1);
      await expect(notice.getByText("Preliminary claim assessment: DearPolicy has not reviewed claim evidence for this event, so it does not estimate what the insurer will pay. It lists the benefits that may be relevant, their conditions, and the facts and documents still needed.", { exact: true })).toBeVisible();
      const action=body.getByRole("link", {name: "Upload claim documents"});
      const narrative=body.getByTestId("preliminary-narrative");
      await expect(action).toBeVisible();
      await expect(notice.getByRole("link", { name: "Upload claim documents" })).toHaveCount(1);
      await expect(narrative).toBeVisible();
      await expect(narrative.locator(".known-facts")).not.toBeVisible();
      await expect(narrative.locator(".claim-results")).not.toBeVisible();
      await expect(narrative.locator(":scope > p")).not.toBeVisible();
      await narrative.locator(":scope > summary").click();
      await expect(narrative.locator(":scope > p")).toBeVisible();
      await expect(narrative.locator(".claim-results")).toBeVisible();
      await expect(narrative.locator(":scope > p")).toContainText("Harbourfront Logistics");
      expect(await notice.evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(await action.evaluate(el=>el.getBoundingClientRect().top));
      expect(await action.evaluate(el=>el.getBoundingClientRect().top)).toBeLessThan(await narrative.evaluate(el=>el.getBoundingClientRect().top));
      expect(await issues(page,size.minTarget)).toEqual([]);
    });

    for (const c of size.cases) {
      test(`${c.id}: ${c.question.slice(0, 50)}`, async ({ page }) => {
        const errors = watchConsole(page);
        if (c.restore) {
          await mockHousehold(page, { restore: { messages: [{ id: "u1", role: "user", content: c.question }, { id: "a1", role: "assistant", content: c.answer.summary, answer_json: c.answer }] } });
          await openChat(page, "/chat?conversation=c-restore");
          await expect(page.locator(".message.assistant")).toHaveCount(1);
        } else {
          await mockHousehold(page, { answer: c.answer });
          await openChat(page);
          await ask(page, c.question);
          await expect(page.locator(".message.assistant .message-body:not(.thinking)")).toHaveCount(1, { timeout: 20_000 });
        }
        const scroll = c.restore ? [] : await newestAnswerInView(page);
        // Open every collapsed section so what it hides is checked too.
        await page.locator(".chat-window details:not([open]) > summary").evaluateAll((els) => els.forEach((el) => (el.parentElement as HTMLDetailsElement).open = true));
        if (/[\u4e00-\u9fff]/.test(c.question + c.answer.summary)) await expect(page.locator(".chat-window")).toContainText(/[\u4e00-\u9fff]/);
        await shot(page, size.name, c.id);
        const found = await issues(page, size.minTarget, scroll);
        if (REPORT) appendFileSync(REPORT, JSON.stringify({ size: size.name, id: c.id, issues: found, errors }) + "\n");
        expect({ issues: found, consoleErrors: errors }).toEqual({ issues: [], consoleErrors: [] });
      });
    }

    test("a question that changes the answer, below long steps and contacts: the answer opens with a line that jumps to it", async ({ page }) => {
      const errors = watchConsole(page);
      const base = ALL.find((c) => c.id === "38-fact-question-choice")!;
      const step = "Keep every hospital bill, discharge summary and receipt together, and ask the hospital for an itemised bill before you leave.";
      const contact = (insurer: string) => ({ insurer, items: [{ kind: "phone" as const, label: "Claims hotline", value: "+65 6000 0000", source: { policyName: "Example Plan", page: 4 } }, { kind: "website" as const, label: "Claims", value: "example.com/claims", source: { policyName: "Example Plan", page: 4 } }] });
      const answer: ChatAnswer = { ...base.answer, nextSteps: [step, step.replace("Keep", "Photograph"), step.replace("Keep", "Scan")], insurerContacts: [contact("Example Life"), contact("Example General")] };
      await mockHousehold(page, { answer });
      await openChat(page);
      await ask(page, base.question);
      const body = page.locator(".message.assistant .message-body:not(.thinking)");
      await expect(body).toHaveCount(1, { timeout: 20_000 });
      const pointer = body.getByTestId("fact-question-pointer");
      await expect(pointer).toHaveText("One more fact can change this answer. Answer the question below ↓");
      await expect(pointer.getByRole("link")).toHaveAccessibleName("Answer the question below");
      await shot(page, size.name, "x7-question-pointer");
      expect(await issues(page, size.minTarget, [])).toEqual([]);
      const card = body.locator(".fact-question");
      await expect(card).toHaveCount(1);
      // The line comes before the steps and the contacts; the question card stays after them.
      const y = async (sel: string) => (await body.locator(sel).first().boundingBox())!.y;
      expect(await y("[data-testid=fact-question-pointer]")).toBeLessThan(await y("[data-testid=next-step]"));
      expect(await y("[data-testid=insurer-contacts]")).toBeLessThan(await y(".fact-question"));
      await pointer.getByRole("link").click();
      await expect(card).toBeInViewport();
      await expect(card.locator("button").first()).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
      expect(errors).toEqual([]);
    });

    for (const id of ["40-fact-question-date", "42-fact-question-text"]) test(`${id}: the jump puts focus in the field, not on "Not sure"`, async ({ page }) => {
      const base = ALL.find((c) => c.id === id)!;
      const answer: ChatAnswer = { ...base.answer, nextSteps: ["Keep every bill and receipt together.", "Write down what happened and when."] };
      await mockHousehold(page, { answer });
      await openChat(page);
      await ask(page, base.question);
      const body = page.locator(".message.assistant .message-body:not(.thinking)");
      await body.getByTestId("fact-question-pointer").getByRole("link").click({ timeout: 20_000 });
      const field = body.locator(".fact-question").locator("input, textarea").first();
      await expect(field).toBeFocused();
      await expect(body.locator(".fact-question")).toBeInViewport();
    });

    test("Previous chats: a find box narrows many saved chats; Delete all sits after the list and hides while finding", async ({ page }) => {
      const errors = watchConsole(page);
      const many = [
        ...Array.from({ length: 3 }, (_, i) => ({ id: `c-prem-${i}`, family_member_id: "m-self", title: "How much is the premium for Mei Ling's term plan and how often is it paid?", updated_at: `2026-11-0${i + 1}T08:00:00Z`, revision: "1" })),
        { id: "c-arm", family_member_id: "m-child", title: "Xin Yi broke her arm at school, what can we claim?", updated_at: "2026-10-01T08:00:00Z", revision: "1" },
        { id: "c-cancer", family_member_id: "m-spouse", title: "Is Wei Jie covered for early cancer?", updated_at: "2026-09-01T08:00:00Z", revision: "1" },
        { id: "c-renew", family_member_id: null, title: "Which of our policies renew soon?", updated_at: "2026-08-01T08:00:00Z", revision: "1" },
      ];
      await mockHousehold(page, {});
      await page.route("**/api/chat/history?*", (route) => route.request().method() === "GET" ? json(route, { conversations: many, nextCursor: "more" }) : route.fallback());
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      const find = list.getByLabel("Find a chat");
      await expect(find).toBeVisible();
      await expect(list.locator("#history-find-note")).toHaveText("Looks in the chats loaded so far. Load more chats to look further back.");
      await expect(list.locator(".history-open")).toHaveCount(6);
      // Delete all comes after the list.
      const y = async (sel: string) => (await list.locator(sel).first().boundingBox())!.y;
      expect(await y(".history-actions")).toBeGreaterThan(await y(".history-open"));
      await find.fill("arm");
      await expect(list.locator(".history-open")).toHaveCount(1);
      await expect(list.locator(".history-open")).toContainText("broke her arm");
      await expect(list.getByRole("button", { name: "Delete all chats" })).toHaveCount(0);
      await find.fill("wei cancer");
      await expect(list.locator(".history-open")).toHaveCount(1);
      await find.fill("whole family");
      await expect(list.locator(".history-open")).toHaveCount(1);
      // Every word must match, in any letter case: "mei arm" is in no single chat.
      await find.fill("mei arm");
      await expect(list.getByTestId("history-find-none")).toBeVisible();
      await find.fill("ARM  ");
      await expect(list.locator(".history-open")).toHaveCount(1);
      await find.fill("parachute");
      // One steady line, so a screen reader is not read a new sentence on every key.
      await expect(list.getByTestId("history-find-none")).toHaveText("No saved chat matches these words.");
      await expect(list.getByTestId("history-find-none")).toHaveAttribute("role", "status");
      await find.fill("");
      await expect(list.locator(".history-open")).toHaveCount(6);
      await expect(list.getByRole("button", { name: "Delete all chats" })).toBeVisible();
      // A delete armed before finding is disarmed by finding: one later tap never deletes.
      await list.getByRole("button", { name: "Delete all chats" }).click();
      await expect(list.getByRole("button", { name: "Confirm delete all" })).toBeVisible();
      await list.getByRole("button", { name: /^Delete chat: Xin Yi/ }).click();
      await find.fill("arm");
      await find.fill("");
      await expect(list.getByRole("button", { name: "Delete all chats" })).toBeVisible();
      await expect(list.getByRole("button", { name: "Confirm delete all" })).toHaveCount(0);
      await expect(list.getByRole("button", { name: /^Delete chat: Xin Yi/ })).toHaveText("Delete");
      expect(await issues(page, size.minTarget, [])).toEqual([]);
      expect(errors).toEqual([]);
    });

    test("Previous chats: deleting a found chat below six leaves the whole list, not an invisible filter", async ({ page }) => {
      let chats = Array.from({ length: 6 }, (_, i) => ({ id: `c-${i}`, family_member_id: null, title: i === 0 ? "Xin Yi broke her arm, what can we claim?" : `Question number ${i} about our policies`, updated_at: `2026-11-1${i}T08:00:00Z`, revision: "1" }));
      await mockHousehold(page, {});
      await page.route("**/api/chat/history**", async (route) => {
        const req = route.request();
        if (new URL(req.url()).pathname !== "/api/chat/history") return route.fallback();
        if (req.method() === "DELETE") {
          const { conversationId } = req.postDataJSON() as { conversationId: string };
          chats = chats.filter((c) => c.id !== conversationId);
          // A second delete arrives while two new chats were saved elsewhere: the list is back at six.
          if (conversationId === "c-1") chats = [...chats, { ...chats[0], id: "n-1", title: "New question one" }, { ...chats[0], id: "n-2", title: "New question two" }];
          return json(route, { ok: true });
        }
        return json(route, { conversations: chats, nextCursor: null });
      });
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      await list.getByLabel("Find a chat").fill("arm");
      await expect(list.locator(".history-open")).toHaveCount(1);
      const del = list.getByRole("button", { name: /^Delete chat: Xin Yi/ });
      await del.click();
      await expect(del).toHaveText("Confirm delete");
      await del.click();
      await expect(list.getByLabel("Find a chat")).toHaveCount(0);
      await expect(list.locator(".history-open")).toHaveCount(5);
      await expect(list.getByRole("button", { name: "Delete all chats" })).toBeVisible();
      // Back to six chats: the box returns empty and the whole list shows, not the old words.
      const del1 = list.getByRole("button", { name: /^Delete chat: Question number 1 / });
      await del1.click();
      await del1.click();
      await expect(list.getByLabel("Find a chat")).toHaveValue("");
      await expect(list.locator(".history-open")).toHaveCount(6);
    });

    test("Previous chats: deleting a found chat while six or more remain keeps the words", async ({ page }) => {
      let chats = Array.from({ length: 7 }, (_, i) => ({ id: `k-${i}`, family_member_id: null, title: i < 2 ? `Ben hospital question ${i}` : `Question number ${i} about our policies`, updated_at: `2026-11-1${i}T08:00:00Z`, revision: "1" }));
      await mockHousehold(page, {});
      await page.route("**/api/chat/history**", async (route) => {
        const req = route.request();
        if (new URL(req.url()).pathname !== "/api/chat/history") return route.fallback();
        if (req.method() === "DELETE") { const { conversationId } = req.postDataJSON() as { conversationId: string }; chats = chats.filter((c) => c.id !== conversationId); return json(route, { ok: true }); }
        return json(route, { conversations: chats, nextCursor: null });
      });
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      await list.getByLabel("Find a chat").fill("ben");
      await expect(list.locator(".history-open")).toHaveCount(2);
      const del = list.getByRole("button", { name: /^Delete chat: Ben hospital question 0/ });
      await del.click();
      await del.click();
      // Six chats are left, so the box stays and still holds the words, now finding the one left.
      await expect(list.getByLabel("Find a chat")).toHaveValue("ben");
      await expect(list.locator(".history-open")).toHaveCount(1);
      await expect(list.locator("summary")).toHaveText("Previous chats · 1 of 6");
    });

    test("Previous chats: five chats have no find box", async ({ page }) => {
      const five = Array.from({ length: 5 }, (_, i) => ({ id: `f-${i}`, family_member_id: null, title: `Question number ${i}`, updated_at: `2026-11-1${i}T08:00:00Z`, revision: "1" }));
      await mockHousehold(page, {});
      await page.route("**/api/chat/history?*", (route) => route.request().method() === "GET" ? json(route, { conversations: five, nextCursor: null }) : route.fallback());
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      await expect(list.locator(".history-open")).toHaveCount(5);
      await expect(list.getByLabel("Find a chat")).toHaveCount(0);
    });

    test("Previous chats: the same question asked twice in a day shows the time, so the two can be told apart", async ({ page }) => {
      const q = "What does early cancer pay?";
      const chats = [
        { id: "t-1", family_member_id: null, title: q, updated_at: "2026-11-13T07:00:00Z", revision: "1" },
        { id: "t-2", family_member_id: null, title: q, updated_at: "2026-11-13T03:00:00Z", revision: "1" },
        { id: "t-3", family_member_id: null, title: q, updated_at: "2026-11-11T03:00:00Z", revision: "1" },
        ...Array.from({ length: 4 }, (_, i) => ({ id: `o-${i}`, family_member_id: null, title: `Question number ${i}`, updated_at: `2026-11-0${i + 1}T08:00:00Z`, revision: "1" })),
      ];
      await mockHousehold(page, {});
      await page.route("**/api/chat/history?*", (route) => route.request().method() === "GET" ? json(route, { conversations: chats, nextCursor: null }) : route.fallback());
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      const when = list.locator(".history-open small");
      await expect(when).toHaveCount(7);
      // The two asked on 13 Nov carry a time, and different ones; the one from 11 Nov and the rest show the day only.
      const first = await when.nth(0).textContent(), second = await when.nth(1).textContent();
      expect(first).toMatch(/^Whole family · 13 Nov 2026, \d/);
      expect(second).toMatch(/^Whole family · 13 Nov 2026, \d/);
      expect(first).not.toBe(second);
      await expect(when.nth(2)).toHaveText("Whole family · 11 Nov 2026");
      await expect(when.nth(3)).toHaveText("Whole family · 1 Nov 2026");
      // Each Delete names its own chat, so a screen reader can tell the two apart too.
      await expect(list.getByRole("button", { name: `Delete chat: ${q}, Whole family, ${first!.replace("Whole family · ", "")}` })).toHaveCount(1);
      // While finding, the heading says how many of the saved chats are shown.
      await expect(list.locator("summary")).toHaveText("Previous chats · 7");
      await list.getByLabel("Find a chat").fill("early cancer");
      await expect(list.locator(".history-open")).toHaveCount(3);
      await expect(list.locator("summary")).toHaveText("Previous chats · 3 of 7");
      await list.getByLabel("Find a chat").fill("");
      await expect(list.locator("summary")).toHaveText("Previous chats · 7");
    });

    test.describe("in Los Angeles time", () => {
      test.use({ timezoneId: "America/Los_Angeles" });
      test("Previous chats: look-alikes are the same question for the same person on the same day, and the time is the viewer's own", async ({ page }) => {
        const q = "What does early cancer pay?";
        const chats = [
          // 13 Nov 2026 in Los Angeles: 3:05 pm and 9:00 am; capitals and spaces differ but the question reads the same.
          { id: "a", family_member_id: "m-self", title: q, updated_at: "2026-11-13T23:05:00Z", revision: "1" },
          { id: "b", family_member_id: "m-self", title: " what does early  cancer pay? ", updated_at: "2026-11-13T17:00:00Z", revision: "1" },
          // Same question and day, another person: no time.
          { id: "c", family_member_id: "m-spouse", title: q, updated_at: "2026-11-13T18:00:00Z", revision: "1" },
          // Same person and day, another question: no time.
          { id: "d", family_member_id: "m-self", title: "Is dengue covered?", updated_at: "2026-11-13T19:00:00Z", revision: "1" },
          ...Array.from({ length: 2 }, (_, i) => ({ id: `o-${i}`, family_member_id: null, title: `Question number ${i}`, updated_at: `2026-11-0${i + 1}T20:00:00Z`, revision: "1" })),
        ];
        await mockHousehold(page, {});
        await page.route("**/api/chat/history?*", (route) => route.request().method() === "GET" ? json(route, { conversations: chats, nextCursor: null }) : route.fallback());
        await openChat(page);
        const list = page.locator("details.chat-history");
        await list.locator("summary").click();
        const when = list.locator(".history-open small");
        await expect(when).toHaveCount(6);
        await expect(when.nth(0)).toHaveText("Tan Mei Ling · 13 Nov 2026, 3:05 pm");
        await expect(when.nth(1)).toHaveText("Tan Mei Ling · 13 Nov 2026, 9:00 am");
        await expect(when.nth(2)).toHaveText("Lim Wei Jie · 13 Nov 2026");
        await expect(when.nth(3)).toHaveText("Tan Mei Ling · 13 Nov 2026");
        // Each Delete names the person too, so two people's same question on one day are told apart.
        await expect(list.getByRole("button", { name: `Delete chat: ${q}, Lim Wei Jie, 13 Nov 2026`, exact: true })).toHaveCount(1);
        await expect(list.getByRole("button", { name: `Delete chat: ${q}, Tan Mei Ling, 13 Nov 2026, 3:05 pm`, exact: true })).toHaveCount(1);
      });
    });

    test("Previous chats: a title cut at the saved limit ends with an ellipsis, a shorter one does not, an empty one reads Untitled chat", async ({ page }) => {
      // Saved titles are the first question cut to 100 characters.
      const cut = "Is the Accident Death and Dismemberment III rider on Charmaine's PruFlexiCash Protection Plus still ".slice(0, 100);
      const whole = "Is the Accident Death and Dismemberment rider on Charmaine's PruFlexiCash Protection Plus in force?";
      expect(cut.length).toBe(100);
      expect(whole.length).toBeLessThan(100);
      const chats = [
        { id: "l-1", family_member_id: null, title: cut, updated_at: "2026-11-13T08:00:00Z", revision: "1" },
        { id: "l-2", family_member_id: null, title: whole, updated_at: "2026-11-12T08:00:00Z", revision: "1" },
        { id: "l-3", family_member_id: null, title: "   ", updated_at: "2026-11-11T08:00:00Z", revision: "1" },
        // The same words in two Unicode forms look identical, so they are look-alikes too.
        { id: "l-4", family_member_id: null, title: "Caf\u00e9 bill claim", updated_at: "2026-11-10T09:00:00Z", revision: "1" },
        { id: "l-5", family_member_id: null, title: "Cafe\u0301 bill claim", updated_at: "2026-11-10T08:00:00Z", revision: "1" },
      ];
      await mockHousehold(page, {});
      await page.route("**/api/chat/history?*", (route) => route.request().method() === "GET" ? json(route, { conversations: chats, nextCursor: null }) : route.fallback());
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      const rows = list.locator(".history-open");
      await expect(rows.nth(0)).toContainText(`${cut.trimEnd()}…Whole family`);
      await expect(rows.nth(1)).toContainText(`${whole}Whole family`);
      await expect(rows.nth(1)).not.toContainText("…");
      await expect(rows.nth(2)).toContainText("Untitled chatWhole family");
      await expect(rows.nth(3).locator("small")).toHaveText(/^Whole family · 10 Nov 2026, \d/);
      await expect(rows.nth(4).locator("small")).toHaveText(/^Whole family · 10 Nov 2026, \d/);
      await expect(list.getByRole("button", { name: "Delete chat: Untitled chat, Whole family, 11 Nov 2026", exact: true })).toHaveCount(1);
      await expect(list.getByRole("button", { name: `Delete chat: ${cut.trimEnd()}…, Whole family, 13 Nov 2026`, exact: true })).toHaveCount(1);
    });

    test("Previous chats: a short list has no find box", async ({ page }) => {
      await mockHousehold(page, {});
      await openChat(page);
      const list = page.locator("details.chat-history");
      await list.locator("summary").click();
      await expect(list.locator(".history-open")).toHaveCount(2);
      await expect(list.getByLabel("Find a chat")).toHaveCount(0);
    });

    test("an answer marked out of date has no jump line, even with steps between it and its question", async ({ page }) => {
      const base = ALL.find((c) => c.id === "38-fact-question-choice")!;
      const answer: ChatAnswer = { ...base.answer, nextSteps: ["Keep every hospital bill together."], invalidated: { reason: "documents_added" } as ChatAnswer["invalidated"] };
      await mockHousehold(page, { restore: { messages: [{ id: "u1", role: "user", content: base.question }, { id: "a1", role: "assistant", content: answer.summary, answer_json: answer }] } });
      await openChat(page, "/chat?conversation=c-restore");
      const body = page.locator(".message.assistant .message-body");
      await expect(body.getByTestId("answer-invalidated")).toHaveCount(1, { timeout: 20_000 });
      await expect(body.locator(".fact-question")).toHaveCount(1);
      await expect(body.getByTestId("fact-question-pointer")).toHaveCount(0);
    });

    test("an answer whose question comes straight after it has no jump line", async ({ page }) => {
      const base = ALL.find((c) => c.id === "38-fact-question-choice")!;
      await mockHousehold(page, { answer: base.answer });
      await openChat(page);
      await ask(page, base.question);
      const body = page.locator(".message.assistant .message-body:not(.thinking)");
      await expect(body.locator(".fact-question")).toHaveCount(1, { timeout: 20_000 });
      await expect(body.getByTestId("fact-question-pointer")).toHaveCount(0);
    });

    test("states: pending answer, failed answer, two-tab conflict, deleted document, restored pending job", async ({ page }) => {
      const errors = watchConsole(page);
      const answer = CASES[0].answer;
      // Slow answer: the pending bubble shows progress, then the answer replaces it in place.
      await mockHousehold(page, { answer, pendingPolls: 3 });
      await openChat(page);
      await ask(page, "When do our policies renew?");
      await expect(page.locator(".message-body.thinking")).toBeVisible();
      await expect(page.locator(".message-body.thinking")).toContainText("Checking your policies");
      expect(await issues(page, size.minTarget)).toEqual([]);
      await shot(page, size.name, "state-pending");
      await expect(page.locator(".message.assistant .message-body:not(.thinking)")).toHaveCount(1, { timeout: 20_000 });
      await expect(page.locator(".message-body.thinking")).toHaveCount(0);
      if (size.isMobile) {
        // The on-screen keyboard (Android resizes the page to what is left):
        // the message box and Send stay on screen, uncovered by the tab bar.
        await page.setViewportSize({ width: 375, height: 480 });
        await page.getByLabel("Message to DearPolicy").focus();
        await page.getByLabel("Message to DearPolicy").fill("and my wife?");
        await page.waitForTimeout(300);
        const covered = await page.evaluate(() => ["textarea[aria-label='Message to DearPolicy']", ".chat-composer button[type=submit]"].map((sel) => {
          const el = document.querySelector(sel)!; const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.top >= 0 && r.bottom <= window.innerHeight && !!hit && el.contains(hit) ? null : `${sel} hidden or covered (top ${Math.round(r.top)}, bottom ${Math.round(r.bottom)})`;
        }).filter(Boolean));
        expect(covered).toEqual([]);
        await shot(page, size.name, "state-keyboard");
        await page.setViewportSize(size.viewport);
      }
      await page.unrouteAll({ behavior: "wait" });

      // A failed job with an internal error: the plain fallback, never the internals.
      await mockHousehold(page, { job: () => ({ status: 200, body: { job: { status: "failed", error: "ECONNRESET: socket hang up at gemini model_call req_id=abc" } } }) });
      await openChat(page);
      await ask(page, "What does my hospital plan cover?");
      await expect(page.locator(".chat-window [role=alert]")).toContainText("could not finish this answer");
      await expect(page.locator(".chat-window")).not.toContainText(/ECONN|gemini|req_id/);
      expect(await issues(page, size.minTarget)).toEqual([]);
      await shot(page, size.name, "state-failed");
      await page.unrouteAll({ behavior: "wait" });

      // Two tabs: the server refuses a stale copy (409).
      await mockHousehold(page, { post: { status: 409, body: { error: "This chat changed in another tab. Reopen it." } } });
      await openChat(page);
      await ask(page, "and my wife?");
      await expect(page.getByTestId("chat-conflict")).toBeVisible();
      expect(await issues(page, size.minTarget)).toEqual([]);
      await shot(page, size.name, "state-conflict");
      await page.unrouteAll({ behavior: "wait" });

      // Reopened mid-answer: the pending job resumes and resolves.
      await mockHousehold(page, { answer, pendingPolls: 1, restore: { messages: [{ id: "u0", role: "user", content: "hi" }, { id: "a0", role: "assistant", content: "Hello! Ask me anything about your family's policies.", answer_json: { ...answer, summary: "Hello! Ask me anything about your family's policies.", details: [], citations: [] } }], pendingJob: { id: "job-9", message: "When do our policies renew?" } } });
      await openChat(page, "/chat?conversation=c-restore");
      await expect(page.locator(".message.assistant .message-body:not(.thinking)")).toHaveCount(2, { timeout: 20_000 });
      expect(await issues(page, size.minTarget)).toEqual([]);
      // The browser itself logs the 409 this test sends on purpose; nothing else may appear.
      expect(errors.filter((e) => !/Failed to load resource: the server responded with a status of 409/.test(e))).toEqual([]);
    });
  });
}

/* The claim screens the chat links to ("Upload claim documents",
 * "Continue answering questions"), with a death claim and a hospital claim. */
const CLAIMS = [
  { id: "cl-death", family_member_id: "m-spouse", conversation_id: "c-old-1", display_name: "Lim Wei Jie", relationship: "spouse", event_summary: "Death of Lim Wei Jie — motorcycle accident in Phuket, Thailand", updated_at: "2026-09-30T02:00:00Z",
    display: { label: "Documents needed", tone: "waiting", hasEstimate: false, requestedDocuments: ["Death certificate", "Police or accident report", "Coroner's report, if there was an inquiry", "Proof of relationship to the deceased"] } },
  { id: "cl-hosp", family_member_id: "m-long", conversation_id: null, display_name: "Muhammad Abdul Rahman bin Mohamed Iskandar Shah Alauddin", relationship: "parent", event_summary: "Hospital stay at Mount Elizabeth Novena Hospital for a knee replacement (total knee arthroplasty)", updated_at: "2026-09-21T02:00:00Z",
    display: { label: "Assessment ready", tone: "ready", hasEstimate: true, requestedDocuments: [] } },
  { id: "cl-open", family_member_id: "m-child", conversation_id: "c-old-2", display_name: "Lim Xin Yi", relationship: "child", event_summary: "林欣怡 broke her right arm at school", updated_at: "2026-09-29T02:00:00Z",
    display: { label: "Questions to answer", tone: "info", hasEstimate: false, requestedDocuments: [] } },
];
const DOCS: Record<string, unknown[]> = {
  "cl-death": [{ id: "d1", document_type: "death_certificate", original_filename: "death-certificate-scan-2026-09-01-final-version-signed.pdf", status: "needs_review", scan_status: "clean", identity_status: "confirmed", processing_error_code: null, created_at: "2026-09-30T02:00:00Z", reviewStatus: "in_review",
    extraction: { id: "e1", reviewed_fields: null, identity_conflicts: [], extracted_fields: { deceasedName: "LIM WEI JIE", otherNamesMentioned: [], personIdentifiers: [], dateOfDeath: "2026-08-24", statedCauseOfDeath: "Multiple injuries — road traffic accident", mannerOfDeath: "Accident", issuingAuthority: "Royal Thai Police, Phuket Provincial Police", documentReference: null, documentType: "death_certificate", pageCitations: [], confidence: {} } } }],
  "cl-hosp": [{ id: "d2", document_type: "hospital_bill", original_filename: "MEN-final-bill.pdf", status: "needs_review", scan_status: "clean", identity_status: "confirmed", processing_error_code: null, created_at: "2026-09-20T02:00:00Z", reviewStatus: null,
    extraction: { id: "e2", reviewed_fields: null, identity_conflicts: [], extracted_fields: { deceasedName: null, otherNamesMentioned: [], personIdentifiers: [], dateOfDeath: null, statedCauseOfDeath: null, mannerOfDeath: null, issuingAuthority: null, documentReference: null, documentType: "hospital_bill", confidence: {},
      pageCitations: [{ field: "billLineItems", pageStart: 2, pageEnd: 3, excerpt: "" }], patientName: "Muhammad Abdul Rahman bin Mohamed Iskandar Shah Alauddin", hospitalName: "Mount Elizabeth Novena Hospital", hospitalCountry: "Singapore", admissionDate: "2026-09-10", dischargeDate: "2026-09-14", admissionType: "Inpatient", wardType: "Single room",
      billLineItems: [{ category: "Room and board", description: "Single room, 4 nights", amountText: "4,280.00", currency: "SGD" }, { category: "Surgeon's fee", description: "Total knee arthroplasty (right)", amountText: "18,500.00", currency: "SGD" }],
      thirdPartyPayments: [{ source: "MediSave", amountText: "3,950.00", currency: "SGD" }, { source: "Cash", amountText: "1,200.00", currency: "SGD" }] } } }],
};
const ESTIMATE = { claimSessionId: "cl-hosp", eventType: "hospitalisation", notice: "An indicative estimate from reviewed evidence. The insurer decides eligibility and the final amount.", hasEstimate: true,
  benefits: [{ title: "Hospital inpatient treatment (as charged)", status: "included", amountText: "S$19,330.00", currency: "SGD", reason: "The reviewed bill and the policy's as-charged benefit support this amount after the S$3,500 deductible and 10% co-insurance.", citations: [{ policyName: "MediGuard Integrated Shield", pageStart: 4, pageEnd: 5 }] },
    { title: "Daily hospital cash", status: "needs_document", amountText: null, currency: null, reason: "Upload the discharge summary showing the nights in hospital.", citations: [] }],
  totalsByCurrency: [{ currency: "SGD", amountText: "S$19,330.00" }], outstandingQuestions: ["Was any part of the bill paid by another insurer?"] };
async function mockClaims(page: Page) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/health") return json(route, { ok: true, hosted: true });
    if (p === "/api/claims") return json(route, { claims: CLAIMS });
    const one = p.match(/^\/api\/claims\/(cl-[a-z]+)$/);
    if (one) { const c = CLAIMS.find((x) => x.id === one[1]); return json(route, { claim: { ...c, status: "open", facts: { eventType: c?.id === "cl-death" ? "death" : "hospitalisation" }, decision_packet: null } }); }
    if (p === "/api/claims/evidence") return json(route, { documents: DOCS[new URL(route.request().url()).searchParams.get("claimSessionId") ?? ""] ?? [] });
    if (/\/indicative$/.test(p)) return json(route, { estimate: p.includes("cl-hosp") ? ESTIMATE : { ...ESTIMATE, hasEstimate: false, benefits: [], totalsByCurrency: [], outstandingQuestions: [] } });
    return json(route, {});
  });
}
for (const size of SIZES) {
  test.describe(`claim screens · ${size.name}`, () => {
    test.use({ viewport: size.viewport, isMobile: size.isMobile, hasTouch: size.hasTouch, deviceScaleFactor: 1 });
    if (size.dark) test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem("dearpolicy-theme", "dark"); } catch { /* ignore */ } }); });
    for (const url of ["/claims", "/claims/cl-death", "/claims/cl-hosp"]) {
      test(url, async ({ page }) => {
        const errors = watchConsole(page);
        await mockClaims(page);
        await page.goto(url);
        await expect(page.locator(".page h1")).toBeVisible();
        if (url === "/claims") await expect(page.getByTestId("claim-entry")).toHaveCount(3);
        else await expect(page.getByTestId("indicative-estimate")).toBeVisible();
        await page.waitForTimeout(300);
        if (SHOTS) { mkdirSync(path.join(SHOTS, size.name), { recursive: true }); await page.screenshot({ path: path.join(SHOTS, size.name, `claims-${url.split("/").pop()}.png`), fullPage: true }); }
        const found = (await page.evaluate(collectRenderIssues, { root: ".main-content", minTarget: size.minTarget })).map((i) => `${i.kind}: ${i.detail}`);
        if (REPORT) appendFileSync(REPORT, JSON.stringify({ size: size.name, id: url, issues: found, errors }) + "\n");
        expect({ issues: found, consoleErrors: errors }).toEqual({ issues: [], consoleErrors: [] });
      });
    }
  });
}

