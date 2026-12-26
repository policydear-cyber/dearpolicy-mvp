import type { Page } from "@playwright/test";

/** Presses a key `times` times from where the focus is and returns every box, button or link it reached that a bar covers
 * (its top, middle or bottom is under something else, or off the screen). A file box, drawn by its panel, is left out. */
export async function coveredOnTheWay(page: Page, key: "Tab" | "Shift+Tab", times: number): Promise<{ reached: number; covered: string[] }> {
  const covered = new Set<string>();
  let reached = 0;
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    const found = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body || el.closest("nextjs-portal, .public-skip") || el.tagName === "NEXTJS-PORTAL" || (el as HTMLInputElement).type === "file") return null;
      const box = el.getBoundingClientRect(), x = Math.min(innerWidth - 2, box.left + box.width * 0.6);
      const clear = [0.15, 0.5, 0.85].every((part) => {
        const at = document.elementFromPoint(x, box.top + box.height * part);
        return !!at && (el.contains(at) || at.contains(el) || !!at.closest("nextjs-portal"));
      });
      return { name: `${el.id || (el.innerText ?? "").trim().slice(0, 30)} at ${Math.round(box.top)}`, clear };
    });
    if (!found) continue;
    reached += 1;
    if (!found.clear) covered.add(found.name);
  }
  return { reached, covered: [...covered] };
}
