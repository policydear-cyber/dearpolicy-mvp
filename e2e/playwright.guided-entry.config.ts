import { defineConfig } from "@playwright/test";
import path from "node:path";

/** Separate synthetic presentation modes. Real server layout reads the exact
 * server-owned flag; household and guided API responses are browser fixtures.
 * No live DB/model/provider. Existing r8 off-mode suite remains separate. */
const mode=process.env.DEARPOLICY_BETA_GUIDED_FACTS;
if(mode!=="1"&&mode!=="typo")throw new Error("Guided entry suite requires an explicit synthetic server mode");
export default defineConfig({
 testDir:"./tests",
 testMatch:mode==="1"?/tests\/guided-entry-mode\.spec\.ts$/:/tests\/guided-entry-unavailable\.spec\.ts$/,
 fullyParallel:false,workers:1,retries:0,timeout:120_000,
 expect:{timeout:20_000},
 reporter:[["list"],["json",{outputFile:path.resolve("e2e-results/guided-entry-"+mode+".json")}]],
 use:{baseURL:process.env.E2E_GUIDED_ENTRY_BASE_URL??"http://localhost:3200",actionTimeout:15_000,
  trace:"off",video:"off",screenshot:"only-on-failure",launchOptions:{args:["--disable-dev-shm-usage"]}},
 outputDir:"../e2e-results/guided-entry-"+mode,
 projects:[{name:"chromium"}],
});
