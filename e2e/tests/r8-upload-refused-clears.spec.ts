/**
 * A file DearPolicy won't take never sits beside a different, earlier file (launch roadmap, Uploads): the error is
 * said and the box asks for another file, so Upload can't send the earlier one by surprise. A send that merely failed
 * keeps the file for another try. APIs mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-upload-refused-clears
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const family = [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 0 }];
async function mock(page: Page, start?: { status: number; body: unknown }) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return json(route, { family });
    if (p === "/api/policies") return json(route, { householdId: "h1", documentSafetyMode: "malware_scan", policies: [] });
    if (p === "/api/policies/upload/start") return start ? json(route, start.body, start.status) : json(route, {}, 500);
    return json(route, {});
  });
}
const pdf = { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") };
const sheet = { name: "budget.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from("PK synthetic") };
const empty = { name: "blank.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) };

test.use({ viewport: { width: 390, height: 844 } });

test("choosing a file of the wrong kind after a PDF lets the PDF go", async ({ page }) => {
  await mock(page);
  await page.goto("/policies");
  const drop = page.getByTestId("upload-drop"), send = page.getByRole("button", { name: /Upload and read/ });
  await page.setInputFiles("#up-file", pdf);
  await expect(drop).toContainText("travel-schedule.pdf");
  await page.setInputFiles("#up-file", sheet);
  await expect(page.locator(".upload-status.error")).toContainText("This is an Excel spreadsheet");
  await expect(drop).not.toContainText("travel-schedule.pdf");
  await expect(drop).not.toContainText("budget.xlsx");
  await expect(drop).toContainText("Choose a file or take a photo");
  await expect(send).toBeDisabled();
  await expect(page.getByLabel(/^PDF password/)).toHaveCount(0);
  // A good file afterwards is taken and the old error goes.
  await page.setInputFiles("#up-file", pdf);
  await expect(drop).toContainText("travel-schedule.pdf");
  await expect(page.locator(".upload-status.error")).toHaveCount(0);
  await expect(send).toBeEnabled();
});

test("an empty file is refused before it is shown as chosen", async ({ page }) => {
  await mock(page);
  await page.goto("/policies");
  await page.setInputFiles("#up-file", pdf);
  await page.setInputFiles("#up-file", empty);
  await expect(page.locator(".upload-status.error")).toContainText("That file is empty");
  await expect(page.getByTestId("upload-drop")).not.toContainText("travel-schedule.pdf");
  await expect(page.getByRole("button", { name: /Upload and read/ })).toBeDisabled();
});

test("dropping a file of the wrong kind after a PDF lets the PDF go", async ({ page }) => {
  await mock(page);
  await page.goto("/policies");
  const drop = page.getByTestId("upload-drop");
  await page.setInputFiles("#up-file", pdf);
  await expect(drop).toContainText("travel-schedule.pdf");
  const dt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File(["x"], "notes.txt", { type: "text/plain" })); return d; });
  await drop.dispatchEvent("drop", { dataTransfer: dt });
  await expect(page.locator(".upload-status.error")).toContainText("That file type can't be read");
  await expect(drop).not.toContainText("travel-schedule.pdf");
  await expect(page.getByRole("button", { name: /Upload and read/ })).toBeDisabled();
});

test("the server refusing the file itself lets it go; a failed send keeps it for another try", async ({ page }) => {
  await mock(page, { status: 400, body: { error: "This file can't be read. Upload a PDF, a photo or a scan.", reasonCode: "UNSUPPORTED_EXTENSION" } });
  await page.goto("/policies");
  const drop = page.getByTestId("upload-drop");
  await page.setInputFiles("#up-file", pdf);
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toBeVisible();
  await expect(drop).not.toContainText("travel-schedule.pdf");
  await expect(page.getByRole("button", { name: /Upload and read/ })).toBeDisabled();

  await page.unroute("**/api/**");
  await mock(page); // start answers 500: a failed send
  await page.setInputFiles("#up-file", pdf);
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toBeVisible();
  await expect(drop).toContainText("travel-schedule.pdf");
  await expect(page.getByRole("button", { name: /Upload and read/ })).toBeEnabled();
});

test("a photo the server can't read (a HEIC saved as .jpg) is let go too", async ({ page }) => {
  for (const reasonCode of ["UNSUPPORTED_FORMAT", "SIGNATURE_MISMATCH"]) {
    await page.unroute("**/api/**");
    await mock(page, { status: 400, body: { error: "HEIC/HEIF photos are not supported yet. Share or export the photo as JPEG or PDF and upload that instead.", reasonCode } });
    await page.goto("/policies");
    await page.setInputFiles("#up-file", { name: "IMG_0412.jpg", mimeType: "image/jpeg", buffer: Buffer.from("....ftypheic synthetic") });
    await page.getByRole("button", { name: /Upload and read/ }).click();
    await expect(page.locator(".upload-status.error")).toContainText("HEIC");
    await expect(page.getByTestId("upload-drop")).not.toContainText("IMG_0412.jpg");
    await expect(page.getByRole("button", { name: /Upload and read/ })).toBeDisabled();
  }
});

test("an iPhone HEIC photo is told how to get a photo that can be read", async ({ page }) => {
  await mock(page);
  await page.goto("/policies");
  await page.setInputFiles("#up-file", pdf);
  await page.setInputFiles("#up-file", { name: "IMG_0413.HEIC", mimeType: "image/heic", buffer: Buffer.from("....ftypheic synthetic") });
  await expect(page.locator(".upload-status.error")).toContainText("Share or export the photo as a JPEG");
  await expect(page.getByTestId("upload-drop")).not.toContainText("travel-schedule.pdf");
  await page.setInputFiles("#up-file", sheet);
  await expect(page.locator(".upload-status.error")).toContainText("save or print it as a PDF, then upload that.");
});
