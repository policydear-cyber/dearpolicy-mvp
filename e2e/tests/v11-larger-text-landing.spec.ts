/** On a phone, the choices, answer and highlighted source fit with larger text. */
import { test, expect, devices } from "@playwright/test";

for (const width of [320, 390]) for (const percent of [100, 150, 200]) {
  test(`Landing at ${width} px with text at ${percent}%: the demo fits without sideways scrolling`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    const apiPosts: string[] = [];
    page.on("request", req => {
      if (req.method() === "POST" && new URL(req.url()).pathname.startsWith("/api/")) apiPosts.push(new URL(req.url()).pathname);
    });
    await page.goto("/");
    await page.addStyleTag({ content: `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }` });
    await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-ready", "");
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-stage", "result");
    await expect(page.getByRole("button", { name: "Replay walkthrough" })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your family’s insurance. In one clear place.");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.getByRole("heading", { level: 1 }).evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el); const box = range.getBoundingClientRect();
      return box.width > 20 && box.height > 20 && getComputedStyle(el).fontFamily.toLowerCase().includes("sora");
    })).toBe(true);
    await expect(page.getByTestId("landing-sign-up")).toHaveAttribute("href", "/signup");
    await expect(page.getByRole("link", { name: "See it in action" })).toHaveAttribute("href", "#try-dearpolicy");
    await expect(page.getByRole("figure", { name: "Illustrative DearPolicy product view using invented household details" })).toContainText("Harbourline Family PA");
    await expect(page.getByRole("figure", { name: "Illustrative DearPolicy product view using invented household details" })).toContainText("Linked to Mei");
    await expect(page.getByRole("img", { name: "A mother embraces her two children at home." })).toBeVisible();
    const hero = await page.evaluate(() => {
      const text = document.querySelector(".landing-hero-text")!.getBoundingClientRect();
      const image = document.querySelector(".landing-product")!.getBoundingClientRect();
      return { noOverlap: text.bottom <= image.top + 1, photoWidth: image.width, viewport: document.documentElement.clientWidth };
    });
    expect(hero.noOverlap).toBe(true);
    expect(hero.photoWidth).toBeGreaterThanOrEqual(hero.viewport - 1);
    await expect(page.locator(".landing-product-frame")).toHaveCSS("animation-name", "none");
    const track = page.getByRole("list", { name: "What you can do with DearPolicy" });
    const carousel = page.getByRole("region", { name: "Explore what DearPolicy helps you do" });
    const previous = page.getByRole("button", { name: "Previous outcome" });
    const next = page.getByRole("button", { name: "Next outcome" });
    await expect(carousel).toHaveAttribute("aria-description", "Illustrative lifestyle scenes");
    await expect(carousel.getByText("See how it works", { exact: true })).toBeVisible();
    const aligned = async (i: number) => expect.poll(() => track.evaluate(async (el, n) => {
      const before = el.scrollLeft;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const card = el.children[n].getBoundingClientRect(); const viewport = el.getBoundingClientRect();
      const leftDelta = card.left - viewport.left, rightOverflow = card.right - viewport.right;
      return { aligned: Math.abs(el.scrollLeft - before) <= 0.5 && Math.abs(leftDelta) <= 2 && rightOverflow <= 2,
        scrollLeft: el.scrollLeft, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, leftDelta, rightOverflow,
        snap: getComputedStyle(el).scrollSnapType, target: (el.children[n] as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft };
    }, i)).toMatchObject({ aligned: true });
    await expect(previous).toHaveAttribute("aria-disabled", "true");
    await expect(carousel.locator("[aria-live]")).toHaveText("1 of 3");
    await aligned(0);
    await track.scrollIntoViewIfNeeded();
    // Each selected slide has only its photo and emotional copy; the hero and chat still show product.
    await expect(track.locator(".landing-outcome-visual, .landing-product-library")).toHaveCount(0);
    await expect(page.locator(".landing-product .landing-product-library")).toHaveCount(1);
    const slideGeometry = () => track.evaluate(el => ({
      heights: Array.from(el.children, child => child.getBoundingClientRect().height),
      nextTop: document.querySelector("#try-dearpolicy")!.getBoundingClientRect().top + window.scrollY,
    }));
    const originalGeometry = await slideGeometry();
    expect(originalGeometry.heights).toHaveLength(3);
    expect(Math.max(...originalGeometry.heights) - Math.min(...originalGeometry.heights)).toBeLessThanOrEqual(1);
    const loadedPhoto = async (kind: string, asset: string, title: string, copy: string) => {
      const card = track.locator(`[data-outcome="${kind}"]`);
      await expect(card.locator("h3")).toHaveText(title);
      await expect(card.locator(".landing-outcome-copy p")).toHaveText(copy);
      const photo = card.locator(".landing-outcome-photo img");
      await expect(photo).toHaveAttribute("src", asset);
      await expect(photo).toHaveAttribute("alt", "");
      await expect.poll(() => photo.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === 900 && el.naturalHeight === 600)).toBe(true);
      const geometry = await slideGeometry();
      expect(Math.abs(geometry.nextTop - originalGeometry.nextTop)).toBeLessThanOrEqual(1);
      expect(Math.max(...geometry.heights) - Math.min(...geometry.heights)).toBeLessThanOrEqual(1);
    };
    await loadedPhoto("library", "/dearpolicy-organised.webp", "One less thing to look for", "Keep your insurance documents together.");
    await next.click();
    await expect(carousel.locator("[aria-live]")).toHaveText("2 of 3");
    await aligned(1);
    await loadedPhoto("person", "/dearpolicy-family-care.webp", "For the people you look after", "Link each document to the right family member.");
    await track.focus();
    await page.keyboard.press("End");
    await expect(carousel.locator("[aria-live]")).toHaveText("3 of 3");
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await aligned(2);
    await loadedPhoto("source", "/dearpolicy-prepared.webp", "Know what to ask next", "Read the exact wording before speaking to your insurer.");
    await previous.click();
    await expect(carousel.locator("[aria-live]")).toHaveText("2 of 3");
    await expect(previous).toBeFocused();
    await aligned(1);
    await track.focus();
    await page.keyboard.press("Home");
    await expect(carousel.locator("[aria-live]")).toHaveText("1 of 3");
    await aligned(0);
    if (width === 390 && percent === 100) {
      await track.scrollIntoViewIfNeeded();
      const bounds = (await track.boundingBox())!;
      const y = Math.max(24, Math.min(810, bounds.y + 30));
      const cdp = await context.newCDPSession(page);
      // Deliberate one-card drag, paced by actual rendering frames rather than an uncontrolled
      // instantaneous fling; wait for the browser's own scrollend, not a guessed settle delay.
      await track.evaluate(el => el.addEventListener("scrollend", () => el.setAttribute("data-test-scrollend", String(el.scrollLeft))));
      const gesture = async (x1: number, y1: number, x2: number, y2: number) => {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x1, y: y1 }] });
        for (let i = 1; i <= 12; i++) {
          await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
          await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x1+(x2-x1)*i/12, y: y1+(y2-y1)*i/12 }] });
        }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      const nativeSnap = async (i: number) => expect.poll(() => track.evaluate((el, n) => {
        const target = (el.children[n] as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft;
        const ended = el.getAttribute("data-test-scrollend");
        return { matched: ended !== null && Math.abs(Number(ended) - target) <= 1, ended, target, scrollLeft: el.scrollLeft };
      }, i)).toMatchObject({ matched: true });
      await track.evaluate(el => el.removeAttribute("data-test-scrollend"));
      await gesture(bounds.x+bounds.width-12, y, bounds.x+12, y);
      await expect(carousel.locator("[aria-live]")).toHaveText("2 of 3");
      await nativeSnap(1);
      await aligned(1);
      const reverseBounds = (await track.boundingBox())!;
      const reverseY = Math.max(24, Math.min(810, reverseBounds.y + 30));
      await track.evaluate(el => el.removeAttribute("data-test-scrollend"));
      await gesture(reverseBounds.x+12, reverseY, reverseBounds.x+reverseBounds.width-12, reverseY);
      await expect(carousel.locator("[aria-live]")).toHaveText("1 of 3");
      await nativeSnap(0);
      await aligned(0);
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await gesture(bounds.x+30, Math.min(800, y+100), bounds.x+30, Math.max(24, y-50));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBefore);
      await expect(carousel.locator("[aria-live]")).toHaveText("1 of 3");
      await cdp.detach();
    }
    const panel = page.getByRole("tabpanel");
    const source = page.locator(".landing-doc-row");
    const tabs = page.getByRole("tab");
    const choices = page.locator(".landing-demo-choices");
    await expect(choices).not.toHaveAttribute("open", "");
    await expect(tabs).toHaveCount(0);
    await expect(panel).toContainText("page 2");
    await choices.locator("summary").click();
    await expect(tabs).toHaveCount(4);
    await expect(source).toBeVisible();
    await expect(page.locator(".landing-steps > li")).toHaveCount(3);

    const found = await page.evaluate(() => {
      const answer = document.querySelector(".landing-chat")!.getBoundingClientRect();
      const row = document.querySelector(".landing-doc-row")!;
      const choices = document.querySelector(".landing-demo-picks")!;
      return {
        answerAboveSource: answer.bottom < row.getBoundingClientRect().top,
        rowOverflow: row.scrollWidth - row.clientWidth,
        choicesOverflow: choices.scrollWidth - choices.clientWidth,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(found.answerAboveSource).toBe(true);
    expect(found.rowOverflow).toBeLessThanOrEqual(1);
    expect(found.choicesOverflow).toBeLessThanOrEqual(1);
    expect(found.pageOverflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("figure", { name: "Illustrative walkthrough with invented policy and family details, not a live policy lookup" })).toBeVisible();
    await expect(page.getByText("Watch a question unfold. This walkthrough uses invented details.", { exact: true })).toBeVisible();
    const beforeReducedPlay = await page.locator("#landing-pricing").evaluate(el => el.getBoundingClientRect().top + window.scrollY);
    await page.getByRole("tab", { name: "Broken wrist" }).click();
    expect(Math.abs(await page.locator("#landing-pricing").evaluate(el => el.getBoundingClientRect().top + window.scrollY) - beforeReducedPlay)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-stage", "result");
    await expect(page.getByRole("button", { name: "Replay walkthrough" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show answer" })).toHaveCount(0);
    await expect(page.locator(".landing-bubble-dp")).toHaveCSS("opacity", "1");
    await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "1");
    await expect(panel).toContainText("S$2,000");
    await expect(panel).toContainText("per accident, for an injury caused by an accident");
    await expect(page.locator(".landing-doc-head")).toContainText("Harbourline Family PA");
    await expect(page.locator(".landing-doc-head")).toContainText("Page 2");
    await expect(page.locator(".landing-doc-condition")).toHaveText("Per accident · injury caused by an accident");
    await expect(source.locator("dd")).toHaveText("up to S$2,000");
    await expect(page.locator(".landing-source-stack")).toHaveCSS("animation-name", "none");
    const nextTop = () => page.locator("#landing-pricing").evaluate(el => el.getBoundingClientRect().top + window.scrollY);
    const initialTop = await nextTop();
    const sameLayout = async () => {
      expect(Math.abs(await nextTop() - initialTop)).toBeLessThanOrEqual(1);
      await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-stage", "result");
      await expect(page.locator(".landing-bubble-dp")).toHaveCSS("opacity", "1");
      await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "1");
    };
    const wrist = page.getByRole("tab", { name: "Broken wrist" });
    await wrist.focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Days in hospital" })).toBeFocused();
    await expect(panel).toContainText("S$100");
    await expect(source.locator("dd")).toHaveText("S$100 a day");
    await expect(panel).toContainText("from the second day in hospital, for up to 30 days a year");
    await expect(page.locator(".landing-doc-head")).toContainText("Harbourline HospitalCare");
    await expect(page.locator(".landing-doc-head")).toContainText("Page 3");
    await expect(source).toContainText("Hospital cash, from day 2");
    await expect(page.locator(".landing-doc-condition")).toHaveText("Up to 30 days a year");
    await sameLayout();
    await page.keyboard.press("ArrowRight");
    await expect(panel).toContainText("S$150,000");
    await expect(panel).toContainText("for a critical illness named in the policy");
    await expect(panel).toContainText("Your insurer decides whether a claim is paid");
    await expect(page.locator(".landing-doc-head")).toContainText("Harbourline CI Protect");
    await expect(page.locator(".landing-doc-head")).toContainText("Page 1");
    await expect(page.locator(".landing-doc-condition")).toHaveText("For a critical illness named in the policy");
    await expect(source.locator("dd")).toHaveText("S$150,000");
    await sameLayout();
    await page.keyboard.press("End");
    await expect(page.getByRole("tab", { name: "Dental" })).toBeFocused();
    await expect(panel).toContainText("isn’t the same as not covered");
    await expect(source).toHaveCount(0);
    await expect(page.locator(".landing-doc")).toHaveCount(0);
    await expect(panel).not.toContainText("S$");
    await expect(page.locator(".landing-source-missing")).toBeVisible();
    await expect(page.locator(".landing-source-missing")).toContainText("No matching wording");
    await sameLayout();
    await page.keyboard.press("Home");
    await expect(wrist).toBeFocused();
    await expect(panel).toContainText("S$2,000"); await sameLayout();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    if (width === 390 && percent === 100) {
      // Actual Chromium touch gestures in the mobile context; vertical scrolling
      // is not repurposed by the component.
      await panel.scrollIntoViewIfNeeded();
      const box = (await panel.boundingBox())!;
      const y = Math.max(20, Math.min(824, box.y + 32));
      const left = box.x + 20, right = box.x + box.width - 20;
      const cdp = await context.newCDPSession(page);
      const swipe = async (from: number, to: number) => {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: to, y }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      };
      await swipe(right, left);
      await expect(panel).toContainText("S$100");
      await swipe(left, right);
      await expect(panel).toContainText("S$2,000");
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: left + 30, y: Math.min(780, y + 90) }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: left + 30, y: Math.max(20, y - 50) }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrollBefore);
      await expect(panel).toContainText("S$2,000");
      await cdp.detach();
    }
    expect(apiPosts).toEqual([]);
    await context.close();
  });
}

// Keep no-script proof independently mandatory with its own ordinary test deadline.
test("Landing 390 px without script preserves complete walkthrough, stable header and native carousel", async ({ browser }) => {
  const live = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  const page = await live.newPage();
  await page.goto("/");
  await page.addStyleTag({ content: "html { -webkit-text-size-adjust: 100% !important; text-size-adjust: 100% !important; }" });
  await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-ready", "");
  await page.evaluate(() => document.fonts.ready);
  const headAtStart = await page.locator(".landing-demo-window-head").boundingBox();
  const placeholderAtStart = await page.locator(".landing-play-placeholder").evaluate(el => { const rect = el.getBoundingClientRect(); return { width: rect.width, height: rect.height }; });
  await expect(page.getByRole("button", { name: "Replay walkthrough" })).toHaveCount(0);
  await page.locator(".landing-chat-frame").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-stage", "typing");
  await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-stage", "result");
  const replayHead = await page.locator(".landing-demo-window-head").boundingBox();
  const controlAtStart = await page.getByRole("button", { name: "Replay walkthrough" }).boundingBox();
  expect(Math.abs(replayHead!.height - headAtStart!.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(placeholderAtStart!.width - controlAtStart!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(placeholderAtStart!.height - controlAtStart!.height)).toBeLessThanOrEqual(1);
  await live.close();
  const noScript = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 390, height: 844 }, javaScriptEnabled: false, reducedMotion: "no-preference" });
  const staticPage = await noScript.newPage();
  // Chromium cannot run addStyleTag in a JS-disabled context. Deliver the identical
  // test-only style with the actual SSR document, without enabling scripts or editing body.
  const testStyle = '<style data-landing-test-text-adjust>html { -webkit-text-size-adjust: 100% !important; text-size-adjust: 100% !important; }</style>';
  let styledDocuments = 0;
  await staticPage.route("**/", async route => {
    if (route.request().resourceType() !== "document") return route.continue();
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
    const original = await response.text();
    const styled = original.replace("</head>", testStyle + "</head>");
    expect(styled).not.toBe(original);
    expect(styled.replace(testStyle, "")).toBe(original);
    styledDocuments++;
    await route.fulfill({ response, body: styled });
  });
  await staticPage.goto("/");
  expect(styledDocuments).toBe(1);
  expect(await staticPage.evaluate(() => getComputedStyle(document.documentElement).webkitTextSizeAdjust)).toBe("100%");
  await staticPage.evaluate(() => document.fonts.ready);
  const staticHead = await staticPage.locator(".landing-demo-window-head").boundingBox();
  // The hidden placeholder must reserve the exact same intrinsic footprint before hydration/without script.
  const staticControl = await staticPage.locator(".landing-play-placeholder").evaluate(el => {
    const box = el.getBoundingClientRect(); return { width: box.width, height: box.height };
  });
  expect(Math.abs(staticHead!.height - headAtStart!.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(staticControl.width - controlAtStart!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(staticControl.height - controlAtStart!.height)).toBeLessThanOrEqual(1);
  await expect(staticPage.getByRole("tabpanel")).toContainText("S$2,000");
  await expect(staticPage.getByTestId("landing-demo")).toHaveAttribute("data-stage", "result");
  await expect(staticPage.getByRole("button", { name: "Replay walkthrough" })).toHaveCount(0);
  await expect(staticPage.getByRole("button", { name: "Show answer" })).toHaveCount(0);
  await expect(staticPage.locator(".landing-doc-row dd")).toHaveText("up to S$2,000");
  await expect(staticPage.locator(".landing-doc-condition")).toHaveText("Per accident · injury caused by an accident");
  await expect(staticPage.getByText("Watch a question unfold. This walkthrough uses invented details.", { exact: true })).toBeVisible();
  await expect(staticPage.getByRole("figure", { name: "Illustrative walkthrough with invented policy and family details, not a live policy lookup" })).toBeVisible();
  await expect(staticPage.locator(".landing-steps > li")).toHaveCount(3);
  await expect(staticPage.locator(".landing-steps .landing-outcome-visual, .landing-steps .landing-product-library")).toHaveCount(0);
  await expect(staticPage.locator(".landing-steps .landing-outcome-photo img")).toHaveCount(3);
  await expect(staticPage.getByTestId("landing")).not.toHaveAttribute("data-motion", "on");
  await expect(staticPage.locator(".landing-steps > li").first()).toHaveCSS("opacity", "1");
  await expect(staticPage.getByRole("button", { name: "Next outcome" })).toHaveCount(0);
  const staticTrack = staticPage.getByRole("list", { name: "What you can do with DearPolicy" });
  expect(await staticTrack.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await staticPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await staticTrack.focus();
  await staticPage.keyboard.press("ArrowRight");
  await expect.poll(() => staticTrack.evaluate(el => el.scrollLeft)).toBeGreaterThan(20);
  await noScript.close();
});

// A separate fresh document avoids scroll-restoration/momentum from the reduced-motion
// touch test and leaves the full normal-motion interaction sequence independently mandatory.
test("Landing 390 px normal motion: viewport autoplay and in-flight carousel reversal", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  const page = await context.newPage();
  const apiPosts: string[] = [];
  page.on("request", req => {
    if (req.method() === "POST" && new URL(req.url()).pathname.startsWith("/api/")) apiPosts.push(new URL(req.url()).pathname);
  });
  await page.goto("/");
  await page.addStyleTag({ content: "html { -webkit-text-size-adjust: 100% !important; text-size-adjust: 100% !important; }" });
  await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-ready", "");
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const track = page.getByRole("list", { name: "What you can do with DearPolicy" });
  const carousel = page.getByRole("region", { name: "Explore what DearPolicy helps you do" });
  const previous = page.getByRole("button", { name: "Previous outcome" });
  const next = page.getByRole("button", { name: "Next outcome" });
  const panel = page.getByRole("tabpanel");
  const source = page.locator(".landing-doc-row");
  const nextTop = () => page.locator("#landing-pricing").evaluate(el => el.getBoundingClientRect().top + window.scrollY);
  const aligned = async (i: number) => expect.poll(() => track.evaluate(async (el, n) => {
    const before = el.scrollLeft;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const card = el.children[n].getBoundingClientRect(); const viewport = el.getBoundingClientRect();
    const leftDelta = card.left - viewport.left, rightOverflow = card.right - viewport.right;
    return { aligned: Math.abs(el.scrollLeft - before) <= 0.5 && Math.abs(leftDelta) <= 2 && rightOverflow <= 2,
      scrollLeft: el.scrollLeft, clientWidth: el.clientWidth, scrollWidth: el.scrollWidth, leftDelta, rightOverflow,
      snap: getComputedStyle(el).scrollSnapType, target: (el.children[n] as HTMLElement).offsetLeft - (el.children[0] as HTMLElement).offsetLeft };
  }, i)).toMatchObject({ aligned: true });
  expect(await page.locator(".landing-chat-frame").evaluate(el => el.getBoundingClientRect().top >= window.innerHeight)).toBe(true);
  await expect(page.getByTestId("landing-demo")).toHaveAttribute("data-stage", "result");
  await expect(page.getByRole("button", { name: "Replay walkthrough" })).toHaveCount(0);
  await next.scrollIntoViewIfNeeded();
  const inFlight = (targetIndex: number) => track.evaluate(async (el, n) => {
    const first = el.children[0] as HTMLElement;
    const target = (el.children[n] as HTMLElement).offsetLeft - first.offsetLeft;
    const start = performance.now();
    let previousLeft = el.scrollLeft;
    el.setAttribute("data-test-motion-armed", String(n));
    return new Promise<{ observed: boolean; left: number; target: number; reduced: boolean }>(resolve => {
      const observe = () => {
        const left = el.scrollLeft;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (Math.abs(left - previousLeft) > 0.5 && left > 4 && left < target - 4) return resolve({ observed: true, left, target, reduced });
        previousLeft = left;
        if (performance.now() - start > 3000) return resolve({ observed: false, left, target, reduced });
        requestAnimationFrame(observe);
      };
      requestAnimationFrame(observe);
    });
  }, targetIndex);
  const nextBox = (await next.boundingBox())!;
  const previousBox = (await previous.boundingBox())!;
  await previous.evaluate(el => el.addEventListener("click", () => el.setAttribute("data-test-reverse-left", String(document.querySelector(".landing-steps")!.scrollLeft)), { once: true, capture: true }));
  const movingMouse = inFlight(1);
  await expect(track).toHaveAttribute("data-test-motion-armed", "1");
  const nextPress = page.mouse.click(nextBox.x + nextBox.width / 2, nextBox.y + nextBox.height / 2);
  const mouseTrace = await movingMouse;
  expect(mouseTrace).toMatchObject({ observed: true, reduced: false });
  await page.mouse.click(previousBox.x + previousBox.width / 2, previousBox.y + previousBox.height / 2);
  await nextPress;
  const mouseReverse = Number(await previous.getAttribute("data-test-reverse-left"));
  expect(mouseReverse).toBeGreaterThan(4);
  expect(mouseReverse).toBeLessThan(mouseTrace.target - 4);
  await expect(carousel.locator("[aria-live]")).toHaveText("1 of 3");
  await aligned(0);
  await track.focus();
  await track.evaluate(el => {
    const record = (event: Event) => { if ((event as KeyboardEvent).key === "Home") { el.setAttribute("data-test-key-reverse-left", String(el.scrollLeft)); el.removeEventListener("keydown", record, true); } };
    el.addEventListener("keydown", record, true);
  });
  const movingKey = inFlight(2);
  await expect(track).toHaveAttribute("data-test-motion-armed", "2");
  const endPress = page.keyboard.press("End");
  const keyTrace = await movingKey;
  expect(keyTrace).toMatchObject({ observed: true, reduced: false });
  await page.keyboard.press("Home");
  await endPress;
  const keyReverse = Number(await track.getAttribute("data-test-key-reverse-left"));
  expect(keyReverse).toBeGreaterThan(4);
  expect(keyReverse).toBeLessThan(keyTrace.target - 4);
  await expect(carousel.locator("[aria-live]")).toHaveText("1 of 3");
  await aligned(0);
  const demo = page.getByTestId("landing-demo");
  const typed = page.getByTestId("demo-typed-question");
  await expect(demo).toHaveAttribute("data-stage", "result");
  await expect(page.getByRole("button", { name: "Replay walkthrough" })).toHaveCount(0);
  await demo.evaluate(el => {
    const stages: string[] = [];
    const observer = new MutationObserver(() => {
      const stage = el.getAttribute("data-stage");
      if (stage && stages.at(-1) !== stage) stages.push(stage);
      el.setAttribute("data-test-playback-stages", stages.join(","));
    });
    observer.observe(el, { attributes: true, attributeFilter: ["data-stage"] });
  });
  const playbackTop = await nextTop();
  await page.locator(".landing-chat-frame").scrollIntoViewIfNeeded();
  await expect(demo).toHaveAttribute("data-stage", "typing");
  await expect(track).toBeFocused();
  expect(Math.abs(await nextTop() - playbackTop)).toBeLessThanOrEqual(1);
  await expect.poll(async () => { const t = await typed.innerText(); return t.length > 0 && t.length < "Mei broke her wrist at school. What does her policy say?".length; }).toBe(true);
  await expect(page.locator(".landing-demo-composer")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".landing-bubble-dp")).toHaveCSS("opacity", "0");
  await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "0");
  await expect(demo).toHaveAttribute("data-stage", "result");
  await expect(demo).toHaveAttribute("data-test-playback-stages", /typing,send,question,result/);
  expect(Math.abs(await nextTop() - playbackTop)).toBeLessThanOrEqual(1);
  await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "1");
  await expect(source.locator("dd")).toHaveText("up to S$2,000");
  // Re-entry is a real new viewport intersection, not another automatic play.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.locator(".landing-chat-frame").evaluate(el => el.getBoundingClientRect().top >= window.innerHeight)).toBe(true);
  await page.locator(".landing-chat-frame").scrollIntoViewIfNeeded();
  await page.locator(".landing-chat-frame").evaluate(el => new Promise<void>(resolve => {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); requestAnimationFrame(() => requestAnimationFrame(() => resolve())); }
    }, { threshold: 0.08 });
    observer.observe(el);
  }));
  await expect(demo).toHaveAttribute("data-stage", "result");
  await expect(demo).toHaveAttribute("data-test-playback-stages", "typing,send,question,result");
  await page.getByRole("button", { name: "Replay walkthrough" }).click();
  await expect(demo).toHaveAttribute("data-stage", "typing");
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(demo).toHaveAttribute("data-stage", "result");
  expect(Math.abs(await nextTop() - playbackTop)).toBeLessThanOrEqual(1);
  await page.locator(".landing-demo-choices summary").click();
  const alternateTop = await nextTop();
  await page.getByRole("tab", { name: "Critical illness" }).click();
  await expect(demo).toHaveAttribute("data-stage", "typing");
  await expect(panel).toContainText("S$150,000");
  await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "0");
  await page.getByRole("tab", { name: "Broken wrist" }).click();
  await expect(demo).toHaveAttribute("data-stage", "typing");
  await expect(panel).toContainText("S$2,000");
  await expect(panel).not.toContainText("S$150,000");
  await expect(demo).toHaveAttribute("data-stage", "result");
  expect(Math.abs(await nextTop() - alternateTop)).toBeLessThanOrEqual(1);
  await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "1");
  await expect(source).toContainText("up to S$2,000");
  await expect(page.locator(".landing-doc-head")).toContainText("Harbourline Family PA");
  await expect(page.locator(".landing-doc-head")).toContainText("Page 2");
  await expect(page.locator(".landing-doc-condition")).toHaveText("Per accident · injury caused by an accident");
  await expect(panel).not.toContainText("S$150,000");
  // Arrow/Home/End automatically select a complete panel without the walkthrough delay.
  await page.getByRole("tab", { name: "Broken wrist" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Days in hospital" })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Days in hospital" })).toHaveAttribute("aria-selected", "true");
  await expect(demo).toHaveAttribute("data-stage", "result");
  await expect(page.locator(".landing-bubble-dp")).toHaveCSS("opacity", "1");
  await expect(page.locator(".landing-source-panel")).toHaveCSS("opacity", "1");
  await expect(page.locator(".landing-doc-row")).toHaveCSS("animation-name", "none");
  await expect(source.locator("dd")).toHaveText("S$100 a day");
  await page.keyboard.press("End");
  await expect(page.getByRole("tab", { name: "Dental" })).toBeFocused();
  await expect(demo).toHaveAttribute("data-stage", "result");
  await expect(panel).toContainText("isn’t the same as not covered");
  await expect(source).toHaveCount(0);
  await page.keyboard.press("Home");
  await expect(page.getByRole("tab", { name: "Broken wrist" })).toBeFocused();
  await expect(demo).toHaveAttribute("data-stage", "result");
  await expect(source.locator("dd")).toHaveText("up to S$2,000");
  await expect(page.locator(".landing-doc-condition")).toHaveText("Per accident · injury caused by an accident");
  expect(Math.abs(await nextTop() - alternateTop)).toBeLessThanOrEqual(1);
  expect(apiPosts).toEqual([]);
  await context.close();
});
