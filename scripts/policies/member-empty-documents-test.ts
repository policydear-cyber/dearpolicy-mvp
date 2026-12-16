// Round 37 #4: a member (no upload box) never sees "Upload … above" in the empty Documents list.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/policies/page.tsx", "utf8");

test("the empty-list line asks for an upload only when this person can upload", () => {
  const line = page.split("\n").find((l) => l.includes("benefits booklet above"));
  assert.ok(line, "empty-list upload line exists");
  const at = line!.indexOf("benefits booklet above");
  const before = line!.slice(Math.max(0, at - 400), at);
  assert.match(before, /!canManage \|\| \(familyKnown && !family\.length\) \? "No documents yet\." :/);
});

test("the member sees the owner-only upload note instead of an upload box", () => {
  assert.match(page, /!canManage \? <div className="upload-form" data-testid="upload-owner-only">/);
});
