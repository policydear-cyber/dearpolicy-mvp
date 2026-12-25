/** A policy its insurer's letter says has ended before the end date its schedule prints, as when it paid a death claim, is no
 * longer cover ("We paid S$250,000 to your bank account on 10/12/2026. The policy has now ended and no more premiums are
 * due." left Death "Covered" to 2042 and the premium counted; TE2 round 158). Real loaders and routes against a disposable
 * PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:paid-out-policy-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedPolicyEnd } from "@/lib/policies/printed-ended";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const PAID = "We have accepted your claim for the death of Omar Aziz on 12/11/2026.\nWe paid S$250,000 to your bank account on 10/12/2026.";
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const printed = (iso: string) => { const [y, m, d] = iso.split("-"); return `${Number(d)} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(m) - 1]} ${y}`; };

async function main() {
  const end = (text: string) => printedPolicyEnd([{ page: 1, text }]);
  for (const [text, on] of [[`${PAID}\nThe policy has now ended and no more premiums are due.`, "10/12/2026"], ["Your policy ended on 10/12/2026.", "10/12/2026"], ["The policy ended on 10/12/2026 when we paid the claim.", "10/12/2026"], ["This plan ended on 10 December 2026 following payment of the death claim.", "10 December 2026"],
    ["Your death claim has been approved.\nThe claim of S$250,000 was paid on 10/12/2026.\nYour policy has now ended.", "10/12/2026"], ["We paid the critical illness benefit of S$120,000 on 10/12/2026.\nThe policy has ended.", "10/12/2026"]])
    await test(`the day it ended: ${text}`, () => assert.equal(end(text)?.endedOn, on));
  for (const text of ["The policy has now ended.", "We paid S$250.00 to your bank account on 10/12/2026 for your hospital bill.\nThe policy has now ended.", `${PAID}\nThe policy has now ended.\nYour policy ended on 01/12/2026.\nYour policy ended on 02/12/2026.`])
    await test(`no one day given: ${text}`, () => assert.equal(end(text)?.endedOn, undefined));
  for (const text of [PAID, `${PAID}\nThe rider has now ended.`, `${PAID}\nThe policy will end on 10/12/2026.`, `${PAID}\nCover for the surviving life continues.`, "The policy ends when we have paid the claim.", "Your policy ended on 10/12/2026 for Omar Aziz.", "If your policy ended on 10/12/2026, please ignore this letter."])
    await test(`not an end: ${text}`, () => assert.equal(end(text), null));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("paid-out policy: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const ids = Array.from({ length: 12 }, () => randomUUID());
    let used = 0;
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ids.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { endedDocuments, loadPolicyDates } = await import("@/lib/policies/policy-dates-load");
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    async function household(o: { letter: string; role?: string; start?: string | null; renewed?: string; number?: string; paid?: string }) {
      const id = ids[used++], user = randomUUID(), start = o.start === undefined ? day(-3000) : o.start;
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household paid out')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Omar Aziz','spouse') RETURNING id", [id])).rows[0].id;
      const add = async (role: string, product: string, number: string, text: string, sum: number | null, from: string | null, to: string | null) => {
        const pid = randomUUID();
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
          VALUES($1,$2,$3,$4,'Example Life Co',$5,'Life',$6,$6,'ready','scan_clean',$7,$8,$9,$10)`, [pid, id, member, product, number, `${pid}.pdf`, sum != null, role, sum != null ? 95 : 40, from]);
        await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        if (sum != null) {
          const quote = `Sum Assured S$${sum.toLocaleString("en-US")}`;
          await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [pid, id, JSON.stringify({ pages: [], document: {
            document: { kind: "personal_proof", product, insurer: "Example Life Co", namedPeople: ["Omar Aziz"], plan: null, periodFrom: from, periodTo: to }, benefits: [],
            covers: [{ person: "Omar Aziz", product, cover: "Death", plan: null, riderOf: null, policyNumber: number, sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote }] } }), PROMPT_VERSION]);
          await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
            VALUES($1,$2,$3,'Death',$4,'SGD',$5,1,$6,true,true)`, [id, pid, member, sum, product, quote]);
        }
      };
      const schedule = (product: string, number: string, sum: string, from: string | null, to: string) => `Policy Schedule\n${product}\nPolicy no. ${number}\nLife Assured: Omar Aziz\n${sum}\n${from ? `Cover starts: ${printed(from)}\n` : ""}Cover ends: ${printed(to)}`;
      await add("personal_schedule", "Heron Family Term", "HF-882031", schedule("Heron Family Term", "HF-882031", "Sum Assured S$250,000", start, day(5600)), 250000, start, day(5600));
      await add("personal_schedule", "Kestrel Term", "KT-104455", schedule("Kestrel Term", "KT-104455", "Sum Assured S$50,000", day(-900), day(4000)), 50000, day(-900), day(4000));
      if (o.renewed) await add("personal_schedule", "Heron Family Term", "HF-882031", schedule("Heron Family Term", "HF-882031", "Sum Assured S$250,000", o.renewed, day(5600)), 250000, o.renewed, day(5600));
      const number = o.number ?? "HF-882031";
      await add(o.role ?? "insurer_letter", "Heron Family Term", number, `Example Life Co\nPolicy no. ${number}\nDear Hana Aziz,\n${o.letter}`, null, null, null);
      process.env.DEV_ACCOUNT_ID = user;
      const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: { category: string; amount: number | null }[] };
      const page = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Death`))).json() as { confirmed: { amount: string | null }[] };
      const dates = (await loadPolicyDates(id, member)).policies.find((p) => p.name.includes("Heron"));
      return { home: home.coverages.find((c) => c.category === "Death")?.amount ?? null, page: page.confirmed.map((c) => Number(c.amount)).sort((a, b) => a - b), state: dates?.state, early: dates?.endedPrinted?.early, ended: (await endedDocuments(id, member)).ended?.size ?? 0 };
    }
    const on = printed(day(-15)), CLAIM = `We have accepted your claim for the death of Omar Aziz.\nWe paid S$250,000 to your bank account on ${on}.`;
    const over = { home: 50000, page: [50000], state: "ended", early: true }, on_ = { home: 300000, page: [50000, 250000] };
    const seen = (h: Awaited<ReturnType<typeof household>>) => ({ home: h.home, page: h.page });
    try {
      for (const letter of [`${CLAIM}\nThe policy has now ended and no more premiums are due.`, `Your policy ended on ${on}.`])
        await test(`off Home, Coverage and Premiums: ${letter.split("\n").at(-1)}`, async () => { const h = await household({ letter }); assert.deepEqual({ ...seen(h), state: h.state, early: h.early }, over); assert.ok(h.ended > 0); });
      for (const [what, o] of [["the letter gives no day and no claim", { letter: "The policy has now ended." }], ["the day is still to come", { letter: `Your policy ended on ${printed(day(20))}.` }], ["the letter is about another policy number", { letter: `Your policy ended on ${on}.`, number: "HF-999999" }],
        ["the words are in a wording", { letter: `Your policy ended on ${on}.`, role: "policy_wording" }], ["the schedule started after that day", { letter: `Your policy ended on ${on}.`, start: day(-5) }]] as const)
        await test(`stays when ${what}`, async () => assert.deepEqual(seen(await household(o)), on_));
      await test("stays when a later schedule of the policy is on file", async () => assert.notEqual((await household({ letter: `Your policy ended on ${on}.`, renewed: day(-10) })).state, "ended"));
    } finally {
      for (const a of ids) { await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined); await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined); }
    }
  }
  console.log(`paid-out policy: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
