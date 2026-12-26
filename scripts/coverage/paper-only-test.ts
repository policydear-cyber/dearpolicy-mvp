/** What Home says from receipts, claim letters and confirmation e-mails (TE2 round 186): a kind of cover known only from a
 * receipt or welcome letter is no gap and no cover, a trip not yet begun is not "Covered", and the day the hospital is to be
 * paid by is said. Invented names; the database part runs only against a disposable local PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s coverage:paper-only-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { HomeNotFound, homeGaps, paperWords } from "@/components/home-not-found";
import { plainKind } from "@/lib/coverage/paper-only";
import { datedStarts, type StartDocument } from "@/lib/coverage/not-started";
import { hospitalAskOf } from "@/lib/policies/hospital-pay";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const TODAY = dayOf("2026-12-25")!;
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

async function main() {
  await test("a printed type that is nothing but one main kind", () => {
    for (const [t, k] of [["Hospitalisation", "Hospitalisation"], ["Hospital and Surgical Insurance", "Hospitalisation"], ["Critical Illness", "Critical Illness"], ["Term Life", "Death"], ["Whole Life Insurance", "Death"], ["Personal Accident", "Personal Accident"], ["Travel", "Travel"], ["Disability Income", "Disability Income"], ["TPD", "Total Permanent Disability"]]) assert.equal(plainKind(t), k, t);
    for (const t of ["Hospital Cash", "Travel and Personal Accident", "Early Critical Illness", "Motor", "Life with Critical Illness", "Home Protection", "Investment-linked", "Health", "", null]) assert.equal(plainKind(t), null, String(t));
  });
  await test("Home: named with its paper, never a gap and never covered", () => {
    const g = homeGaps([{ category: "Hospitalisation", status: "not_covered", paperOnly: [{ papers: ["a receipt"], title: "Harbour Shield" }] }, { category: "Death", status: "covered", paperOnly: [{ papers: ["a receipt"], title: "Old Term" }] }]);
    assert.ok(!g.missing.includes("Hospitalisation")); assert.deepEqual(g.paperOnly, [{ category: "Hospitalisation", papers: ["a receipt"], title: "Harbour Shield" }]);
    const text = renderToStaticMarkup(createElement(HomeNotFound, { ...g, memberId: "m", name: "Nadia" })).replace(/<[^>]+>/g, "|");
    assert.match(text, /A receipt is on file for Harbour Shield, but not its schedule, which would show what it covers:/); assert.doesNotMatch(text, /Old Term|[Cc]overed|[Oo]nly a/);
    assert.equal(paperWords({ papers: ["a receipt", "a welcome letter"], title: "X" }), "A receipt and a welcome letter are on file for X, but not its schedule, which would show what it covers:");
  });
  await test("a person with no card at all still sees the paper that names their cover (TE2 round 192 #2)", () => {
    assert.ok(readFileSync("app/page.tsx", "utf8").includes("!covered.length&&!data?.reading&&<HomeNotFound missing={[]} paperOnly={homeGaps(data?.coverages??[]).paperOnly}"));
    const only = homeGaps([{ category: "Hospitalisation", status: "not_covered", paperOnly: [{ papers: ["a renewal notice"], title: "Harbour Shield" }] }, { category: "Death", status: "not_covered" }]).paperOnly;
    const text = renderToStaticMarkup(createElement(HomeNotFound, { missing: [], paperOnly: only, memberId: "m", name: "Nadia" })).replace(/<[^>]+>/g, "|");
    assert.match(text, /A renewal notice is on file for Harbour Shield, but not its schedule/); assert.doesNotMatch(text, /No cover of these kinds|Death/);
    assert.equal(renderToStaticMarkup(createElement(HomeNotFound, { missing: [], paperOnly: undefined, memberId: "m", name: "Nadia" })), "");
  });
  await test("a national scheme has no schedule, so none is asked for (TE2 round 191)", () => {
    const g = homeGaps([{ category: "Hospitalisation", status: "not_covered", paperOnly: [{ papers: ["a renewal notice"], title: "MediShield Life", scheme: true }] }]);
    assert.ok(!g.missing.includes("Hospitalisation"));
    assert.equal(paperWords(g.paperOnly![0]), "A renewal notice is on file for MediShield Life, but it doesn\u2019t show what it covers:");
    assert.equal(paperWords({ papers: ["a receipt", "a statement"], title: "MediShield Life", scheme: true }), "A receipt and a statement are on file for MediShield Life, but they don\u2019t show what it covers:");
  });
  const trip = (text: string, over: Partial<StartDocument> = {}): string | null => { const d: StartDocument = { id: "t", document_role: null, effective_date: "2027-01-05", policy_number: "HF-ST-1", period_text: text, ...over }; return datedStarts([d], [d], TODAY).get("t") ?? null; };
  const MAIL = "Thank you for buying your travel policy. You are covered for this trip.\nPeriod of cover: 05/01/2027 to 19/01/2027";
  await test("a confirmation that prints the cover's own period dates it", () => {
    for (const t of [MAIL, MAIL.replace("Period of cover", "Travel dates"), MAIL.replace("Period of cover: 05/01/2027 to", "Trip period: from 5 January 2027 until")]) assert.equal(trip(t), "2027-01-05", t);
    assert.equal(trip(MAIL, { document_role: "welcome_letter" }), "2027-01-05");
    for (const t of [MAIL.replace("Period of cover", "Next payment period"), `${MAIL}\nThis renews your annual plan.`, "Your cover starts on 05/01/2027.", MAIL.replace("05/01/2027", "04/01/2027"), `${MAIL}\nPolicy period: 01/01/2026 to 31/12/2026`]) assert.equal(trip(t), null, t);
    for (const role of ["renewal_statement", "insurer_letter", "premium_receipt", "policy_wording"]) assert.equal(trip(MAIL, { document_role: role }), null, role);
    const d: StartDocument = { id: "t", document_role: null, effective_date: "2027-01-05", policy_number: "HF-ST-1", period_text: MAIL }; assert.equal(datedStarts([d], [d, { id: "s", document_role: "personal_schedule", effective_date: "2026-01-01", policy_number: "HF-ST-1" }], TODAY).get("t"), null, "a schedule in force");
  });
  const HEAD = "Harbour Health\nPolicy Number: HH-SP-1\nDate: 14/12/2026\nDear Nadia Haddad,\nYour claim for your stay from 02/11/2026 to 04/11/2026 is approved.\nWe have paid S$3,180.00 to the hospital.\n";
  const ask = (s: string) => { const a = hospitalAskOf([{ text: HEAD + s }], TODAY); return a ? `${a.payee} ${a.before ? "before" : "by"} ${dayText(a.day)}` : null; };
  await test("the day the hospital is to be paid by", () => {
    for (const s of ["You need to pay the hospital S$1,500.00 yourself.\nPlease pay the hospital by 08/01/2027.", "Please pay S$1,500.00 to the hospital by 08/01/2027.", "Your share of the bill is S$1,500.00. Please pay the hospital by 08/01/2027.", "You must pay your share of S$1,500.00 directly to the hospital by 8 January 2027.", "Please settle the balance with the hospital by 08/01/2027.", "You will need to pay the hospital the remaining balance by Friday, 8 January 2027."]) assert.equal(ask(s), "hospital by 8 Jan 2027", s);
    for (const s of ["We have paid S$2,000.00 to the hospital on your behalf. Please pay the hospital S$1,500.00 by 08/01/2027.", "Your claim has been paid. Please pay S$1,500.00 to the hospital by 08/01/2027."]) assert.equal(ask(s), "hospital by 8 Jan 2027", s);
    assert.equal(ask("We have paid the whole bill on your behalf. Please pay the hospital by 08/01/2027."), null);
    assert.equal(ask("Please pay the clinic S$80.00 before 08/01/2027."), "clinic before 8 Jan 2027");
    for (const s of ["Please pay the hospital by 08/12/2026.", "We will pay the hospital by 08/01/2027.", "You do not need to pay the hospital by 08/01/2027.", "Please pay the hospital by 08/01/2027. You have paid this bill in full.", "Please pay the hospital by 08/01/2027. Your employer will pay your share.", "If you choose a private room, please pay the hospital by 08/01/2027.", "Please pay the hospital by 08/01/2027. You now have until 08/02/2027.", "Please pay the hospital by 08/01/2027. We will reimburse you.", "Your share is S$1,500.00.", "If your claim is declined:\nPlease pay the hospital by 08/01/2027.", "For stays without a guarantee letter\nPlease pay the hospital by 08/01/2027.", "Your deductible is covered by your rider.\nPlease pay the hospital by 08/01/2027."]) assert.equal(ask(s), null, s);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const { GET: home } = await import("@/app/api/dashboard/route");
    const accounts: string[] = [], day = (n: number) => dayText(dayOf(new Date().toISOString().slice(0, 10))! + n), iso = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const household = async () => {
      const id = randomUUID(), user = randomUUID(); accounts.push(id); Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: user });
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household papers')", [id]); await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id;
      const nadia = await person("Nadia Haddad", "self"), omar = await person("Omar Haddad", "spouse");
      const doc = async (role: string | null, o: { type?: string; name?: string; number?: string; text?: string; ends?: string; starts?: string; who?: string } = {}) => {
        const pid = randomUUID(), who = o.who ?? nadia;
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,effective_date,renewal_or_expiry_date,file_hash)
          VALUES($1,$2,$3,$4,'Harbour Health',$5,$6,$7,$7,'ready','scan_clean',true,$8,$9,$10,$11)`, [pid, id, who, o.name ?? "Harbour Shield", o.number ?? "HH-SP-77001", o.type ?? "Hospitalisation", `${pid}.pdf`, role, o.starts ?? null, o.ends ?? null, "sha256:" + pid]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, who, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, o.text ?? "Official Receipt\nPolicyholder: Nadia Haddad\nWe have received your premium of S$742.00."]);
        return pid;
      };
      type Home = { coverages: { category: string; status: string; startsText?: string; amount: number | null; paperOnly?: { papers: string[]; title: string }[] }[]; payAsks?: string[] };
      const at = async (who = nadia) => await (await home(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${who}`))).json() as Home;
      const only = async (who = nadia) => (await at(who)).coverages.flatMap((c) => (c.paperOnly ?? []).map((x) => `${c.category}/${c.status}: ${x.papers.join("+")} ${x.title}`));
      return { id, nadia, omar, doc, at, only };
    };
    try {
      await test("a receipt and a welcome letter: said for their person, with no amount, never covered", async () => {
        const h = await household(); await h.doc("premium_receipt", { ends: iso(200) }); await h.doc("welcome_letter", { type: "Critical Illness", name: "Tern Critical Care", number: "TL-CC-88002", text: "Welcome to Tern Life\nYour cover started on 15/12/2026." });
        assert.deepEqual((await h.only()).sort(), ["Critical Illness/not_covered: a welcome letter Tern Critical Care", "Hospitalisation/not_covered: a receipt Harbour Shield"]); assert.deepEqual(await h.only(h.omar), []);
        await h.doc("annual_statement"); assert.ok((await h.only()).some((x) => x.startsWith("Hospitalisation/not_covered: a") && /receipt/.test(x) && /statement/.test(x)), "one policy, two papers, one line");
      });
      await test("stays a gap: a period that ended, a refund, another person's cover, a schedule of the policy on file", async () => {
        for (const o of [{ ends: iso(-3) }, { text: "Official Receipt\nWe have refunded your premium." }, { text: "Official Receipt\nInsured person: Omar Haddad\nWe have received your premium." }, { type: "Hospital Cash" }]) { const h = await household(); await h.doc("premium_receipt", o); assert.deepEqual(await h.only(), [], JSON.stringify(o)); }
        const h = await household(); await h.doc("premium_receipt"); await h.doc("personal_schedule", { name: "Harbour Shield Schedule" }); assert.deepEqual(await h.only(), []);
        const w = await household(); await w.doc("welcome_letter", { text: "Welcome\nWe have received your application. We will review it." }); assert.deepEqual(await w.only(), []);
      });
      await test("stays a gap: only others are insured, or the paper or a letter says it is over (Critic)", async () => {
        for (const text of ["Official Receipt\nInsured persons: Omar Haddad, Lina Haddad\nReceived S$742", `Renewal notice\nYour policy expires on ${day(-15)}. Pay by then to renew.`, "Your policy is no longer in force."]) { const h = await household(); await h.doc("renewal_statement", { text }); assert.deepEqual(await h.only(), [], text); }
        for (const text of ["Official Receipt\nInsured persons: Omar Haddad, Nadia Haddad\nReceived S$742", `Renewal notice\nYour policy expires on ${day(15)}.`]) { const h = await household(); await h.doc("renewal_statement", { text }); assert.equal((await h.only()).length, 1, text); }
        for (const number of ["", "HH-SP-77001"]) { const h = await household(); await h.doc("premium_receipt", { number }); await h.doc("insurer_letter", { number, text: number ? "Your policy is no longer in force from 01/12/2026." : "Your policy has been cancelled." }); assert.deepEqual(await h.only(), [], `letter ${number}`); }
      });
      await test("a welcome letter kept with no kind is read by its words; a receipt from years ago is not today's (TE2, Critic)", async () => {
        const ci = { type: "Critical Illness", name: "Tern Critical Care", number: "TL-CC-88002" };
        for (const text of ["Welcome to Tern Life\nPolicy Number: TL-CC-88002\nYour cover started on 15/12/2026.", "Good news: we have accepted your application."]) { const h = await household(); await h.doc(null, { ...ci, text }); assert.deepEqual(await h.only(), ["Critical Illness/not_covered: a welcome letter Tern Critical Care"], text); }
        for (const text of ["Welcome to Tern Life\nPolicy Schedule\nPolicy Number: TL-CC-88002", "Thank you for your enquiry.", "We have received your application. Welcome to our website."]) { const h = await household(); await h.doc(null, { ...ci, text }); assert.deepEqual(await h.only(), [], text); }
        const h = await household(); await h.doc("premium_receipt", { text: "Official Receipt\nDate: 03/05/2019\nWe have received your premium." }); assert.deepEqual(await h.only(), []);
      });
      await test("a MediShield Life notice is no gap; a claim letter alone, or an Integrated Shield Plan's name, says nothing", async () => {
        const text = "MediShield Life Premium Notice\nPolicyholder: Nadia Haddad\nYour MediShield Life cover is renewed from 1 December 2026.\nPremium for the year: S$1,020.00\nYou do not need to do anything.\nMediShield Life covers you for life.";
        for (const type of ["MediShield Life", "Health Insurance"]) { const h = await household(); await h.doc("renewal_statement", { type, name: "MediShield Life", number: "MS-77120", text }); await h.doc("claim_decision", { type, name: "MediShield Life", number: "MS-77120", text: "We have paid your hospital bill." }); assert.deepEqual(await h.only(), ["Hospitalisation/not_covered: a renewal notice MediShield Life"], type); assert.deepEqual(await h.only(h.omar), []); }
        const c = await household(); await c.doc("claim_decision", { type: "MediShield Life", name: "MediShield Life", text: "We have paid your hospital bill." }); assert.deepEqual(await c.only(), []);
        const i = await household(); await i.doc("renewal_statement", { type: "Health Insurance", name: "Harbour Shield with MediShield Life", text: "Renewal notice" }); assert.deepEqual(await i.only(), []);
        const s = await household(); await s.doc("renewal_statement", { type: "MediShield Life", name: "Harbour Shield Premier", text: "Renewal notice" }); assert.deepEqual(await s.only(), []);
      });
      await test("a later letter that cancelled the policy", async () => {
        const h = await household(); await h.doc("premium_receipt"); await h.doc("insurer_letter", { text: `Harbour Health\nPolicy Number: HH-SP-77001\nDate: ${day(-2)}\nDear Nadia Haddad,\nYour policy has been cancelled from ${day(-3)}.` });
        assert.deepEqual(await h.only(), []);
      });
      await test("a trip confirmed by e-mail that has not begun starts on its day", async () => {
        for (const role of [null, "welcome_letter"]) {
          const h = await household(), text = `You are covered for this trip.\nPeriod of cover: ${day(11)} to ${day(25)}\nOverseas medical bills: up to S$300,000`, pid = await h.doc(role, { type: "Travel", name: "Osprey Single Trip", number: "OG-ST-86004", starts: iso(11), ends: iso(25), text });
          await query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,evidence_text,evidence_verified,confirmed,source_page) VALUES($1,$2,$3,'Travel',300000,'SGD','Overseas medical bills: up to S$300,000',true,true,1)", [h.id, pid, h.nadia]);
          const c = (await h.at()).coverages.find((x) => x.category === "Travel")!; assert.equal(c.status, "covered"); assert.equal(c.startsText, day(11), String(role));
        }
      });
      await test("the hospital's day on Home, until a later letter about the bill", async () => {
        const h = await household(), letter = (n: number, s: string) => `Harbour Health\nPolicy Number: HH-SP-77001\nDate: ${day(n)}\nDear Nadia Haddad,\n${s}`;
        await h.doc("claim_decision", { text: letter(-5, `We have paid S$3,180.00 to the hospital.\nPlease pay S$1,500.00 to the hospital by ${day(14)}.`) });
        assert.deepEqual((await h.at()).payAsks, [`The insurer\u2019s letter of ${day(-5)} about Harbour Shield asks for a payment to the hospital by ${day(14)}.`]); assert.equal((await h.at(h.omar)).payAsks, undefined);
        await h.doc("claim_decision", { text: letter(-1, "We have now paid the whole hospital bill.") }); assert.equal((await h.at()).payAsks, undefined);
        // The bill itself (TE2 round 193 #2).
        await h.doc("medical_bill", { text: `Marsh Lane Hospital\nHospital bill 88120\nPatient: Nadia Haddad\nBalance due: S$1,500.00\nPlease pay by ${day(14)}.` });
        assert.deepEqual((await h.at()).payAsks, [`A hospital bill (88120) asks for payment by ${day(14)}.`]); assert.equal((await h.at(h.omar)).payAsks, undefined);
      });
    } finally { for (const a of accounts) await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`paper only: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
