/** One independent mandatory guided first-value acceptance, fake services/local DB only.
 * Keep this outside the v11-* glob; the two existing auth shards are untouched.
 */
import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
export default defineConfig({
 testDir:"./guided-tests",testMatch:/guided-first-value\.spec\.ts$/,fullyParallel:false,workers:1,retries:0,
 timeout:15*60_000,globalTimeout:18*60_000,expect:{timeout:30_000},
 reporter:[["list"],["json",{outputFile:path.resolve("e2e-results/guided-first-value.json")}]],
 globalTeardown:"./support/auth-cleanup.ts",
 use:{baseURL:"http://localhost:3100",actionTimeout:15_000,trace:"off",video:"off",screenshot:"only-on-failure"},
 outputDir:"../e2e-results/guided-first-value",
 projects:[{name:"desktop",use:{...devices["Desktop Chrome"]}}]
});
