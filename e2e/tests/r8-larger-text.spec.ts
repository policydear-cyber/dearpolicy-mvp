/**
 * A phone set to larger text (Safari's "aA", Android's font size) enlarges the page's words, not its boxes. The bottom
 * tabs ran into each other from 150%, and Home and Learn slid sideways. Emulated with text-size-adjust. Mocked API.
 */
import { test, expect, devices, type Page } from "@playwright/test";

const PERSON = { id: "m1", display_name: "Alexandra Rivera", relationship: "self", preferred_name: "Alexandra", date_of_birth: "1984-06-01", sex: "female", policy_count: 0 };
const ANSWERS: Record<string, unknown> = {
  "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "Rivera", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] },
  "/api/family": { family: [PERSON] },
  "/api/dashboard": { family: [PERSON], active: PERSON, coverage: [], policies: [] },
};
async function open(page: Page, path: string, percent: number) {
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ANSWERS[new URL(route.request().url()).pathname] ?? {}) }));
  await page.goto(path);
  await page.addStyleTag({ content: `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }` });
  await expect(page.locator("main h1").first()).toBeVisible();
}
/** Each tab's words against the tab itself, and the tabs against the screen. */
const tabs = (page: Page) => page.locator(".nav.nav-tabbed .nav-item:visible").evaluateAll((items) => items.map((item) => {
  const words = document.createRange(); words.selectNodeContents(item);
  const w = words.getBoundingClientRect(), box = item.getBoundingClientRect();
  return { name: item.textContent, outside: Math.round(Math.max(w.right - box.right, box.left - w.left, box.right - document.documentElement.clientWidth, 0)) };
}));
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [320, 360, 390, 430]) for (const percent of [100, 150, 200]) {
  test(`At ${width} px with text at ${percent}%, every tab keeps its own words and no page slides sideways`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 844 } });
    const page = await context.newPage();
    for (const path of ["/", "/learn"]) {
      await open(page, path, percent);
      const found = await tabs(page);
      if(width===320 && percent===200 && path==="/" && found.some(t=>t.outside>0)){
        // Preview-branch diagnostic only, preserving the exact original assertion below.
        const geometry=await page.evaluate(()=>{
          const box=(e:Element)=>{const b=e.getBoundingClientRect(),c=getComputedStyle(e);return {left:b.left,right:b.right,width:b.width,fontSize:c.fontSize,textAdjust:c.getPropertyValue("text-size-adjust"),webkitAdjust:c.getPropertyValue("-webkit-text-size-adjust"),display:c.display,paddingInlineStart:c.paddingInlineStart,paddingInlineEnd:c.paddingInlineEnd,minWidth:c.minWidth,flex:c.flex,inlineSize:c.inlineSize,overflowX:c.overflowX};};
          const nav=document.querySelector(".nav.nav-tabbed")!,sidebar=document.querySelector(".sidebar")!,home=document.querySelector(".dashboard-page");
          const tabs=[...nav.querySelectorAll(".nav-item")].filter(e=>e.getBoundingClientRect().width>0).map(e=>{const q=document.createRange();q.selectNodeContents(e);const b=q.getBoundingClientRect();return {label:e.textContent,box:box(e),words:{left:b.left,right:b.right,width:b.width},labelBox:e.querySelector(".nav-label-short")?box(e.querySelector(".nav-label-short")!):null};});
          return {viewport:{innerWidth,clientWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,visualWidth:visualViewport?.width??null},nav:box(nav),sidebar:box(sidebar),home:home?box(home):null,scopeMatches:nav.matches(".app-shell:has(.dashboard-page) .nav.nav-tabbed"),tabs};
        });
        console.log("PREVIEW 320/200 NAV DIAGNOSTIC "+JSON.stringify(geometry));
      }
      expect(found).toHaveLength(5);
      expect(found.filter((t) => t.outside > 0), path).toEqual([]);
      expect(await sideways(page), path).toBeLessThanOrEqual(0);
    }
    await context.close();
  });
}

test("Where a browser enlarges the tabs anyway, each still has room for its words", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await open(page, "/learn", 150);
  await page.addStyleTag({ content: ".nav.nav-tabbed { -webkit-text-size-adjust: 150% !important; text-size-adjust: 150% !important; }" });
  expect((await tabs(page)).filter((t) => t.outside > 0)).toEqual([]);
  await context.close();
});
