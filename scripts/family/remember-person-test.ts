/** The person last chosen on Home is kept on this device (an id only) and cleared on sign-out (TE2 round 97 #1). Source pins. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
console.log("remember person: 7 passed");
