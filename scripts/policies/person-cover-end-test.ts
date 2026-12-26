/** A letter that ends one insured person's cover on a shared policy takes it off that person's cover on Home and Coverage,
 * and nobody else's (TE2 round 156). Pure cases, then the real routes against a disposable PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run policies:person-cover-end-test */
import assert from "node:assert/strict";
import { personEndLine } from "@/lib/policies/person-end-words";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { printedDay } from "@/lib/benefit-table/dates";
import { personCoverEnds, printedPersonCoverEnds, saysPersonBack, type CoverEndPerson } from "@/lib/policies/person-cover-end";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const TODAY = printedDay("25/12/2026")!;
const SON: CoverEndPerson = { id: "son", names: ["Imran Aziz"], relationship: "child", only: true };
const FAMILY: CoverEndPerson[] = [{ id: "self", names: ["Noor Aziz"], relationship: "self" }, SON, { id: "girl", names: ["Hana Aziz"], relationship: "child" }];
const read = (text: string, people = FAMILY) => printedPersonCoverEnds([{ page: 1, text: `Example Mutual\nPolicy Number: GH-70881\nInsured dependant: Imran Aziz\nDear Noor Aziz,\n${text}` }], people, TODAY, { number: "GH-70881" }).map((e) => [e.memberId, e.on, e.passed, e.convertBy]);

async function main() {
  for (const text of ["Cover for Imran Aziz under this policy ended on 30/11/2026.", "Imran Aziz's cover ended on 30 November 2026.", "Cover for Imran Aziz ended on 30/11/2026.\nCover for your other dependants continues.",
    "Cover for Imran Aziz under this policy was cancelled on 30/11/2026. Cover for your other dependants continues.", "Imran Aziz is no longer covered under this policy from 30/11/2026.",
    "We have removed Imran Aziz from this policy with effect from 30/11/2026.", "Your child's cover was cancelled on 30/11/2026.", "Cover for Imran Aziz ended on 30/11/2026.\nClaims for treatment before that date can still be made.\nIf you have any questions, please call us on 6123 4567.\nThank you for insuring with us.",
    "Imran Aziz’s cover under your policy was terminated on 30/11/2026 as the age limit was reached.", "We write to confirm that cover for your son, Imran Aziz, under policy ended on 30/11/2026.".replace("under policy ", ""),
    "Mr Imran Aziz has been removed from your group policy GH-70881 with effect from 30 Nov 2026.", "Please note that cover for\nImran Aziz under this policy ended on 30/11/2026.", "Imran Aziz's last day of cover was 30/11/2026."])
    await test(`ended for him only: ${text.slice(0, 90)}`, () => assert.deepEqual(read(text), [["son", "2026-11-30", true, null]]));
  await test("an ordinary letter around it still reads, and one letter can end two people's cover", () => {
    assert.deepEqual(read("Date: 02/12/2026\nThe cover for Imran Aziz ended on 30/11/2026.\nA refund of premium of S$120.00 will be paid to you.\nHana Aziz is not affected.\nThis is a computer-generated letter. No signature is required.\nYours sincerely,\nTan Mei Ling\nCustomer Care\nPage 1 of 1"), [["son", "2026-11-30", true, null]]);
    assert.deepEqual(read("Cover for Imran Aziz ended on 30/11/2026.\nCover for Hana Aziz ended on 15/12/2026."), [["son", "2026-11-30", true, null], ["girl", "2026-12-15", true, null]]);
    assert.deepEqual(printedPersonCoverEnds([{ page: 1, text: "Example Mutual\nPolicy No: GH-70881\nDate: 02/12/2026\nCover for Imran Aziz ended on 30/11/2026." }], FAMILY, TODAY, { number: "GH-70881" }).length, 1);
    assert.deepEqual(printedPersonCoverEnds([{ page: 1, text: "Example Mutual\nPolicy No. GH-70881\nDear Mr. Aziz,\nCover for Mr. Imran Aziz ended on 30/11/2026." }], FAMILY, TODAY, { number: "GH-70881" }).length, 1, "a full stop after No. or Mr. ends no sentence");
    for (const head of ["DRAFT\nDear Noor Aziz,", "Proposed change\nDear Noor Aziz,", "Policy No: GH-70881\nVision Care"]) assert.deepEqual(printedPersonCoverEnds([{ page: 1, text: `Example Mutual\n${head}\nCover for Imran Aziz ended on 30/11/2026.` }], FAMILY, TODAY, { number: "GH-70881" }), [], head);
  });
  // TE2 on #1461: what these letters ordinarily add never makes the letter unreadable.
  for (const x of ["Please return the medical card for Imran Aziz.", "Please destroy the medical card.", "Please return his membership card to your HR department.", "For enquiries, call 6555 0100.", "For any queries, please contact us at help@example.com.", "We are sorry to see you go.",
    "No claims will be paid for treatment after this date.", "Treatment after that date will not be covered.", "Your new premium is S$310.00 a year.", "Your new annual premium will be SGD 1,310.00 from 01/12/2026.", "Cover for Imran Aziz has not been reinstated.", "His cover has not been reinstated.",
    "Any claim for treatment after this date will not be paid.", "A refund of S$45.00 will be credited to your account.", "Imran may apply for a personal plan within 30 days.", "This is because Imran has reached the age limit of 25.", "Claims for treatment before this date can still be submitted by 31/12/2026.", "Please return the medical card for Imran.",
    "You may apply to have cover reinstated.", "You may apply to have his cover reinstated within 30 days of that date.", "Cover for Hana Aziz has been reinstated from 01/12/2026."])
    await test(`still ended beside: ${x}`, () => assert.deepEqual(read(`Cover for Imran Aziz ended on 30/11/2026.\n${x}`), [["son", "2026-11-30", true, null]]));
  await test("a request the letter answers", () => { for (const x of ["We refer to your request dated 15/11/2026.", "Thank you for your letter of 15 November 2026.", "We refer to your request dated 15/11/2026 to remove Imran Aziz from this policy."]) assert.deepEqual(read(`${x}\nCover for Imran Aziz ended on 30/11/2026.`).length, 1, x); });
  for (const x of ["Imran remains covered.", "This is because Imran has moved to our other plan.", "Please return the medical card for Hana.", "Cover for Imran Aziz has been reinstated.", "His cover has been reinstated.", "Please return the form to keep the medical card for Imran Aziz.", "Please return the medical card for Hana Aziz.", "For enquiries about his other cover, call 6555 0100.", "No claims will be paid for dental treatment after this date.",
    "Your new premium is S$310.00 a year for Imran Aziz.", "You may apply to have his dental cover reinstated.", "We refer to your request dated 15/11/2026 to keep Imran Aziz on this policy.", "Cover has been reinstated.", "Cover for Hana Aziz and Imran Aziz has been reinstated."])
    await test(`still nothing ended beside: ${x}`, () => assert.deepEqual(read(`Cover for Imran Aziz ended on 30/11/2026.\n${x}`), []));
  await test("a cover that ends on the person's last day of work (TE2 round 165 #2)", () => {
    const grace: CoverEndPerson = { id: "self", names: ["Noor Aziz"], relationship: "self", only: true }, others = FAMILY.slice(1).map((p) => ({ ...p, only: false }));
    const of = (body: string, to = "Noor Aziz", me = grace) => printedPersonCoverEnds([{ page: 1, text: `Example Mutual\nExample Group Benefits\nPolicy Number: GH-70881\nDate: 10/12/2026\nDear ${to},\n${body}` }], [me, ...others], TODAY, { number: "GH-70881", product: "Example Group Benefits" }).map((e) => [e.memberId, e.on, e.passed, e.convertBy]);
    const withRow = (row: string, body: string) => printedPersonCoverEnds([{ page: 1, text: `Example Mutual\nPolicy Number: GH-70881\n${row}\nDear Sir/Madam,\n${body}` }], [grace, ...others], TODAY, { number: "GH-70881" }).map((e) => [e.memberId, e.on, e.passed, e.convertBy]);
    const SAID = "Your cover under this policy ends on your last day of work, 30/12/2026.", END = [["self", "2026-12-30", false, null]];
    for (const body of [SAID, SAID + "\nYou may convert your group term life to a personal policy within 30 days.", "Your cover will end on your last day of employment (30 December 2026).", "Your insurance cover ends on your last working day, 30/12/2026."]) assert.deepEqual(of(body), END, body);
    // A greeting that names no one: her full name must be printed, and no other family member's.
    const near = (above: string, to: string) => printedPersonCoverEnds([{ page: 1, text: `Example Mutual\n${above}\nPolicy Number: GH-70881\nDear ${to},\n${SAID}` }], [grace, ...others], TODAY, { number: "GH-70881" }).map((e) => [e.memberId, e.on, e.passed, e.convertBy]);
    for (const above of ["Ms Noor Aziz\n12 Elm Road", "Attention: Noor Aziz", "Staff name: Noor Aziz", "Re: Noor Aziz", "Employee: Noor Aziz (S****567A)"]) for (const to of ["Sir/Madam", "Member"]) assert.deepEqual(near(above, to), END, above);
    for (const above of ["", "Mr Imran Aziz\n12 Elm Road", "Attention: Imran Aziz", "Staff name: Imran Aziz", "Re: Imran Aziz", "Mr Daniel Koh\n12 Elm Road", "Omar Noor Aziz\n12 Elm Road", "Attention: Omar Noor Aziz", "Ms Noor Aziz\nMr Imran Aziz"]) for (const to of ["Sir/Madam", "Member"]) assert.deepEqual(near(above, to), [], above);
    assert.deepEqual(of(SAID + "\nYou may convert your group term life to a personal policy by 29/01/2027."), [["self", "2026-12-30", false, "2027-01-29"]]);
    for (const body of ["Your cover under this policy ends on your last day of work.", "Your dental cover ends on your last day of work, 30/12/2026.", "Your cover ends on your last day of work, 30/12/2026, unless you transfer.", SAID + "\nYour cover continues while you are on paid leave.", "Your cover starts on your first day of work, 30/12/2026."]) assert.deepEqual(of(body), [], body);
    // A letter to someone else, or one linked to more than this person, is not about them.
    for (const to of ["Daniel Koh", "Imran Aziz", "Mr Imran Aziz", "Mr Aziz", "Omar Aziz", "Omar Noor Aziz", "Imran"]) assert.deepEqual(of(SAID, to), [], to);
    for (const row of ["Member: Imran Aziz", "Employee: Omar Aziz", "Insured person: Imran Aziz", "Policyholder: Omar Aziz"]) assert.deepEqual(withRow(row, SAID), [], row);
    for (const row of ["Member: Noor Aziz", "Employee: Ms Noor Aziz (S****567A)", "Policyholder: Example Logistics\nMember: Noor Aziz"]) assert.deepEqual(withRow(row, SAID), END, row);
    for (const row of ["Policyholder: Example Logistics", "Member: 12345"]) assert.deepEqual(withRow(row, SAID), [], row);
    // One Aziz in the household: "Dear Ms Aziz" is her.
    assert.equal(printedPersonCoverEnds([{ page: 1, text: `Example Mutual\nPolicy Number: GH-70881\nDear Ms Aziz,\n${SAID}` }], [grace, { id: "mum", names: ["Lina Haddad"], relationship: "parent" }], TODAY, { number: "GH-70881" }).length, 1);
    assert.deepEqual(of(SAID, "Noor Aziz", { ...grace, only: false }), []);
  });
  await test("another letter brings the person back only by saying so", () => {
    const back = (text: string) => saysPersonBack([{ text }], { ...FAMILY.find((p) => p.id === "son")!, only: false }, FAMILY);
    for (const t of ["Cover for Imran Aziz has been reinstated.", "Imran Aziz\nHis cover has been reinstated.", "Cover for Hana Aziz and Imran Aziz has been reinstated.", "Cover for Imran Aziz has not been reinstated.\nWe will continue his cover.", "Imran Aziz\nCover for Hana Aziz has been reinstated.\nImran is also back.", "We wrote that:\nCover for Imran Aziz has not been reinstated.\nThat was wrong."]) assert.equal(back(t), true, t);
    for (const t of ["Cover for Imran Aziz has not been reinstated.", "Imran Aziz\nYou may apply to have cover reinstated.", "Imran Aziz's cover ended on 30/11/2026.\nCover for Hana Aziz has been reinstated."]) assert.equal(back(t), false, t);
  });
  await test("a day still to come is not passed, and the day to convert by is read", () => {
    assert.deepEqual(read("Imran Aziz turns 25 on 14/01/2027.\nCover for Imran Aziz under this policy ends on 31/03/2027.\nImran Aziz may convert to a personal plan within 30 days of that date.\nCover for your other dependants continues."), [["son", "2027-03-31", false, "2027-04-30"]]);
    assert.deepEqual(read("Imran Aziz's cover will end on 31 March 2027. You can convert it to a personal plan by 15 April 2027."), [["son", "2027-03-31", false, "2027-04-15"]]);
    assert.deepEqual(read("Cover for Imran Aziz ends on 25/12/2026."), [["son", "2026-12-25", false, null]]);
    assert.deepEqual(read("Imran Aziz is no longer covered from 25/12/2026."), [["son", "2026-12-25", true, null]]);
  });
  for (const text of ["Your policy ended on 30/11/2026.", "The dependant's cover has ended.", "Imran Aziz's dental cover ended on 30/11/2026.", "Cover for Imran Aziz ended on 30/11/2026 for dental treatment only.",
    "Cover for Imran Aziz ended on 30/11/2026 unless you pay the premium.", "If you do not reply, cover for Imran Aziz ends on 31/03/2027.", "Cover for Imran Aziz ended on 30/11/2026. We have since reinstated it.",
    "Cover for Imran Aziz ended on 30/11/2026.\nOur earlier letter was sent in error.", "Cover for Imran Aziz ends on 31/03/2027.\nPlease send proof of full-time study to keep his cover.", "Cover for Imran Aziz Khan ended on 30/11/2026.",
    "Cover for Imran Aziz ended on 30/11/2026.\nImran Aziz's cover was cancelled on 15/12/2026.", "Cover for Imran Aziz ended on 30/11/2026.\nHis cover continues under your spouse's plan and this one.", "Cover for a child ends on the policy anniversary after age 25.",
    "Imran Aziz's cover ended when he turned 25.",
    // Critic on #1461: another policy, a part of the cover, a line that sets the sentence up, a warning whose day has passed.
    "Cover for Imran Aziz under your policy ZZ-99999 ended on 30/11/2026.", ...["This applies to his dental cover only.", "His hospital cover is not affected.", "His hospital cover is unchanged.", "He was covered again from 01/12/2026.",
      "His cover restarted on 05/12/2026.", "We have renewed his cover from 01/12/2026.", "He is now covered under this policy until 30/11/2027.", "Imran remains insured."].map((x) => `Cover for Imran Aziz ended on 30/11/2026.\n${x}`),
    "Cover for Imran Aziz ended on 30/11/2026 as regards outpatient treatment.", "Cover for Imran Aziz ended on 30/11/2026 because dental cover was dropped, but his hospital cover is unchanged.", "Benefit: Dental\nCover for Imran Aziz ended on 30/11/2026.",
    "If we do not hear from you by 1 November,\nImran Aziz's cover ends on 30/11/2026.", "We cannot confirm that\nCover for Imran Aziz ended on 30/11/2026.", "It is not correct that\nImran Aziz's cover ended on 30/11/2026.", "You asked whether\nCover for Imran Aziz ended on 30/11/2026.",
    ...["To avoid this, please pay the premium before that date.", "Please pay the outstanding premium by 15/11/2026.", "If he is a student, please tell us and we will continue his cover."].map((x) => `Imran Aziz's cover will end on 30/11/2026.\n${x}`),
    ...["Kindly settle the arrears by 15/11/2026.", "Return the enclosed form by 15/11/2026.", "Reply by 15/11/2026 to stop the above.", "The above is subject to your confirmation."].map((x) => `Imran Aziz's cover will end on 30/11/2026.\n${x}`),
    ...["Subject to your confirmation.", "The above is under review.", "The above was reversed on 05/12/2026.", "The above relates to vision care."].map((x) => `Cover for Imran Aziz ended on 30/11/2026.\n${x}`),
    ...["Vision Care", "Personal Accident", "Section: Life", "Proposed change:", "DRAFT", "Sample letter"].map((x) => `${x}\nCover for Imran Aziz ended on 30/11/2026.`),
    "Statement date: 11/20/2026\nCover for Imran Aziz ended on 03/04/2026."])
    await test(`nothing ended: ${text.slice(0, 90)}`, () => assert.deepEqual(read(text), []));
  await test("\"your son\" needs a letter linked to that one child, saved as a son or the only child", () => {
    const t = "Your son's cover was cancelled on 30/11/2026.", as = (relationship: string, only = "son") => FAMILY.map((p) => ({ ...p, only: p.id === only, relationship: p.id === "self" ? "self" : p.id === "son" ? relationship : "child" }));
    assert.deepEqual(read(t, as("son")).length, 1);
    assert.deepEqual(read(t, FAMILY.slice(0, 2)).length, 1);
    for (const people of [as("child"), as("daughter"), as("son", "none"), as("son", "self"), as("son", "girl")]) assert.deepEqual(read(t, people), []);
  });
  await test("a parent's cover ends, from an insurer whose name says benefits (TE2 round 182)", () => {
    const home = (rel = "Parent", only = true): CoverEndPerson[] => [{ id: "me", names: ["Noor Aziz"], relationship: "Me" }, { id: "kid", names: ["Hana Aziz"], relationship: "Child" }, { id: "mum", names: ["Lina Haddad"], relationship: rel, only }];
    const of = (body: string, people = home(), insurer: string | null = "Example Employee Benefits Pte. Ltd.", head = "Example Employee Benefits") => printedPersonCoverEnds([{ page: 1, text: `${head}\nExample Staff Family Care\nPolicy Number: GH-70881\nDate: 10/12/2026\nPolicyholder: Noor Aziz\nDear Noor Aziz,\n${body}\nCover for your other dependants continues.` }], people, TODAY, { number: "GH-70881", product: "Example Staff Family Care", insurer }).map((e) => [e.memberId, e.on, e.passed]);
    const LAST = [["mum", "2027-03-31", false]], FIRST = [["mum", "2027-04-01", false]];
    for (const t of ["Cover for Lina Haddad under this policy will end on 31/03/2027.", "Lina Haddad's cover under this policy ends on 31/03/2027 because parents are no longer covered.", "Your mother's cover under this policy ends on 31/03/2027.", "Cover for your parent under this policy will end on 31/03/2027.", "Cover for your mother, Lina Haddad, will end on 31/03/2027.",
      "We will not renew Lina Haddad's cover after 31/03/2027.", "We will not be renewing cover for Lina Haddad under this policy after 31/03/2027.", "Lina Haddad's cover will not be renewed after 31/03/2027."]) assert.deepEqual(of(t), LAST, t);
    for (const t of ["From 01/04/2027 your plan will no longer cover parents.", "Your plan will no longer cover parents from 01/04/2027.", "With effect from 1 April 2027, this policy will no longer cover Lina Haddad."]) assert.deepEqual(of(t), FIRST, t);
    // A kind of relative, or "your mother", is her only on a letter linked to her alone; a name in full still is.
    for (const t of ["From 01/04/2027 your plan will no longer cover parents.", "Your mother's cover under this policy ends on 31/03/2027."]) assert.deepEqual(of(t, home("Parent", false)), [], t);
    assert.deepEqual(of("Your mother's cover ends on 31/03/2027.", [...home(), { id: "dad", names: ["Omar Haddad"], relationship: "Parent" }]), [], "two parents");
    assert.deepEqual(of("Your father's cover ends on 31/03/2027.", home("Mother")), []);
    for (const t of ["From 01/04/2027 your plan will no longer cover children.", "From 01/04/2027 your plan will no longer cover parents for dental treatment.", "From 01/04/2027 your plan may no longer cover parents.", "We will not renew Lina Haddad's cover on 31/03/2027.", "We will not renew Lina Haddad's dental cover after 31/03/2027.", "We will not renew Lina Haddad's cover after 31/03/2027 unless you reply.",
      "Your mother-in-law's cover ends on 31/03/2027.", "Lina Haddad's cover ends on 31/03/2027 because parents are no longer covered for dental."]) assert.deepEqual(of(t), [], t);
    // What the letter says of the others takes nothing back (TE2 round 184); of her, it still does.
    for (const t of ["Cover for the rest of your family continues.", "The rest of your family is still covered.", "This does not affect cover for the rest of your family.", "This change does not affect your other dependants' cover.", "Everyone else on the policy stays covered.", "Cover for you and your children continues.", "You and your spouse are still covered."]) assert.deepEqual(of(`Lina Haddad's cover ends on 31/03/2027.\n${t}`), LAST, t);
    for (const t of ["Her cover continues until she leaves the country.", "This does not apply if she is still working.", "Cover for you and your parents continues.", "Cover for you and your mother continues.", "Cover for you and your dependants continues.", "This does not affect her cover.", "This does not affect cover for your family.", "Cover for the whole family continues.", "The rest of your family is still covered if you pay by 01/03/2027.", "This does not affect cover for the rest of your family, including Lina."]) assert.deepEqual(of(`Lina Haddad's cover ends on 31/03/2027.\n${t}`), [], t);
    assert.deepEqual(printedPersonCoverEnds([{ page: 1, text: "Example Mutual\nPolicy Number: GH-70881\nDear Lina Haddad,\nLina Haddad's cover ends on 31/03/2027.\nCover for you and your children continues." }], home(), TODAY, { number: "GH-70881" }), [], "written to her: you are her");
    // The letter is her own: "your mother", or parents as a kind, is someone else (Critic).
    const wife = (own: string, t: string) => printedPersonCoverEnds([{ page: 1, text: `Example Mutual\nPolicy Number: GH-70881\n${own}\n${t}` }], [{ id: "me", names: ["Noor Aziz"], relationship: "Me" }, { id: "wife", names: ["Sara Malik"], relationship: "Spouse", only: true }], TODAY, { number: "GH-70881" }).map((e) => [e.memberId, e.on]);
    for (const t of ["From 01/04/2027 your plan will no longer cover spouses.", "Your spouse's cover ends on 31/03/2027."]) {
      for (const own of ["Dear Sara Malik,", "Dear Ms Malik,", "Dear Sara,", "Dear Sir/Madam,", "Employee: Sara Malik\nDear Member,", "Policyholder: Example Trading Pte Ltd\nDear Member,"]) assert.deepEqual(wife(own, t), [], `${own} ${t}`);
      for (const own of ["Dear Noor Aziz,", "Dear Mr Aziz,", "Policyholder: Noor Aziz\nDear Member,"]) assert.equal(wife(own, t).length, 1, `${own} ${t}`);
    }
    assert.deepEqual(wife("Dear Sara Malik,", "Sara Malik's cover ends on 31/03/2027."), [["wife", "2027-03-31"]], "her own name still is her");
    assert.deepEqual(of("Cover for Lina Haddad will end on 31/03/2027.", home(), "Example Mutual Dental", "Example Mutual Dental"), []);
    // Only the insurer's own name is let through: a letterhead that names a part of the cover still stops it.
    const SAID = "Cover for Lina Haddad will end on 31/03/2027.";
    assert.deepEqual(of(SAID, home(), "Example Mutual"), []); assert.deepEqual(of(SAID, home(), null), []);
    assert.deepEqual(of(SAID, home(), "Example Employee Benefits", "Example Employee Benefits\nDental benefits"), []);
  });
  await test("a letter to somebody who has left the job (TE2 round 188 #1)", () => {
    const me: CoverEndPerson = { id: "self", names: ["Priya Raman"], relationship: "self", only: true }, spouse: CoverEndPerson = { id: "spouse", names: ["Arjun Raman"], relationship: "spouse" };
    const of = (body: string, o: { to?: string; only?: boolean } = {}) => printedPersonCoverEnds([{ page: 1, text: `Example Health\nExample Staff Care\nPolicy Number: EH-88011\nDate: 03/09/2026\nPolicyholder: Alder Trading Pte Ltd\nDear ${o.to ?? "Priya Raman"},\n${body}` }], [{ ...me, only: o.only ?? true }, spouse], TODAY, { number: "EH-88011", product: "Example Staff Care" }).map((e) => [e.memberId, e.on, e.passed]);
    const END = [["self", "2026-08-31", true]];
    for (const body of ["Your cover ended on 31/08/2026.", "Your cover under this policy ended on 31/08/2026.", "Your cover under your employer's plan ended on 31/08/2026.", "Your cover under your former employer’s group plan was terminated on 31 August 2026.",
      "You left Alder Trading Pte Ltd on 31/08/2026. Your cover under your employer's plan ended on that day.", "You left Alder Trading Pte. Ltd. on 31/08/2026.\nYour cover under your employer's plan\nended on that day.",
      "Your last day of work was 31/08/2026. Your cover ended on the same day.", "Your last working day was 31/08/2026.\nYour cover ended on 31/08/2026.", "Because you have left the company, your cover stopped on 31/08/2026.", "Your employment ended on 31/08/2026 and so did your cover.",
      "As you left your job on 31/08/2026, your group insurance has ended.", "We understand that you have left Alder Trading.\nYour cover ended on 31/08/2026.\nPlease return your medical card to your HR department.\nYours sincerely,\nExample Health"]) assert.deepEqual(of(body), END, body);
    assert.deepEqual(of("You are no longer covered under the group policy from 01/09/2026."), [["self", "2026-09-01", true]]);
    // What such a letter goes on to say (TE2, 26 Dec).
    const LEFT = "You left Alder Trading Pte Ltd on 31/08/2026.\nYour cover under your employer's plan ended on that day.\n";
    for (const more of ["You can change your group life cover to a personal policy.", "Please apply by 30/09/2026. No health questions are asked.", "You can change your group life cover to a personal policy.\nPlease apply by 30/09/2026. No health questions are asked.", "You can buy your own policy by 30/09/2026.",
      "You and your family can still claim for treatment before 31/08/2026.", "You can claim for treatment you received before 01/09/2026.", "You can still claim for treatment before 31/08/2026 by 30/11/2026.", "Please return your member card.", "You may apply for an individual health plan within 30 days of leaving.\nNo medical examination is needed.\nWe wish you well in your new job."]) assert.deepEqual(of(LEFT + more), END, more);
    for (const more of ["If you were in hospital on that day, your cover goes on until you go home.", "You can keep your group life cover until 30/09/2026.", "You have changed your group life cover to a personal policy.", "You can still claim for treatment after 31/08/2026.", "You can still claim for treatment up to 30/09/2026.", "You and your family can still claim for treatment until 31/12/2026.", "Please apply by 30/09/2026 or your cover will continue."]) assert.deepEqual(of(LEFT + more), [], more);
    assert.equal(printedPersonCoverEnds([{ page: 1, text: `Example Health\nPolicy Number: EH-88011\nDear Priya Raman,\n${LEFT}You can change your group life cover to a personal policy.\nPlease apply by 30/01/2027.` }], [me, spouse], TODAY, { number: "EH-88011" })[0].convertBy, "2027-01-30");
    assert.deepEqual(of("Your cover and your family's cover ended on 31/08/2026.\nYou and your family can still claim for treatment before that day."), [...END, ["spouse", "2026-08-31", true]]);
    assert.deepEqual(of("As you have left Alder Trading, your cover will end on 31/12/2026."), [["self", "2026-12-31", false]]);
    // The last day of work is the last day with cover, not the first without.
    assert.deepEqual(of("Your last day of work is 25/12/2026. Your cover ends on that day."), [["self", "2026-12-25", false]]);
    for (const body of ["Your cover and your family's cover ended on 31/08/2026.", "Your cover ended on 31/08/2026.\nYour family's cover ended on the same day.", "Your cover ended on 31/08/2026. Cover for your family also ended."]) assert.deepEqual(of(body), [...END, ["spouse", "2026-08-31", true]], body);
    // One relative goes with them; one the family does not have, or could be either of two, ends nothing for anyone else (TE2 round 198).
    for (const body of ["Your cover and your husband's cover under this plan ended on 31/08/2026.", "Your cover and your spouse’s cover ended on 31/08/2026.", "Your cover and Arjun Raman's cover ended on 31/08/2026.", "Cover for you and your husband ended on 31/08/2026.", "Your cover and that of your husband, Arjun Raman ended on 31/08/2026.",
      "You left Alder Trading Pte Ltd on 31/08/2026.\nYour cover and your husband's cover ended on that day."]) assert.deepEqual(of(body), [...END, ["spouse", "2026-08-31", true]], body);
    for (const body of ["Your cover and your son's cover ended on 31/08/2026.", "Your cover and your children's cover ended on 31/08/2026."]) assert.deepEqual(of(body), END, body);
    for (const body of ["Your husband's cover ended on 31/08/2026.", "Your husband's dental cover ended on 31/08/2026.", "Your cover and your husband's dental cover ended on 31/08/2026.", "Your cover and Tove Lund's cover ended on 31/08/2026.", "Your cover and your ex-husband's cover ended on 31/08/2026.", "Your cover and your husband's cover did not end on 31/08/2026."]) assert.deepEqual(of(body), [], body);
    assert.deepEqual(of("Your cover and your husband's cover ended on 31/08/2026.\nYour husband's cover continues."), []);
    const kids = (body: string, who: CoverEndPerson[]) => printedPersonCoverEnds([{ page: 1, text: `Policy Number: EH-88011\nDear Priya Raman,\n${body}` }], [me, spouse, ...who], TODAY, { number: "EH-88011" }).map((e) => e.memberId);
    const son = { id: "son", names: ["Dev Raman"], relationship: "son" }, girl = { id: "girl", names: ["Ila Raman"], relationship: "daughter" };
    assert.deepEqual(kids("Your cover and your children's cover ended on 31/08/2026.", [son, girl]), ["self", "son", "girl"]);
    assert.deepEqual(kids("Your cover and your son's cover ended on 31/08/2026.", [son, girl]), ["self", "son"]);
    assert.deepEqual(kids("Your cover and your child's cover ended on 31/08/2026.", [son, girl]), ["self"]);
    // "Ann Mary Lee" is not "Mary Lee" (Critic).
    const mary = { id: "mary", names: ["Mary Lee"], relationship: "mother" }, ann = { id: "ann", names: ["Ann Mary Lee"], relationship: "daughter" };
    for (const who of ["Ann Mary Lee", "Miss Ann Mary Lee", "your daughter, Ann Mary Lee"]) assert.deepEqual(kids(`Your cover and ${who}'s cover ended on 31/08/2026.`, [mary, ann]), ["self", "ann"], who);
    // A letter to the husband: "your wife" is the person whose household it is; to a grown child a relation says nothing sure.
    const toOther = (who: CoverEndPerson, body: string) => printedPersonCoverEnds([{ page: 1, text: `Policy Number: EH-88011\nDear ${who.names[0]},\n${body}` }], [{ ...me, only: false }, spouse, son].map((p) => (p.id === who.id ? { ...p, only: true } : p)), TODAY, { number: "EH-88011" }).map((e) => e.memberId).sort();
    assert.deepEqual(toOther(spouse, "Your cover and your wife's cover ended on 31/08/2026."), ["self", "spouse"]);
    assert.deepEqual(toOther(son, "Your cover and your wife's cover ended on 31/08/2026."), ["son"]);
    // The offer and its last day in one sentence.
    for (const offer of ["You can change to a personal plan without health questions if you apply by 30/01/2027.", "If you apply by 30/01/2027, you can change to a personal plan without any health checks."])
      assert.deepEqual(printedPersonCoverEnds([{ page: 1, text: `Policy Number: EH-88011\nDear Priya Raman,\nYour cover ended on 31/08/2026.\n${offer}` }], [me, spouse], TODAY, { number: "EH-88011" }).map((e) => [e.memberId, e.convertBy]), [["self", "2027-01-30"]], offer);
    for (const body of ["You left Alder Trading Pte Ltd on 31/08/2026.", "You left Alder Trading Pte Ltd on 31/08/2026.\nYour cover will continue until 31/12/2026.", "If you leave your job, your cover ends on that day.", "Your colleague left on 31/08/2026. Their cover ended on that day.",
      "You left Alder Trading Pte Ltd on 31/08/2026.\nYour dental cover ended on that day.", "Your cover ends on 31/12/2026.", "Your cover will end on 31/12/2026.", "Your cover ended on 31/08/2026.\nYour new cover started on 01/09/2026.", "Your cover under policy ZZ-10001 ended on 31/08/2026.",
      "Your cover ended on 31/08/2026 unless you have transferred.", "You left Alder Trading Pte Ltd on 31/08/2026. Your claim was paid on that day.", "Your cover ended on 08/31/2026.\nYour cover ended on 07/08/2026.", "Your family's cover ended on the same day.",
      "You left Alder Trading and remain insured as Arjun's spouse.\nYour cover ended on 31/08/2026.", "You left Alder Trading and have now rejoined.\nYour cover ended on 31/08/2026.", "You left Alder Trading on 31/08/2026 and joined Birch Pte Ltd on 01/09/2026. Your cover ended on that day.",
      "As you left the dental plan, your cover ended on 31/08/2026.", "Your cover ended on 31/08/2026 because you left the dental plan.", "You left the dental section on 31/08/2026. Your cover ended on that day.", "You left hospital on 03/03/2026. Your cover ended on that day."]) assert.deepEqual(of(body), [], body);
    assert.deepEqual(of("You left Smith and Sons Pte Ltd on August 31, 2026. Your cover ended on that day."), END);
    assert.deepEqual(of("Your cover ended on 31/08/2026.\nYour family's cover ended on the same day.\nCover for Arjun Raman continues."), END);
    // The letter dates the leaving, not the end: no page says "ended on" that day.
    const said = (body: string) => { const e = printedPersonCoverEnds([{ page: 1, text: `Dear Priya Raman,\n${body}` }], [me, spouse], TODAY, {})[0]; return personEndLine({ name: "Priya", on: e.on, onText: "31 Aug 2026", passed: true, ...(e.dayNotPrinted ? { dayNotPrinted: true as const } : {}) }, null); };
    assert.match(said("As you left your job on 31/08/2026, your group insurance has ended."), /has ended, so/); assert.match(said("Your cover ended on 31/08/2026."), /ended on 31 Aug 2026/);
    for (const o of [{ to: "Arjun Raman" }, { to: "Daniel Koh" }, { to: "Sir/Madam" }, { only: false }]) assert.deepEqual(of("Your cover ended on 31/08/2026.", o), [], JSON.stringify(o));
  });
  await test("a letter titled for a rider ends nobody's cover", () => assert.deepEqual(printedPersonCoverEnds([{ page: 1, text: "Dental Rider notice\nCover for Imran Aziz ended on 30/11/2026." }], FAMILY, TODAY), []));

  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("person cover end: route part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  } else {
    for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
    globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
    const accounts: string[] = [], tabled = Array.from({ length: 14 }, () => randomUUID());
    Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: tabled.join(",") });
    const { query } = await import("@/lib/db/client");
    const { GET: dashboard } = await import("@/app/api/dashboard/route");
    const { GET: coverage } = await import("@/app/api/coverage/route");
    const { GET: table } = await import("@/app/api/benefit-table/route");
    const DAY = 86_400_000, printed = (days: number) => new Date(Date.now() + 8 * 3_600_000 + days * DAY).toISOString().slice(0, 10).split("-").reverse().join("/"), iso = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
    async function household(id: string, o: { letter?: string; number?: string; later?: boolean; second?: string; product?: string; back?: string; mine?: string; hers?: boolean }) {
      accounts.push(id);
      const user = randomUUID();
      await query("INSERT INTO accounts(id,name) VALUES($1,'Test household person cover end')", [id]);
      await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
      const ids: string[] = [];
      for (const [name, rel] of [["Noor Aziz", "self"], ["Imran Aziz", "child"], ["Hana Aziz", "child"]]) ids.push((await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [id, name, rel])).rows[0].id);
      const add = async (role: string, product: string, number: string, people: string[], text: string, start: string | null) => {
        const pid = randomUUID(), own = role === "certificate";
        await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date)
          VALUES($1,$2,$3,$4,'Example Mutual',$5,'Hospitalisation',$6,$6,'ready','scan_clean',$7,$8,$9,$10)`, [pid, id, people[0], product, number, `${pid}.pdf`, own, role, own ? 95 : 40, start]);
        for (const m of people) await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, m, id]);
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, text]);
        if (own) for (const m of people) await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
          VALUES($1,$2,$3,'Hospitalisation',50000,'SGD',$4,1,'Annual limit S$50,000',true,true)`, [id, pid, m, product]);
        return pid;
      };
      const page = "Certificate of Insurance\nPolicy no. GH-70881\nInsured: Noor Aziz, Imran Aziz, Hana Aziz\nAnnual limit S$50,000";
      const certificate = await add("certificate", "Example Group Hospital Plan", "GH-70881", ids, page, iso(-250));
      if (o.later) await add("certificate", "Example Group Hospital Plan", "GH-70881", ids, page, iso(-5));
      if (o.second) await add("certificate", o.second, "GH-70881", ids, page, iso(-250));
      if (o.letter) await add("insurer_letter", o.product ?? "Group Hospital Plan", o.number ?? "GH-70881", [ids[1]], `Example Mutual\nInsured dependant: Imran Aziz\nDear Noor Aziz,\n${o.letter}\nCover for your other dependants continues.`, null);
      if (o.hers) await add("certificate", "Example Group Hospital Plan", "GH-70881", [ids[1]], page, iso(-250));
      if (o.mine) await add("insurer_letter", "Group Hospital Plan", "GH-70881", [ids[0]], `Example Mutual\nPolicyholder: Alder Trading Pte Ltd\nDear Noor Aziz,\n${o.mine}`, null);
      if (o.back) await add("insurer_letter", "Group Hospital Plan", "GH-70881", [ids[1]], `Example Mutual\nDear Noor Aziz,\n${o.back}`, null);
      process.env.DEV_ACCOUNT_ID = user;
      const status: string[] = [], listed: number[] = [];
      for (const m of ids) {
        const home = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${m}`))).json() as { coverages: { category: string; status: string }[] };
        status.push(home.coverages.find((c) => c.category === "Hospitalisation")?.status ?? "none");
        const cov = await (await coverage(new NextRequest(`http://localhost/api/coverage?familyMemberId=${m}&category=Hospitalisation`))).json() as { confirmed: unknown[] };
        listed.push(cov.confirmed.length);
      }
      const ends = await personCoverEnds(id, printedDay(printed(0))!);
      const list = await (await table(new NextRequest("http://localhost/api/benefit-table"))).json() as { people?: { id: string; ended?: string[]; endedForThem?: string[] }[] };
      return { ids, certificate, status, listed, ends, list };
    }
    try {
      for (const table of [false, true]) {
        const which = table ? "with the table" : "without the table";
        let n = 0;
        const next = () => table ? tabled[n++] : randomUUID();
        await test(`${which}: the son's cover ended; the others stay covered`, async () => {
          const h = await household(next(), { letter: `Cover for Imran Aziz under this policy ended on ${printed(-20)}.` });
          assert.deepEqual(h.status, ["covered", "not_covered", "covered"]); assert.deepEqual(h.listed, [1, 0, 1]);
          // The full coverage list is told of it for him alone, and never that the policy is over.
          if (table) assert.deepEqual(h.ids.map((m) => { const p = h.list.people!.find((x) => x.id === m)!; return [p.ended ?? [], p.endedForThem ?? []]; }), [[[], []], [[], [h.certificate]], [[], []]]);
          assert.deepEqual([...h.ends].map(([id, e]) => [id, e.map((x) => [x.memberId, x.passed])]), [[h.certificate, [[h.ids[1], true]]]]);
        });
        for (const [mine, status] of [[`You left Alder Trading Pte Ltd on ${printed(-20)}.\nYour cover under your employer's plan ended on that day.`, ["not_covered", "covered", "covered"]], [`Your employment ended on ${printed(-20)} and so did your cover.`, ["not_covered", "covered", "covered"]],
          [`As you left your job on ${printed(-20)}, your group insurance has ended.`, ["not_covered", "covered", "covered"]], [`Your cover and your family's cover ended on ${printed(-20)}.`, ["not_covered", "not_covered", "not_covered"]], [`Your cover and Imran Aziz's cover ended on ${printed(-20)}.`, ["not_covered", "not_covered", "covered"]]] as const)
          await test(`${which}: left the job: ${mine}`, async () => { const h = await household(next(), { mine }); assert.deepEqual(h.status, status); assert.deepEqual(h.listed.map((x) => x > 0), status.map((x) => x === "covered")); });
        await test(`${which}: another employee's own certificate under the same number is not ended by "your family's cover"`, async () => {
          const h = await household(next(), { hers: true, mine: `Your cover and your family's cover ended on ${printed(-20)}.` });
          assert.deepEqual(h.status, ["not_covered", "covered", "not_covered"]);
        });
        for (const [what, o, ends] of [["the day is still to come", { letter: `Cover for Imran Aziz under this policy ends on ${printed(60)}.` }, 1], ["the letter prints another policy's number", { letter: `Cover for Imran Aziz ended on ${printed(-20)}.`, number: "GH-99999" }, 0],
          ["a newer certificate names him again", { letter: `Cover for Imran Aziz ended on ${printed(-20)}.`, later: true }, 0], ["two products fit the letter's name", { letter: `Cover for Imran Aziz ended on ${printed(-20)}.`, second: "Example Group Hospital Plan Extra", product: "Hospital Plan" }, 0],
          ["the letter names another product", { letter: `Cover for Imran Aziz ended on ${printed(-20)}.`, product: "Example Group Dental Plan" }, 0],
          ["a second letter puts him back", { letter: `Cover for Imran Aziz ended on ${printed(-20)}.`, back: `We have added Imran Aziz back to this policy from ${printed(-10)}.` }, 0]] as const)
          await test(`${which}: he stays covered when ${what}`, async () => {
            const h = await household(next(), o);
            assert.deepEqual(h.status, ["covered", "covered", "covered"]); assert.ok(h.listed.every((x) => x > 0)); assert.equal(h.ends.size, ends);
          });
      }
    } finally {
      for (const a of accounts) {
        await query("DELETE FROM household_members WHERE household_id=$1", [a]).catch(() => undefined);
        await query("DELETE FROM accounts WHERE id=$1", [a]).catch(() => undefined);
      }
    }
  }
  console.log(`person cover end: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
