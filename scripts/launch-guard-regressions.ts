/**
 * Regression suite proving the production launch guards actually change
 * behaviour through the real application path -- not just that a checker
 * function returns false. Each assertion here exercises the real exported
 * function (lib/auth/gate.ts's expectedToken()/checkPassword(),
 * lib/db/client.ts's devAccountId(), lib/launch/guards.ts's individual
 * guards and assertProductionSafe()) with NODE_ENV genuinely set to
 * "production" for the duration of the check, not a string comparison
 * against a mocked value.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  checkDevAuthNotInProduction,
  checkDevAccountIdNotInProduction,
  checkRequiredProductionSecrets,
  checkServiceRoleKeyNotPublic,
  checkTelemetryProductionAdapterConfigured,
  checkCronSecretConfigured,
  telemetryIntentionallyDisabled,
  TELEMETRY_INTENTIONALLY_DISABLED_WARNING,
  assertProductionSafe,
} from "@/lib/launch/guards";
import { cronIntervalMinutes, evaluateJobExecutionTrigger, EXTERNAL_SCHEDULER_FLAG } from "@/lib/launch/job-trigger";

async function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
  const original: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) original[key] = process.env[key];
  try {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

async function runGateProductionRegressions() {
  await withEnv({ NODE_ENV: "production", SITE_PASSWORD: "correct horse battery staple" }, async () => {
    const { expectedToken, checkPassword } = await import("@/lib/auth/gate");
    const expected = await expectedToken();
    assert.notEqual(expected, null, "the gate must appear \"active\" in production, never open-access");
    // No real login flow can ever satisfy it: checkPassword() itself always
    // returns false in production, so nothing can ever mint the cookie
    // value expectedToken() demands.
    assert.equal(await checkPassword("correct horse battery staple"), false, "checkPassword must always reject in production, even the real configured password");
    assert.equal(await checkPassword(""), false, "checkPassword must reject in production regardless of input");
  });
  console.log("lib/auth/gate.ts production-disable regressions passed.");
}

async function runDevAccountIdProductionRegressions() {
  await withEnv({ NODE_ENV: "production", DEV_ACCOUNT_ID: "00000000-0000-0000-0000-000000000001" }, async () => {
    const { devAccountId } = await import("@/lib/db/client");
    assert.throws(() => devAccountId(), /production/i, "devAccountId() must throw in production, never fall back to the fixed dev id");
  });
  console.log("lib/db/client.ts devAccountId() production-disable regression passed.");
}

function runGuardRegressions() {
  const prodBase: NodeJS.ProcessEnv = {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:pass@db.example.supabase.co:5432/postgres",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
    SUPABASE_ANON_KEY: "anon-key",
    TELEMETRY_PSEUDONYM_SECRET: "test-pseudonym-secret-32-bytes-min",
    TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED: "true",
    CRON_SECRET: "test-cron-secret-at-least-16-chars",
  };

  assert.equal(checkDevAuthNotInProduction(prodBase).ok, true, "DEV_AUTH_ENABLED unset in production must pass");
  assert.equal(
    checkDevAuthNotInProduction({ ...prodBase, DEV_AUTH_ENABLED: "true" }).ok,
    false,
    "DEV_AUTH_ENABLED=true in production must fail the guard",
  );
  assert.equal(checkDevAuthNotInProduction({ ...prodBase, NODE_ENV: "development", DEV_AUTH_ENABLED: "true" }).ok, true, "DEV_AUTH_ENABLED=true outside production must pass");

  assert.equal(checkDevAccountIdNotInProduction(prodBase).ok, true, "DEV_ACCOUNT_ID unset in production must pass");
  assert.equal(
    checkDevAccountIdNotInProduction({ ...prodBase, DEV_ACCOUNT_ID: "00000000-0000-0000-0000-000000000001" }).ok,
    false,
    "DEV_ACCOUNT_ID set in production must fail the guard",
  );

  assert.equal(checkRequiredProductionSecrets(prodBase).ok, true, "all required secrets present must pass");
  const { SUPABASE_ANON_KEY: _omit, ...missingAnon } = prodBase;
  assert.equal(checkRequiredProductionSecrets(missingAnon).ok, false, "a missing required secret must fail the guard");

  assert.equal(checkServiceRoleKeyNotPublic(prodBase).ok, true, "no NEXT_PUBLIC_* service-role key must pass");
  assert.equal(
    checkServiceRoleKeyNotPublic({ ...prodBase, NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: "leaked" }).ok,
    false,
    "a service-role key under a NEXT_PUBLIC_* name must fail the guard",
  );

  assert.equal(
    checkTelemetryProductionAdapterConfigured(prodBase).ok,
    true,
    "TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED=true in production must pass",
  );
  const { TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED: _omitAdapter, ...missingAdapterFlag } = prodBase;
  assert.equal(
    checkTelemetryProductionAdapterConfigured(missingAdapterFlag).ok,
    false,
    "no production telemetry adapter configured must fail the guard -- this is a launch blocker",
  );
  assert.equal(
    checkTelemetryProductionAdapterConfigured({ ...missingAdapterFlag, NODE_ENV: "development" }).ok,
    true,
    "the telemetry-adapter guard must be a no-op outside production",
  );

  // Telemetry: exactly one of TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED and
  // TELEMETRY_INTENTIONALLY_DISABLED must be set in production.
  {
    const neither = missingAdapterFlag;
    const both = { ...prodBase, TELEMETRY_INTENTIONALLY_DISABLED: "true" };
    const configuredOnly = prodBase;
    const disabledOnly = { ...missingAdapterFlag, TELEMETRY_INTENTIONALLY_DISABLED: "true" };

    assert.equal(checkTelemetryProductionAdapterConfigured(neither).ok, false, "telemetry: neither flag set must fail");
    assert.throws(() => assertProductionSafe(neither), /Refusing to start/, "telemetry: neither flag set must refuse startup");

    const bothResult = checkTelemetryProductionAdapterConfigured(both);
    assert.equal(bothResult.ok, false, "telemetry: both flags set must fail");
    assert.match(bothResult.message, /set exactly one/, "telemetry: both flags set must say why");
    assert.throws(() => assertProductionSafe(both), /Refusing to start/, "telemetry: both flags set must refuse startup");
    assert.equal(telemetryIntentionallyDisabled(both), false, "telemetry: both set is not the acknowledged-disabled state");

    assert.equal(checkTelemetryProductionAdapterConfigured(configuredOnly).ok, true, "telemetry: adapter configured only must pass");
    assert.doesNotThrow(() => assertProductionSafe(configuredOnly), "telemetry: adapter configured only must start");
    assert.equal(telemetryIntentionallyDisabled(configuredOnly), false, "telemetry: configured is not disabled");

    const disabledResult = checkTelemetryProductionAdapterConfigured(disabledOnly);
    assert.equal(disabledResult.ok, true, "telemetry: intentionally disabled only must pass");
    assert.equal(disabledResult.message, TELEMETRY_INTENTIONALLY_DISABLED_WARNING, "telemetry: disabled state must carry the warning");
    assert.doesNotThrow(() => assertProductionSafe(disabledOnly), "telemetry: intentionally disabled only must start");
    assert.equal(telemetryIntentionallyDisabled(disabledOnly), true, "telemetry: disabled-only is the acknowledged-disabled state");
    assert.equal(telemetryIntentionallyDisabled({ ...disabledOnly, NODE_ENV: "development" }), false, "telemetry: never 'disabled' outside production");

    // The warning is privacy-safe by construction: it must not embed any
    // environment value (secrets, URLs, ids).
    for (const value of Object.values(prodBase)) {
      if (value && value !== "production" && value !== "true") {
        assert.ok(!TELEMETRY_INTENTIONALLY_DISABLED_WARNING.includes(value), "telemetry warning must not contain environment values");
      }
    }
  }

  // launch:check must never report telemetry as ready while it is
  // intentionally disabled (or unconfigured, or contradictory).
  for (const [label, env, expected] of [
    ["intentionally disabled", { TELEMETRY_INTENTIONALLY_DISABLED: "true", TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED: "" }, "blocked_by_external_configuration"],
    ["neither set", { TELEMETRY_INTENTIONALLY_DISABLED: "", TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED: "" }, "blocked_by_external_configuration"],
    ["both set", { TELEMETRY_INTENTIONALLY_DISABLED: "true", TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED: "true" }, "blocked_by_external_configuration"],
    ["adapter configured", { TELEMETRY_INTENTIONALLY_DISABLED: "", TELEMETRY_PRODUCTION_ADAPTER_CONFIGURED: "true" }, "ready"],
  ] as const) {
    const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/launch-check.ts", "--only=operational_telemetry", "--json"], {
      encoding: "utf8",
      env: { ...process.env, ...env },
      timeout: 120_000,
    });
    assert.equal(run.status, 0, `launch-check --only=operational_telemetry (${label}) must exit 0; stderr:\n${run.stderr}`);
    const item = (JSON.parse((run.stdout ?? "").trim().split("\n").pop() ?? "[]") as { id: string; status: string }[]).find((r) => r.id === "operational_telemetry");
    assert.ok(item, `launch-check must report operational_telemetry (${label})`);
    assert.equal(item.status, expected, `operational_telemetry (${label}) must be ${expected}, got ${item.status}`);
  }

  assert.doesNotThrow(() => assertProductionSafe(prodBase), "a fully safe production configuration must not throw");
  assert.throws(
    () => assertProductionSafe(missingAdapterFlag),
    /Refusing to start/,
    "assertProductionSafe() must throw when no production telemetry adapter is configured",
  );
  assert.throws(
    () => assertProductionSafe({ ...prodBase, DEV_AUTH_ENABLED: "true" }),
    /Refusing to start/,
    "assertProductionSafe() must throw (crashing startup) for an unsafe production configuration",
  );
  assert.doesNotThrow(
    () => assertProductionSafe({ NODE_ENV: "development", DEV_AUTH_ENABLED: "true", DEV_ACCOUNT_ID: "x" }),
    "assertProductionSafe() must be a no-op outside production, even with dev-only flags set",
  );

  // CRON_SECRET: production refuses to start without a usable job-runner
  // secret, because every enqueued job would otherwise stay queued forever.
  {
    const { CRON_SECRET: _omitCron, ...noCron } = prodBase;
    assert.equal(checkCronSecretConfigured(prodBase).ok, true, "CRON_SECRET >= 16 chars in production must pass");
    assert.equal(checkCronSecretConfigured(noCron).ok, false, "missing CRON_SECRET in production must fail");
    assert.equal(checkCronSecretConfigured({ ...prodBase, CRON_SECRET: "short-secret" }).ok, false, "a CRON_SECRET under 16 chars must fail");
    assert.equal(checkCronSecretConfigured({ ...prodBase, CRON_SECRET: "                    " }).ok, false, "a whitespace-only CRON_SECRET must fail");
    assert.equal(checkCronSecretConfigured({ ...noCron, NODE_ENV: "development" }).ok, true, "the CRON_SECRET guard is a no-op outside production");
    assert.throws(() => assertProductionSafe(noCron), /CRON_SECRET is missing/, "missing CRON_SECRET must refuse production startup");
    assert.doesNotThrow(() => assertProductionSafe(prodBase), "a complete production configuration must start");
    assert.ok(!checkCronSecretConfigured({ ...prodBase, CRON_SECRET: "short-secret" }).message.includes("short-secret"), "the guard never echoes the secret");
  }

  // Job-trigger frequency: Vercel Hobby's once-daily cron is a backstop, never
  // a sufficient trigger for interactive uploads.
  {
    assert.equal(cronIntervalMinutes("* * * * *"), 1);
    assert.equal(cronIntervalMinutes("*/5 * * * *"), 5);
    assert.equal(cronIntervalMinutes("*/10 * * * *"), 10);
    assert.equal(cronIntervalMinutes("7 * * * *"), 60);
    assert.equal(cronIntervalMinutes("0 */2 * * *"), 120);
    assert.equal(cronIntervalMinutes("0 3 * * *"), 1440);
    assert.equal(cronIntervalMinutes("* * * * 1"), 1440, "a weekday-restricted schedule is treated as daily or rarer");
    assert.equal(cronIntervalMinutes("not a cron"), null);

    const env = { NODE_ENV: "test", CRON_SECRET: "test-cron-secret-at-least-16-chars" } as NodeJS.ProcessEnv;
    const baseline = evaluateJobExecutionTrigger(process.cwd(), env);
    assert.deepEqual(baseline.codeProblems, [], `the repository's job trigger wiring must be complete: ${baseline.codeProblems.join("; ")}`);
    assert.deepEqual(baseline.configProblems, [], "the native five-minute queue and separate daily maintenance schedule clear code/config prerequisites, not live execution");
    const noSecret = evaluateJobExecutionTrigger(process.cwd(), { NODE_ENV: "test" } as NodeJS.ProcessEnv);
    assert.ok(noSecret.configProblems.some((p) => /CRON_SECRET/.test(p)), "native schedule without CRON_SECRET is still blocked");

    // A disposable source fixture retains the actual wiring but changes the queue schedule.
    const fixture = mkdtempSync(path.join(tmpdir(), "daily-cron-fixture-"));
    try {
      for (const file of ["vercel.json", "middleware.ts", "lib/jobs/processors.ts", "lib/rag/processing-queue.ts", "app/api/internal/jobs/run/route.ts", "app/api/internal/jobs/maintenance/route.ts"]) {
        const target = path.join(fixture, file);
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(file, target);
      }
      const configFile = path.join(fixture, "vercel.json");
      const config = JSON.parse(readFileSync(configFile, "utf8"));
      config.crons.find((c: { path: string }) => c.path === "/api/internal/jobs/run").schedule = "0 3 * * *";
      writeFileSync(configFile, JSON.stringify(config));
      const daily = evaluateJobExecutionTrigger(fixture, env);
      assert.deepEqual(daily.codeProblems, []);
      assert.ok(daily.configProblems.some((p) => /backstop, not a trigger/.test(p) && /Vercel Pro/.test(p) && new RegExp(EXTERNAL_SCHEDULER_FLAG).test(p)),
        "a once-daily queue cron must stay blocked and name both remedies");
      const attested = evaluateJobExecutionTrigger(fixture, { ...env, [EXTERNAL_SCHEDULER_FLAG]: "true" });
      assert.deepEqual(attested.configProblems, [], "an attested external scheduler plus CRON_SECRET clears the configuration blockers");
      const attestedNoSecret = evaluateJobExecutionTrigger(fixture, { NODE_ENV: "test", [EXTERNAL_SCHEDULER_FLAG]: "true" } as NodeJS.ProcessEnv);
      assert.ok(attestedNoSecret.configProblems.some((p) => /CRON_SECRET/.test(p)), "an external scheduler without CRON_SECRET is still blocked");
    } finally { rmSync(fixture, { recursive: true, force: true }); }
  }

  console.log("lib/launch/guards.ts regressions passed.");
}

async function main() {
  runGuardRegressions();
  await runGateProductionRegressions();
  await runDevAccountIdProductionRegressions();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
