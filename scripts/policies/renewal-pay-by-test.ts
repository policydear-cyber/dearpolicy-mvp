/** A renewal notice's pay-by day on Home, and a policy's next premium on its own Premiums row (TE2 round 159 #1, #2).
 * Made-up policies; the database part runs only against a disposable local PostgreSQL. No model call.
 *   npm run -s policies:renewal-pay-by-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DateLine } from "@/components/home-policy-dates";
import { noteWithoutNext } from "@/lib/format/premium-note";
import { blockMoney } from "@/lib/format/premium-medisave";
import { nextOnRows, nextPremiumLines } from "@/lib/policies/next-premium-line";
import { dayOf, dayText, type PolicyDate } from "@/lib/policies/policy-dates";
import { renewalAsk, renewalPayBy, withRenewalPayBy } from "@/lib/policies/renewal-pay-by";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
const TODAY = dayOf("2026-12-25")!;
const by = (text: string) => { const d = renewalPayBy([{ page: 1, text }]); return d == null ? null : dayText(d); };
const NOTICE = "Renewal Notice\nYour policy is due for renewal on 15/01/2027.\nPeriod of insurance: 15/01/2027 to 14/01/2028\nYour premium will go up from S$180.00 to S$236.00 per year.\nPlease pay S$236.00 by 14/01/2027 to keep your cover.";
const policy: PolicyDate = { key: "a", name: "Wren Accident Plan", insurer: "Wren General", state: "ends_soon", documentIds: ["s"], endsOn: "2027-01-14", endsText: "14 Jan 2027", source: { documentId: "s", page: 1 },
  daysLeft: 20, startedOn: "2026-01-15", sooner: [], renewal: null, nextTerm: { from: "2027-01-15", fromText: "15 Jan 2027", until: "2028-01-14", untilText: "14 Jan 2028", documentId: "n" } };
const line = (p: PolicyDate) => renderToStaticMarkup(createElement(DateLine, { p, owner: true, role: "owner" })).replace(/<[^>]+>/g, "");

async function main() {
  await test("the day a renewal notice asks to be paid by", () => {
    assert.equal(by(NOTICE), "14 Jan 2027");
    for (const s of ["Please pay your premium of S$1,236.00 by 14 January 2027.", "Payment due date: 14/01/2027", "Premium due by 14 Jan 2027", "Your renewal premium is due on 14/01/2027.", "Your premium of S$236.00 is payable by 14 January 2027.",
      "Payment must reach us by 14/01/2027.", "Please make payment on or before January 14, 2027.", "If you wish to renew, please pay by 14/01/2027.", "Please pay by 14/01/2027 if you wish to renew.", "To renew your policy, please pay S$236.00 by 14/01/2027."]) assert.equal(by(s), "14 Jan 2027", s);
  });
  await test("a reminder after the first day has gone (TE2 round 197)", () => {
    for (const s of ["You can still renew if you pay S$192.00 by 31 December 2026.", "You can still renew by 31 December 2026.", "You can still renew your policy by paying S$192.00 by 31 December 2026.", "Your policy can still be renewed if we receive S$192.00 by 31 December 2026.",
      "You have until 31 December 2026 to renew.", "You still have until 31/12/2026 to pay S$192.00 to renew your home policy.", "If you still wish to renew, please pay by 31 December 2026.", "The last day to renew is 31 December 2026.", "Last day to renew: 31/12/2026", "You can still renew until 31 December 2026.", "You can renew up to 31 December 2026.", "Renew by 31 December 2026 to stay covered.", "Please pay your renewal premium by 31 December 2026."]) {
      assert.equal(by(s), "31 Dec 2026", s);
      const letter = renewalAsk([{ page: 1, text: s }], true); assert.ok(letter && !letter.before, `${s} (letter)`);
    }
    for (const s of ["You can no longer renew after 31 December 2026.", "You can still renew at a 5% discount if you pay by 31 December 2026.", "You can still renew by 31 December 2026 and save S$20.", "You have until 31 December 2026 to renew at the early price.", "The last day to renew with 5% off is 31 December 2026.",
      "You can still renew if you pass a medical check by 31 December 2026.", "Your policy can still be renewed if we receive your health form by 31 December 2026.", "You have until 31 December 2026 to renew your driving licence.", "You can still renew your optional rider by 31 December 2026.",
      "You have until 31 December 2026 to send us your claim.", "You can still renew by 31 December 2026.\nThank you for your payment."]) assert.equal(by(s), null, s);
    for (const s of ["Please pay S$45.00 by 31 December 2026 to renew your policy.", "Your renewal premium is due by 31 December 2026.", "We have not received your renewal payment.\nYou can still renew by 31 December 2026.\nYour policy will not be renewed unless you pay."]) assert.ok(renewalAsk([{ page: 1, text: s }], true), `${s} (Critic)`);
    // Another kind of policy, or another plan's name, in a paper that carries this policy's number (TE2).
    const HOME = "Quill Home Contents", named = (s: string, own = HOME) => [false, true].map((letter) => renewalAsk([{ page: 1, text: s }], letter, { plan: own, insurer: "Quill Mutual" })?.day != null);
    for (const s of ["You can still renew your motor policy by 31 December 2026.", "Your travel insurance can still be renewed by 31 December 2026.", "You have until 31 December 2026 to renew your Harbour Shield plan.", "Please renew your car insurance by 31 December 2026."]) assert.deepEqual(named(s), [false, false], s);
    for (const s of ["You can still renew your home policy by 31 December 2026.", "You can still renew your Quill Home Contents policy by 31 December 2026.", "You can still renew your existing policy by 31 December 2026.", "You can still renew Your Insurance Policy by 31 December 2026."]) assert.deepEqual(named(s), [true, true], s);
    assert.deepEqual(named("You can still renew your car insurance by 31 December 2026.", "Tern Motor Comprehensive"), [true, true]);
    // A plan whose name says no kind may be of any kind; what another policy's sentence says ends nothing here (Critic).
    for (const [s, own] of [["Please renew your motor policy by 31 December 2026.", "Kestrel Gold"], ["Please renew your car insurance by 31 December 2026.", "Kestrel AutoSafe"], ["You can still renew your health insurance by 31 December 2026.", "Supreme Plus"], ["You can still renew by 31 December 2026.\nWe have cancelled your motor policy.", HOME]]) assert.equal(named(s, own)[1], true, s);
    // An insurer's letter about another payment is no renewal's day.
    for (const s of ["Please pay S$45.00 by 31 December 2026.", "Payment due date: 31/12/2026", "Please pay S$45.00 by 31 December 2026 to renew your driving licence.", "Please pay S$45.00 by 31 December 2026 for your renewed key card.", "You can still renew by 31 December 2026.\nYour policy was cancelled on 20 December 2026.", "Your policy has been renewed.\nThe last day to renew was 31 December 2026."]) assert.equal(renewalAsk([{ page: 1, text: s }], true), null, s);
  });
  await test("no day for one that is not a day this household must pay by", () => {
    for (const s of ["Your policy is due for renewal on 15/01/2027.", "Pay by 14/01/2027 and enjoy a 5% discount.", "Please pay by 14/01/2027 to enjoy early renewal savings and gifts.", "Your premium will be deducted by GIRO on 14/01/2027.",
      "Please ensure your account has enough money by 14/01/2027. The premium will be deducted by GIRO.", "If you pay by 14/01/2027 your cover continues.", "Please pay the optional rider premium by 14/01/2027.", "Please pay by 14/01/2027.\nPremium due date: 20/01/2027",
      "Payment due date: 14/01/2027\nThank you for your payment.", "Your premium was due on 14/01/2027.", "Please send us the claim form by 14/01/2027.", "No payment is needed by 14/01/2027."]) assert.equal(by(s), null, s);
  });
  await test("taken for them, or not this renewal's payment (Critic)", () => {
    for (const s of ["Premium due date: 14/01/2027\nMode of payment: GIRO", "Premium due date: 14/01/2027\nPayment method: recurring credit card", "Premium due date: 14/01/2027\nThe premium will be paid from your MediSave.",
      "Please pay attention to the changes by 14/01/2027.", "Please pay the late fee by 14/01/2027.", "Please send your bank details for premium payment by 14/01/2027.", "Please arrange a premium review by 14/01/2027.",
      "Please renew your driving licence by 14/01/2027.", "Please pay the outstanding premium for your motor policy by 14/01/2027.",
      "Pay attention to the changes by 14/01/2027.", "We need your payment details by 14/01/2027.", "If you do not pay by 14/01/2027 your cover ends."]) assert.equal(by(s), null, s);
  });
  await test("common ways a notice asks (Critic)", () => {
    for (const s of ["Please pay S$236.00 by 14/01/2027.\nYou can pay by GIRO, PayNow or card.", "Please pay S$236.00 by 14/01/2027.\nIf payment has been received, thank you for your payment.", "To avoid a break in cover, please pay by 14/01/2027.",
      "Dear Wren, please pay S$236.00 by 14/01/2027.", "Your payment of S$236.00 must be received by 14/01/2027.", "We must receive your payment by 14/01/2027.", "Premium due: S$236.00 by 14/01/2027", "Please pay by Friday, 14 January 2027.",
      "Last day to pay: 14/01/2027", "Amount due: S$236.00\nDue date: 14/01/2027",
      "Pay before 14/01/2027 to avoid a lapse in cover.", "To renew, pay S$236.00 by 14/01/2027.", "We need your payment by 14/01/2027."]) assert.equal(by(s), "14 Jan 2027", s);
  });
  await test("Home names the day, and never reads as already renewed", () => {
    assert.equal(line({ ...policy, nextTerm: { ...policy.nextTerm!, payByText: "14 Jan 2027" } }), "Cover until 14 Jan 2027 · in 20 days. The renewal notice asks for payment by 14 Jan 2027, for cover to 14 Jan 2028.");
    assert.equal(line(policy), "Cover until 14 Jan 2027 · in 20 days · renewal notice for cover to 14 Jan 2028", "no day printed: as before");
    assert.match(line({ ...policy, state: "renewal_due", daysLeft: -3, nextTerm: { ...policy.nextTerm!, payByText: "31 Jan 2027" } }), /is on file\. It asks for payment by 31 Jan 2027\. If you renewed it, upload the receipt\.$/);
  });
  await test("Home names the day of a notice that prints no next period (TE2 round 178 #1)", () => {
    const p = { ...policy, nextTerm: undefined, renewalPayBy: { payByText: "12 Jan 2027" } };
    assert.equal(line(p), "Cover until 14 Jan 2027 \u00b7 in 20 days. The renewal notice asks for payment by 12 Jan 2027.");
    assert.match(line({ ...p, state: "renewal_due", daysLeft: -3, renewalPayBy: { payByText: "31 Jan 2027", payBefore: true } }), /as printed\. The renewal notice asks for payment before 31 Jan 2027\. If you renewed it, upload the receipt or new schedule\.$/);
    assert.match(line({ ...p, state: "renewal_due", daysLeft: -30, renewalPayBy: { payByText: "12 Jan 2027", passed: true } }), /as printed\. The renewal notice asked for payment by 12 Jan 2027\. If you renewed it, upload the receipt or new schedule\.$/, "never the notice again (TE2 round 195)");
    assert.match(line({ ...p, state: "renewal_due", daysLeft: -30, renewalPayBy: undefined }), /upload the receipt, renewal notice or new schedule\.$/, "none on file");
    assert.equal(line({ ...p, state: "renewal_due", daysLeft: -30, renewalPayBy: undefined, renewalNoticeOnFile: true }), "Cover was until 14 Jan 2027, as printed. If you renewed it, upload the receipt or new schedule.", "two notices, two days");
    assert.equal(line({ ...p, state: "renewal_due", daysLeft: -30, renewalPayBy: undefined, renewalNoticeOnFile: true, renewalPaymentOnFile: true }), "Cover was until 14 Jan 2027, as printed. If you renewed it, upload the new schedule.", "its receipt is on file");
  });
  await test("before a day is not by it (TE2 on #1464)", () => {
    const before = (text: string) => renewalAsk([{ page: 1, text }])?.before;
    for (const s of ["Pay before 14/01/2027 to avoid a lapse in cover.", "Please pay before Thursday, 14 January 2027."]) assert.equal(before(s), true, s);
    for (const s of ["Please pay on or before 14/01/2027.", "Please pay by 14/01/2027."]) assert.equal(before(s), false, s);
    assert.match(line({ ...policy, nextTerm: { ...policy.nextTerm!, payByText: "14 Jan 2027", payBefore: true } }), /asks for payment before 14 Jan 2027, for cover to 14 Jan 2028\.$/);
  });
  const item = { product_name: "Wren Accident Plan", policy_number: "WA-556101", currency: "SGD", currencyStated: true, amount: 180, total: 180, annual: 180, monthly: 15 };
  const next = { ...item, amount: 236, total: 236, annual: 236, period_start: null, document_start: "2027-01-15" };
  const other = { ...item, product_name: "Wren Home Plan", policy_number: "WH-222333" };
  const money = blockMoney({ totals: [], items: [item], upcoming: [next] });
  await test("the next premium is on the row of the policy it is for", () => {
    const r = nextPremiumLines([other, item], [next], money);
    assert.deepEqual([...r.lines], [[1, ["From 15 January 2027: S$236 a year"]]]); assert.equal(r.allSaid, true);
    assert.equal(nextPremiumLines([item], [{ ...next, amount: 20, total: 20, annual: 240 }], money).lines.get(0)![0], "From 15 January 2027: S$20 a month");
    assert.equal(nextPremiumLines([item], [{ ...next, amount: 60, total: 60, annual: 240 }], money).lines.get(0)![0], "From 15 January 2027: S$60 a quarter");
  });
  await test("another policy's later premium gets no line, and one with no known start stays in the note", () => {
    assert.deepEqual([...nextPremiumLines([other], [next], money).lines], []);
    assert.deepEqual([...nextPremiumLines([item, { ...item, policy_number: "WA-999888" }], [{ ...next, policy_number: null }], money).lines], [], "two policies of that product");
    const r = nextPremiumLines([item], [{ ...next, document_start: null }], money);
    assert.equal(r.lines.size, 0); assert.equal(r.allSaid, false);
  });
  await test("what the row says is not said again in the fold; everything else stays", () => {
    const replaces = "The total leaves out Wren Accident Plan at S$236 a year from 15 January 2027: it replaces the current premium from then.", starts = "It also leaves out Wren Home Plan at S$35 a month from 1 February 2027: that premium starts after today.";
    assert.equal(noteWithoutNext(replaces), null);
    assert.equal(noteWithoutNext(`${replaces} ${starts}`), starts.replace("It also", "The total"));
    assert.equal(noteWithoutNext(`The total leaves out Wren Life: it is still being read. ${replaces.replace("total leaves", "total also leaves")}`), "The total leaves out Wren Life: it is still being read.");
    const elsewhere = "Wren Family Plan: its premium is counted in Ada\u2019s total.";
    assert.equal(noteWithoutNext(`${replaces} ${elsewhere}`, elsewhere), elsewhere);
    for (const n of [starts, null]) assert.equal(noteWithoutNext(n), n);
    const p = nextOnRows({ totals: [], items: [other, item], upcoming: [next], note: `${replaces} ${starts}` });
    assert.deepEqual(p.items.map((i) => i.next), [undefined, ["From 15 January 2027: S$236 a year"]]); assert.equal(p.note, starts.replace("It also", "The total"));
    const page = readFileSync("app/records/page.tsx", "utf8");
    assert.ok(page.includes("const p=nextOnRows(person.premiums);") && page.includes('data-testid="premium-next"'));
  });

  const url = process.env.DATABASE_URL ?? "";
  const db = process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url);
  if (db) {
    const { query } = await import("@/lib/db/client");
    const account = randomUUID(), schedule = randomUUID(), notice = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household pay by')", [account]);
    const person = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Idris Vale','self') RETURNING id", [account])).rows[0].id;
    try {
      for (const [id, role, text] of [[schedule, "personal_schedule", "Policy Schedule"], [notice, "renewal_statement", NOTICE]] as const) {
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,document_role,file_hash)
          VALUES($1,$2,$6,'Wren Accident Plan','Wren General','WA-556101',$3,$3,'ready','scan_clean',$4,$5)`, [id, account, `${id}.pdf`, role, "sha256:" + id, person]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
      }
      const p = { ...policy, documentIds: [schedule], nextTerm: { ...policy.nextTerm!, documentId: notice } };
      const shown = async (today = TODAY, account_ = account) => (await withRenewalPayBy(account_, [p], today))[0].nextTerm?.payByText;
      const pay = (doc: string, on: string) => query("INSERT INTO premium_records(account_id,policy_id,source_document_id,amount,currency,frequency,policy_number,payment_date) VALUES($1,$2,$2,236,'SGD','Annual','WA-556101',$3)", [account, doc, on]);
      await test("the stored notice's day is shown until it passes, and only in its own household", async () => {
        assert.equal(await shown(), "14 Jan 2027");
        assert.equal(await shown(dayOf("2027-01-14")!), "14 Jan 2027");
        assert.equal(await shown(dayOf("2027-01-15")!), undefined);
        assert.equal(await shown(TODAY, randomUUID()), undefined);
      });
      await test("last year's payment, or the notice's own record, does not settle it; a payment since does", async () => {
        await pay(schedule, "2026-01-10"); await pay(notice, "2026-12-20");
        assert.equal(await shown(), "14 Jan 2027");
        await pay(schedule, "2026-12-22");
        assert.equal(await shown(), undefined);
      });
      await test("a notice that prints no next period still gives its day, in its own policy and household only (TE2 round 178 #1)", async () => {
        const add = async (number: string, role: string, text: string, insurer = "Tern Mutual") => {
          const id = randomUUID();
          await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,original_filename,storage_key,processing_status,quarantine_status,document_role,file_hash)
            VALUES($1,$2,$6,'Tern Motor Plan',$7,$8,$3,$3,'ready','scan_clean',$4,$5)`, [id, account, `${id}.pdf`, role, "sha256:" + id, person, insurer, number]);
          await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [account, id, text]);
          return id;
        };
        const said = "Renewal Notice\nYour policy ends on 14/01/2027.\nPlease pay S$348.00 by 12/01/2027 to renew.";
        const own = await add("TM-880042", "personal_schedule", "Policy Schedule");
        const runs: PolicyDate = { ...policy, documentIds: [own], nextTerm: undefined };
        const got = async (p: PolicyDate = runs, account_ = account) => (await withRenewalPayBy(account_, [p], TODAY))[0].renewalPayBy;
        assert.equal(await got(), undefined);
        await add("TM-880042", "renewal_statement", said, "Bayleaf Assurance"); await add("TM-999999", "renewal_statement", said);
        assert.equal(await got(), undefined, "another insurer's, another number's");
        await add("TM-880042", "renewal_statement", said);
        assert.deepEqual(await got(), { payByText: "12 Jan 2027" });
        // Once the cover has run out and the day has gone, the notice is still on file (TE2 round 195); while it runs, nothing is said.
        const later = async (p: PolicyDate, on: string) => (await withRenewalPayBy(account, [p], dayOf(on)!))[0].renewalPayBy;
        assert.deepEqual(await later({ ...runs, state: "renewal_due" }, "2027-02-20"), { payByText: "12 Jan 2027", passed: true });
        assert.equal(await later(runs, "2027-01-13"), undefined);
        assert.equal(await later({ ...runs, state: "renewal_due", endsOn: "2028-01-14" }, "2028-02-20"), undefined, "last year's notice");
        // Known only from its notice, printing no end (TE2 round 192 #1): the day still shows, never on a lapsed policy or one long ahead.
        const alone = { ...runs, state: "no_date", endsOn: null, endsText: null, startedOn: null } as PolicyDate;
        assert.deepEqual(await got(alone), { payByText: "12 Jan 2027" });
        for (const p of [{ ...alone, lapsed: "Lapsed on 3 Sep 2026" }, { ...alone, severalPolicies: true }] as PolicyDate[]) assert.equal(await got(p), undefined);
        assert.equal((await withRenewalPayBy(account, [alone], TODAY - 100))[0].renewalPayBy, undefined);
        assert.match(line({ ...alone, renewalPayBy: { payByText: "12 Jan 2027" } }), /^The renewal notice asks for payment by 12 Jan 2027\.$/);
        for (const p of [{ ...runs, shortTerm: true }, { ...runs, maturesOnEnd: true }, { ...runs, state: "not_renewed" }] as PolicyDate[]) assert.equal(await got(p), undefined, "nothing to renew");
        assert.equal(await got(runs, randomUUID()), undefined);
        await add("TM-880042", "renewal_statement", said.replace("12/01/2027", "10/01/2027"));
        assert.equal(await got(), undefined, "two notices, two days");
        const paidOne = await add("TM-770011", "personal_schedule", "Policy Schedule"); await add("TM-770011", "renewal_statement", said);
        assert.ok(await got({ ...runs, documentIds: [paidOne] }));
        // A reminder with a later day, uploaded after the first notice's day went: its day still shows, and the first notice's own record is no payment.
        const reminded = await add("TM-660022", "personal_schedule", "Policy Schedule"), first = await add("TM-660022", "renewal_statement", said);
        await add("TM-660022", "renewal_statement", said.replace("12/01/2027", "28/01/2027"));
        await query("INSERT INTO premium_records(account_id,policy_id,source_document_id,amount,currency,frequency,policy_number,payment_date) VALUES($1,$2,$2,348,'SGD','Annual','TM-660022','2027-01-12')", [account, first]);
        assert.deepEqual(await later({ ...runs, documentIds: [reminded], state: "renewal_due" }, "2027-01-20"), { payByText: "28 Jan 2027" });
        // Both days gone: neither is said, and the notice is not asked for again. While cover still runs, nothing is set.
        const both = async (p: PolicyDate, on: string) => (await withRenewalPayBy(account, [p], dayOf(on)!))[0];
        const gone = await both({ ...runs, documentIds: [reminded], state: "renewal_due" }, "2027-02-20");
        assert.equal(gone.renewalPayBy, undefined); assert.equal(gone.renewalNoticeOnFile, true); assert.equal(gone.renewalPaymentOnFile, undefined);
        assert.equal((await both({ ...runs, documentIds: [reminded] }, "2027-01-02")).renewalNoticeOnFile, undefined);
        await query("INSERT INTO premium_records(account_id,policy_id,source_document_id,amount,currency,frequency,policy_number,payment_date) VALUES($1,$2,$2,348,'SGD','Annual','TM-770011','2026-12-20')", [account, paidOne]);
        assert.equal(await got({ ...runs, documentIds: [paidOne] }), undefined, "paid since");
        // A reminder stored as an insurer's letter gives its day; a letter that says it was paid settles it.
        const home = await add("TM-990033", "personal_schedule", "Policy Schedule"); await add("TM-990033", "renewal_statement", "To renew, please pay S$192.00 by 14 January 2027.");
        const ended = { ...runs, documentIds: [home], state: "renewal_due" as const };
        assert.equal((await both(ended, "2027-01-26")).renewalPayBy?.passed, true);
        await add("TM-990033", "insurer_letter", "We have not received your renewal payment.\nYou can still renew if you pay S$192.00 by 14 February 2027.");
        assert.deepEqual((await both(ended, "2027-01-26")).renewalPayBy, { payByText: "14 Feb 2027" });
        await query("INSERT INTO premium_records(account_id,policy_id,source_document_id,amount,currency,frequency,policy_number,payment_date) VALUES($1,$2,$2,192,'SGD','Annual','TM-990033','2027-01-24')", [account, await add("TM-990033", "insurer_letter", "We received S$192.00 on 24 January 2027 to renew your policy.")]);
        assert.equal((await both(ended, "2027-01-26")).renewalPayBy, undefined, "paid after the reminder");
        // A later letter that says it was renewed, or cancelled, ends the reminder; last year's, or one with a condition, does not (Critic).
        const after = async (number: string, text: string) => {
          const doc = await add(number, "personal_schedule", "Policy Schedule");
          await add(number, "insurer_letter", "Date: 16/01/2027\nYou can still renew if you pay S$192.00 by 14 February 2027."); await add(number, "insurer_letter", text);
          return both({ ...runs, documentIds: [doc], state: "renewal_due" }, "2027-01-26");
        };
        const renewed = await after("TM-990041", "Date: 24/01/2027\nYour policy has been renewed."), ends = await after("TM-990042", "Date: 24/01/2027\nWe have cancelled your policy.");
        assert.deepEqual([renewed.renewalPayBy, renewed.renewalPaymentOnFile], [undefined, true]); assert.equal(ends.renewalPayBy, undefined);
        for (const [n, t] of [["TM-990043", "Date: 24/01/2026\nYour policy has been renewed."], ["TM-990044", "Date: 24/01/2027\nOnce your policy has been renewed we will send a schedule."]]) assert.deepEqual((await after(n, t)).renewalPayBy, { payByText: "14 Feb 2027" }, t);
        // A payment since then: the receipt is on file, and only the new schedule is asked for.
        const since = await add("TM-660022", "other", "Receipt");
        await query("INSERT INTO premium_records(account_id,policy_id,source_document_id,amount,currency,frequency,policy_number,payment_date) VALUES($1,$2,$2,348,'SGD','Annual','TM-660022','2027-01-25')", [account, since]);
        const paidSince = await both({ ...runs, documentIds: [reminded], state: "renewal_due" }, "2027-02-20");
        assert.deepEqual([paidSince.renewalPayBy, paidSince.renewalNoticeOnFile, paidSince.renewalPaymentOnFile], [undefined, true, true]);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [account]); }
  }
  for (const f of failures) console.error("FAIL " + f);
  console.log(`renewal pay by: ${passed} passed, ${failures.length} failed${db ? "; database part ran" : "; database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)"}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
