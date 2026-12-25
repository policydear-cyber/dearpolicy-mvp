/** Life stages quotes the age a policy prints for this person's cover to stop (TE2 round 156 #5). lib/policies/age-limit.ts.
 * Invented people and policies. With a disposable local database it also reads stored pages:
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:age-limit-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ageLimitFor, printedAgeLimits } from "@/lib/policies/age-limit-rules";
import { lifeStages } from "@/lib/policies/life-stages";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";

const CHILD = "A child is covered until the policy anniversary after the child's 25th birthday.", ADULT = "Cover ends when the employee leaves the company or at age 65.";
const read = (t: string) => printedAgeLimits([t]).map((l) => [l.sentence, l.age, l.child]);
// Read, quoted whole.
for (const [text, want] of [
  [`Premiums are paid by the employer.\n${CHILD}\nCover ends when the employee leaves the company.`, [CHILD, 25, true]],
  [ADULT, [ADULT, 65, false]],
  ["When cover ends\nCoverage terminates when the\ninsured person reaches age 70.", ["Coverage terminates when the insured person reaches age 70.", 70, false]],
  ["• Cover for a dependent child ends on the child's 21st birthday.", ["Cover for a dependent child ends on the child's 21st birthday.", 21, true]],
  ["Each child's coverage ceases when the child turns age 25.", ["Each child's coverage ceases when the child turns age 25.", 25, true]],
  ["Children are covered up to age 23.", ["Children are covered up to age 23.", 23, true]],
] as const) assert.deepEqual(read(text), [want], text);
// Not read: joining, premiums, a rider or benefit, another person, two ages, a figure, an unfinished line.
for (const text of ["Children may join up to age 18.", "Premiums end at age 65.", "Cover for the spouse ends at age 65.", "Your child's cover ends at age 23, or 25 if in full-time study.",
  "Cover ends at age 65 and the sum assured is reduced.", "Cover under the disability rider ends at age 65.", "The waiver benefit cover ends at age 65.", "Cover ends 30 days after age 65.",
  "Cover ends at age 65 or 70.", "Cover ends at age", "Entry age: cover is offered to a child up to age 18.", "A child is covered from 15 days old.", "Cover ends at ages 65 to 70."]) assert.deepEqual(read(text), [], text);

// One benefit's, one group's or another person's age is never the policy's (Critic).
for (const text of ["Personal accident\nCover ends when you reach age 65.", "Dental cover for children\nCover ends at age 60.", "Cover ends at age 65 for total and permanent disability.",
  "A child is covered until age 21 for dental treatment.", "Your cover ends at age 65 in Plan B.", "Cover ends for smokers at age 60.", "Cover ceases when the youngest child reaches age 50.",
  "Cover ends at age 65.", "Dental\nA child is covered until age 21."]) assert.deepEqual(read(text), [], text);
assert.equal(read("Children are covered until age 18.").length, 1);
assert.equal(read("A child is covered until age 25 if in full-time education.").length, 1, "its condition is quoted with it");
// A child's sentence under the policy's own name is read; under another product's name it is not.
const under = (title: string, product: string | null) => printedAgeLimits([`${title}\nPolicy no: FG-70881\n${CHILD}`], product).length;
assert.deepEqual([under("Fennel Group Care", "Fennel Group Care"), under("FENNEL GROUP CARE", "Fennel Group-Care"), under("Fennel Dental", "Fennel Group Care"), under("Fennel Group Care Dental", "Fennel Group Care"), under("Fennel Group Care", null)], [1, 1, 0, 0, 0]);
// The policy's name runs along the top of every page, so it is passed over: the title above it decides, else the no-title rule (Critic).
const named = (text: string, product: string) => printedAgeLimits([text], product).map((l) => l.age);
assert.deepEqual(named("Dental\nFennel Group Care\nCover ends when you reach age 65.", "Fennel Group Care"), []);
assert.deepEqual(named("Death benefit\nWe pay the sum insured.\nCritical illness\nCover ends when you reach age 65.", "Critical Illness"), []);
assert.deepEqual(named("Fennel Group Care\nCover ends when you reach age 65.", "Fennel Group Care"), [], "it may be a section that runs on");
assert.deepEqual(named("Fennel Group Care\nCover under this policy ends at age 65.", "Fennel Group Care"), [65]);
assert.deepEqual(named("When cover ends\nFennel Group Care\nCover ends at age 65.", "Fennel Group Care"), [65]);

const limits = printedAgeLimits([CHILD, ADULT]);
const who = (relationship: string | null, age: number | null) => ageLimitFor(limits, { relationship, age })?.age ?? null;
assert.deepEqual([who("child", 24), who("daughter", 17), who("child", 25), who("child", 26), who("child", null)], [25, 25, 25, null, null]);
assert.deepEqual([who("self", 52), who("spouse", 50), who("self", 66), who(null, 40)], [65, 65, null, 65], "a child's limit is never an adult's");
assert.equal(ageLimitFor(printedAgeLimits([CHILD, "A child is covered until age 21."]), { relationship: "child", age: 10 }), null, "two different limits: nothing is said");
assert.equal(ageLimitFor(printedAgeLimits([CHILD, CHILD.toUpperCase().replace("25TH", "25th")]), { relationship: "child", age: 10 })?.age, 25, "the same sentence twice is one");

const base = { key: "a", name: "Fennel Group Care", insurer: "Fennel Assurance", state: "until", documentIds: ["c"], endsOn: "2027-03-31", endsText: "31 Mar 2027", source: null, daysLeft: 96, startedOn: "2026-04-01", sooner: [], renewal: null, periodTerm: true } as PolicyDate;
const show = (o: Partial<PolicyDate> = {}, dateOfBirth: string | null = "2002-01-14", relationship = "child") =>
  lifeStages({ dates: [{ ...base, ...o }], covers: [], values: [], dateOfBirth, today: dayOf("2026-12-25")!, ageLimits: new Map([["c", limits]]), relationship }).policies[0]!.ageLimit;
assert.equal(show(), CHILD);
assert.equal(show({}, "1974-05-02", "self"), ADULT);
assert.equal(show({}, null), undefined, "no date of birth");
assert.equal(show({ shortTerm: true }), undefined, "a trip");
assert.equal(show({ severalPolicies: true }), undefined, "a file of several policies");
assert.equal(show({ documentIds: ["other"] }), undefined);
assert.equal(show({ endsOn: "2041-05-02", endsText: "2 May 2041", periodTerm: undefined }, "1974-05-02", "self"), undefined, "the policy's own printed end already falls after it");
assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /p\.ageLimit && <p data-testid="life-age-limit">Also printed: &ldquo;\{p\.ageLimit\}&rdquo;<\/p>/);

async function database() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) return "database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)";
  const { query } = await import("@/lib/db/client");
  const { loadAgeLimits } = await import("@/lib/policies/age-limit");
  const account = randomUUID(), other = randomUUID();
  try {
    const policy = async (id: string, texts: string[]) => {
      const m = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Kofi Mensah','child') RETURNING id", [id])).rows[0].id, pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,quarantine_status,document_role) VALUES($1,$2,$3,'Fennel Group Care',$4,$4,'ready','scan_clean','certificate')`, [pid, id, m, `${pid}.pdf`]);
      for (const [i, t] of texts.entries()) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)", [id, pid, i + 1, t]);
      return pid;
    };
    for (const id of [account, other]) await query("INSERT INTO accounts(id,name) VALUES($1,'Test household age limit')", [id]);
    const mine = await policy(account, ["Certificate", `Fennel Group Care\n${CHILD}`]), plain = await policy(account, ["Cover starts on 1 April 2026."]), theirs = await policy(other, [CHILD]);
    const got = await loadAgeLimits(account, [mine, plain, theirs]);
    assert.deepEqual([...got].map(([id, l]) => [id, l.map((x) => x.sentence)]), [[mine, [CHILD]]], "another household's page is never read");
    assert.equal((await loadAgeLimits(account, [])).size, 0);
  } finally {
    for (const id of [account, other]) {
      for (const t of ["policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [id]).catch(() => undefined);
      await query("DELETE FROM accounts WHERE id=$1", [id]).catch(() => undefined);
    }
  }
  return "database part passed";
}
void database().then((m) => { console.log(`age limit: passed; ${m}`); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
