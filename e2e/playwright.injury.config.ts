import { defineConfig } from "@playwright/test";
import path from "node:path";
import base from "./playwright.config";

// The separate job supplies a fresh disposable household plus the mandatory seed.
// Retain the base config's Chromium, privacy, and global teardown settings.
export default defineConfig({
  ...base,
  testMatch: /injury-chat\.spec\.ts$/,
  testIgnore: [],
  timeout: 12 * 60_000,
  globalTimeout: 15 * 60_000,
  reporter: [["list"], ["json", { outputFile: path.resolve("e2e-results/injury-playwright.json") }]],
  outputDir: "../e2e-results/injury-playwright",
});
