/** Runs every test script that has a database part, with a disposable local PostgreSQL. Each of them skips that part unless
 * DEARPOLICY_DISPOSABLE_DB=1, and no CI job set it: about 70 suites (premiums, lapses, receipts, dates) passed in CI
 * without their database cases (Critic, 25 Dec). The suites are found by that switch, so a new one is run without being
 * listed here. Fails when a suite fails, runs too long, or still says its database part was skipped.
 *   DATABASE_URL=postgres://...@localhost/... npm run ci:db-suites            (the schema must be applied: npm run db:setup)
 *   ... npm run ci:db-suites -- premium                                       (only the suites whose path has the word) */
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Not tests: tools that also use the switch. */
const NOT_SUITES = new Set(["scripts/simple-answer/latency.ts", "scripts/ci/run-db-suites.ts"]);
const AT_ONCE = Number(process.env.DB_SUITES_AT_ONCE ?? 4), LIMIT_MS = 180_000;

/** A line saying the database part did not run ("skipped (set DEARPOLICY_DISPOSABLE_DB=1 ...)"). */
export const saysSkipped = (output: string) => output.split("\n").find((l) => /\bskipp(?:ed|ing)\b/i.test(l)) ?? null;

function suites(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.posix.join(dir, e.name);
    if (e.isDirectory()) return suites(file);
    return /\.tsx?$/.test(e.name) && !NOT_SUITES.has(file) && readFileSync(file, "utf8").includes("DEARPOLICY_DISPOSABLE_DB") ? [file] : [];
  });
}

function run(file: string): Promise<{ file: string; why: string | null; output: string; ms: number }> {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = "", late = false;
    const child = spawn(process.execPath, ["--import", "tsx", file], { env: { ...process.env, DEARPOLICY_DISPOSABLE_DB: "1" } });
    const timer = setTimeout(() => { late = true; child.kill("SIGKILL"); }, LIMIT_MS);
    child.stdout.on("data", (d) => { output += d; }); child.stderr.on("data", (d) => { output += d; });
    child.on("close", (code) => {
      clearTimeout(timer);
      const skipped = saysSkipped(output);
      resolve({ file, output, ms: Date.now() - started, why: late ? `still running after ${LIMIT_MS / 1000} s` : code !== 0 ? `exit ${code}` : skipped ? `skipped: ${skipped.trim()}` : null });
    });
  });
}

async function main() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) throw new Error("run-db-suites needs a local DATABASE_URL");
  const word = process.argv[2] ?? "";
  const files = suites("scripts").filter((f) => f.includes(word)).sort();
  if (!files.length) throw new Error("no suite found");
  const queue = [...files], failed: Awaited<ReturnType<typeof run>>[] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      const r = await run(f);
      console.log(`${r.why ? "FAIL" : "ok  "} ${r.file} (${(r.ms / 1000).toFixed(1)} s)${r.why ? ` ${r.why}` : ""}`);
      if (r.why) failed.push(r);
    }
  }));
  for (const r of failed) console.log(`\n===== ${r.file}: ${r.why}\n${r.output.slice(-6000)}`);
  console.log(`\ndatabase suites: ${files.length - failed.length} passed, ${failed.length} failed`);
  process.exit(failed.length ? 1 : 0);
}
void main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
