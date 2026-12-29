/**
 * Benefits on a narrow phone: no sideways scroll, even when a document's file name is one long word
 * ("Product_Summary_GroupPersonalAccident_2026_v3.pdf") or a plan has no product name and is grouped by that file name.
 * Synthetic data, APIs mocked; needs only the Next.js app with DEV_AUTH_ENABLED=true, like r8-chat-render.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-benefits-phone
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
const FILE = "Product_Summary_GroupPersonalAccident_2026_v3.pdf";
const benefit = (i: number, o: Record<string, unknown> = {}) => ({ id: `b${i}`, policyId: "p1", productName: "Group Personal Accident Plan", documentName: FILE, insurer: "Example General",
  benefitName: "Fracture of the wrist", formulaKind: "sum_insured", formulaValue: 25, currency: "SGD", factKey: null, offsetDays: null, maximumDays: null, pays: "25% of the fracture limit",
  sourcePage: 13, quote: `Quoted from ${FILE}`, conditions: [], needsConfirmation: false, attention: null, calculatedAgainst: [], owners: ["Alex Tan"], alternatives: null, ...o });

for (const width of [320, 360]) test(`Benefits at ${width}px: nothing wider than the screen`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/benefits") return json(route, { benefits: [benefit(0), benefit(1, { productName: null, benefitName: "Daily hospital cash" })],
      conditions: [{ id: "c1", policyId: "p1", documentName: FILE, cover: "Fracture", kind: "waiting_period", description: "A 30-day waiting period applies", effect: "waiting", sourcePage: 20, quote: "Thirty days." }] });
    if (p === "/api/family") return json(route, { family: [{ id: "m1", display_name: "Alex Tan", relationship: "self" }] });
    if (p === "/api/benefits/index") return json(route, { unread: [], documents: [] });
    return json(route, {});
  });
  await page.goto("/schedule");
  await expect(page.getByText("Daily hospital cash")).toBeVisible();
  await page.evaluate(() => document.querySelectorAll("details").forEach((d) => { d.open = true; }));
  const widths = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: document.documentElement.clientWidth }));
  expect(widths.page).toBeLessThanOrEqual(widths.screen);
  if(width===320)await test.step("scope switches and errors cannot show old sensitive schedule data",async()=>{
    const isolated=await page.context().newPage();
    try{await isolated.setViewportSize({width,height:800});await scopeRace(isolated);}finally{await isolated.close();}
  });
});

async function scopeRace(page: import("@playwright/test").Page) {
  const a = "10000000-0000-4000-8000-000000000001", b = "20000000-0000-4000-8000-000000000002";
  const family = [{ id: a, display_name: "Fern Vale", relationship: "self" },
    { id: b, display_name: "Robin Lake", relationship: "child" }];
  const old = {
    benefits: [benefit(3, { policyId: "cedar-doc", productName: "Cedar Shield", documentName: "Cedar.pdf",
      owners: ["Fern Vale"], benefitName: "Wrist injury", formulaValue: 0.17, pays: "17% of sum insured",
      quote: "Wrist injury pays 17% after assessment.", conditions: ["Specialist referral required"],
      calculatedAgainst: [{ ownerId: a, owner: "Fern Vale", plan: "Copper", amount: "S$81,300" }] })],
    conditions: [{ id: "c7", policyId: "cedar-doc", documentName: "Cedar.pdf", owners: ["Fern Vale"],
      description: "Waiting period of 47 days", sourcePage: 19, quote: "Recovery must last 47 days." }],
    notListed: [{ id: "elm", name: "Elm Annex" }], namesToCheck: { "cedar-doc": "Check Finch spelling" },
    documentKinds: { "cedar-doc": { plan: "Savings", note: "Amber rider" } }
  };
  const rule = "Reimbursement follows the panel tariff applicable on the treatment date.";
  const fresh = { benefits: [
    benefit(4, { policyId: "birch", owners: ["Robin Lake"], productName: "Birch Care", documentName: "Birch.pdf",
      benefitName: "Panel visits", formulaKind: "none", formulaValue: null, currency: null, attention: null,
      pays: rule, quote: rule, sourcePage: 6 }),
    benefit(5, { policyId: "pine", owners: ["Robin Lake"], productName: "Pine Cash", documentName: "Pine.pdf",
      benefitName: "Ambulance benefit", formulaKind: "fixed", formulaValue: 642, pays: "S$642",
      quote: "Ambulance benefit S$642 per admission.", sourcePage: 8 })
  ], conditions: [] };
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/family") return json(route, { family });
    if (path === "/api/household") return json(route, { activeHouseholdId: "h", memberships: [{ householdId: "h", role: "owner" }] });
    if (path === "/api/benefits/index") return json(route, { unread: [], all: ["pine"], documents: [] });
    if (path === "/api/benefits") return json(route, fresh);
    return json(route, { policies: [] });
  });
  await page.goto("/schedule");
  const root = page.locator(".schedule-page"), picker = root.locator("#schedule-person");
  await expect(root.getByText("Ambulance benefit", { exact: true })).toBeVisible();
  // Deliberately deliver even after abort. Only the client receives these synthetic replies.
  const installQueue=()=>page.evaluate(() => {
    const send = window.fetch.bind(window);
    const queue: { member: string | null; finish: (r: Response) => void }[] = [];
    Object.assign(window, { scheduleQueue: queue });
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname !== "/api/benefits") return send(input, init);
      return new Promise<Response>(finish => queue.push({ member: url.searchParams.get("familyMemberId"), finish }));
    };
  });
  await installQueue();
  const select = async (member: string) => {
    const i = await page.evaluate(() => (window as any).scheduleQueue.length);
    await picker.selectOption(member);
    await expect.poll(() => page.evaluate(n => (window as any).scheduleQueue[n]?.member, i)).toBe(member);
    return i;
  };
  const reply = (i: number, body: unknown, status = 200) => page.evaluate(async x => {
    (window as any).scheduleQueue[x.i].finish(Response.json(x.body, { status: x.status }));
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  }, { i, body, status });
  // Include closed disclosures and attributes. Only the legitimate family picker may retain names.
  const snapshot = () => root.evaluate(el => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelector("#schedule-person")?.remove();
    return copy.innerHTML;
  });
  const stale = /Fern Vale|cedar|wrist|17%|81,?300|13,?821|Copper|assessment|referral|47 days|Recovery|Elm Annex|Finch|Amber rider|page (13|19)\b/i;
  const misleading = /unreadable|could(n['’]t| not) (be )?read|not covered|no cover\b|clearer copy|I can read the amount|override|Amount as printed/i;
  const showA = async () => {
    await reply(await select(a), old);
    const row = root.getByTestId("benefit-item");
    await expect(row.locator(".pays-cell")).toHaveText("17% of sum insured");
    await expect(row.locator(".pays-basis")).toContainText("Fern Vale: S$81,300");
    if (!await row.locator("blockquote").isVisible()) await row.locator("summary").click();
    await expect(row.locator("summary")).toHaveText("Source · page 13 · Cedar.pdf");
    await expect(row.locator("blockquote")).toHaveText(old.benefits[0].quote as string);
    await expect(row.locator("blockquote")).toBeVisible();
    await expect(row.getByText("Specialist referral required")).toBeVisible();
    await expect(root.getByTestId("benefit-conditions")).toContainText(old.conditions[0].quote);
    for (const marker of ["Elm Annex", "Check Finch spelling", "Amber rider"]) await expect(root).toContainText(marker);
  };
  for (const status of [409, 401, 403]) {
    await showA();
    const pending = await select(b);
    expect.soft(await snapshot(), "pending " + status).not.toMatch(stale);
    await reply(pending, { error: "Access changed" }, status);
    await expect(root.getByRole("alert")).toBeVisible();
    expect.soft(await snapshot(), "denied " + status).not.toMatch(stale);
    expect.soft(await root.locator(".benefit-item,.source-details,.schedule-group").count()).toBe(0);
    expect.soft(await root.textContent()).not.toMatch(misleading);
    await page.reload();
    await expect(root.getByText("Ambulance benefit",{exact:true})).toBeVisible();
    await installQueue();
  }
  await showA();
  const firstB = await select(b), lateA = await select(a), newestB = await select(b);
  await reply(newestB, fresh);
  const neighbor = root.getByTestId("benefit-item").filter({ hasText: "Ambulance benefit" });
  await expect(neighbor.locator(".pays-cell")).toHaveText("S$642");
  await neighbor.locator("summary").click();
  await expect(neighbor.locator("summary")).toHaveText("Source · page 8 · Pine.pdf");
  await expect(neighbor.locator("blockquote")).toHaveText("Ambulance benefit S$642 per admission.");
  await expect(neighbor.locator("blockquote")).toBeVisible();
  const panel = root.getByTestId("benefit-item").filter({ hasText: "Panel visits" });
  if (!await panel.isVisible()) await root.getByTestId("schedule-held").locator(":scope > summary").click();
  await expect(panel).toBeVisible();
  await panel.locator("summary").click();
  await expect(panel.locator("blockquote")).toBeVisible();
  await expect(panel.locator("summary")).toHaveText("Source · page 6 · Birch.pdf");
  await expect(panel.locator("blockquote")).toHaveText(rule);
  expect.soft((await panel.textContent())?.replace("page 6", "")).not.toMatch(/[$%0-9]/);
  expect.soft(await panel.locator("button,input,.pays-basis").count()).toBe(0);
  expect.soft(await root.textContent()).not.toMatch(misleading);
  await expect(root.getByTestId("benefit-item")).toHaveCount(2);
  await expect(root.locator(".section-heading small")).toHaveText(["Robin Lake", "Robin Lake"]);
  await expect(root.getByRole("alert")).toHaveCount(0);
  const clean = await snapshot();
  expect.soft(clean).not.toMatch(stale);
  for (const i of [lateA, firstB]) {
    await reply(i, i === lateA ? old : { error: "Expired" }, i === lateA ? 200 : 403);
    await expect(picker).toHaveValue(b);
    expect.soft(await snapshot()).toBe(clean);
    expect.soft(await snapshot()).not.toMatch(stale);
  }
}

test.use({ isMobile: true, hasTouch: true });
