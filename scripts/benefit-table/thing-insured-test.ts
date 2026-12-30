/** What a home, car or pet plan covers is the thing's: shown for everyone who holds the plan, on Coverage and Benefits (TE2 round 208). The route
 * part runs only with DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL. No model, no network. */
import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { oneThing, thingRow } from "@/lib/benefit-table/thing-insured";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";

let passed = 0; const failures: string[] = [];
async function test(name: string, run: () => void | Promise<void>) { try { await run(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const PEOPLE = ["Noor Aziz", "Hana Aziz"];
type Row = Parameters<typeof thingRow>[0];
const row = (benefit: string, line = `${benefit}: up to S$60,000`, over: Partial<Row> = {}): Row => ({ benefit, section: null, column: null, conditions: [], rowText: line, source: { excerpt: line }, ...over });
const cover = (person: string, over: object = {}) => ({ person, product: "Tern Home Plan", cover: "Contents", plan: null, policyNumber: "TH-1", sumInsured: 60000, source: { excerpt: "Contents: up to S$60,000" }, ...over });
const JOINT = "Insured: Noor Aziz and Hana Aziz";
const thing = (product: string, page = JOINT, covers = PEOPLE.map((p) => cover(p, { product })), named = PEOPLE) => oneThing([{ text: page }], covers, product, named);

async function main() {
  await test("everyday home, car and pet lines", () => {
    for (const b of ["Contents", "Household contents", "Damage to the building", "Building", "Buildings and contents", "Renovation", "Fixtures and fittings", "Alternative accommodation", "Removal of debris"]) assert.equal(thingRow(row(b), "home", PEOPLE), true, b);
    for (const b of ["Own damage", "Windscreen", "Damage to your car", "Loss of or damage to the vehicle"]) assert.equal(thingRow(row(b), "vehicle", PEOPLE), true, b);
    assert.equal(thingRow(row("Vet fees", "Vet fees: S$3,000 per year"), "pet", PEOPLE), true); assert.equal(thingRow(row("Contents"), "vehicle", PEOPLE), false);
    assert.equal(thingRow(row("Contents", undefined, { prevLine: "Insured: Noor Aziz and Hana Aziz", nextLine: "Accidental injury of each person: S$5,000" }), "home", PEOPLE), true);
  });
  await test("a landlord's lost rent, a tenant hurt there and damage your pet does (TE2 round 213)", () => {
    for (const [b, line, kind] of [["Lost rent", "Lost rent: up to S$2,400 a month, for up to 6 months", "home"], ["Loss of rental income", "Loss of rental income: S$2,400 a month", "home"], ["Injury to a tenant", "Injury to a tenant: up to S$1,000,000", "home"], ["Temporary stay elsewhere", "Temporary stay elsewhere: up to S$9,000", "home"], ["Damage your dog causes", "Damage your dog causes: up to S$100,000", "pet"]] as const) assert.equal(thingRow(row(b, line), kind, PEOPLE), true, line);
    for (const [b, line] of [["Lost rent", "Lost rent: up to S$2,400 a month for each owner"], ["Injury to you", "Injury to you: up to S$5,000"], ["Injury to a family member", "Injury to a family member: S$5,000"], ["Lost wages", "Lost wages: up to S$2,400 a month"], ["Injury to a tenant", "Injury to a tenant: up to S$5,000 per person"]] as const) assert.equal(thingRow(row(b, line), "home", PEOPLE), false, line);
  });
  await test("a row about someone hurt costs only itself, above or below Contents (Critic)", () => {
    for (const l of ["Injury to a tenant: up to S$1,000,000", "Injury to a tenant: up to S$5,000 per person", "Injury to visitors: up to S$5,000 per person", "Injury to a guest: up to S$5,000 each person", "Lost rent: up to S$2,400 a month for each owner"]) {
      assert.equal(thing("Tern Home Plan", `${JOINT}\nContents: up to S$60,000\n${l}`), "home", l);
      assert.equal(thingRow(row("Contents", undefined, { nextLine: l }), "home", PEOPLE), true, l); assert.equal(thingRow(row("Contents", undefined, { prevLine: l }), "home", PEOPLE), true, l);
    }
    for (const l of ["Limits for each tenant: S$60,000", "Contents, each person: S$30,000", "Cover for a tenant"]) assert.equal(thingRow(row("Contents", undefined, { prevLine: l }), "home", PEOPLE), false, l);
  });
  await test("a line that says more than its label and one limit is left as it was (Critic on #1630)", () => {
    for (const b of ["Personal accident", "Family personal liability", "Death", "Personal belongings", "Hospital bills", "Contents worn by you", "Home nursing"]) assert.equal(thingRow(row(b), "home", PEOPLE), false, b);
    for (const more of ["for each insured person", "for Hana", "per person", "shared by both", ", half each", "belonging to the policyholder", "of the main applicant", "for your parent's room", "of your domestic helper", "of your son or daughter", "any one individual", "for the first named", "a head", "S$20,000"])
      assert.equal(thingRow(row("Contents", `Contents: up to S$60,000 ${more}`), "home", PEOPLE), false, more);
    assert.equal(thingRow(row("Contents", "Contents (Noor Aziz): up to S$60,000"), "home", PEOPLE), false);
    for (const over of [{ column: "Plan A" }, { section: "Cover for your child" }, { conditions: ["Owned by Noor Aziz only"] }, { nextLine: "for each insured person" }, { prevLine: "Limits for each insured person" }, { prevLine: "Your spouse" }]) assert.equal(thingRow(row("Contents", undefined, over), "home", PEOPLE), false, JSON.stringify(over));
  });
  await test("only a plan for one home, car or pet, the same for everyone it names (Critic on #1630)", () => {
    for (const [p, want] of [["Tern Home Plan", "home"], ["Quill Home Contents", "home"], ["Fern Motor", "vehicle"], ["Willow Pet Care", "pet"]]) assert.equal(thing(p), want, p);
    for (const p of ["TravelEasy Plus", "TravelCare Family", "Global Explorer Protect", "Voyager Shield", "Willow Family Plan", "Fern Yearly Trips", "Fern Holidays Home and Away", "Tern Home Loan Life", "Tern Joint Home Loan Term Life", "Fern Car and Home"]) assert.equal(thing(p, JOINT, PEOPLE.map((x) => cover(x, { product: p, cover: "Medical expenses" }))), null, p);
    const page = JOINT + "\nAddress of property: 1 Palm Road\nContents: up to S$60,000"; assert.equal(thing("Tern Home Plan", page), "home"); assert.equal(thing("Tern Home Plan", `${page}\nAddress of property: 9 Fern Lane`), null);
    assert.equal(thing("Fern Motor", JOINT + "\nVehicle SGA1234B\nVehicle SGB5678C"), null); assert.equal(thing("Willow Pet Care", JOINT + "\nPet: Milo\nPet: Coco"), null);
    for (const over of [{ policyNumber: "TH-2" }, { sumInsured: 90000 }, { source: { excerpt: "Renovations: S$90,000" } }]) assert.equal(thing("Tern Home Plan", JOINT, [cover(PEOPLE[0]), cover(PEOPLE[1], over)]), null, JSON.stringify(over));
    // Neither name says what it covers, the paper's own line does (TE2 round 221).
    const drive = (kind: string) => thing("Moss Drive Plan", `Moss Drive Plan\n${kind}\n${JOINT}`, PEOPLE.map((x) => cover(x, { product: "Moss Drive Plan", cover: "Own damage" })));
    for (const l of ["Motor", "Private Car Insurance", "Type of policy: Motor", "MOTOR INSURANCE SCHEDULE"]) assert.equal(drive(l), "vehicle", l);
    assert.equal(thing("Moss Drive Plan", `Moss Drive Plan\nMotor\n${JOINT}`, PEOPLE.map((x) => cover(x, { product: "Moss Drive Plan", cover: "Third party property damage" }))), "vehicle");
    for (const l of ["Travel", "", "Rental car excess", "Motor accidents are not covered", "Car: S$500", "Motor\nHome"]) assert.equal(drive(l), null, l);
    assert.equal(thing("Tern Home Plan", "", undefined, [...PEOPLE, "Omar Aziz"]), null, "someone named with no cover"); assert.equal(thing("Tern Home Plan", JOINT, [cover(PEOPLE[0])], [PEOPLE[0]]), null, "one person's plan is read as before");
  });
  await test("only with proof that they share it, and no line that works by person (Critic on #1630, second round)", () => {
    const own = "Own damage: up to S$80,000";
    for (const joint of [JOINT, "Insured persons: Noor Aziz, Hana Aziz", "Insured: Noor Aziz\nHana Aziz", "Insured: Noor Aziz\nInsured: Hana Aziz", "Policyholder: Noor Aziz\nInsured: Hana Aziz and Noor Aziz", "Policyholder: Noor Aziz\nInsured person: Hana Aziz\nInsured person: Noor Aziz", `${JOINT}\nDear Noor Aziz,`, "Insured person: Noor Aziz, born 2 May 1984\nInsured person: Hana Aziz, born 11/03/1986", "Insured: Noor Aziz (NRIC S1234567A)\nHana Aziz (age 40)", `${JOINT}\nPremium payer: Noor Aziz\nGIRO account holder: Hana Aziz\nSigned for by Noor Aziz`, `${JOINT}\nYou each own half of the property.`]) assert.equal(thing("Fern Motor", `${joint}\n${own}`), "vehicle", joint);
    for (const apart of ["", own, `${JOINT}\nSGA1234B Toyota Corolla, Noor Aziz\n${own}\nSGB5678C Honda Jazz, Hana Aziz`, `${JOINT}\n1. Toyota Corolla SGA1234B, insured Noor Aziz\n${own}\n2. Honda Jazz SGB5678C, insured Hana Aziz`, `Insured: Noor Aziz\n${own}\nInsured: Hana Aziz`, `${JOINT}\nHana's cover starts on 1 May 2026`]) assert.equal(thing("Fern Motor", apart), null, apart);
    for (const l of ["All limits are for each insured person.", "The limits above apply to each insured person separately.", "Limits for each insured person", "Each co-owner is paid half of any claim.", "You each own half of the property and are paid half.", "Hana Aziz rents the top floor.", "Limits per person: S$60,000", "Each insured person: up to S$60,000", "Maximum for each insured person: S$60,000", "Contents, each person: S$30,000", "The most we pay per person: S$30,000", "Claims limit for each owner: S$30,000", "Payout to each owner: S$30,000", "Vehicles insured: SGA1234B, SGB5678C", "Second car: SGB5678C", "Pets: Milo and Coco", "Risk address 1: 1 Palm Road\nRisk address 2: 9 Fern Lane"]) assert.equal(thing("Tern Home Plan", `${JOINT}\n\n${l}`), null, l);
    assert.equal(thing("Tern Home Plan", `${JOINT}\nAccidental injury, each person: S$5,000`), "home");
    assert.equal(thingRow(row("Contents", undefined, { nextLine: "Only while the home is lived in." }), "home", PEOPLE), false);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) console.log("things insured: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const { query } = await import("@/lib/db/client"), { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    const { GET: coverage } = await import("@/app/api/benefit-table/route"), { GET: schedule } = await import("@/app/api/benefits/route");
    const plan = async (product: string, kind: string, rows: [string, number, string][], more = "", stored: "fixed" | "none" = "fixed") => {
      const id = randomUUID(), user = randomUUID(), pid = randomUUID(), number = "TH-4418-2", cover = rows[0][0], sum = rows[0][1];
      Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: id, DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household things insured')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const members: string[] = [];
      for (const [i, name] of PEOPLE.entries()) members.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, i ? "sibling" : "self"])).rows[0].id);
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority)
        VALUES($1,$2,$3,$4,'Tern General',$5,$6,$7,$7,'ready','scan_clean',true,'personal_schedule',95)`, [pid, id, members[0], product, number, kind, `${pid}.pdf`]);
      for (const m of members) {
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
        await query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified) VALUES($1,$2,$3,$4,$5,'SGD',$6,1,$7,true,true)", [id, pid, m, kind, sum, product, rows[0][2]]);
      }
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, `Policy Schedule\n${product}\nPolicy no. ${number}\nInsured: ${PEOPLE.join(" and ")}\n${rows.map((r) => r[2]).join("\n")}${more}`]);
      const document = { document: { kind: "personal_proof", product, insurer: "Tern General", namedPeople: PEOPLE, plan: null, periodFrom: null, periodTo: null },
        covers: PEOPLE.map((person) => ({ person, product, cover, plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: rows[0][2] })),
        benefits: rows.map((r, i) => ({ section: null, column: null, benefit: r[0], pays: "up_to", value: r[1], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: r[2], _link: i })) };
      await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      for (const r of rows) await query("INSERT INTO policy_benefits(account_id,policy_id,benefit_name,formula_kind,formula_value,currency,source_page,quote) VALUES($1,$2,$3,$6,$4,'SGD',1,$5)", [id, pid, r[0], stored === "none" ? null : r[1], r[2], stored]);
      await query("INSERT INTO benefit_links(account_id,section_key,cover_key,why,chosen_by) VALUES($1,$2,$3,'test','model')", [id, sectionKeyOf(pid, { section: null, column: null }), coverKeyOf({ product, cover, plan: null, riderOf: null })]);
      const data = await (await coverage(new NextRequest("http://localhost/api/benefit-table"))).json() as BenefitTableData;
      const listed = await Promise.all(members.map(async (m) => ((await (await schedule(new NextRequest(`http://localhost/api/benefits?familyMemberId=${m}`))).json()) as { benefits: { benefitName: string }[] }).benefits.map((b) => b.benefitName).sort()));
      return { shown: PEOPLE.map((name) => data.people.find((p) => p.name === name)?.rows.map((x) => x.benefit).sort() ?? []), listed, page: renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
    };
    await test("a joint home plan: building and contents stand for both owners, with no doubt whose they are", async () => {
      for (const stored of ["fixed", "none"] as const) {
      const { shown, listed, page } = await plan("Tern Home Plan", "Home", [["Damage to the building", 400000, "Damage to the building: up to S$400,000"], ["Contents", 60000, "Contents: up to S$60,000"]], "", stored);
      assert.deepEqual(shown, Array(2).fill(["Contents", "Damage to the building"])); assert.deepEqual(listed, shown);
      assert.doesNotMatch(page, /may be for|couldn’t tell/); assert.match(page, /Shared with Hana Aziz\. These amounts are for the home, not for each person\./);
      }
    });
    await test("control: two cars in one file, and a limit for each person below the line, are as before (Critic on #1630)", async () => {
      const cars = await plan("Tern Motor", "Motor", [["Third party liability", 500000, "Third party liability: up to S$500,000"], ["Own damage", 80000, "Own damage: up to S$80,000"]], "\nSGA1234B Toyota Corolla, Noor Aziz\nSGB5678C Honda Jazz, Hana Aziz");
      assert.deepEqual(cars.shown, Array(2).fill(["Third party liability"])); assert.doesNotMatch(cars.page, /not for each person/);
      const each = await plan("Tern Home Plan", "Home", [["Damage to the building", 400000, "Damage to the building: up to S$400,000"], ["Contents", 60000, "Contents: up to S$60,000"]], "\nfor each insured person");
      assert.deepEqual(each.shown, Array(2).fill(["Damage to the building"])); assert.match(each.page, /also prints Contents\. We couldn’t tell who it is for/);
    });
    await test("control: a benefit for a person on the same plan is still no one's, and keeps the doubt", async () => {
      const { shown, page } = await plan("Tern Home Plan", "Home", [["Damage to the building", 400000, "Damage to the building: up to S$400,000"], ["Accidental injury at home", 20000, "Accidental injury at home: up to S$20,000"]]);
      assert.deepEqual(shown, Array(2).fill(["Damage to the building"])); assert.match(page, /We couldn’t tell who it is for/);
    });
  }
  console.log(`things insured: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
