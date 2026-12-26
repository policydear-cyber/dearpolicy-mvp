/** The day a hospital or clinic bill asks to be paid by, on Home (TE2 round 193 #2). Invented names; the database part runs
 * only against a disposable local PostgreSQL. No model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:bill-pay-by-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { billAskLine, billAskOf, billAsksFor, billNumber } from "@/lib/policies/bill-pay-by";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const TODAY = dayOf("2026-12-26")!;
let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const HEAD = "Marsh Lane Hospital\nFinal hospital bill 88120\nPatient: Ivo Lindgren\nAdmitted: 02/11/2026\nDischarged: 06/11/2026\nTotal bill: S$14,640.00\nPaid by Kestrel Health: S$10,026.00\n";
const BILL = `${HEAD}Balance due: S$4,614.00\n`;
const of = (text: string) => { const a = billAskOf([{ text }], TODAY); return a ? `${a.before ? "before" : "by"} ${dayText(a.day)}` : null; };

async function main() {
  await test("the ways a bill prints its day", () => {
    for (const s of ["Please pay by 9 January 2027.", "Please pay the balance by 09/01/2027.", "Kindly settle this bill by 9 Jan 2027", "Please pay S$4,614.00 to the hospital by 9 January 2027.", "Please make payment by Saturday, 9 January 2027.", "Payment is due by 9 January 2027.",
      "Payment due on 9 January 2027.", "Payment due date: 09/01/2027", "Payment due date\n9 January 2027", "Due date: 9 January 2027", "Due date\t9 January 2027", "Pay by: 9 January 2027", "Balance due by 9 January 2027", "Amount due by 9 January 2027: S$4,614.00", "You must pay the outstanding balance in full by 9 January 2027.",
      "Please pay by 9 January 2027. If you have already paid in full, please ignore this bill.", "Please pay by 9 January 2027.\nYou can pay by GIRO, card or at any counter.", "Please pay by 9 January 2027.\nPayment due date: 09/01/2027"]) assert.equal(of(BILL + s), "by 9 Jan 2027", s);
    assert.equal(of(`${BILL}Please pay before 9 January 2027.`), "before 9 Jan 2027");
    assert.equal(of("Marsh Lane Clinic\nInvoice INV-2041\nTotal: S$80.00\nPlease pay by 9 January 2027."), "by 9 Jan 2027", "no balance row and nothing paid");
    assert.equal(of(`${BILL}Previous balance: S$0.00\nPlease pay by 9 January 2027.`), "by 9 Jan 2027", "an earlier bill's balance");
  });
  await test("nothing left to pay, taken for them, or no bill to pay", () => {
    for (const b of ["Balance due: S$0.00", "Balance due: 0.00", "Outstanding balance: S$ 0.00", "Amount payable: Nil", "Balance due\nS$0.00", "Amount due: -S$20.00"]) assert.equal(of(`${HEAD}${b}\nPlease pay by 9 January 2027.`), null, b);
    for (const s of ["PAID", "Status: Paid", "Paid in full.", "Paid on 20/12/2026", "Payment received with thanks.", "This bill has been paid.", "No payment is needed.", "No further payment is due.", "You do not need to pay.", "This is not a bill.", "This is an estimate.", "The balance will be deducted from your MediSave.", "Thank you for your payment."]) assert.equal(of(`${BILL}Please pay by 9 January 2027.\n${s}`), null, s);
    assert.equal(of(`${HEAD}Please pay by 9 January 2027.`), null, "part is paid and no balance is printed");
  });
  await test("the insurer has paid it or has it, and the person's own part is nothing", () => {
    const WHOLE = "Marsh Lane Hospital\nHospital bill 88120\nPatient: Ivo Lindgren\nTotal bill: S$14,640.00\n", PAY = "\nPlease pay by 9 January 2027.";
    for (const s of ["Patient payable: S$0.00", "Payable by patient\tS$0.00", "Amount payable by patient\tNIL", "You pay: S$0.00", "Your share: S$0.00", "Balance due (SGD): 0.00", "Covered by your insurer in full.", "Your insurer has paid this bill.", "Kestrel Health has settled this bill directly with us.",
      "This bill has been sent to Kestrel Health.", "We have billed your insurer directly.", "Bill to: Kestrel Health", "Kestrel Health will pay the full amount.", "Cashless claim approved: S$14,640.00", "Settled by insurer: S$14,640.00", "Less: insurance S$14,640.00", "MediSave: S$14,640.00", "Received by card: S$14,640.00",
      "*** PAID ***", "Date paid: 20/12/2026", "Official receipt", "Refund due to you: S$50.00", "Your GIRO account will be debited on 9 January 2027.", "Zero balance", "Amount payable\nNil", "This bill has been replaced by bill 88121."]) assert.equal(of(WHOLE + s + PAY), null, s);
    for (const s of ["Settled by insurer: S$10,026.00\nBalance due from patient: S$4,614.00", "MediSave: S$0.00\nBalance due: S$4,614.00", "Amount due from insurer: S$0.00\nBalance due from patient: S$4,614.00", "Bill to: Ivo Lindgren", "You can pay by GIRO or card.", "If your insurer has paid this bill, please ignore it.", "Your previous balance: S$0.00\nBalance due: S$4,614.00", "Payable by patient: S$4,614.00\nMediSave: S$10,026.00"])
      assert.equal(of(WHOLE + s + PAY), "by 9 Jan 2027", s);
  });
  await test("a bill whose whole sum was paid, and one where only a part was (TE2 on this change)", () => {
    const WHOLE = "Fern Road Hospital\nTax Invoice\nInvoice No. FR/26/00812\nPatient Name: Ivo Lindgren\n", DUE = "\nDue date: 09/01/2027";
    for (const s of ["Total Amount: S$900.00\nTotal paid: S$900.00", "Total Amount: S$900.00\nYour payment of S$900.00 was received on 20 December 2026.", "Total Amount: S$900.00\nBill settled by Kestrel Health", "Amount payable: S$900.00\nTotal paid: S$900.00", "Amount payable: S$900.00\nPayment of S$900.00 received on 20 December 2026"]) assert.equal(of(WHOLE + s + DUE), null, s);
    for (const s of ["Total Amount: S$900.00", "Total Amount: S$900.00\nTotal paid: S$600.00\nBalance due: S$300.00", "Subtotal: S$900.00\nLess insurance: S$600.00\nTotal: S$300.00", "Total Amount: S$900.00\nMediSave: S$0.00", "Total Amount: S$900.00\nPayment of S$900.00 must be received by 9 January 2027.",
      "Total Amount: S$900.00\nPayments are not cancelled.", "Total Amount: S$900.00\nFor example, pay at any AXS machine.", "Total Amount: S$900.00\nThis bill must be settled by 9 January 2027."]) assert.equal(of(WHOLE + s + DUE), "by 9 Jan 2027", s);
  });
  await test("a bill paid in part still asks, whatever it calls the rest", () => {
    const TOP = "Fern Road Hospital\nTax Invoice\nInvoice No. FR/26/00812\nPatient Name: Ivo Lindgren\nTotal Amount: S$900.00\n", DUE = "\nDue date: 09/01/2027";
    for (const s of ["Paid by insurer: S$600.00\nYou pay: S$300.00", "MediSave: S$600.00\nPatient share: S$300.00", "Less paid: S$600.00\nNett payable: S$300.00", "Payment received: S$600.00\nBalance to be paid: S$300.00", "Paid by insurer: S$600.00\nPlease pay S$300.00 by 9 January 2027.",
      "Paid by insurer: S$450.00\nTotal paid: S$450.00\nYou pay: S$450.00", "Payment: 14 days from the invoice date", "Deposit paid: S$300.00", "Instalment 1 paid S$450.00", "Payments made by cheque should quote bill 00812"]) assert.equal(of(TOP + s + DUE), "by 9 Jan 2027", s);
    for (const s of ["Paid by card: S$500.00\nPaid by cash: S$400.00", "Deposit paid S$300.00\nPaid by insurer S$600.00", "Instalment 1 paid S$450.00\nInstalment 2 paid S$450.00", "Settled by insurer: S$600.00\nMediSave: S$300.00"]) assert.equal(of(TOP + s + DUE), null, s);
  });
  await test("a deposit or an instalment paid never settles a bill whose total is not told, nor does one still to be paid", () => {
    const TOP = "Fern Road Hospital\nTax Invoice\nInvoice No. FR/26/00812\nPatient Name: Ivo Lindgren\n", DUE = "\nDue date: 09/01/2027";
    for (const s of ["Room: S$700.00\nSurgery: S$200.00\nDeposit paid: S$300.00", "Grand total: S$900.00\nDeposit paid: S$300.00", "Total charges: S$900.00\nInstalment 1 paid: S$300.00", "Total charges: S$900.00\nDeposit received: S$300.00", "Hospital charges S$900.00\nDeposit paid S$300.00\nNett payable S$600.00",
      "Total Amount: S$900.00\nInstalment 1 paid S$450.00\nInstalment 2 payment: S$450.00", "Total Amount: S$900.00\nDeposit payment: S$900.00"]) assert.equal(of(TOP + s + DUE), "by 9 Jan 2027", s);
  });
  await test("more ways a bill asks", () => {
    for (const s of ["Payment terms: please pay by 9 January 2027.", "Due by 9 January 2027", "Please pay your share of S$300.00 by 9 January 2027.", "Pay online by 9 January 2027.", "We would be grateful if you could pay by 9 January 2027.", "Payment should reach us by 9 January 2027.",
      "Please settle the outstanding amount of S$300.00 by 9 January 2027 to avoid a late fee.", "Please pay S$300.00 by 9 January 2027 at any AXS machine."]) assert.equal(of(BILL + s), "by 9 Jan 2027", s);
    for (const s of ["Please pay S$300.00 by 9 January 2027 at any counter if you are not insured.", "Please pay by 9 January 2027 to avoid a late fee or by 20 January 2027 with one."]) assert.equal(of(BILL + s), null, s);
  });
  await test("a day gone, two days, a case, a changed day, or a day of something else", () => {
    for (const s of ["Please pay by 20 December 2026.", "Please pay before 26 December 2026.", "Please pay by 9 January 2027.\nPayment due date: 20/01/2027", "If you are not claiming, please pay by 9 January 2027.", "If your claim is declined:\nPlease pay by 9 January 2027.", "Please pay by 9 January 2027.\nYour payment date has been extended.",
      "Next review: 9 January 2027", "Please send your claim by 9 January 2027.", "Please pay within 14 days.", "Kestrel Health will pay by 9 January 2027.", "Antenatal visit\nDue date: 9 January 2027"]) assert.equal(of(BILL + s), null, s);
  });
  await test("Home's line has the bill's kind and number, never an amount", () => {
    const line = (t: string) => billAskLine([{ text: t }], billAskOf([{ text: t }], TODAY)!), PAY = "Please pay by 9 January 2027.";
    assert.equal(line(BILL + PAY), "A hospital bill (88120) asks for payment by 9 Jan 2027.");
    assert.equal(line(`Fern Road Clinic\nInvoice No: INV-2041\nTotal: S$80.00\n${PAY}`), "A clinic bill (INV-2041) asks for payment by 9 Jan 2027.");
    assert.equal(line(`Dr Ada Quill\nBill date: 20/12/2026\nTotal: S$80.00\n${PAY}`), "A medical bill asks for payment by 9 Jan 2027.");
    assert.equal(line(`Fern Road Hospital\nInvoice No. FR/26/00812\nTotal: S$80.00\n${PAY}`), "A hospital bill (FR/26/00812) asks for payment by 9 Jan 2027.");
    for (const t of ["Total bill: S$14,640.00", "Bill date: 20 December 2026", "Bill 20/12/2026", "Hospital bill\n4 December 2026", "Bill amount 14640.00"]) assert.equal(billNumber([{ text: t }]), null, t);
  });

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && /@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    const { query } = await import("@/lib/db/client");
    const id = randomUUID();
    try {
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household bills')", [id]);
      const person = async (name: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,'other') RETURNING id", [id, name])).rows[0].id;
      const ivo = await person("Ivo Lindgren"), maren = await person("Maren Lindgren"), otto = await person("Otto Vale");
      const doc = async (role: string, text: string, who: string) => {
        const p = (await query<{ id: string }>("INSERT INTO policies(account_id,family_member_id,original_filename,storage_key,document_role,processing_status) VALUES($1,$2,'a.pdf',gen_random_uuid()::text,$3,'ready') RETURNING id", [id, who, role])).rows[0].id;
        await query("INSERT INTO policy_members(account_id,policy_id,family_member_id,source) VALUES($1,$2,$3,'extraction') ON CONFLICT DO NOTHING", [id, p, who]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, p, text]);
      };
      const PAY = "Please pay by 9 January 2027.", LINE = "A hospital bill (88120) asks for payment by 9 Jan 2027.";
      const home = (who: string, name: string) => billAsksFor(id, { id: who, name }, TODAY);
      await test("on the patient's Home only, once for a bill uploaded twice, and not from another kind of paper", async () => {
        await doc("medical_bill", BILL + PAY, ivo); await doc("medical_bill", BILL + PAY, ivo); await doc("medical_bill", BILL + PAY, otto); await doc("other", BILL + PAY, maren);
        assert.deepEqual(await home(ivo, "Ivo Lindgren"), [LINE]); assert.deepEqual(await home(maren, "Maren Lindgren"), []);
        assert.deepEqual(await home(otto, "Otto Vale"), [], "the bill prints another patient");
      });
      await test("a receipt for that bill ends it; one for another bill does not", async () => {
        await doc("other", "Marsh Lane Hospital\nReceipt\nBill 77001\nPaid in full", ivo); assert.deepEqual(await home(ivo, "Ivo Lindgren"), [LINE]);
        await doc("claim_receipt", "Marsh Lane Hospital\nReceipt\nBill 88120\nPaid in full", ivo); assert.deepEqual(await home(ivo, "Ivo Lindgren"), []);
      });
      await test("the insurer's letter saying it paid that bill ends it too", async () => {
        await doc("medical_bill", (BILL + PAY).replace("88120", "90417"), ivo); assert.deepEqual(await home(ivo, "Ivo Lindgren"), [LINE.replace("88120", "90417")]);
        await doc("claim_decision", "Kestrel Health\nBill 90417\nWe have now paid the whole hospital bill.", ivo); assert.deepEqual(await home(ivo, "Ivo Lindgren"), []);
      });
    } finally { await query("DELETE FROM accounts WHERE id=$1", [id]); }
  } else console.log("database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL to run)");
  for (const f of failures) console.log("FAIL", f);
  console.log(`bill pay by: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
}
void main();
