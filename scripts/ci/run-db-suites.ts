/** Runs every test script that has a database part, with a disposable local PostgreSQL. Each of them skips that part unless
 * DEARPOLICY_DISPOSABLE_DB=1, and no CI job set it: about 70 suites (premiums, lapses, receipts, dates) passed in CI
 * without their database cases (Critic, 25 Dec). The suites are found by that switch, so a new one is run without being
 * listed here. No suite can reach a model or any other service (scripts/coverage/no-network.ts). Fails when a suite
 * fails, runs too long, or still says its database part was skipped.
 *   DATABASE_URL=postgres://...@localhost/... npm run ci:db-suites            (the schema must be applied: npm run db:setup)
 *   ... npm run ci:db-suites -- premium                                       (only the suites whose path has the word) */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Not tests: tools that also use the switch. */
const NOT_SUITES = new Set(["scripts/simple-answer/latency.ts", "scripts/ci/run-db-suites.ts"]);
/** Suites whose database part needs no switch, only a local database, so the search below does not find them. The three
 * ingestion suites also need the stand-in model for it (Critic on #1441: none of the five ran its database part in CI). */
const ALSO = ["scripts/benefit-table/coverage-recovery-test.ts", "scripts/policies/retry-read-stalled-test.ts",
  "scripts/v1-ingestion-regressions.ts", "scripts/v11-ingestion-regressions.ts", "scripts/r5-ingestion-regressions.ts"];
const SYNTHETIC_MODEL = /-ingestion-regressions\.ts$/;
/** No suite is given a key or token of an outside service. */
const WITHOUT_KEYS = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_(?:TOKEN|API_KEY)$/i.test(k))) as unknown as NodeJS.ProcessEnv;
const AT_ONCE = 4, LIMIT_MS = 180_000;

/** A line saying the database part did not run ("skipped (set DEARPOLICY_DISPOSABLE_DB=1 ...)"). A passed case whose own name has the word
 * ("ok  E1: ... its skipped lines") is not one. */
export const saysSkipped = (output: string) => output.split("\n").find((l) => /^\s*SKIP\b/i.test(l) || (/\bskipp(?:ed|ing)\b/i.test(l) && !(/^\s*ok\b/i.test(l) && !/\bdatabase\b|\bDB\b/.test(l)))) ?? null;

/** Explicit positive evidence for these DB branches, which already run in this job. */
const DB_PROOF: Record<string, readonly RegExp[]> = {
  "scripts/v11-ingestion-regressions.ts": [/^  ok  E1: real native PDF processing annotates the exact distant-header qualified limit$/m],
  "scripts/policies/loose-page-test.ts": [/^PASS D1\b/m, /^PASS D2\b/m, /^PASS D3\b/m, /^PASS D4\b/m, /^PASS D5\b/m],
  "scripts/policies/beside-table-test.ts": [/^PASS D1\b/m, /^PASS D2\b/m, /^PASS D3\b/m],
  "scripts/policies/application-premium-db-test.ts": [/^application premium: 5 passed\s*$/m],
};
export function missingDbProof(file: string, output: string): string | null {
  const markers = DB_PROOF[file];
  if (!markers) return null;
  const missing = markers.filter((marker) => !marker.test(output));
  return missing.length ? `missing DB completion marker(s): ${missing.map(String).join(", ")}` : null;
}

function suites(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.posix.join(dir, e.name);
    if (e.isDirectory()) return suites(file);
    return /\.tsx?$/.test(e.name) && !NOT_SUITES.has(file) && readFileSync(file, "utf8").includes("DEARPOLICY_DISPOSABLE_DB") ? [file] : [];
  });
}

function run(file: string, url: string): Promise<{ file: string; why: string | null; output: string; ms: number }> {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = "", late = false;
    const child = spawn(process.execPath, ["--import", "tsx", "--import", "./scripts/coverage/no-network.ts", file], { env: { ...WITHOUT_KEYS, DATABASE_URL: url, DEARPOLICY_DISPOSABLE_DB: "1",
      ...(SYNTHETIC_MODEL.test(file) ? { DEARPOLICY_DETERMINISTIC_MODEL: "synthetic-e2e", STORAGE_DRIVER: "local" } : {}) } });
    const timer = setTimeout(() => { late = true; child.kill("SIGKILL"); }, LIMIT_MS);
    child.stdout.on("data", (d) => { output += d; }); child.stderr.on("data", (d) => { output += d; });
    child.on("close", (code) => {
      clearTimeout(timer);
      const skipped = saysSkipped(output);
      resolve({ file, output, ms: Date.now() - started, why: late ? `still running after ${LIMIT_MS / 1000} s` : code !== 0 ? `exit ${code}` : skipped ? `skipped: ${skipped.trim()}` : missingDbProof(file, output) });
    });
  });
}

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("run-db-suites needs a local DATABASE_URL");
  const word = process.argv[2] ?? "";
  const files = [...new Set([...suites("scripts"), ...ALSO])].filter((f) => f.includes(word)).sort();
  if (!files.length) throw new Error("no suite found");
  for (const file of Object.keys(DB_PROOF).filter((f) => f.includes(word))) {
    if (!files.includes(file)) throw new Error(`required DB suite not discovered: ${file}`);
  }
  const queue = [...files], failed: Awaited<ReturnType<typeof run>>[] = [];
  // Each worker has its own copy of the prepared database, so no suite can hold up or change another's: some rename or
  // alter a table for a moment, and any open transaction makes that wait (TE2 on #1441: 3 of 4 shared runs hung).
  const { default: pg } = await import("pg");
  const base = new URL(url).pathname.slice(1), stamp = `${process.pid}${Date.now().toString(36)}`;
  const at = (name: string) => { const u = new URL(url); u.pathname = "/" + name; return u.href; };
  const admin = new pg.Client({ connectionString: at("postgres") });
  await admin.connect();
  const own = Array.from({ length: AT_ONCE }, (_, i) => `${base}_${stamp}_${i}`);
  try {
    for (const name of own) await admin.query(`CREATE DATABASE "${name}" TEMPLATE "${base}"`);
    await Promise.all(own.map(async (name) => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const r = await run(f, at(name));
        console.log(`${r.why ? "FAIL" : "ok  "} ${r.file} (${(r.ms / 1000).toFixed(1)} s)${r.why ? ` ${r.why}` : ""}`);
        if (r.why) failed.push(r);
        else if (DB_PROOF[r.file]) console.log(`  DB completion proof: ${r.file}: ${DB_PROOF[r.file].length}/${DB_PROOF[r.file].length} markers, no skip`);
      }
    }));
  } finally {
    // Only the copies made above.
    for (const name of own) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`).catch(() => undefined);
    await admin.end();
  }
  for (const r of failed) console.log(`\n===== ${r.file}: ${r.why}\n${r.output.slice(-6000)}`);
  console.log(`\ndatabase suites: ${files.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}
void main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
