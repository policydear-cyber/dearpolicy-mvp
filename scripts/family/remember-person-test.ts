/** The person last chosen on Home is kept on this device (an id only) and cleared on sign-out (TE2 round 97 #1). Source pins, then the
 * remembered invitation, run (Test engineer 1, PR 1607). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clearHouseholdDeviceMemory, forgetInvite, rememberInvite, rememberedInvite } from "../../components/device-memory";

const memory = readFileSync("components/device-memory.ts", "utf8");
assert.match(memory, /export const LAST_PERSON_KEY = "dearpolicy\.lastPerson";/);
assert.match(memory, /localStorage\.removeItem\(NOT_FAMILY_KEY\); localStorage\.removeItem\(LAST_PERSON_KEY\);/, "signing out clears it");
assert.match(memory, /\/\^\[0-9a-f-\]\{36\}\$\/i\.test\(id\)/, "only an id-shaped value is used");
assert.match(memory, /export function rememberPerson\(id: string\) \{\n\s*try \{ if \(id\) localStorage\.setItem\(LAST_PERSON_KEY, id\); \}/, "choosing a person stores it (TE2 on PR 1238)");
const home = readFileSync("app/page.tsx", "utf8");
assert.match(home, /async function choose\(id:string\)\{want\.current=id;setActiveId\(id\);rememberPerson\(id\);await load\(id\);\}/);
assert.match(home, /useEffect\(\(\)=>\{const last=rememberedPerson\(\)\?\?undefined;if\(last\)want\.current=last;void load\(last\);\},\[\]\);/);
const life = readFileSync("app/life-stages/page.tsx", "utf8");
assert.match(life, /const last = asked \? "" : rememberedPerson\(\) \?\? "";/);
assert.match(life, /get\(asked \|\| last\)\.then\(\(p\) => \(last && !p\.member \? get\(""\) : p\)\)/);

// The invitation kept through a forgotten password (components/device-memory.ts), with a stand-in browser store.
const kept = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
const KEY = "dearpolicy.invite", HOUR = 3_600_000, invite = `/invite?token=${"Ab3_-".repeat(8)}xyz`;
const at = (path: unknown, age: number) => { kept.set(KEY, JSON.stringify({ path, at: Date.now() - age })); return rememberedInvite(); };
rememberInvite(invite);
assert.equal(rememberedInvite(), invite);
assert.equal(at(invite, 23 * HOUR), invite);
assert.equal(at(invite, 25 * HOUR), null, "a day at most");
assert.equal(at(invite, -HOUR), null, "a date still to come is not trusted");
for (const path of ["https://evil.example/invite?token=x", "//evil.example", "/household", `${invite}&next=//evil.example`, "javascript:alert(1)", null, 7]) assert.equal(at(path, 0), null, `never a way to ${path}`);
kept.set(KEY, "{not json"); assert.equal(rememberedInvite(), null);
kept.set(KEY, JSON.stringify({ path: invite })); assert.equal(rememberedInvite(), null, "no date");
rememberInvite(invite); clearHouseholdDeviceMemory(); assert.equal(rememberedInvite(), null, "signing out clears it");
rememberInvite(invite); forgetInvite(); assert.equal(rememberedInvite(), null);
console.log("remember person and invitation: passed");
