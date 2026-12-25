/**
 * Family, Edit details on a phone: no box runs over the one beside it, and a full date of birth fits its box. At 16px
 * (what stops an iPhone zooming in) the date box is wider than half of a narrow card, and ran over Sex by 15 to 50 px
 * (Test engineer, PR 1448). Mocked API.
 */
import { test, expect, devices, type Page } from "@playwright/test";

const PERSON = { id: "m1", display_name: "Kid Aa", relationship: "child", preferred_name: "Aa", date_of_birth: "2015-12-28", sex: "female", notes: null, policy_count: 0 };
const ANSWERS: Record<string, unknown> = {
  "/api/household": { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] },
  "/api/family": { family: [PERSON], profile: { sexField: true } },
};
async function open(page: Page) {
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ANSWERS[new URL(route.request().url()).pathname] ?? {}) }));
  await page.goto("/family");
  await page.getByRole("button", { name: /edit details/i }).first().click();
}

for (const width of [320, 360, 390, 430, 768]) {
  test(`At ${width} px every box on a person's card keeps to its own place`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 800 } });
    const page = await context.newPage();
    await open(page);
    const found = await page.locator(".profile-list .profile-fields:visible").first().evaluate((grid) => {
      const boxes = [...grid.querySelectorAll("input, select")].map((e) => ({ id: e.id, r: e.getBoundingClientRect(), cell: e.closest(".field")!.getBoundingClientRect(), needs: e.scrollWidth - e.clientWidth }));
      return {
        count: boxes.length,
        outside: boxes.filter((b) => b.r.right > b.cell.right + 1 || b.r.left < b.cell.left - 1).map((b) => `${b.id} by ${Math.round(b.r.right - b.cell.right)}`),
        overlaps: boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.id} / ${b.id}`)),
        date: Math.round(boxes.find((b) => /dob/.test(b.id))!.r.width),
      };
    });
    expect(found.count).toBeGreaterThanOrEqual(5);
    expect(found.outside).toEqual([]);
    expect(found.overlaps).toEqual([]);
    expect(found.date, "room for a full date and its calendar button").toBeGreaterThanOrEqual(160);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await context.close();
  });
}

/** The width each choice in a select needs, with the box's own font and padding, against the width it has. */
const cut = (page: Page, box: string) => page.locator(box).evaluate((el: HTMLSelectElement) => [...el.options].filter((o) => !o.disabled).flatMap((o) => {
  const alone = el.cloneNode(false) as HTMLSelectElement;
  alone.append(new Option(o.text)); alone.style.width = "max-content"; alone.style.maxWidth = "none"; alone.style.position = "absolute";
  el.after(alone); const needs = alone.getBoundingClientRect().width; alone.remove();
  return needs > el.getBoundingClientRect().width + 0.5 ? [`${o.text}: needs ${Math.round(needs)}, has ${Math.round(el.getBoundingClientRect().width)}`] : [];
}));

for (const width of [320, 360, 390, 430, 520, 521, 768, 1280]) {
  test(`At ${width} px every choice in Edit details fits its box`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 800 } });
    const page = await context.newPage();
    await open(page);
    expect(await cut(page, "#fm-m1-relationship")).toEqual([]);
    expect(await cut(page, "#fm-m1-sex")).toEqual([]);
    await context.close();
  });
}
