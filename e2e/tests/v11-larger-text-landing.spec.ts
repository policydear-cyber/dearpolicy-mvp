/** On a phone, the choices, answer and highlighted source fit with larger text. */
import { test, expect, devices } from "@playwright/test";

for (const width of [320, 390]) for (const percent of [100, 150, 200]) {
  test(`Landing at ${width} px with text at ${percent}%: the demo fits without sideways scrolling`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/");
    await page.addStyleTag({ content: `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }` });

    const panel = page.getByRole("tabpanel");
    const source = page.locator(".landing-doc[data-place=front] .landing-doc-row[data-marked]");
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(4);
    await expect(panel).toContainText("page 2");
    await expect(source).toBeVisible();
    await expect(page.locator(".landing-story-stage")).toBeHidden();

    const found = await page.evaluate(() => {
      const answer = document.querySelector(".landing-chat")!.getBoundingClientRect();
      const row = document.querySelector(".landing-doc[data-place=front] .landing-doc-row[data-marked]")!;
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
    await context.close();
  });
}
