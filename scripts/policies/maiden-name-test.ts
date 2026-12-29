/** A newly married couple (TE2 round 215): two plans that still print the wife's old name wait for "Whose document is this?", so
 * their kinds of cover are not called gaps on her Home. The rules first, then Home on local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:maiden-name-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { homeGaps, waitingWords } from "@/components/home-not-found";
import { mayBeTheirs, printedKinds } from "@/lib/home/waiting-kinds";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; console.log("ok -", name); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  const ros = { id: "r", display_name: "Rosalind Achterberg" }, cas = { id: "c", display_name: "Casper Achterberg" }, family = [ros, cas];
  await test("whose an unlinked document may be", () => {
    const may = (names: string[], who = ros, here = false, upload_choice: string | null = null) => mayBeTheirs({ id: "d", names, upload_choice }, who, family, here);
    assert.equal(may(["Rosalind Pym"]), true); assert.equal(may(["Rosalind Pym"], cas, true), false, "her question, wherever Home opens");
    assert.equal(may(["Theo Achterberg"]), true); assert.equal(may(["Theo Achterberg"], cas), true);
    assert.equal(may(["Lim Kok Seng"]), false); assert.equal(may(["Lim Kok Seng"], ros, true), true, "asked on the Home the household opens on");
    assert.equal(may([]), false); assert.equal(may([], ros, true), true);
    assert.equal(may(["Rosalind Pym"], ros, true, "c"), false, "chosen for the other at upload"); assert.equal(may([], cas, false, "c"), true);
  });
  await test("the main kinds a document prints", () => {
    assert.deepEqual(printedKinds("Health", ["Hospital and surgical bills", "Dental check-up"]), ["Hospitalisation"]);
    assert.deepEqual(printedKinds("Term Life", ["Death benefit", "Waiver of premium on total permanent disability"]), ["Death"]);
    assert.deepEqual(printedKinds("Life", ["Death benefit", "Total permanent disability", "Critical illness"]), ["Death", "Critical Illness", "Total Permanent Disability"]);
    assert.deepEqual(printedKinds("Travel", ["Medical bills overseas in hospital", "Accidental death"]), ["Travel"], "a trip's hospital bills are travel cover");
    assert.deepEqual(printedKinds("Motor", ["Personal accident to driver"]), []); assert.deepEqual(printedKinds(null, []), []);
  });
  await test("Home's gaps leave those kinds out and name the document", () => {
    const rows = [{ category: "Travel", status: "covered" }, { category: "Hospitalisation", status: "not_covered", waitingIn: ["Sable Single Hospital Plan"] }, { category: "Death", status: "not_covered", waitingIn: ["Mallow Term Life Plan"] }];
    const g = homeGaps(rows); assert.deepEqual(g.waiting, [{ category: "Hospitalisation", titles: ["Sable Single Hospital Plan"] }, { category: "Death", titles: ["Mallow Term Life Plan"] }]);
    assert.deepEqual(g.missing, ["Critical Illness", "Total Permanent Disability", "Personal Accident", "Disability Income"]);
    assert.equal(homeGaps(rows, "child", true).waiting?.some((w) => w.category === "Death"), false, "never said to a child");
    assert.equal(homeGaps([{ category: "Death", status: "covered", waitingIn: ["X"] }]).waiting, undefined);
    assert.equal(waitingWords(["Mallow Term Life Plan"]), "Found in Mallow Term Life Plan, which is not linked to anyone yet:"); assert.equal(waitingWords(["A", "B"]), "Found in A and B, which are not linked to anyone yet:");
  });

  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { query } = await import("@/lib/db/client"), { GET: homeOf } = await import("@/app/api/dashboard/route");
    const id = randomUUID(), user = randomUUID();
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
    const day = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household maiden name')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const rosalind = await person("Rosalind Achterberg", "self"), casper = await person("Casper Achterberg", "spouse");
      const paper = async (product: string, type: string, name: string, benefits: string[], to: string, linked: string[], role = "personal_schedule") => {
        const p = (await query<{ id: string }>(`INSERT INTO policies(account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,document_role,effective_date,renewal_or_expiry_date,personal_coverage_confirmed,document_authority,quarantine_status)
          VALUES($1,$2,$3,'Sable Health',$4,$5,'a.pdf',gen_random_uuid()::text,'ready',$6,$7,$8,true,95,'scan_clean') RETURNING id`, [id, rosalind, product, `SS-${product.length}-${benefits.length}4402`, type, role, day(-100), to])).rows[0].id;
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, [product, `Insured person: ${name}`, ...benefits].join("\n")]);
        await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version) VALUES($1,$2,$3,'m','v')", [p, id, JSON.stringify({ document: { benefits: benefits.map((benefit) => ({ benefit })) } })]);
        for (const m of linked) await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'upload') ON CONFLICT DO NOTHING", [id, p, m]);
        if (!linked.length) await query("INSERT INTO policy_detected_people(account_id,policy_id,detected_name) VALUES($1,$2,$3)", [id, p, name]);
        return p;
      };
      await paper("Tidal Single Trip Plan", "Travel", "Rosalind Achterberg", ["Trip cancellation"], day(60), [rosalind, casper]);
      const hospital = await paper("Sable Single Hospital Plan", "Health", "Rosalind Pym", ["Hospital and surgical bills"], day(200), []);
      await paper("Mallow Term Life Plan", "Life", "Rosalind Pym", ["Death benefit"], day(9000), []);
      await paper("Old Illness Plan", "Critical Illness", "Rosalind Pym", ["Critical illness"], day(-5), []);
      await paper("Reef Accident Guide", "Personal Accident", "Rosalind Pym", ["Accidental death"], day(300), [], "policy_wording");
      const waiting = async (m: string) => { const r = await homeOf(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${m}`)); assert.equal(r.status, 200); return Object.fromEntries(((await r.json()) as { coverages: { category: string; status: string; waitingIn?: string[] }[] }).coverages.filter((c) => c.waitingIn).map((c) => [c.category, [c.status, ...c.waitingIn!]])); };
      await test("her Home names the two plans; not one that has ended, nor a wording; his Home none", async () => {
        assert.deepEqual(await waiting(rosalind), { Hospitalisation: ["not_covered", "Sable Single Hospital Plan"], Death: ["not_covered", "Mallow Term Life Plan"] });
        assert.deepEqual(await waiting(casper), {});
      });
      await test("the letter that adds her to his home plan is on her Home until a schedule of it names her", async () => {
        const said = `As you asked, we have added Rosalind Achterberg to your home plan from ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${day(6)}T00:00:00Z`))}.`;
        const home = await paper("Quill Home Contents Plan", "Home", "Casper Achterberg", ["Contents", "Ring"], day(300), [casper]);
        const letter = await paper("Quill Home Contents Plan", "Home", "Casper Achterberg", ["Contents", "Ring"], day(300), [casper, rosalind], "insurer_letter");
        await query("UPDATE policy_pages SET text=$3 WHERE account_id=$1 AND policy_id=$2", [id, letter, ["A change to your home plan", "Quill General", "Dear Casper Achterberg,", said, "There is no extra premium."].join("\n")]);
        const asks = async (m: string) => (await (await homeOf(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${m}`))).json() as { letterAsks: { sentence: string; to?: string }[] }).letterAsks.map((a) => [a.sentence, a.to]);
        assert.deepEqual(await asks(rosalind), [[said, "Casper Achterberg"]]); assert.deepEqual(await asks(casper), []);
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'user_declared')", [id, home, rosalind]);
        assert.deepEqual(await asks(rosalind), []);
      });
      await test("once linked to her it waits no more", async () => {
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'user_declared')", [id, hospital, rosalind]);
        assert.deepEqual(Object.keys(await waiting(rosalind)), ["Death"]);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  }
  console.log(`maiden name: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(f);
  process.exit(failures.length ? 1 : 0);
}
void main();
