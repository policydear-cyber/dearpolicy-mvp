/**
 * DC, 16 Nov 2026: answers say what the documents show and what to do, without narrating the checks behind them, and
 * give the insurer's contact details where they help, read only from the household's own documents.
 *
 * Part 1 (declutter): the narration goes, every safeguard stays: an amount card keeps every word; a sentence that adds
 * anything of its own stays; a left-out amount is still left out (and in the turn's report).
 * Part 2 (contacts): numbers, emails and websites are taken only where the page's own words say they reach the insurer;
 * a regulator's, an agent's, a hospital's, a fax, a policy number or a money figure is never one; a domain must carry the
 * insurer's own name. Any insurer, any layout; no contact found, nothing shown.
 * Part 3: the app's chat turn (runSimpleChat, scripted model, no network or database): the saved answer is the shown one.
 *   node --import tsx scripts/simple-answer/declutter-contacts-test.ts
 */
import assert from "node:assert/strict";
import { CONFIRM_AMOUNT_STEP, CONFIRM_OTHER_AMOUNT_STEP, declutterAnswer, withoutInForceCheck, withoutNarration } from "@/lib/simple-chat/declutter";
import { contactsHelp, contactsOnPage, insurerContactsFor } from "@/lib/simple-chat/insurer-contacts";
import { LEFT_OUT_AMOUNT, LEFT_OUT_FACT } from "@/lib/simple-chat/verify";
import { NARROWED_PAGES_NOTE } from "@/lib/benefit-table/chat";
import type { AnswerStatement } from "@/components/answer-cards";
import type { Household } from "@/lib/simple-chat/library";
import { runSimpleChat } from "@/lib/simple-chat/hook";
import type { SimpleModel } from "@/lib/simple-chat/model";
import type { ChatContext } from "@/lib/chat/workflow";

let passed = 0; const failures: string[] = [];
async function t(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; console.log(`ok - ${name}`); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`not ok - ${name}`); } }

const SEPARATE = "These are separate covers. The pages I used don't say whether one affects the other, so the insurer decides. They are not added up.";
const point = (id: string, text: string, extra: Partial<AnswerStatement> = {}): AnswerStatement => ({ id, kind: "uncertainty", text, fullText: text, conditions: [], ...extra });
const card = (id: string, text: string): AnswerStatement => ({ id, kind: "benefit_terms", text, fullText: text, conditions: ["Only if admitted for at least 24 hours."], personName: "Grace", amount: { text: "S$5,000", currencyResolved: true, illustration: false } });

const INFORCE = "Ask Harbourline Assurance whether Grace's accident cover is still in force before claiming on it.";

async function main() {
  // ------------------------------------------------------------------ part 1: declutter
  await t("the server's narration notes go, by id or by their words", () => {
    const a = { summary: "x", bottomLine: "x", nextSteps: [], statements: [card("s1", "Accidental death."), point("left-out-amount", LEFT_OUT_AMOUNT), point("narrowed-pages", NARROWED_PAGES_NOTE), point("left-out-fact", LEFT_OUT_FACT), point("m1", "I've left out an amount I couldn't match to your documents.")] };
    const removed = declutterAnswer(a);
    assert.deepEqual(a.statements.map((s) => s.id), ["s1"]);
    assert.equal(removed.length, 4);
  });
  await t("the separate-covers line goes whole, in a point, the bottom line or a step; nothing else in those sentences is touched", () => {
    const a = { summary: `Both covers pay on death. ${SEPARATE}`, bottomLine: `Both covers pay on death. ${SEPARATE}`, nextSteps: [`Tell the insurer within 30 days. ${SEPARATE}`],
      statements: [point("m1", SEPARATE), point("m2", `${SEPARATE} Claims must be made within 90 days.`)] };
    declutterAnswer(a);
    assert.equal(a.bottomLine, "Both covers pay on death.");
    assert.equal(a.summary, "Both covers pay on death.");
    assert.deepEqual(a.nextSteps, ["Tell the insurer within 30 days."]);
    assert.deepEqual(a.statements.map((s) => s.text), ["Claims must be made within 90 days."]);
  });
  await t("with a question shown, a step asking the household to tell DearPolicy the same thing goes; other steps stay (live 15 Dec)", () => {
    const q = [{ text: "What kind of injury was it?" }];
    const live = "Tell me the injury, such as a fracture, burn or disability, and I can show the amount that applies to each of you.";
    const a = { summary: "x", questions: q, nextSteps: [live, "Call the insurer within 30 days of the accident.", `Keep the hospital bill. Let me know which plan you claimed under.`, "Share the discharge summary with me."] };
    const removed = declutterAnswer(a);
    assert.deepEqual(a.nextSteps, ["Call the insurer within 30 days of the accident.", "Keep the hospital bill."]);
    assert.ok(removed.includes(live));
    // No question shown: the step is the only ask, so it stays.
    const b = { summary: "x", questions: [], nextSteps: [live] };
    declutterAnswer(b);
    assert.deepEqual(b.nextSteps, [live]);
    // Steps that never ask DearPolicy for anything stay, question or not.
    for (const step of ["Ask the insurer to send me a claim form.", "Call the hotline and say: “Please send me the claim form for my accident.”",
      "Ask the hospital to give me an itemised bill, then submit it with the claim.", "Ask your agent to show me the endorsement page.", "Email the claims team and ask them to tell me the status.",
      "Tell the insurer about the accident within 30 days.", "Give the claim form to your employer's HR.", "Send the medical report to Singlife.", "Show the hospital your policy card.", "Let your agent know about the claim.", "Share the bill with the insurer."]) {
      const c = { summary: "x", questions: q, nextSteps: [step] };
      declutterAnswer(c);
      assert.deepEqual(c.nextSteps, [step], step);
    }
  });
  await t("a sentence that says something of its own is never taken out (negative controls)", () => {
    for (const s of ["These are separate covers under the same policy, so both are counted.", "The Life policy and the PA policy can both pay; the PA benefit is paid only once.",
      "They are not added up because the PA benefit replaces the life benefit.", "The insurer decides whether the accident is covered.", "S$1,250 and S$1,500 come from different parts of your documents. They are not a total; the insurer decides which applies.",
      "This benefit can only be claimed under one scheme.", "Grace's hospital cash is left out of the Shield plan if she claims under it.",
      // Critic #505 M1: the model's own sentences that start like the note.
      "Left out amounts are those under the rider, which ends at age 65.", "I left out the rider because you asked only about the base plan."])
      assert.equal(withoutNarration(s), s, s);
  });
  await t("an amount card keeps every word, even a sentence that reads like narration", () => {
    const c = card("s1", `Accidental death. ${SEPARATE}`);
    const a = { summary: "x", statements: [c] };
    declutterAnswer(a);
    assert.equal(a.statements[0].text, `Accidental death. ${SEPARATE}`);
    assert.deepEqual(a.statements[0].conditions, ["Only if admitted for at least 24 hours."]);
  });
  await t("a point whose words all go but which carries a condition keeps its condition", () => {
    const a = { summary: "x", statements: [point("m1", SEPARATE, { conditions: ["Cover ends once the full sum insured is paid."] })] };
    declutterAnswer(a);
    assert.equal(a.statements.length, 1);
    assert.deepEqual(a.statements[0].conditions, ["Cover ends once the full sum insured is paid."]);
  });
  await t("a left-out amount with no amount shown becomes one step to confirm it; with an amount shown, nothing is added", () => {
    const none = { summary: "x", nextSteps: [] as string[], statements: [point("left-out-amount", LEFT_OUT_AMOUNT)] };
    declutterAnswer(none);
    assert.deepEqual(none.nextSteps, [CONFIRM_AMOUNT_STEP]);
    const some = { summary: "x", nextSteps: [] as string[], statements: [card("s1", "Accidental death."), point("left-out-amount", LEFT_OUT_AMOUNT)] };
    declutterAnswer(some);
    // Critic #505 M2: with other amounts shown, the household still gets a cue that another may apply.
    assert.deepEqual(some.nextSteps, [CONFIRM_OTHER_AMOUNT_STEP]);
  });

  await t("DECL-20261116-B/C: a sentence about what the app shows is taken out; one that says what the documents print stays", () => {
    // The display clause goes; the reason after it stays, in its own words (Critic #505 b70e90b M1).
    assert.equal(withoutNarration("Wei Ling has a hospital cash benefit after an accident. No amount card is shown for it, as the stay would need to follow an accident."), "Wei Ling has a hospital cash benefit after an accident. The stay would need to follow an accident.");
    assert.equal(withoutNarration("No amount is shown here because the policy pays actual hospital charges up to the ward limit."), "The policy pays actual hospital charges up to the ward limit.");
    assert.equal(withoutNarration("No amount card is shown for it; the benefit only covers emergency dental treatment."), "The benefit only covers emergency dental treatment.");
    // A point that cannot be separated from the display words keeps the whole sentence.
    for (const keep of ["No amount card is shown, but the schedule covers emergency dental treatment only."]) assert.equal(withoutNarration(keep), keep);
    assert.equal(withoutNarration("The PA plan has a hospital cash benefit. The pages shown do not give an amount for it that can be shown here."), "The PA plan has a hospital cash benefit.");
    // Kept: what the documents print, a condition, or a card mentioned without saying an amount is missing.
    for (const keep of ["The schedule prints no amount for outpatient care.", "Keep the card the hospital gives you for the claim.", "The benefit is not payable unless the stay follows an accident."])
      assert.equal(withoutNarration(keep), keep);
  });
  await t("DECL-20261116 b1: 'you can claim from <insurer>' is left as written (no 'may respond with from'), so the live and reopened answer match; an amount promise is still rewritten", async () => {
    const { scrubMonetaryText } = await import("@/lib/chat/monetary-boundary");
    assert.equal(scrubMonetaryText("so you can claim from Merlion General."), "so you can claim from Merlion General.");
    assert.match(scrubMonetaryText("You will get the benefit."), /^the policy may respond with the benefit\.$/);
  });
  await t("Critic #505 M1: a 'no amount shown' sentence taken out of an answer with no amount card adds the confirm step", () => {
    const a = { summary: "Grace has a dental benefit.", bottomLine: "Grace has a dental benefit.", details: [], nextSteps: [] as string[],
      statements: [{ id: "s1", kind: "fact", text: "The pages shown do not give an amount for it that can be shown here.", conditions: [] } as unknown as AnswerStatement] };
    declutterAnswer(a);
    assert.equal(a.statements.length, 0);
    assert.deepEqual(a.nextSteps, [CONFIRM_AMOUNT_STEP]);
  });
  // ------------------------------------------------------------------ part 2: contacts from the page
  const on = (text: string, insurer = "Harbourline Assurance plc") => contactsOnPage(text, 2, "Family PA Schedule", insurer).map((c) => `${c.kind}|${c.label}|${c.value}`);
  await t("a claims line printed in a sentence, with its label after it (TE fixture wording)", () => {
    assert.deepEqual(on("How to claim: notify Harbourline Assurance within 30 days of the accident on 0800 000 0000 (claims line) and send the completed claim form with the original hospital discharge summary."),
      ["phone|Claims|0800 000 0000"]);
  });
  await t("common layouts: hotline, +country code, Tel: with no spaces, 24-hour assistance, email and website of the insurer", () => {
    const page = "Customer Service Hotline: 1800 333 0333\nClaims Hotline +65 6788 8833\nTel: 62345678 (Mon-Fri)\n24-hour Emergency Assistance: +65 6322 2000\nEmail: claims@income.com.sg\nVisit www.income.com.sg/claims for forms.";
    assert.deepEqual(on(page, "NTUC Income Insurance Co-operative Limited"), ["phone|Phone|1800 333 0333", "phone|Claims|+65 6788 8833", "phone|Emergency assistance|+65 6322 2000", "phone|Phone|62345678", "email|Claims email|claims@income.com.sg", "website|Website|www.income.com.sg/claims"]);
  });
  await t("Critic #505 LOW: \"Private\" is a generic name word, so an insurer's own heading is still its own", () => {
    assert.deepEqual(on("AIA Singapore\nCustomer Care: 1800 248 8000", "AIA Singapore Private Limited"), ["phone|Phone|1800 248 8000"]);
  });
  await t("never the insurer's: a regulator or dispute body, an agent, a hospital, a fax, a policy number, a money figure, a date", () => {
    const page = ["If you are not satisfied, contact FIDReC at 6327 8878 or www.fidrec.com.sg.", "Your agent: John Tan, tel 9123 4567.", "Fax: 6222 1111", "Policy No. 1234 5678 9012 — quote it on all claims.",
      "Claims are paid up to S$ 20 000 per year.", "Call Raffles Hospital on 6311 1111 for admission.", "Period of insurance 01/01/2026 to 31/12/2026", "Contact the Monetary Authority of Singapore (MAS) at 6225 5577.",
      "Email your adviser at john.tan@gmail.com", "Claims enquiries: claims@thirdpartyadmin.com"].join("\n");
    assert.deepEqual(on(page), []);
  });
  await t("Critic #505 H1: another organisation's number, or an identifier, is never the insurer's", () => {
    for (const line of ["This plan is distributed by DBS Bank. Call DBS at 1800 111 1111 for help.", "MediShield Life is administered by the CPF Board. Call 1800 227 1188.",
      "If you have concerns, contact the Singapore Medical Council at 6355 0632.", "For claims, write to the Ministry of Health 6325 9220.",
      "Please call the hotline of HealthPlus TPA at 6100 2000 for claims.", "Emergency assistance is provided by Global Rescue Services. 24-hour hotline 6111 9999.",
      "Claim ID 1234-5678", "Claims reference 2026 1234 5678", "Account for claims payouts: 0123 4567 8901", "Claims period 2026-2027 1 Jan 2026 to 31 Dec 2026", "Please quote Claim No 3456 7890 when you call.",
      "Emergency assistance is provided by Global Rescue Services.\n24-hour hotline: 6111 9999"])
      assert.deepEqual(on(line), [], line);
  });
  await t("kept: the insurer named or speaking for itself, or a contact line of its own", () => {
    assert.deepEqual(on("For claims, call Harbourline Assurance on 6123 4567."), ["phone|Claims|6123 4567"]);
    assert.deepEqual(on("Questions? Please call our Customer Care team at 6234 5678."), ["phone|Phone|6234 5678"]);
    assert.deepEqual(on("CONTACT\nClaims Hotline: 6345 6789"), ["phone|Claims|6345 6789"]);
  });
  await t("Critic #505 H1 round 2: an everyday word of the insurer's name, another party a few lines up, another insurer's heading, 'by <Name>', 'call us' in another party's paragraph", () => {
    assert.deepEqual(on("For income tax queries, call IRAS at 1800 356 8300.", "Income Insurance Limited"), []);
    assert.deepEqual(on("Great savings! For claims under the travel add-on, call Allied World at 6423 0888.", "Great Eastern Life Assurance"), []);
    assert.deepEqual(on("EMERGENCY ASSISTANCE SERVICES\nYour overseas emergency assistance partner is Global Rescue Pte Ltd.\nThey operate around the clock.\nWhat to do\n24-hour Hotline: +65 6338 7800"), []);
    assert.deepEqual(on("Mount Elizabeth Hospital\nAdmissions\nHotline: 6731 2218"), []);
    assert.deepEqual(on("AIA Singapore\nCustomer Care: 1800 248 8000"), []);
    assert.deepEqual(on("Medical Concierge by Healix\nCall: 6100 2000"), []);
    assert.deepEqual(on("HealthPlus Medical Claims Services handles all outpatient claims. Call us at 6100 2000."), []);
  });
  await t("Critic #505 H1 round 2 controls: the insurer's own heading, 'our' hotline, the insurer named in full, still kept", () => {
    assert.deepEqual(on("Harbourline Assurance\nClaims Hotline: +65 6788 8833"), ["phone|Claims|+65 6788 8833"]);
    assert.deepEqual(on("Please call our Customer Service hotline at 6788 8833."), ["phone|Phone|6788 8833"]);
    assert.deepEqual(on("For claims, call Income Insurance at 6788 1777.", "Income Insurance Limited"), ["phone|Claims|6788 1777"]);
    assert.deepEqual(on("Great Eastern Customer Service: 1800 248 2888", "Great Eastern Life Assurance"), ["phone|Phone|1800 248 2888"]);
  });
  await t("Critic #505 L1: a host that is only part of the insurer's name is not its domain", () => {
    assert.deepEqual(on("Visit www.line.com or email help@line.com"), []);
    assert.deepEqual(on("Email help@dent.sg", "Prudential Assurance Company Singapore"), []);
  });
  await t("a number with no words saying it reaches anyone is not a contact", () => {
    assert.deepEqual(on("Plan code 3456 7890\nMember 1234 5678"), []);
  });
  await t("an email or website is kept only on the insurer's own domain", () => {
    assert.deepEqual(on("Email claims@harbourline.co.uk or see https://www.harbourline.co.uk/claims"), ["email|Claims email|claims@harbourline.co.uk", "website|Website|https://www.harbourline.co.uk/claims"]);
    assert.deepEqual(on("Email claims@harbourline.co.uk", "Merlion General Insurance"), []);
  });
  await t("contacts help an answer with next steps, or a question about claiming or reaching the insurer; not a plain list question", () => {
    assert.ok(contactsHelp({ nextSteps: ["Send the claim form."] }, "what is Grace covered for?"));
    assert.ok(contactsHelp({ nextSteps: [] }, "How do I claim for Grace's fracture?"));
    assert.ok(contactsHelp({ nextSteps: [] }, "what's the hotline number?"));
    assert.ok(!contactsHelp({ nextSteps: [] }, "What is Grace covered for?"));
  });

  // ------------------------------------------------------------------ household selection
  const doc = (policyId: string, insurer: string | null, pages: { page: number; text: string }[], extra: Record<string, unknown> = {}) => ({ policyId, name: `${policyId}.pdf`, insurer, productName: `Product ${policyId}`, policyNumber: null,
    documentType: null, documentRole: null, effectiveDate: null, expiryDate: null, uploadedAt: "2026-09-01", uploadedFor: null, linkedPeople: ["Grace"], supersededAt: null, processingStatus: "ready", pages, ...extra });
  const HOUSE = { accountId: "a", members: [{ name: "Grace", relationship: "self" }], documents: [
    doc("A1", "Harbourline Assurance plc", [{ page: 1, text: "Schedule. Grace S$20,000" }]),
    doc("A2", "HARBOURLINE ASSURANCE", [{ page: 4, text: "Claims line: 0800 000 0000" }]),
    doc("B1", "Merlion General Insurance", [{ page: 1, text: "Customer service hotline 6000 0000" }]),
    doc("C1", "Orchid Life", [{ page: 1, text: "Hotline 6111 2222" }], { processingStatus: "failed" }),
    doc("D1", "Kallang Insurance", [{ page: 1, text: "Hotline 6333 4444" }], { supersededAt: "2026-10-01" }),
  ] } as unknown as Household;
  const label = (d: { policyId: string }) => `Doc ${d.policyId}`;
  await t("contacts for the cited documents' insurers, from that insurer's other documents too; not for insurers the answer does not cite", () => {
    const got = insurerContactsFor(HOUSE, { citations: [{ policyId: "A1" } as never] }, label);
    assert.deepEqual(got, [{ insurer: "Harbourline Assurance plc", items: [{ kind: "phone", label: "Claims", value: "0800 000 0000", source: { policyName: "Doc A2", page: 4 } }] }]);
  });
  await t("DECL-20261116 c1: a question naming one insurer shows only that insurer's contacts, never another cited one's", () => {
    const both = { citations: [{ policyId: "A1" } as never, { policyId: "B1" } as never] };
    // Names Merlion: only Merlion, even though Harbourline is cited first.
    assert.deepEqual(insurerContactsFor(HOUSE, both, label, "How do I claim from Merlion?").map((c) => c.insurer), ["Merlion General Insurance"]);
    // Names Merlion, which the answer does not cite: its contact still comes from its own pages.
    assert.deepEqual(insurerContactsFor(HOUSE, { citations: [{ policyId: "A1" } as never] }, label, "How do I claim with Merlion General?").map((c) => c.insurer), ["Merlion General Insurance"]);
    // Names Orchid Life (no readable page with a contact): nothing, not the cited Harbourline or Merlion numbers.
    assert.deepEqual(insurerContactsFor(HOUSE, both, label, "How do I make a claim with Orchid Life for Daniel's hospital stay?"), []);
    // Names no insurer: every cited insurer, as before.
    assert.deepEqual(insurerContactsFor(HOUSE, both, label, "How do I claim for Grace?").map((c) => c.insurer), ["Harbourline Assurance plc", "Merlion General Insurance"]);
    // The next steps name one cited insurer ("Call Merlion…"): only that insurer's contacts, not another cited insurer's
    // whose policy the answer set aside (DC 16 Dec; live q1: FWD's contacts under a Singlife step).
    assert.deepEqual(insurerContactsFor(HOUSE, { ...both, nextSteps: ["Call Merlion General to ask about a hospital cash claim."] }, label, "What do I get if I'm hospitalised?").map((c) => c.insurer), ["Merlion General Insurance"]);
    // A step naming no cited insurer (or none at all) changes nothing: every cited insurer's contacts stay.
    assert.deepEqual(insurerContactsFor(HOUSE, { ...both, nextSteps: ["Call Orchid Life about it."] }, label, "What do I get if I'm hospitalised?").map((c) => c.insurer), ["Harbourline Assurance plc", "Merlion General Insurance"]);
    // A step telling the household NOT to contact an insurer never makes it the only contact (TE2 #950 MED).
    assert.deepEqual(insurerContactsFor(HOUSE, { ...both, nextSteps: ["You don't need to contact Merlion General for this; it only covers trips abroad."] }, label, "What do I get if I'm hospitalised?").map((c) => c.insurer), ["Harbourline Assurance plc", "Merlion General Insurance"]);
    // A question naming an insurer still decides, whatever the steps name (TE2 #950 m3).
    assert.deepEqual(insurerContactsFor(HOUSE, { ...both, nextSteps: ["Call Harbourline to start the claim."] }, label, "Can I claim with Merlion?").map((c) => c.insurer), ["Merlion General Insurance"]);
    // A step that names a cited insurer only in passing is no contact step (Critic #950 LOW).
    assert.deepEqual(insurerContactsFor(HOUSE, { ...both, nextSteps: ["Check your Merlion General schedule for the dates."] }, label, "What do I get if I'm hospitalised?").map((c) => c.insurer), ["Harbourline Assurance plc", "Merlion General Insurance"]);
    assert.deepEqual(insurerContactsFor(HOUSE, { ...both, nextSteps: ["Keep your hospital bill."] }, label, "What do I get if I'm hospitalised?").map((c) => c.insurer), ["Harbourline Assurance plc", "Merlion General Insurance"]);
  });
  await t("Critic #505 H1 (4817c8f): a common word in the question never names an insurer; the cited insurer's contacts stay", () => {
    const d2 = (id: string, insurer: string, text: string) => doc(id, insurer, [{ page: 1, text }]);
    const house = (docs: unknown[]) => ({ accountId: "a", members: [{ name: "Grace", relationship: "self" }], documents: docs } as unknown as Household);
    const cites = (id: string) => ({ citations: [{ policyId: id } as never] });
    const names = (h: Household, a: ReturnType<typeof cites>, q: string) => insurerContactsFor(h, a, label, q).map((c) => c.insurer);
    const h1 = house([d2("P1", "AIA Singapore Private Limited", "Claims hotline 1800 248 8000"), d2("P2", "Income Insurance Limited", "Claims hotline 6788 1122")]);
    assert.deepEqual(names(h1, cites("P1"), "My income stopped while I was in hospital, how do I claim?"), ["AIA Singapore Private Limited"]);
    const h2 = house([d2("Q1", "Great Eastern Life Assurance", "Claims hotline 1800 248 2888"), d2("Q2", "Prudential Assurance Company Singapore", "Claims hotline 1800 333 0333")]);
    assert.deepEqual(names(h2, cites("Q2"), "Great, so how do I claim for the fracture?"), ["Prudential Assurance Company Singapore"]);
    const h3 = house([d2("R1", "Raffles Health Insurance", "Claims hotline 6311 2000"), d2("R2", "AIA Singapore Private Limited", "Claims hotline 1800 248 8000")]);
    assert.deepEqual(names(h3, cites("R2"), "I was admitted to Raffles Hospital, who do I call?"), ["AIA Singapore Private Limited"]);
    // Controls: a full name typed in lower case, or a one-word name as printed, does name the insurer.
    assert.deepEqual(names(h2, cites("Q2"), "how do i claim with great eastern?"), ["Great Eastern Life Assurance"]);
    assert.deepEqual(names(h3, cites("R2"), "how do I claim from raffles health?"), ["Raffles Health Insurance"]);
    assert.deepEqual(names(h1, cites("P2"), "who do I call at AIA?"), ["AIA Singapore Private Limited"]);
    const h4 = house([d2("O1", "Orchid Life Assurance", "Customer hotline 6222 3333"), d2("M1", "Merlion General Insurance Pte Ltd", "Claims hotline 6000 0000")]);
    assert.deepEqual(names(h4, cites("M1"), "How do I claim with Orchid Life?"), ["Orchid Life Assurance"]);
    // Critic LOW: a one-word name typed as an everyday word in lower case does not name the insurer.
    const h5 = house([d2("F1", "FWD Singapore Pte Ltd", "Claims hotline 6820 8888"), d2("L1", "Liberty Insurance Pte Ltd", "Claims hotline 6221 8611"), d2("M2", "Merlion General Insurance Pte Ltd", "Claims hotline 6000 0000")]);
    assert.deepEqual(names(h5, cites("M2"), "can you fwd me the claim form?"), ["Merlion General Insurance Pte Ltd"]);
    assert.deepEqual(names(h5, cites("M2"), "how do i claim? i want my liberty back"), ["Merlion General Insurance Pte Ltd"]);
    assert.deepEqual(names(h5, cites("M2"), "how do I claim with FWD?"), ["FWD Singapore Pte Ltd"]);
    assert.deepEqual(names(h5, cites("M2"), "how do i claim with liberty insurance?"), ["Liberty Insurance Pte Ltd"]);
  });
  await t("a document not read, or replaced by a newer one, gives no contact; no contact found shows nothing", () => {
    assert.deepEqual(insurerContactsFor(HOUSE, { citations: [{ policyId: "C1" } as never, { policyId: "D1" } as never] }, label), []);
    assert.deepEqual(insurerContactsFor(HOUSE, { citations: [] }, label), []);
  });

  await t("a step asking whether a cover is still in force goes, unless the question asks about status (live pass 23 Dec)", () => {
    const a = { nextSteps: [INFORCE, "Keep the hospital bill. Check with Harbourline whether her plan is active before you claim.", "Call the claims line within 30 days."] };
    assert.deepEqual(withoutInForceCheck(a, "Grace broke her arm in an accident. What do we get?"), [INFORCE, "Check with Harbourline whether her plan is active before you claim."]);
    assert.deepEqual(a.nextSteps, ["Keep the hospital bill.", "Call the claims line within 30 days."]);
    for (const q of ["Is Grace's accident policy still in force?", "Has her plan lapsed?", "Is it still active?", "Did my policy renew?",
      "My premium is overdue, can I still claim for my surgery?", "I missed a payment, can I claim my hospital bill?", "We stopped paying last year. Can we claim?", "The premium was not paid in March; can I claim?"]) {
      const b = { nextSteps: [INFORCE] };
      assert.deepEqual(withoutInForceCheck(b, q), [], q);
      assert.deepEqual(b.nextSteps, [INFORCE], q);
    }
    // A sentence that carries a condition, a time limit, a figure or a real action stays (Critic #1251).
    const kept = ["Your claim is payable only if the policy is in force on the date of the accident.",
      "If the policy is active at the time of diagnosis, send the claim form within 30 days.",
      "If the cover is in force, the benefit is S$10,000 less any prior payment.",
      "Make sure the premiums are paid so that the policy remains in force.",
      "Claims are paid if the policy is in force. Send the form within 30 days.",
      "Ask the insurer whether the policy is in force within 30 days of the accident.",
      "Check whether the policy is in force, and send the claim form.",
      "Check whether the policy is in force and send the claim form.",
      "Check whether the policy is in force and the premium is paid up to date.",
      "Ask whether the policy is in force and if the claim is covered.",
      "Ask whether your policy is in force or whether the rider was cancelled.",
      "Contact the insurer to ask if the rider is still active and send the form",
      "Check whether the policy is still in force. Otherwise the claim fails."];
    const d = { nextSteps: [...kept] };
    assert.deepEqual(withoutInForceCheck(d, "Can I claim for my broken arm?"), []);
    assert.deepEqual(d.nextSteps, kept);
    // Steps that only name a status word stay.
    const c = { nextSteps: ["Ask the insurer which riders are attached to the plan.", "Keep the policy in force by paying the premium on time."] };
    assert.deepEqual(withoutInForceCheck(c, "What do we get?"), []);
    assert.equal(c.nextSteps.length, 2);
  });

  // ------------------------------------------------------------------ part 3: the app's chat turn
  await t("in the app's chat turn: the separate-covers point is not saved, contacts are saved from the pages, and the model's own numbers are not used", async () => {
    const H = { accountId: "44444444-4444-4444-4444-444444444444", members: [{ name: "Grace Tan", relationship: "self" }], documents: [
      doc("aaaaaaaa-0000-0000-0000-000000000001", "Harbourline Assurance plc", [{ page: 1, text: "PERSONAL ACCIDENT SCHEDULE\nInsured: Grace Tan\nAccidental death benefit S$100,000" },
        { page: 2, text: "How to claim: notify Harbourline Assurance within 30 days of the accident on 0800 000 0000 (claims line)." }], { name: "PA Schedule.pdf", linkedPeople: ["Grace Tan"] }),
    ] } as unknown as Household;
    const model: SimpleModel = { choice: { provider: "anthropic", model: "test" }, async call() {
      return { json: { bottomLine: "Grace's personal accident policy pays an accidental death benefit.", question: null,
        nextSteps: ["Notify Harbourline Assurance within 30 days of the accident.", INFORCE],
        statements: [
          { kind: "fact", text: "Grace's personal accident policy pays an accidental death benefit.", person: "Grace Tan", document: "D1", quote: "Accidental death benefit", amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null },
          { kind: "uncertainty", text: SEPARATE, person: null, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null },
        ] }, stopReason: "end_turn", model: "test", usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 } };
    } };
    const context = { request: { accountId: H.accountId, familyMemberId: null, question: "If Grace died in an accident, what do we do?", submittedQuestion: "If Grace died in an accident, what do we do?" },
      family: [{ id: "p1", display_name: "Grace Tan", preferred_name: null, relationship: "self" }], people: [],
      conversation: { id: "c1", account_id: H.accountId, family_member_id: null, title: "t", revision: 1, state: {} }, token: {}, holdings: [] } as unknown as ChatContext;
    const saved: { answer: Record<string, unknown> & { statements?: AnswerStatement[] }; state: { simpleChat: { turns: { report: { sentencesLeftOut: string[] } }[] } } }[] = [];
    const out = await runSimpleChat(context, {}, { model, household: async () => H, history: async () => [], save: (async (x: unknown) => { saved.push(x as never); }) as never, ledger: false, table: async () => null, today: () => new Date("2026-11-16T04:00:00Z") });
    const answer = saved[0].answer;
    assert.ok(!JSON.stringify(answer).includes("These are separate covers"), JSON.stringify(answer.statements));
    assert.ok(saved[0].state.simpleChat.turns[0].report.sentencesLeftOut.some((s) => s.includes("These are separate covers")), "kept in the report");
    assert.deepEqual(answer.nextSteps, ["Notify Harbourline Assurance within 30 days of the accident."]);
    assert.ok(saved[0].state.simpleChat.turns[0].report.sentencesLeftOut.includes(INFORCE), "the in-force step is in the report");
    assert.deepEqual(answer.insurerContacts, [{ insurer: "Harbourline Assurance plc", items: [{ kind: "phone", label: "Claims", value: "0800 000 0000", source: { policyName: (answer.insurerContacts as { items: { source: { policyName: string } }[] }[])[0].items[0].source.policyName, page: 2 } }] }]);
    // The answer returned is the answer saved.
    assert.deepEqual(JSON.parse(JSON.stringify(out.answer)), JSON.parse(JSON.stringify(answer)));
  });

  console.log(`declutter + contacts: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  FAIL ${f}`);
  if (failures.length) process.exit(1);
}
void main();
