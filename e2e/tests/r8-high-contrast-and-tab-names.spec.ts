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

    test("the chosen filter on Documents and, on a phone, More are marked", async ({ page }) => {
      await household(page);
      const doc = { id: "d1", original_filename: "a.pdf", product_name: "Example Plan", insurer: "Example Insurer", document_role: "certificate", personal_coverage_confirmed: true, processing_status: "ready", processing_stage: "ready",
        processing_progress: 100, quarantine_status: "scan_clean", created_at: "2026-10-20T00:00:00Z", linked_people: [{ id: "p1", name: "Alex Rivera", source: "upload" }], detected_people: [], tier_options: [], named_tiers: [] };
      const booklet = { ...doc, id: "d2", product_name: "Example Booklet", document_role: "brochure", personal_coverage_confirmed: false, linked_people: [] };
      const stopped = { ...doc, id: "d3", product_name: "Example Stopped", processing_status: "failed", processing_stage: "failed" };
      await page.route("**/api/policies", (route) => route.fulfill({ json: { householdId: "h1", policies: [doc, booklet, stopped] } }));
      await page.goto("/policies");
      const chosen = await systemColours(page);
      const all = page.locator(".filter-pills button").first();
      await expect(all).toHaveAttribute("aria-pressed", "true");
      expect(await drawn(page, ".filter-pills button:first-child")).toEqual(chosen);
      // Each one in turn: marked when chosen, and only then.
      const pills = page.locator(".filter-pills button");
      await expect(pills).toHaveCount(4);
      for (let i = 0; i < 4; i += 1) {
        await pills.nth(i).click();
        for (let j = 0; j < 4; j += 1) {
          await expect(pills.nth(j)).toHaveAttribute("aria-pressed", String(i === j));
          // Polled: the colour fades in.
          await expect.poll(async () => (await drawn(page, `.filter-pills button:nth-child(${j + 1})`)).backgroundColor === chosen.backgroundColor, `pill ${j + 1} with ${i + 1} chosen`).toBe(i === j);
        }
      }
      if (width > 500) return;
      expect((await drawn(page, ".nav-more-toggle")).backgroundColor).not.toBe(chosen.backgroundColor);
      await page.goto("/family");
      expect(await drawn(page, ".nav-more-toggle")).toEqual(chosen);
      // Its ring lies inside that highlight, so it takes the colour that stands out from it (Test engineer, PR 1589).
      await page.keyboard.press("Tab");
      await page.locator(".nav-more-toggle").focus();
      expect(await page.locator(".nav-more-toggle").evaluate((node) => getComputedStyle(node).outlineColor)).toBe(chosen.color);
    });

    test("Life stages keeps its bars, dates and key", async ({ page }) => {
      await household(page);
      const at = (on: string, onText: string, age: number) => ({ on, onText, age });
      const policy = { key: "a", name: "Example Endowment", insurer: "Example Insurer", state: "current", endsOn: "2040-01-01", endsText: "1 Jan 2040", endAge: 55, premiumsEnd: at("2032-01-01", "1 Jan 2032", 47), premiumTerm: null, matures: at("2040-01-01", "1 Jan 2040", 55), values: [] };
      const stage = { from: at("2026-12-15", "15 Dec 2026", 42), to: null, inPlace: ["Example Endowment"], renewedNoEnd: [], endNotPrinted: [], paying: ["Example Endowment"], events: [] };
      await page.route("**/api/policies/life-stages**", (route) => route.fulfill({ json: { member: { id: "p1", name: "Alex Rivera" }, age: 42, policies: [policy, { ...policy, key: "b", name: "Example Term" }, { ...policy, key: "c", name: "Example Open", endsOn: null, endsText: null, endAge: null, premiumsEnd: null, matures: null }], stages: [stage], renewalDue: [], notRenewed: [], noDates: [] } }));
      await page.goto("/life-stages?member=p1");
      await expect(page.locator(".life-bar.paying").first()).toBeVisible();
      const background = async (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
      const page_ = await background("body");
      for (const part of [".life-bar.paying", ".life-mark", ".life-key.paying", ".life-key.mark"]) expect(await background(part), part).not.toBe(page_);
      expect(await background(".life-bar.paying")).not.toBe(await background(".life-bar:not(.paying)"));
      expect(await page.locator(".life-bar:not(.paying)").first().evaluate((el) => parseFloat(getComputedStyle(el).borderTopWidth))).toBeGreaterThanOrEqual(2);
      // Every line, dot and key is in the person's own colours, and the key shows each kind as the bars do.
      const look = (selector: string) => page.locator(selector).first().evaluate((el) => { const s = getComputedStyle(el); return { fill: s.backgroundColor, line: `${s.borderTopStyle} ${s.borderTopWidth}`, colour: parseFloat(s.borderTopWidth) ? s.borderTopColor : "" }; });
      const [ink, paper, highlight] = await page.evaluate(() => ["CanvasText", "Canvas", "Highlight"].map((name) => { const probe = document.createElement("i"); probe.style.cssText = `forced-color-adjust: none; background: ${name}`; document.body.append(probe); const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c; }));
      for (const [bar, key, expected] of [
        [".life-bar.paying", ".life-key.paying", { fill: ink, line: "solid 2px", colour: ink }],
        [".life-bar:not(.paying, .open)", ".life-key:not(.paying, .open, .mark)", { fill: paper, line: "solid 2px", colour: ink }],
        [".life-bar.open", ".life-key.open", { fill: "rgba(0, 0, 0, 0)", line: "dashed 2px", colour: ink }],
        [".life-mark", ".life-key.mark", { fill: highlight, line: "none 0px", colour: "" }],
      ] as const) { expect(await look(bar), bar).toEqual(expected); expect(await look(key), key).toEqual(expected); }
      expect((await look(".life-bar-track")).line).toBe("solid 1px");
      if (process.env.SHOT) await page.locator(".life-timeline").first().screenshot({ path: `${process.env.SHOT}-${name}.png` });
    });
  });
}

test("every page names itself in the browser tab", async ({ page }) => {
  await household(page);
  // The page shown after deleting a household is for someone who has none; anyone else is sent Home from it.
  await page.route("**/api/household", (route) => new URL(page.url()).pathname === "/household/deleted" ? route.fulfill({ json: { memberships: [], activeHouseholdId: null } }) : route.fallback());
  for (const [path, title] of [["/life-stages", "Life stages"], ["/chat", "Ask"], ["/update-password", "Your password"], ["/household/deleted", "Household deleted"], ["/family", "People"], ["/policies", "Documents"]]) {
    await page.goto(path);
    await expect(page, path).toHaveTitle(`${title} · DearPolicy`);
  }
});

test("Changing a password: one step without the menu, in the middle on a computer and with gutters on a phone", async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/update-password?from=settings");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Change your password");
    await expect(page.locator("nav.nav a, .nav-more-toggle")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Back to Account settings" })).toBeVisible();
    const card = await page.locator(".page:has(> .folder-face)").evaluate((el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: document.documentElement.clientWidth - b.right }; });
    expect(card.left, `${width} px`).toBeGreaterThan(8);
    expect(Math.abs(card.left - card.right), `${width} px`).toBeLessThan(2);
  }
});

test("Share feedback opened from More on a phone: closing it puts the keyboard back on More", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await household(page);
  await page.route("**/api/feedback", (route) => route.fulfill({ json: { open: true } }));
  await page.goto("/family");
  await page.waitForLoadState("networkidle"); // More opens nothing until the page listens
  await page.locator(".nav-more-toggle").click();
  await page.getByRole("menuitem", { name: "Share feedback" }).click();
  await expect(page.locator("#feedback-text")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("feedback-dialog")).toBeHidden();
  await expect(page.locator(".nav-more-toggle")).toBeFocused();
});
