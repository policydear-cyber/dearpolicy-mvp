/** TE2 round 68 #3: a household document printing a name that may be this person's, waiting on the owner's "Who is…?",
 * is said on that person's empty Home (owner: confirm; member: waits on the owner). Pure, plus source pins. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { namedWaitingFor } from "@/lib/home/named-waiting";

let pass = 0, fail = 0;
const t = (label: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const p = (id: string, display_name: string, preferred_name: string | null = null) => ({ id, display_name, preferred_name });
const family = [p("father", "Ahmad Faizal bin Rahman"), p("son", "Aiman Faizal", "Aiman"), p("girl", "Nur Aisyah")];
const row = (policy_id: string, detected_name: string) => ({ policy_id, detected_name });

t("the son's document waits on his page", () => assert.deepEqual(namedWaitingFor([row("d1", "AIMAN FAIZAL BIN AHMAD FAIZAL")], family, "son"), { count: 1, documentId: "d1" }));
t("the father who goes by Ahmad: the son's patronymic is still the son's, never the father's (Critic on PR 1143)", () => {
  const real = [p("father", "Ahmad Faizal bin Rahman", "Ahmad"), p("son", "Aiman Faizal", "Aiman")];
  assert.deepEqual(namedWaitingFor([row("d1", "AIMAN FAIZAL BIN AHMAD FAIZAL")], real, "son"), { count: 1, documentId: "d1" });
  assert.equal(namedWaitingFor([row("d1", "AIMAN FAIZAL BIN AHMAD FAIZAL")], real, "father").count, 0);
  assert.equal(namedWaitingFor([row("d1", "Aiman Faizal bin Ahmad Faizal")], real, "son").count, 1);
});
t("not on anyone else's page", () => { assert.equal(namedWaitingFor([row("d1", "Aiman Faizal bin Ahmad Faizal")], family, "father").count, 0); assert.equal(namedWaitingFor([row("d1", "Aiman Faizal bin Ahmad Faizal")], family, "girl").count, 0); });
t("a name two people could be is on neither page", () => {
  const twins = [p("a", "Tan Wei"), p("b", "Tan Wei")];
  assert.equal(namedWaitingFor([row("d1", "Tan Wei")], twins, "a").count, 0);
});
t("a stranger's name is on no page", () => assert.equal(namedWaitingFor([row("d1", "Lim Kok Seng")], family, "son").count, 0));
t("one document naming them twice counts once", () => assert.equal(namedWaitingFor([row("d1", "Aiman Faizal"), row("d1", "AIMAN FAIZAL")], family, "son").count, 1));
t("no person", () => assert.equal(namedWaitingFor([row("d1", "Aiman Faizal")], family, null).count, 0));
t("Home and the dashboard say it", () => {
  const home = readFileSync("app/page.tsx", "utf8"), route = readFileSync("app/api/dashboard/route.ts", "utf8");
  assert.match(route, /namedWaitingFor\(unmatchedNames\.rows,await familyMembersForAccount\(accountId\),active\.id\)/);
  assert.match(route, /pd\.matched_family_member_id IS NULL AND p\.personal_coverage_confirmed=true AND p\.processing_status='ready'\$\{await notDismissedClause\("pd"\)\}/, "the same names Home's Who is…? card asks about");
  assert.match(home, /named=\{isOwner\|\|role==="member"\?data\?\.namedWaiting:undefined\}/, "a confirmed role only");
  assert.match(home, /waiting for the household owner to confirm who that is/);
  assert.match(home, /if\(\(named\?\.count\?\?0\)>0&&waiting===0\)return/, "an upload waiting for whose it is keeps its own card");
  assert.match(home, /\{owner&&<Link href=\{named!\.documentId\?`\/policies#doc-\$\{named!\.documentId\}`:"\/policies"\} className="button primary">/, "the button only for the owner");
  assert.doesNotMatch(home, /is \{name\}['’]s document|belongs to \{name\}/);
});
console.log(`named waiting: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
