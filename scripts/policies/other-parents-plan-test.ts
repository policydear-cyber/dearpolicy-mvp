/** TE2 round 205: a separated parent whose two children are on the other parent's plan. A letter that names the older child in
 * full once and then by first name ends his cover, with the day to take a plan of his own; the total says whose policy it
 * counts; what a course's plan was paid is quoted; "The club pays the premium for its members." is understood. Made-up people.
 * DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgresql://... tsx scripts/policies/other-parents-plan-test.ts */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedDay } from "@/lib/benefit-table/dates";
import { printedPersonCoverEnds, type CoverEndPerson } from "@/lib/policies/person-cover-end";
import { premiumPayer } from "@/lib/policies/premium-summary";
import { heldOutsideLine } from "@/lib/policies/shared-premium-lines";

let passed = 0; const failures: string[] = [];
const test = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed += 1; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };
const FAMILY: CoverEndPerson[] = [{ id: "mum", names: ["Ingrid Solberg"], relationship: "self" }, { id: "boy", names: ["Mats Bakke"], relationship: "child" }, { id: "girl", names: ["Lina Bakke"], relationship: "child" }];
const BODY = ["Mats Bakke turns 21 on 20 February 2027.", "Mats's cover under this plan will end on 28 February 2027.", "Mats can take a plan of his own without health questions if he applies by 30 April 2027.", "Lina's cover is not affected."];
const read = (body: string[], people = FAMILY) => printedPersonCoverEnds([{ page: 1, text: ["Alder Health", "Policy Number: AF-55713", "Date: 15/12/2026", "Dear Henrik Bakke", ...body].join("\n") }], people, printedDay("26/12/2026")!, { number: "AF-55713", insurer: "Alder Health" }).map((e) => [e.memberId, e.on, e.passed, e.convertBy]);

async function main() {
  const ENDS_ON = [["boy", "2027-02-28", false, "2027-04-30"]];
  const ENDS = [["boy", "2027-02-28", false, "2027-04-30"]];
  await test("a letter that names him in full, then by his first name", () => {
    assert.deepEqual(read(BODY), ENDS);
    assert.deepEqual(read([BODY[0], BODY[1], BODY[3]]), [["boy", "2027-02-28", false, null]]);
    for (const own of ["Mats may apply for a plan of his own by 30 April 2027.", "He can take out his own health plan without medical checks if he applies by 30 April 2027.", "If he applies by 30 April 2027, he can take a plan of his own without health questions.", "Mats can buy a personal plan with no health questions by 30 April 2027."])
      assert.deepEqual(read([BODY[0], BODY[1], own]), ENDS, own);
    for (const own of ["Mats can take a plan of his own within 60 days of that date.", "He may take out a plan of his own without health questions if he applies within 60 days after that date."]) assert.deepEqual(read([BODY[0], BODY[1], own]), [["boy", "2027-02-28", false, "2027-04-29"]], own);
    assert.deepEqual(read(["Mats Bakke's cover under this plan will end on 28 February 2027.", BODY[0], "Mats can take a plan of his own within 60 days of that date."]), [["boy", "2027-02-28", false, null]], "that date may be his birthday");
    assert.deepEqual(read(["Mats Bakke's cover under this plan will end on 28 February 2027.", BODY[2], BODY[3]]), ENDS);
  });
  await test("nothing is ended when the first name may be someone else's, or the letter says more", () => {
    assert.deepEqual(read(BODY.slice(1)), [], "never named in full");
    for (const other of ["Member: Mats Bakke Jr", "Member: Mats Bakke, Junior", "Member: Mats Bakke Lunde"]) assert.deepEqual(read([other, ...BODY.slice(1)]), [], other);
    assert.deepEqual(read(["Member: Mats Bakke", ...BODY.slice(1)]), ENDS_ON);
    assert.deepEqual(read([...BODY, "Mats Lunde will call you."]), []);
    assert.deepEqual(read(BODY, [...FAMILY, { id: "gran", names: ["Mats Solberg"], relationship: "parent" }]), []);
    for (const more of ["Mats can stay on this plan if he is still studying.", "Mats's cover continues while he studies.", "Mats can take a plan of his own unless he moves abroad."]) assert.deepEqual(read([BODY[0], BODY[1], more]), [], more);
    assert.deepEqual(read([BODY[0], BODY[1], "Lina's cover will end on 31 March 2027."]), [], "an end of someone not named in full");
  });
  await test("who pays, said of all the members", () => {
    const of = (l: string) => premiumPayer(`Fern Club Accident Plan\nInsured person: Lina Bakke\nBroken bones: S$500 to S$3,000\n${l}`);
    assert.equal(of("The club pays the premium for its members."), "club"); assert.equal(of("The school pays the premium for all pupils."), "school"); assert.equal(of("The university pays the premiums for all of its students."), "university");
    for (const l of ["The club pays the premium for its members aged 18 and over.", "The club pays the premium for its members and adds it to their fees.", "The club pays the premium for its members. Members repay it in their dues.", "The school pays the premium for all pupils. Parents must then reimburse the school.", "The club pays the premium for its coaches.", "The school pays the premium for all pupils. Parents are billed each term.", "Your employer pays the premium for you."]) assert.equal(of(l), null, l);
  });
  await test("a claim to give back, or nothing to pay, leaves the payer", () => {
    for (const l of ["You must repay any claim paid in error.", "You must refund any overpaid benefit.", "Members contribute nothing.", "Employees will reimburse us for claims they were not entitled to."]) assert.equal(premiumPayer(`Fern Club Accident Plan\nThe club pays the premium for its members.\n${l}`), "club", l);
  });
  await test("the line under the total", () => {
    assert.equal(heldOutsideLine([{ product_name: "A Plan", heldOutside: "held by Henrik Bakke" }, { product_name: "B Plan", heldOutside: "paid by Signe Lunde" }]), "Includes A Plan, held by Henrik Bakke, who isn’t in your family; and B Plan, paid by Signe Lunde, who isn’t in your family.");
    assert.equal(heldOutsideLine([{ product_name: "Alder Family Plan", heldOutside: "held by Henrik Bakke" }, { product_name: "Fern Plan" }]), "Includes Alder Family Plan, held by Henrik Bakke, who isn’t in your family.");
    assert.equal(heldOutsideLine([{ product_name: "Fern Plan" }]), null);
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client");
    const { GET } = await import("@/app/api/premiums/summary/route"), { GET: dates } = await import("@/app/api/policies/dates/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    const words = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household other parent')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      await person("Ingrid Solberg", "self"); const mats = await person("Mats Bakke", "child"), lina = await person("Lina Bakke", "child");
      const paper = async (who: string[], role: string, name: string, number: string, from: string | null, to: string | null, text: string[]) => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,'Alder Health',$4,'Health','a.pdf',gen_random_uuid()::text,'ready',$5,$6,$7,true,95,'scan_clean') RETURNING id`, [id, who[0], name, number, role, from, to])).rows[0].id;
        for (const w of who) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, w]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, ["Alder Health", name, `Policy Number: ${number}`, ...text].join("\n")]);
        return p;
      };
      const plan = await paper([mats, lina], "personal_schedule", "Alder Family Plan", "AF-55713", day(-300), day(64), ["Policyholder: Henrik Bakke", "Insured person: Mats Bakke", "Insured person: Lina Bakke", "Premium: S$210.00 a month"]);
      await query("INSERT INTO premium_records(account_id,family_member_id,policy_id,source_document_id,insurer,product_name,policy_number,amount,currency,frequency) VALUES($1,$2,$3,$3,'Alder Health','Alder Family Plan','AF-55713',210,'SGD','monthly')", [id, mats, plan]);
      await paper([mats], "personal_schedule", "Alder Study Abroad Plan", "AS-90044", day(-100), day(200), ["Insured person: Mats Bakke", "Total premium paid: S$680.00"]);
      await paper([mats], "personal_schedule", "Alder Bike Plan", "AB-1204", day(-100), day(200), ["Insured person: Mats Bakke", "Premium paid: S$12.00 per month"]);
      await paper([mats], "personal_schedule", "Alder Ski Plan", "AK-7719", day(-100), day(200), ["Insured person: Mats Bakke", "Payment frequency: Annual", "Total premium paid: S$96.00"]);
      await paper([mats, lina], "insurer_letter", "Alder Family Plan", "AF-55713", null, null, [`Date: ${words(day(-11))}`, "Dear Henrik Bakke", `Mats Bakke turns 21 on ${words(day(56))}.`, `Mats's cover under this plan will end on ${words(day(64))}.`, `Mats can take a plan of his own without health questions if he applies by ${words(day(125))}.`, "Lina's cover is not affected."]);
      await test("Premiums: whose policy the total counts, and what the course's plan was paid", async () => {
        const r = await GET(new NextRequest("http://localhost/api/premiums/summary")); assert.equal(r.status, 200);
        const p = ((await r.json()).people as { id: string; premiums: { items: { product_name: string; heldOutside?: string }[]; note: string | null } }[]).find((x) => x.id === mats)!.premiums;
        assert.deepEqual(p.items.map((i) => [i.product_name, i.heldOutside]), [["Alder Family Plan", "held by Henrik Bakke"]]);
        // The two left out read alike whichever comes first.
        assert.equal(p.note?.replace("Alder Bike Plan and Alder Ski Plan", "Alder Ski Plan and Alder Bike Plan"), "The total leaves out Alder Ski Plan and Alder Bike Plan: no premium could be confirmed from the documents on file for them. It also leaves out Alder Study Abroad Plan: its document prints “Total premium paid: S$680.00”, which is not a monthly or yearly premium.");
      });
      await test("Home: his cover ends then, hers does not", async () => {
        const of = async (who: string) => ((await (await dates(new NextRequest(`http://localhost/api/policies/dates?member=${who}`))).json()).policies as { name: string; personEnd?: { on: string; convertByText?: string } }[]).find((p) => p.name === "Alder Family Plan")!.personEnd;
        assert.equal((await of(mats))?.on, day(64)); assert.ok((await of(mats))?.convertByText); assert.equal(await of(lina), undefined);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  } else console.log("database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  for (const f of failures) console.log("FAIL", f);
  console.log(`other parent's plan: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
