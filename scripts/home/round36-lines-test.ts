import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("member Home: a list of owner-only steps is headed 'Waiting on the household owner' (TE2 round 36 #11)", () => {
  const src = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(src, /const heading = !canManage && items\.every\(\(i\) => i\.key === "locked" \|\| i\.key === "failed"\) \? "Waiting on the household owner" : "Needs your attention";/);
  assert.match(src, /<h2 className="home-attention-title">\{heading\} <span>/);
  assert.match(src, /aria-label=\{heading\}/);
});

test("a folder asking 'Are these all the documents?' offers one way to add, not two (TE2 round 36 #10)", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.match(src, /\{\(folder\.complete \|\| folder\.documents\.length === 0 \|\| !asks\) && <button type="button" className="mini-button" disabled=\{busy\} onClick=\{\(\) => setAdding\(true\)\} data-testid="folder-add">/);
  // The confirm row, with its "No, add more", shows exactly when the add button is hidden.
  assert.match(src, /\{canManage && asks && !folder\.complete && folder\.documents\.length > 0 && !adding && <div className="folder-confirm"/);
});

test("only the first unfinished folder asks 'Are these all the documents?' (TE2 round 51 #2)", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.ok(src.includes("const askingId = folders.find((f) => !f.complete && f.documents.length > 0)?.id ?? null;"));
  assert.ok(src.includes("asks={f.id === askingId}"));
});

console.log(`home round 36 lines: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
