#!/usr/bin/env node
/**
 * Checkpoint 14h (claude/v1-launch-hardening): proves scripts/launch-check.ts's
 * rewritten verifiers are actually sensitive to the real underlying state --
 * not a superficial/static source-text check that always reports the same
 * thing regardless of what the code actually does. This is the exact
 * requirement the launch-hardening spec names: "Add a test ensuring it
 * cannot become a superficial source-text check."
 *
 * Method: for each targeted capability, sabotage the REAL production file
 * the verifier is supposed to be checking (a single, surgical, byte-precise
 * edit -- never scripts/launch-check.ts itself, which would only prove the
 * verifier's OWN logic runs, not that it is checking something real),
 * spawn `node --import tsx scripts/launch-check.ts --only=<id> --json` as a
 * real child process, parse the real JSON result, and assert the reported
 * status actually changed to reflect the sabotage. Then restore the file to
 * its EXACT original byte content (verified, not assumed) and re-run,
 * asserting the status flips back. If a verifier's status did NOT change
 * under sabotage, this test fails -- which is exactly what would have
 * caught every one of this checkpoint's 6 previously-hardcoded verifiers
 * (their status literally could not have changed, because they never
 * inspected anything).
 *
 * Deliberately PLAIN JavaScript (.mjs), not TypeScript-via-tsx -- the same
 * choice scripts/full-household-e2e-orchestrator.mjs's own header already
 * documents and for the identical reason: this harness spawns
 * scripts/launch-check.ts (itself tsx-loaded), which in turn spawns each
 * targeted regression suite (also tsx-loaded) via --only=<id> --json. Real,
 * repeatable measurement in this sandbox: with this harness ALSO tsx-loaded
 * (three nested tsx-transform process layers alive, if only one truly
 * "active" at a time -- spawnSync blocks synchronously, but a blocked
 * parent's resident memory is NOT released to the OS while it waits), the
 * innermost regression-suite child was reliably killed by this sandbox's
 * memcg OOM killer (confirmed via dmesg: "Memory cgroup out of memory:
 * Killed process ... (node)", signal=SIGKILL, status=null) on 3/3 runs --
 * while the exact same nesting with a plain (non-tsx) outer harness never
 * did. Running this harness itself as plain .mjs removes one whole
 * tsx-transform-loaded process layer's resident memory from the chain,
 * which was the difference between a reliable OOM and a reliable pass.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

let cases = 0;

function runOnly(id, timeoutMs = 90_000, env = process.env) {
  const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/launch-check.ts", `--only=${id}`, "--json"], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: timeoutMs,
    env,
  });
  assert.equal(result.status, 0, `scripts/launch-check.ts --only=${id} --json must exit 0; stderr:\n${result.stderr}`);
  const lastLine = (result.stdout ?? "").trim().split("\n").pop() ?? "";
  const parsed = JSON.parse(lastLine);
  return parsed;
}

function statusOf(results, id) {
  const item = results.find((r) => r.id === id);
  assert.ok(item, `--only=${id} must include a result for ${id}`);
  return item.status;
}

/** Checkpoint 14h: this sandbox's total memory is shared with fixed
 * infrastructure processes outside this task's control (confirmed
 * directly via `ps aux --sort=-rss`: a resident Jupyter kernel, server,
 * uvicorn, s3fs mount, etc. together account for several hundred MB of
 * this container's ~985MiB before this task's own work even starts),
 * leaving real runtime-probe headroom genuinely marginal -- the SAME
 * nested launch-check.ts -> regression-suite process pair was observed
 * completing in well under 10s in most attempts and being killed by the
 * memcg OOM killer in others, with no change to this repo's code between
 * attempts. A capability whose probe was resource_blocked was NEVER
 * actually completed (see capability-manifest.ts's own definition), so
 * retrying it -- rather than either failing this test on a resource
 * fluke or silently accepting resource_blocked as if it proved
 * anything -- is the honest response: this loop keeps re-running the
 * SAME real probe until it either actually completes (ready/blocked_by_*)
 * or genuinely exhausts its attempts, at which point resource_blocked
 * really is this environment's honest answer and the test fails loudly
 * rather than masking it. */
function statusOfWithRetry(id, attempts = 4) {
  let last;
  for (let i = 0; i < attempts; i++) {
    last = statusOf(runOnly(id), id);
    if (last !== "resource_blocked") return last;
    console.log(`  (attempt ${i + 1}/${attempts} for ${id} was resource_blocked -- a real environment memory limit, not a code result; retrying)`);
  }
  return last;
}

/** Sabotages `path` by replacing `find` with `replaceWith` (must match
 * EXACTLY once -- the same discipline a real Edit tool enforces, so this
 * test cannot silently no-op against a file that has since changed shape),
 * runs `during`, then restores `path` to its exact original bytes and
 * verifies the restore is byte-identical before returning. */
function sabotageRunRestore(path, find, replaceWith, during) {
  const original = readFileSync(path, "utf8");
  const occurrences = original.split(find).length - 1;
  assert.equal(occurrences, 1, `${path} must contain the sabotage target exactly once (found ${occurrences}) -- the file has drifted from what this test expects`);
  const sabotaged = original.replace(find, replaceWith);
  assert.notEqual(sabotaged, original);
  writeFileSync(path, sabotaged);
  try {
    during();
  } finally {
    writeFileSync(path, original);
    const restored = readFileSync(path, "utf8");
    assert.equal(restored, original, `${path} was not restored byte-identical after sabotage`);
  }
}

function testMalwareScanningConfigurationIsSensitiveToTheRealRegistry() {
  // Healthy baseline: a real (virustotal) adapter IS registered in
  // lib/scanning/adapter.ts's SCAN_ADAPTERS, just not selected in this
  // environment (no MALWARE_SCANNER_PROVIDER/VIRUSTOTAL_API_KEY) --
  // blocked_by_external_configuration, per this checkpoint's own
  // corrected classification.
  const before = statusOfWithRetry("malware_scanning_configuration");
  assert.equal(before, "blocked_by_external_configuration", `expected healthy baseline blocked_by_external_configuration, got ${before}`);

  sabotageRunRestore(
    "lib/scanning/adapter.ts",
    "  virustotal: virusTotalFileScanAdapter,\n",
    "",
    () => {
      // With NO real (non-null) adapter registered at all, no amount of
      // MALWARE_SCANNER_PROVIDER configuration could ever select a real
      // scanner -- this is a genuine code gap now, not a missing secret.
      const during = statusOfWithRetry("malware_scanning_configuration");
      assert.equal(during, "blocked_by_code", `sabotaging the registry to have zero real adapters must flip the status to blocked_by_code, got ${during}`);
    },
  );

  const after = statusOfWithRetry("malware_scanning_configuration");
  assert.equal(after, "blocked_by_external_configuration", `status must flip back to blocked_by_external_configuration after restore, got ${after}`);

  cases++;
  console.log("  [malware_scanning_configuration] sabotage (remove the real virustotal registry entry) flips blocked_by_external_configuration -> blocked_by_code, restore flips it back -- PROVEN sensitive to the real SCAN_ADAPTERS registry, not a static check.");
}

function testRedactionVerificationIsSensitiveToTheRealRedactionEngine() {
  // Healthy baseline: telemetry-regressions.ts (35 cases, including the
  // exact authorization-header sabotage case below) really passes live.
  const before = statusOfWithRetry("redaction_verification");
  assert.equal(before, "ready", `expected healthy baseline ready, got ${before}`);

  sabotageRunRestore(
    "lib/telemetry/redact.ts",
    '  "authorization",\n',
    "",
    () => {
      // telemetry-regressions.ts's own suite includes a dedicated
      // authorization-header-leakage case (Checkpoint 14a's own named
      // sabotage cycle) -- removing this key from the denylist must make
      // that suite fail for real, which must flip this verifier's status.
      const during = statusOfWithRetry("redaction_verification");
      assert.equal(during, "blocked_by_code", `sabotaging redact.ts's authorization-header denylist entry must flip the status to blocked_by_code, got ${during}`);
    },
  );

  const after = statusOfWithRetry("redaction_verification");
  assert.equal(after, "ready", `status must flip back to ready after restore, got ${after}`);

  cases++;
  console.log('  [redaction_verification] sabotage (remove "authorization" from redact.ts\'s key denylist) flips ready -> blocked_by_code via a REAL live spawn of telemetry-regressions.ts, restore flips it back -- PROVEN sensitive to the real redaction engine, not a citation of a past run.');
}

function testModelPromptSchemaGovernanceIsSensitiveToTheRealChokepointWiring() {
  // Checkpoint 14i closed the last honest gap this capability had (lib/ai/
  // staleness-alert.ts is now a real caller of staleExecutionSummary()'s
  // worklist), so the healthy baseline is genuinely "ready" -- both
  // governed chokepoints call assertVerifiedForMonetaryUse() AND the
  // staleness worklist has a real caller. This is now an enum-level
  // ready<->blocked_by_code flip, the same shape as the two tests above:
  // sabotage one governed chokepoint's own call to
  // assertVerifiedForMonetaryUse() and the status must flip to
  // blocked_by_code, naming that specific chokepoint (not a stale/generic
  // reason); restoring the exact byte content must flip it back to ready.
  const beforeResults = runOnly("model_prompt_schema_governance");
  const beforeItem = beforeResults.find((r) => r.id === "model_prompt_schema_governance");
  assert.ok(beforeItem, "model_prompt_schema_governance must be present");
  assert.equal(beforeItem.status, "ready", `expected healthy baseline ready (both chokepoints wired AND staleExecutionSummary() has a real caller as of Checkpoint 14i), got ${beforeItem.status}`);

  sabotageRunRestore(
    "lib/ai/llm.ts",
    "        assertVerifiedForMonetaryUse(record);\n",
    "",
    () => {
      const duringResults = runOnly("model_prompt_schema_governance");
      const duringItem = duringResults.find((r) => r.id === "model_prompt_schema_governance");
      assert.ok(duringItem, "model_prompt_schema_governance must be present");
      assert.equal(duringItem.status, "blocked_by_code", `sabotaging structuredCompletion()'s own call to assertVerifiedForMonetaryUse() must flip the status to blocked_by_code, got ${duringItem.status}`);
      assert.match(
        duringItem.blockingReason,
        /structuredCompletion\(\) in lib\/ai\/llm\.ts does not call assertVerifiedForMonetaryUse/,
        `sabotaging structuredCompletion()'s own call to assertVerifiedForMonetaryUse() must change the blocking reason to name that specific chokepoint, got: ${duringItem.blockingReason}`,
      );
    },
  );

  const afterResults = runOnly("model_prompt_schema_governance");
  const afterItem = afterResults.find((r) => r.id === "model_prompt_schema_governance");
  assert.equal(afterItem.status, "ready", `status must flip back to ready after restore, got ${afterItem.status}`);

  cases++;
  console.log("  [model_prompt_schema_governance] sabotage (remove structuredCompletion()'s own assertVerifiedForMonetaryUse() call) flips ready -> blocked_by_code naming that specific chokepoint, restore flips it back to ready -- PROVEN sensitive to the real chokepoint wiring via region-scoped source inspection, not a whole-file guess or a stale hardcoded baseline.");
}

function testHardcodedVerifiersCanNoLongerExistUndetected() {
  // A structural guard against regression: every one of this checkpoint's
  // 6 previously-hardcoded functions must, at minimum, reference
  // existsSync/readFileSync/runRegressionSuite/spawnSync/extractFunctionRegion
  // somewhere in their own source -- a purely static `report(id, status,
  // "fixed string")` function body (no real fs/child_process call at all)
  // is exactly the shape this checkpoint eliminated and must not silently
  // reappear.
  const src = readFileSync("scripts/launch-check.ts", "utf8");
  const targets = [
    "checkBackgroundJobReliability",
    "checkDeadLetterRetrySupport",
    "checkPrivacySafeObservability",
    "checkRedactionVerification",
    "checkModelPromptSchemaGovernance",
    "checkFullHouseholdE2eJourney",
  ];
  for (const name of targets) {
    const re = new RegExp(`function ${name}\\(\\) \\{`);
    const m = re.exec(src);
    assert.ok(m, `${name} must still exist in scripts/launch-check.ts`);
    // Grab a generous window after the declaration (every one of these
    // functions is well under 6000 chars) rather than doing full brace
    // matching again here -- this is a cheap regression guard, not the
    // check itself.
    const window = src.slice(m.index, m.index + 6000);
    const hasRealInspection = /existsSync\(|readFileSync\(|runRegressionSuite\(|spawnSync\(|extractFunctionRegion\(/.test(window);
    assert.ok(hasRealInspection, `${name} no longer contains any real fs/child_process/region-inspection call -- it may have regressed back to a static report()`);
  }
  cases++;
  console.log("  [structural guard] all 6 previously-hardcoded verifiers still contain a real dynamic-inspection call in their own source -- none has silently regressed back to a static report().");
}

function testInfrastructureTableProtectionIsSensitiveToTheRealMigrations() {
  // Healthy baseline: every table classified, sql/infrastructure-rls.sql
  // enforces the inventory, nothing opens an infrastructure table to a
  // browser role, and the permissions suite is wired into CI.
  const before = statusOf(runOnly("infrastructure_table_protection"), "infrastructure_table_protection");
  assert.equal(before, "ready", `expected healthy baseline ready, got ${before}`);
  const sabotages = [
    ["a new, unclassified table", "sql/rate-limit.sql", "CREATE TABLE IF NOT EXISTS rate_limit_buckets (", "CREATE TABLE IF NOT EXISTS unclassified_probe (id int);\nCREATE TABLE IF NOT EXISTS rate_limit_buckets (", /unclassified table/],
    ["RLS no longer enabled", "sql/infrastructure-rls.sql", "    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);\n", "", /enable RLS/],
    ["the authenticated revoke removed", "sql/infrastructure-rls.sql", "      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);\n", "", /revoke table privileges from authenticated/],
    ["a permissive authenticated policy added", "sql/background-jobs.sql", "CREATE TABLE IF NOT EXISTS background_jobs (", "CREATE POLICY probe_open ON public.background_jobs FOR SELECT TO authenticated USING (true);\nCREATE TABLE IF NOT EXISTS background_jobs (", /permissive policy probe_open/],
    ["the CI step removed", ".github/workflows/ci.yml", "        run: npm run security:infrastructure-tables-test\n", "", /CI does not run npm run security:infrastructure-tables-test/],
  ];
  for (const [label, file, find, replaceWith, reason] of sabotages) {
    sabotageRunRestore(file, find, replaceWith, () => {
      const item = runOnly("infrastructure_table_protection").find((r) => r.id === "infrastructure_table_protection");
      assert.equal(item.status, "blocked_by_code", `${label} must flip infrastructure_table_protection to blocked_by_code, got ${item.status}`);
      assert.match(item.blockingReason, reason, `${label} must be named in the blocking reason, got: ${item.blockingReason}`);
    });
    console.log(`  [infrastructure_table_protection] sabotage (${label}) -> blocked_by_code naming it; restored.`);
  }
  const after = statusOf(runOnly("infrastructure_table_protection"), "infrastructure_table_protection");
  assert.equal(after, "ready", `status must flip back to ready after every restore, got ${after}`);
  cases++;
}

function testPolicyStateProtectionIsSensitiveToTheRealMigrations() {
  // Healthy baseline: every policies/policy_coverages column classified,
  // sql/household-rls.sql revokes browser writes, enables RLS and installs
  // the lifecycle guard trigger, and the policy-state suite is wired into CI.
  const id = "policy_state_protection";
  const before = statusOf(runOnly(id), id);
  assert.equal(before, "ready", `expected healthy baseline ready, got ${before}`);
  const trigger = "      EXECUTE 'CREATE TRIGGER guard_household_policy_update BEFORE UPDATE ON public.policies FOR EACH ROW EXECUTE FUNCTION public.guard_household_policy_update()';\n";
  const sabotages = [
    ["broad browser UPDATE restored via member_tables", "sql/household-rls.sql", "    'policy_pages', 'policy_chunks', 'premium_records',\n", "    'policy_pages', 'policy_chunks', 'premium_records', 'policies',\n", /member_tables restores household INSERT\/UPDATE\/DELETE on policies/],
    ["broad browser UPDATE restored via a table-wide grant", "sql/household-rls.sql", "EXECUTE 'GRANT SELECT ON public.policies TO authenticated';", "EXECUTE 'GRANT SELECT, UPDATE ON public.policies TO authenticated';", /grants UPDATE on every column of policies/],
    ["browser INSERT granted on a verification column", "sql/household-rls.sql", "EXECUTE 'GRANT SELECT ON public.policy_coverages TO authenticated';", "EXECUTE 'GRANT SELECT, INSERT (confirmed, evidence_verified) ON public.policy_coverages TO authenticated';", /grants INSERT \(confirmed\) on policy_coverages/],
    ["RLS removed from policy_coverages", "sql/household-rls.sql", "    EXECUTE 'ALTER TABLE public.policy_coverages ENABLE ROW LEVEL SECURITY';\n", "", /no longer enables RLS on policy_coverages/],
    ["the lifecycle guard trigger removed", "sql/household-rls.sql", trigger, "", /no longer installs trigger guard_household_policy_update/],
    ["the CI step removed", ".github/workflows/ci.yml", "        run: npm run security:policy-state-test\n", "", /CI does not run npm run security:policy-state-test/],
    ["an unclassified trusted column added", "sql/schema.sql", "ALTER TABLE policies ADD COLUMN IF NOT EXISTS scanned_at timestamptz;\n", "ALTER TABLE policies ADD COLUMN IF NOT EXISTS scanned_at timestamptz;\nALTER TABLE policies ADD COLUMN IF NOT EXISTS scan_override_verdict text;\n", /policies\.scan_override_verdict is created by a migration but not classified/],
  ];
  for (const [label, file, find, replaceWith, reason] of sabotages) {
    sabotageRunRestore(file, find, replaceWith, () => {
      const item = runOnly(id).find((r) => r.id === id);
      assert.equal(item.status, "blocked_by_code", `${label} must flip ${id} to blocked_by_code, got ${item.status}`);
      assert.match(item.blockingReason, reason, `${label} must be named in the blocking reason, got: ${item.blockingReason}`);
    });
    console.log(`  [${id}] sabotage (${label}) -> blocked_by_code naming it; restored.`);
  }
  const after = statusOf(runOnly(id), id);
  assert.equal(after, "ready", `status must flip back to ready after every restore, got ${after}`);
  cases++;
}

function testProductionJobExecutionIsSensitiveToTheRealSource() {
  const id = "production_job_execution";
  const env = { ...process.env };
  delete env.CRON_SECRET;
  delete env.JOB_RUNNER_EXTERNAL_SCHEDULER_CONFIRMED;
  const read = () => runOnly(id, 90_000, env);
  const baselineItem = read().find((r) => r.id === id);
  const baseline = baselineItem.status;
  assert.equal(baseline, "blocked_by_external_configuration", `the native cron is wired, but CI has no CRON_SECRET: ${baseline}`);
  assert.match(baselineItem.blockingReason ?? "", /CRON_SECRET/, "missing secret must block even with a frequent trigger");
  sabotageRunRestore("vercel.json", '"schedule": "*/5 * * * *"', '"schedule": "0 3 * * *"', () => {
    const item = runOnly(id, 90_000, { ...env, CRON_SECRET: "synthetic-not-a-real-secret" }).find((r) => r.id === id);
    assert.equal(item.status, "blocked_by_external_configuration");
    assert.match(item.blockingReason ?? "", /backstop, not a trigger/, "a daily-only queue must remain blocked");
  });
  const sabotages = [
    ["the queue cron removed", "vercel.json", '    { "path": "/api/internal/jobs/run", "schedule": "*/5 * * * *" },\n', "", /no cron entry for \/api\/internal\/jobs\/run/],
    ["maintenance cron sped up", "vercel.json", '"schedule": "0 3 * * *"', '"schedule": "*/5 * * * *"', /must schedule .*maintenance exactly once daily/],
    ["maintenance cron missing", "vercel.json", ',\n    { "path": "/api/internal/jobs/maintenance", "schedule": "0 3 * * *" }', "", /must schedule .*maintenance exactly once daily/],
    ["a job type dropped from PRODUCTION_JOB_TYPES", "lib/jobs/processors.ts", "  { jobType: CHAT_ANALYSIS_JOB_TYPE, process: processChatAnalysisJob },\n", "", /CHAT_ANALYSIS_JOB_TYPE is enqueued but has no processor/],
    ["the queue middleware exemption removed", "middleware.ts", '  "/api/internal/jobs/run",\n', "", /does not exempt \/api\/internal\/jobs\/run/],
    ["the maintenance middleware exemption removed", "middleware.ts", '  "/api/internal/jobs/maintenance",\n', "", /does not exempt \/api\/internal\/jobs\/maintenance/],
    ["the maintenance authorization removed", "app/api/internal/jobs/maintenance/route.ts", 'authorizeJobRunner(request.headers.get("authorization"))', '{ ok: true }', /does not authenticate the caller with authorizeJobRunner/],
    ["the maintenance cleanup moved into queue", "app/api/internal/jobs/run/route.ts", '    const summary = await runJobBatch', '    await forgetOldFeedback();\n    const summary = await runJobBatch', /runs daily-only forgetOldFeedback/],
  ];
  for (const [label, file, find, replaceWith, reason] of sabotages) {
    sabotageRunRestore(file, find, replaceWith, () => {
      const item = read().find((r) => r.id === id);
      assert.equal(item.status, "blocked_by_code", `${label} must flip ${id} to blocked_by_code, got ${item.status}`);
      assert.match(item.blockingReason, reason, `${label} must be named in the blocking reason, got: ${item.blockingReason}`);
    });
    console.log(`  [${id}] sabotage (${label}) -> blocked_by_code naming it; restored.`);
  }
  assert.equal(statusOf(read(), id), baseline, "status must return to baseline after every restore");
  cases++;
}

function testBuildResourceClassification() {
  const dir=mkdtempSync(join(tmpdir(),"dp-build-classifier-"));
  const npm=join(dir,"npm");
  const oom="  2: 0x122d180 v8::Utils::ReportOOMFailure(v8::internal::Isolate*, char const*, v8::OOMDetails const&)\n  3: 0x122d457 v8::internal::V8::FatalProcessOutOfMemory(v8::internal::Isolate*, char const*, v8::OOMDetails const&)\nFailed to type check.";
  const env={...process.env,PATH:dir+":"+process.env.PATH};
  try {
    for(const [label,output,expected] of [
      ["exact paired fatal frames",oom,"resource_blocked"],
      ["ordinary code error","Type error: fixture does not compile","blocked_by_code"],
      ["arbitrary heap wording","JavaScript heap out of memory in a quoted test","blocked_by_code"],
      ["only one native frame",oom.split("\n")[0],"blocked_by_code"],
      ["mixed explicit type error and fatal frames","Type error: fixture does not compile\n"+oom,"blocked_by_code"]
    ]){
      // Only the nested child npm command is synthetic; launch-check itself is
      // actually spawned, returning the same production_build JSON result path.
      writeFileSync(npm,"#!/bin/sh\n[ \"$#\" = 2 ] && [ \"$1\" = run ] && [ \"$2\" = build ] || exit 99\ncat <<'DP_BUILD_FIXTURE' >&2\n"+output+"\nDP_BUILD_FIXTURE\nexit 1\n",{mode:0o700});
      const result=runOnly("production_build",20000,env).find(r=>r.id==="production_build");
      assert.equal(result?.status,expected,label);
      assert.ok(result?.blockingReason,label);
      cases++;
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
}

function main() {
  testBuildResourceClassification();
  testMalwareScanningConfigurationIsSensitiveToTheRealRegistry();
  testRedactionVerificationIsSensitiveToTheRealRedactionEngine();
  testModelPromptSchemaGovernanceIsSensitiveToTheRealChokepointWiring();
  testInfrastructureTableProtectionIsSensitiveToTheRealMigrations();
  testPolicyStateProtectionIsSensitiveToTheRealMigrations();
  testProductionJobExecutionIsSensitiveToTheRealSource();
  testHardcodedVerifiersCanNoLongerExistUndetected();

  console.log(
    `\nlaunch-check verifier regressions passed: ${cases} cases (real sabotage-and-restore cycles against the VERIFIER ITSELF -- infrastructure_table_protection (5 sabotages), policy_state_protection (7 sabotages), production_job_execution (8 sabotages plus daily-only negative control), ` +
      "malware_scanning_configuration, redaction_verification, and model_prompt_schema_governance each proven to flip STATUS under a real " +
      "production-file sabotage (the last also proven to name the specific sabotaged chokepoint in its blocking reason) and flip back after " +
      "an exact byte-restore -- plus a structural guard confirming none of the 6 previously-hardcoded verifiers has silently regressed back " +
      "to a static report() call).",
  );
}

main();
