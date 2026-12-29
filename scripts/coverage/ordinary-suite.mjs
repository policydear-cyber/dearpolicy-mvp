// The preload must already be active before tsx, the resolver or either test.
import assert from "node:assert/strict";
const strict = globalThis.__dailyFixtureAssertNoSocketRefusals;
assert.equal(typeof strict, "function", "strict no-socket preload required");
const {assertStrictEnvironment, refusalCounts} = await import("../reading-quality/daily-learning-pg-no-network.mjs");
const suite = process.argv[2];
try {
  assertStrictEnvironment();
  if (suite === "proof") {
    const test = await import("./ordinary-proof-test.ts");
    const finished = test.proofFinished ?? test.default?.proofFinished;
    assert.equal(typeof finished?.then, "function", "proof completion required");
    await finished;
  } else {
    assert.equal(suite, "routes");
    await import("./ordinary-routes-test.mjs");
  }
} finally {
  console.log("ordinary", suite, "network refusals", JSON.stringify(refusalCounts()));
  strict();
}
