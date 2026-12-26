/** Cover through work: the sentence saying it stops with the job is quoted on Home and Life stages, and Premiums asks for no
 * upload the employee can't have; a person whose document couldn't be read is told so on Life stages (TE2 round 172).
 * Invented names; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:work-cover-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { jobEndOf, printedJobEnds } from "@/lib/policies/ends-with-job";
import { lifeStages } from "@/lib/policies/life-stages";
import { asksToUpload } from "@/lib/policies/left-out-upload";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { personNotRead } from "@/lib/format/home-view";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const CERT = ["Certificate of Insurance", "Alder Group Benefits", "Alder Staff Care", "Policy Number: AG-55120", "Employer: Brightwater Tiles Pte Ltd", "Employee: Lena Okoro", "Insured person: Lena Okoro"];
const ends = (...lines: string[]) => printedJobEnds([[...CERT, ...lines].join("\n")], ["Alder Staff Care", "Alder Group Benefits"]);
const SAID = "Cover ends on your last day of work.";

async function main() {
  await test("cover that stops with the job is quoted whole", () => {
    for (const s of [SAID, "Your cover under this policy ends when you leave the company.", "Cover will cease on the employee's last day of service.", "Coverage terminates on termination of employment.", "This cover ends 30 days after your last day of work.",
      "Your cover stops when your employment ends or when the policy ends, whichever is earlier.", "You are covered until your last day of employment.", "You are covered only while you are employed by the company.", "Insurance cover ends if you resign.",
      "Cover ends at the end of the month in which you leave your employer.", "Your cover ends on the date you cease to be employed.", "Your insurance ends when your employment ends.", "Your cover under this plan ends on the last day of your employment.", "If you leave the company, your cover ends on the same day.", "When your employment ends, your cover stops.", "If your employment with the company ends, your cover will end immediately.", "Once the employee’s service ends, cover ceases.", "Once you stop working for the company, you are no longer covered.", "Cover ends at the earlier of 31/12/2026 or your last day of work.", "All cover under this plan will automatically end once you are no longer employed by the employer."]) assert.deepEqual(ends("Death while employed: S$100,000", s), [s], s);
    assert.deepEqual(ends("Cover ends on your last\nday of work."), [SAID], "a wrapped line");
    assert.deepEqual(ends("When cover ends", SAID), [SAID], "under a title about the whole policy");
  });
  await test("anything about one part, another person or no job says nothing", () => {
    for (const s of ["Dental cover ends on your last day of work.", "Cover for your spouse ends on your last day of work.", "Cover ends on 31/12/2026.", "Cover does not end on your last day of work.", "Cover ends when your helper leaves your employment.",
      "Cover ends on the last day of the policy year.", "Your premium cover ends when you leave the company.", "Cover ends when you leave Singapore.", "If you leave Singapore, your cover ends on the same day.", "If you leave the company, your dental cover ends on the same day.", "If you leave the company, your cover ends on the same day only for dental care.", "If your spouse leaves the company, your cover ends on the same day.", "If you leave the company, your cover does not end.", "Your travel insurance ends when your employment ends.", "Cover ends on the last day of your holiday.", "Your cover continues when you leave the company.", "Cover ends on your last day of work except for claims already made.",
      "Cover ends on your last day of work"]) assert.deepEqual(ends(s), [], s);
    assert.deepEqual(ends("Dental treatment", SAID), [], "under a benefit's title");
  });
  await test("a benefit's section or a sentence that changes it is not lost (Critic)", () => {
    for (const lines of [["Section 4: Hospital cash", SAID], ["Personal accident", "When cover ends", SAID], [SAID, "However, you may keep it by paying the premium yourself."], [SAID, "This does not apply if you retire."], [SAID, "If you retire, cover continues to age 70."]]) assert.deepEqual(ends(...lines), [], lines.join(" / "));
    assert.deepEqual(printedJobEnds(["Dental plan\nWe pay for scaling.", SAID]), [], "a section that runs on");
    assert.deepEqual(printedJobEnds(["Personal accident\nWe pay S$500.", "When cover ends\n" + SAID]), []);
    for (const lines of [["Hospital bills: up to S$60,000 each year", SAID, "Claims: call us."], ["Section 5: When cover ends", SAID], ["Your plan", "When cover ends", SAID, "Keep this certificate safe."]]) assert.deepEqual(ends(...lines), [SAID], lines.join(" / "));
  });
  await test("a second sentence that also ends it is no change to the first", () => {
    assert.deepEqual(ends(SAID, "If you leave the company, your cover ends on the same day."), [SAID, "If you leave the company, your cover ends on the same day."]);
  });
  await test("two papers that differ say nothing; two that agree say it once", () => {
    const other = "Your cover ends when you leave the company.";
    assert.equal(jobEndOf([[SAID], [other]]), null); assert.equal(jobEndOf([[SAID], []]), SAID); assert.equal(jobEndOf([[SAID, other], [other]]), other); assert.equal(jobEndOf([]), null);
  });
  await test("both pages show it, and a policy printing only that is not one with nothing to show", () => {
    const date = (key: string, more: object) => ({ key, name: key, insurer: null, state: "no_date", endsOn: null, documentIds: [key], ...more }) as unknown as PolicyDate;
    const out = lifeStages({ dates: [date("Alder Staff Care", { endsWithJob: SAID }), date("Alder Term", {})], covers: [], values: [], dateOfBirth: null, today: dayOf("2026-12-25")! });
    assert.deepEqual([out.policies.map((p) => [p.name, p.endsWithJob]), out.noDates], [[["Alder Staff Care", SAID]], ["Alder Term"]]);
    assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /data-testid="life-job-end">Also printed: &ldquo;\{p\.endsWithJob\}&rdquo;/);
    assert.match(readFileSync("components/home-policy-dates.tsx", "utf8"), /data-testid="home-date-job-end">Also printed: &ldquo;\{p\.endsWithJob\}&rdquo;/);
  });
  await test("Life stages says a person's document couldn't be read, never that nothing is on file", () => {
    assert.equal(personNotRead("Ola", 1, 1, 0, true, true)!.title, "Ola’s document couldn’t be read.");
    const page = readFileSync("app/life-stages/page.tsx", "utf8"), route = readFileSync("app/api/policies/life-stages/route.ts", "utf8");
    assert.ok(page.indexOf(": notRead ? <span data-testid=\"life-not-read\"") > 0 && page.indexOf(": notRead ? <span") < page.indexOf("<>No policies on file for"));
    assert.match(route, /!stages\.policies\.length && !onFile \? await notFullyRead\(ctx\.householdId, loaded\.memberId\)/);
  });
  const db = await database();
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`PASS work cover (${passed}); ${db}`);
  process.exit(0);
}

async function database(): Promise<string> {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) return "database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)";
  const { query } = await import("@/lib/db/client");
  const { loadPolicyDates } = await import("@/lib/policies/policy-dates-load");
  const { countedPremiums } = await import("@/lib/policies/counted-premiums");
  const { notFullyRead } = await import("@/lib/policies/not-fully-read");
  const iso = (days: number) => new Date(Date.now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
  const account = randomUUID();
  try {
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household work cover')", [account]);
    const person = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'other') RETURNING id", [account, name])).rows[0].id;
    const add = async (member: string, text: string | null, name: string, number: string) => {
      const id = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date)
        VALUES($1,$2,$3,$4,'Alder Group Benefits',$5,'Hospitalisation',$6,$6,$7,'scan_clean',$8,$9,95,$10,$11)`, [id, account, member, name, number, `${id}.pdf`, text ? "ready" : "failed", !!text, text ? "certificate" : null, text ? iso(-200) : null, text ? iso(100) : null]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, member, account]);
      if (text) await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
    };
    const lena = await person("Lena Okoro"), ola = await person("Ola Okoro"), sam = await person("Sam Okoro");
    await add(lena, [...CERT, "Hospital bills: up to S$60,000 each year", SAID].join("\n"), "Alder Staff Care", "AG-55120");
    await add(sam, "Certificate of Insurance\nAlder Health\nPolicy Number: AH-77310\nInsured person: Sam Okoro\nHospital bills: up to S$60,000 each year", "Alder Health", "AH-77310");
    await add(ola, null, "Unread", "");
    const premiums = (id: string, name: string) => countedPremiums(account, { id, display_name: name, preferred_name: null, relationship: "other" }, null, {}, new Set());
    await test("database: the sentence is on the policy's dates", async () => {
      assert.deepEqual((await loadPolicyDates(account, lena)).policies.map((p) => [p.state, p.endsWithJob]), [["until", SAID]]);
      assert.deepEqual((await loadPolicyDates(account, sam)).policies.map((p) => p.endsWithJob), [undefined]);
    });
    await test("database: work cover is named as left out with no upload asked for; a personal policy still asks", async () => {
      const work = await premiums(lena, "Lena Okoro"), own = await premiums(sam, "Sam Okoro");
      assert.deepEqual(work.missing, ["Alder Staff Care"]); assert.match(work.note ?? "", /Alder Staff Care/); assert.equal(asksToUpload(work), false);
      assert.deepEqual(own.missing, ["Alder Health"]); assert.equal(asksToUpload(own), true);
    });
    await test("database: the unread document is counted for its person", async () => {
      const r = await notFullyRead(account, ola); assert.deepEqual([r.count, r.neverRead], [1, 1]);
    });
    return "database part ran";
  } finally {
    for (const t of ["policy_pages", "policy_members", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [account]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [account]).catch(() => undefined);
  }
}
void main();
