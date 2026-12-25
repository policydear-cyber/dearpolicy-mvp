/** The landing page on a phone set to larger text: no page slide, and no amount or word cut off by the sheet it is on. */
import { test, expect, devices } from "@playwright/test";

for (const width of [320, 390]) for (const percent of [100, 150, 200]) {
  test(`Landing at ${width} px with text at ${percent}%: every sheet and the story picture hold their words`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    await page.addStyleTag({ content: `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }` });
    const found = await page.evaluate(() => {
      const front = document.querySelector('.landing-doc[data-place="front"]')!, stage = document.querySelector(".landing-story-stage")!, chat = stage.querySelector(".landing-story-chat")!;
      return {
        amounts: [...front.querySelectorAll(".landing-doc-row")].filter((row) => row.scrollWidth > row.clientWidth + 1).map((row) => row.textContent),
        rows: front.querySelectorAll(".landing-doc-row").length,
        picture: Math.round(stage.getBoundingClientRect().top - chat.getBoundingClientRect().top),
        sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(found.rows).toBeGreaterThan(2);
    expect(found.amounts).toEqual([]);
    expect(found.picture, "the question and answer stay inside the picture").toBeLessThanOrEqual(0);
    expect(found.sideways).toBeLessThanOrEqual(0);
    await context.close();
  });
}
