/** One person's cover ends by the insurer's letter while the policy goes on for others (TE2 round 156 #1, #2): Home's policy
 * dates and Life stages say so for that person only. Invented people and policies. With a disposable local database, the
 * stored letter too:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:person-end-dates-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { applyPersonEnds } from "@/lib/policies/person-end-dates";
import { personEndLine, personEndNotShown } from "@/lib/policies/person-end-words";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { endedDocumentKinds } from "@/lib/policies/ended-card-line";
import { lifeStages } from "@/lib/policies/life-stages";
import { DateLine } from "@/components/home-policy-dates";

const TODAY = dayOf("2026-12-25")!;
const person = { id: "k", name: "Kofi" };
const base: PolicyDate = { key: "a", name: "Fennel Group Care", insurer: "Fennel Assurance", state: "until", documentIds: ["cert"], endsOn: "2027-03-31", endsText: "31 Mar 2027",
  source: { documentId: "cert", page: 1 }, daysLeft: 96, startedOn: "2026-04-01", sooner: [], renewal: null, periodTerm: true };
const end = (on: string, passed: boolean, o: Partial<{ memberId: string; convertBy: string | null }> = {}) => ({ memberId: "k", on, passed, convertBy: null, ...o });
const run = (p: PolicyDate, list: ReturnType<typeof end>[], today = TODAY) => applyPersonEnds([p], new Map([["cert", list]]), person, today)[0];
let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("a passed end takes the policy off this person's current cover, and the policy itself has not ended", () => {
  const p = run(base, [end("2026-11-30", true)]);
  assert.equal(p.state, "ended");
  assert.equal(p.endedPrinted, undefined);
  assert.equal(p.endsOn, "2027-03-31", "the certificate's own date is not rewritten");
  assert.equal(endedDocumentKinds([p]).size, 0, "Documents never says the policy ended");
  assert.equal(personEndLine(p.personEnd!, p.endsOn), "The insurer’s letter says Kofi’s cover on this policy ended on 30 Nov 2026, so it isn’t shown as current cover.");
  assert.equal(renderToStaticMarkup(createElement(DateLine, { p, owner: true, role: "owner" })), "", "no other line says the policy ended");
});
test("another person on the same policy keeps their dates", () => {
  assert.deepEqual(applyPersonEnds([base], new Map([["cert", [end("2026-11-30", true)]]]), { id: "t", name: "Ama" }, TODAY)[0], base);
  assert.deepEqual(run({ ...base, documentIds: ["other"] }, [end("2026-11-30", true)]), { ...base, documentIds: ["other"] });
});
test("an end to come on the policy's own last day", () => {
  const p = run(base, [end("2027-03-31", false, { convertBy: "2027-04-30" })]);
  assert.deepEqual([p.state, p.endsOn, p.daysLeft], ["until", "2027-03-31", 96]);
  assert.equal(personEndLine(p.personEnd!, p.endsOn), "The insurer’s letter says Kofi’s cover on this policy ends then. The last day to change to a personal plan is 30 Apr 2027.");
});
test("an end to come before the policy's own: this person's cover runs only to it", () => {
  const p = run({ ...base, nextTerm: { from: "2027-04-01", fromText: "1 Apr 2027", until: "2028-03-31", untilText: "31 Mar 2028", documentId: "r" },
    sooner: [{ name: "Dental", endsOn: "2027-01-10", endsText: "10 Jan 2027", ended: false }, { name: "Optical", endsOn: "2027-02-28", endsText: "28 Feb 2027", ended: false }] }, [end("2027-01-31", false)]);
  assert.deepEqual([p.state, p.endsOn, p.endsText, p.daysLeft, p.nextTerm], ["ends_soon", "2027-01-31", "31 Jan 2027", 37, undefined]);
  assert.deepEqual(p.sooner.map((s) => s.name), ["Dental"]);
});
test("an end to come after the policy's own printed end: the dates stay, the letter is named with its day", () => {
  const p = run(base, [end("2027-06-30", false)]);
  assert.equal(p.endsOn, "2027-03-31");
  assert.equal(personEndLine(p.personEnd!, p.endsOn), "The insurer’s letter says Kofi’s cover on this policy ends on 30 Jun 2027.");
});
test("a policy that prints no end takes the letter's day", () => {
  const p = run({ ...base, state: "no_date", endsOn: null, endsText: null, daysLeft: null, lifeTerm: "Whole life" }, [end("2027-06-30", false)]);
  assert.deepEqual([p.state, p.endsOn, p.lifeTerm], ["until", "2027-06-30", undefined]);
});
test("the letter's day itself is still cover; the next day it has passed", () => {
  assert.equal(run(base, [end("2026-12-25", false)]).state, "ends_soon");
  assert.equal(run(base, [end("2026-12-25", true)]).state, "ended", "\"from\" that day: the reader says it has passed");
  assert.equal(run(base, [end("2026-11-30", false)]).state, "ended", "a day gone by has passed, whatever the flag says");
  assert.equal(run(base, [end("2026-12-24", true)]).state, "ended");
});
test("a letter from before this cover began says nothing about it", () => assert.deepEqual(run(base, [end("2025-11-30", true)]), base));
test("a renewal on file past the letter's day never stands beside it", () => {
  const renewal = { ...base, nextTerm: { from: "2027-04-01", fromText: "1 Apr 2027", until: "2028-03-31", untilText: "31 Mar 2028", documentId: "r" } };
  const p = run(renewal, [end("2027-06-30", false)]);
  assert.deepEqual([p.endsOn, p.nextTerm], ["2027-06-30", undefined]);
  assert.equal(run(renewal, [end("2028-06-30", false)]).endsOn, "2027-03-31", "a letter after the renewal: the dates stay");
});
test("a deadline that has passed is not said", () => {
  assert.equal(run(base, [end("2026-10-31", true, { convertBy: "2026-11-30" })]).personEnd!.convertByText, undefined);
  assert.equal(run(base, [end("2026-11-30", true, { convertBy: "2026-12-30" })]).personEnd!.convertByText, "30 Dec 2026");
});
test("nothing changes when it is not sure", () => {
  const several = { ...base, severalPolicies: true };
  assert.deepEqual(run(several, [end("2026-11-30", true)]), several);
  assert.deepEqual(run(base, [end("2026-11-30", true), end("2027-03-31", false)]), base, "two letters, two days");
  assert.equal(run(base, [end("2026-11-30", true), end("2026-11-30", true)]).state, "ended", "one day said twice is one day");
  const over = { ...base, state: "ended" as const, endedPrinted: { sentences: ["Your policy has ended."], matured: false, documentId: "x" } };
  assert.deepEqual(run(over, [end("2026-11-30", true)]), over);
  assert.deepEqual(run(base, [end("not a date", true)]), base);
});
test("Life stages: left out with the person's own line, or the line on its card", () => {
  const stages = (p: PolicyDate) => lifeStages({ dates: [p], covers: [], values: [], dateOfBirth: "2002-01-14", today: TODAY });
  const gone = stages(run(base, [end("2026-11-30", true)]));
  assert.equal(gone.policies.length, 0);
  assert.equal(personEndNotShown(gone.ended![0].name, gone.ended![0].personEnd!), "Not shown: Fennel Group Care. The insurer’s letter says Kofi’s cover on it ended on 30 Nov 2026.");
  const coming = stages(run(base, [end("2027-03-31", false)]));
  assert.equal(coming.policies[0].personEnd!.onText, "31 Mar 2027");
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.match(page, /e\.personEnd \? personEndNotShown\(e\.name, e\.personEnd\)/);
  assert.match(page, /p\.personEnd && <p data-testid="life-person-end">\{personEndLine\(p\.personEnd, p\.endsOn\)\}/);
});
test("the browser's pages take the words from a file with no imports: the dates file reaches the database (TE2: Home did not build)", () => {
  assert.doesNotMatch(readFileSync("lib/policies/person-end-words.ts", "utf8"), /^import /m);
  for (const f of ["components/home-policy-dates.tsx", "app/life-stages/page.tsx"]) assert.doesNotMatch(readFileSync(f, "utf8"), /import \{[^}]*\} from "@\/lib\/policies\/(?:person-end-dates|policy-dates|age-limit)"/, f);
});
test("Premiums and the Documents card never take it for the policy's own end", () =>
  assert.match(readFileSync("lib/policies/policy-dates-load.ts", "utf8"), /p\.state === "ended"\) && !p\.personEnd\)/));

async function database(): Promise<string> {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) return "database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)";
  const { query } = await import("@/lib/db/client");
  const { loadPolicyDates, endedDocuments } = await import("@/lib/policies/policy-dates-load");
  const { endedOnDocuments } = await import("@/lib/policies/ended-on-documents");
  const DAY = 86_400_000, iso = (days: number) => new Date(Date.now() + 8 * 3_600_000 + days * DAY).toISOString().slice(0, 10), printed = (days: number) => iso(days).split("-").reverse().join("/");
  const account = randomUUID();
  const clear = async (id: string) => { for (const t of ["policy_pages", "policy_members", "policies"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined); };
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household one person cover ends')", [account]);
    const ids: string[] = [];
    for (const [name, rel] of [["Efua Mensah", "self"], ["Kofi Mensah", "child"], ["Ama Mensah", "child"]]) ids.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [account, name, rel])).rows[0].id);
    const add = async (role: string, people: string[], text: string, start: string | null, to: string | null) => {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date)
        VALUES($1,$2,$3,'Fennel Group Care','Fennel Assurance','FG-70881','Hospitalisation',$4,$4,'ready','scan_clean',$5,$6,95,$7,$8)`, [pid, account, people[0], `${pid}.pdf`, role === "certificate", role, start, to]);
      for (const m of people) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, account]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, pid, text]);
      return pid;
    };
    const household = async (letter: string | null) => {
      await clear(account);
      await add("certificate", ids, "Certificate\nPolicy no. FG-70881\nInsured: Efua Mensah, Kofi Mensah, Ama Mensah", iso(-250), iso(115));
      if (letter) await add("insurer_letter", [ids[1]], `Fennel Assurance\nPolicy Number: FG-70881\nInsured dependant: Kofi Mensah\nDear Efua Mensah,\n${letter}\nCover for your other dependants continues.`, null, null);
      const lists = await Promise.all(ids.map(async (m) => (await loadPolicyDates(account, m)).policies.filter((p) => p.endsOn)));
      return lists.map((l) => l.map((p) => [p.state, p.endsOn, p.personEnd?.on ?? null]));
    };
    const plain = await household(null);
    const gone = await household(`Cover for Kofi Mensah under this policy was cancelled on ${printed(-25)}.`);
    const dropped = await endedDocuments(account, ids[1]), cards = await endedOnDocuments(account);
    const coming = await household(`Cover for Kofi Mensah under this policy ends on ${printed(40)}.`);
    test("stored: with no letter, all three run to the certificate's end", () => assert.deepEqual(plain, ids.map(() => [["until", iso(115), null]])));
    test("stored: the letter ends Kofi's cover only", () => assert.deepEqual(gone, [plain[0], [["ended", iso(115), iso(-25)]], plain[2]]));
    test("stored: the policy's premium and card are untouched", () => { assert.equal(dropped.ids.size, 0); assert.equal(cards.size, 0); });
    test("stored: an end to come is his last day, and no one else's", () => assert.deepEqual(coming, [plain[0], [["ends_soon", iso(40), iso(40)]], plain[2]]));
  } finally {
    await clear(account);
    await query("DELETE FROM family_members WHERE account_id=$1", [account]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [account]).catch(() => undefined);
  }
  return "database part ran";
}
void database().catch((e) => { failures.push(String(e)); return "database part failed"; }).then((said) => {
  console.log(`one person's cover ends: ${passed} passed, ${failures.length} failed; ${said}`);
  if (failures.length) for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
});
