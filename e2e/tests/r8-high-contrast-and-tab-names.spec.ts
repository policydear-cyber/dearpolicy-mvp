import { expect, test, type Page } from "@playwright/test";

/** A household with one person and nothing uploaded; every other read answers empty. */
async function household(page: Page) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body: Record<string, unknown> = {
      "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "Rivera", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] },
      "/api/family": { family: [{ id: "p1", display_name: "Alex Rivera", relationship: "self", date_of_birth: "1984-06-01", preferred_name: "Alex", sex: "unspecified", policy_count: 0 }], profile: { sexField: true } },
      "/api/chat/history": { conversations: [] },
    };
    return route.fulfill({ json: body[path] ?? {} });
  });
}

/** The colours a person's own contrast theme uses, as this browser resolves them. */
const systemColours = (page: Page) => page.evaluate(() => {
  const probe = document.createElement("i");
  probe.style.cssText = "forced-color-adjust: none; background: Highlight; color: HighlightText";
  document.body.append(probe);
  const { backgroundColor, color } = getComputedStyle(probe);
  probe.remove();
  return { backgroundColor, color };
});

const drawn = (page: Page, selector: string) => page.locator(selector).evaluate((el) => {
  const { backgroundColor, color } = getComputedStyle(el);
  return { backgroundColor, color };
});

for (const [name, width] of [["phone", 390], ["computer", 1280]] as const) {
  test.describe(`high contrast, ${name}`, () => {
    test.use({ viewport: { width, height: 760 }, contextOptions: { forcedColors: "active" }, hasTouch: width < 500, isMobile: width < 500 });

    test("the box or link that has the keyboard is outlined, and the chosen page is marked", async ({ page }) => {
      await household(page);
      await page.goto("/family");
      await expect(page.getByText("Alex Rivera").first()).toBeVisible();
      expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);

      const chosen = await systemColours(page);
      expect(await drawn(page, ".account-tabs [aria-current=page]")).toEqual(chosen);
      expect((await drawn(page, ".account-tabs a[href=\"/usage\"]")).backgroundColor).not.toBe(chosen.backgroundColor);

      // The ring on a chosen link lies inside its highlight, so it must stand out from that, not from the page (Critic).
      for (const link of [".account-tabs [aria-current=page]", ".nav [aria-current=page]"]) {
        const el = page.locator(link).first();
        if (!(await el.isVisible())) continue;
        await page.keyboard.press("Tab");
        await el.focus();
        expect(await el.evaluate((node) => getComputedStyle(node).outlineColor), link).toBe(chosen.color);
        await el.blur();
      }

      let seen = 0;
      for (let press = 0; press < 25; press += 1) {
        await page.keyboard.press("Tab");
        const ring = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body || el.tagName === "NEXTJS-PORTAL") return null;
          const style = getComputedStyle(el);
          return { what: el.outerHTML.slice(0, 80), drawn: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2 };
        });
        if (!ring) continue;
        seen += 1;
        expect(ring.drawn, ring.what).toBe(true);
      }
      expect(seen).toBeGreaterThan(12);
    });
  });
}

test("every page names itself in the browser tab", async ({ page }) => {
  await household(page);
  for (const [path, title] of [["/life-stages", "Life stages"], ["/chat", "Ask"], ["/update-password", "Set a new password"], ["/household/deleted", "Household deleted"], ["/family", "People"], ["/policies", "Documents"]]) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(`${title} · DearPolicy`);
  }
});
