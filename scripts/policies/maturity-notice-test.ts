/**
 * TE2 round 143 #1: an endowment's maturity date and payout were printed only on the insurer's maturity notice (filed as a
 * letter from the insurer), so Life stages never showed it. maturityNoticeOf reads the date the notice says the policy
 * will mature on and quotes its own payout lines with every qualifier. Rules, examples, other people's or a rider's
 * maturity, a past maturity and a notice printing two dates give nothing. Made-up notices, no database, no model.
 */
import assert from "node:assert/strict";
import { maturityNoticeOf, placeMaturityNotices, stillComing } from "@/lib/policies/maturity-notice";

let n = 0;
const of = (text: string) => maturityNoticeOf([{ page: 1, text }]);
const NOTICE = "Example Life\nMATURITY NOTICE\nDear Member A,\nPolicy No. EX-55012345 Example Harvest Endowment\n"
  + "We are pleased to inform you that your policy will mature on 15 January 2027.\n"
  + "Guaranteed maturity value: S$48,550.00\nNon-guaranteed bonus: S$9,870.00\nTotal maturity value: S$58,420.00\n"
  + "The non-guaranteed bonus is not guaranteed and may change.\nPlease submit the discharge form before the maturity date.\nYours sincerely";

const a = of(NOTICE);
assert.equal(a?.on, "2027-01-15"); n++;
assert.ok(a!.payout.includes("Guaranteed maturity value: S$48,550.00")); n++;
assert.ok(a!.payout.includes("Non-guaranteed bonus: S$9,870.00"), "the non-guaranteed part is never dropped"); n++;
assert.ok(a!.payout.includes("Total maturity value: S$58,420.00")); n++;
// Labelled layouts and other date styles.
for (const [line, iso] of [["Maturity Date: 15/01/2027", "2027-01-15"], ["Date of maturity: 1 Mar 2030", "2030-03-01"], ["Your plan is due to mature on 2028-06-30.", "2028-06-30"],
  ["The policy matures on 1 July 2034.", "2034-07-01"]] as const) {
  assert.equal(of(`Example Life\nMaturity notice\n${line}\nMaturity value: S$10,000.00`)?.on, iso, line); n++;
}
// One line holding the total with its qualifier is quoted whole.
assert.deepEqual(of("Your policy will mature on 15 January 2027.\nMaturity value S$58,420 including S$9,870 non-guaranteed")?.payout, ["Maturity value S$58,420 including S$9,870 non-guaranteed"]); n++;
// None: matured already, a rule, an example, another person's, a rider's, two dates, or a maturity said not to happen.
for (const text of [
  "Your policy matured on 15 January 2026. The maturity value of S$58,420 has been paid.",
  "If your policy matures on 15 January 2027, we will pay the maturity value.",
  "For example, a policy that will mature on 15 January 2027 pays S$10,000.",
  "Your spouse's policy will mature on 15 January 2027.",
  "Your rider will mature on 15 January 2027.",
  "Your policy will mature on 15 January 2027.\nMaturity date: 15 January 2028",
  "This illustration shows a policy that will mature on 15 January 2027.",
  "There is no maturity date: the policy will not mature on 15 January 2027.",
]) { assert.equal(of(text), null, text); n++; }
// Payout lines that are rules, examples or surrender values are not quoted.
const b = of("Your policy will mature on 15 January 2027.\nIf you surrender early, the surrender value is S$40,000.\nMaturity value would be S$60,000 if bonuses continue.\nMaturity value: S$58,420.00");
assert.deepEqual(b?.payout, ["Maturity value: S$58,420.00"]); n++;
// No payout printed: the date alone.
assert.deepEqual(of("Your policy will mature on 15 January 2027.")?.payout, []); n++;
// Projected, estimated, rate-based, current or as-at values are never quoted as the payout (Critic on PR 1349).
for (const line of ["Projected maturity value S$80,000 at 4.75% p.a.", "Maturity value at 4.25% investment return: S$70,000",
  "Maturity value: S$52,000 (lower rate) / S$61,000 (higher rate)", "Estimated maturity value S$52,000", "Maturity value as at 1 Jan 2026: S$50,000",
  "Current maturity value S$52,000 based on declared bonuses to date"]) {
  assert.deepEqual(of(`Your policy will mature on 15 January 2027.\n${line}`)?.payout, [], line); n++;
}
// The notice's own guaranteed / non-guaranteed split is kept.
assert.deepEqual(of("Your policy will mature on 15 January 2027.\nGuaranteed maturity value: S$48,550.00\nNon-guaranteed terminal bonus: S$9,870.00")?.payout,
  ["Guaranteed maturity value: S$48,550.00", "Non-guaranteed terminal bonus: S$9,870.00"]); n++;
// More lines than fit: none rather than a cut that loses the "not guaranteed" line.
const many = ["Maturity value: S$1,000.00", "Maturity benefit: S$1,000.00", "Guaranteed maturity value: S$1,000.00", "Reversionary bonus: S$1,000.00",
  "Terminal bonus: S$1,000.00", "Maturity proceeds: S$2,000.00", "Maturity amount: S$2,000.00", "Total amount payable at maturity: S$6,000.00"];
assert.deepEqual(of(`Your policy will mature on 15 January 2027.\n${many.join("\n")}\nBonuses are not guaranteed.`)?.payout, []); n++;
const six = many.slice(0, 6);
assert.deepEqual(of(`Your policy will mature on 15 January 2027.\n${six.join("\n")}\nBonuses are not guaranteed.`)?.payout, [...six, "Bonuses are not guaranteed."]); n++;
// A notice whose maturity date has passed ("matures on" a past date) is a maturity already paid: never listed as coming.
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
const pastNotice = of("Your policy matures on 15 June 2025.");
assert.equal(pastNotice?.on, "2025-06-15"); n++;
assert.equal(stillComing(pastNotice!.on, day("2026-12-24")), false); n++;
assert.equal(stillComing("2026-12-24", day("2026-12-24")), true); n++;
assert.equal(stillComing("2027-01-15", day("2026-12-24")), true); n++;
assert.equal(stillComing("not a date", day("2026-12-24")), false); n++;
// TE2 round 161 #1: the notice is said with the policy it is about, on whoever's page that policy is.
const notice = { on: "2027-01-31", payout: ["The maturity amount is S$26,310.00, including bonuses of S$1,310.00."], policy_number: "HL-JS-2208", insurer: "Heron Life" };
const listed = { key: "a", insurer: "Heron Life", on: "2027-01-31", numbers: ["hl js 2208"] };
const place = (ns: ((typeof notice & { day?: number }) | { on: string; payout: string[]; policy_number: string | null; insurer: string | null })[], ps: { key: string; insurer: string | null; on: string; numbers: (string | null)[] }[]) => { const r = placeMaturityNotices(ns, ps); return [[...r.withPolicy], r.alone.length]; };
assert.deepEqual(place([notice], [listed]), [[["a", notice.payout]], 0]); n++;
assert.deepEqual(place([notice], []), [[], 1], "the policy is not listed"); n++;
assert.deepEqual(place([notice], [{ ...listed, on: "2027-02-28" }]), [[], 1], "another day than the schedule prints: said on its own"); n++;
assert.deepEqual(place([notice], [{ ...listed, numbers: ["HL-JS-9999"] }]), [[], 1], "another policy that matures the same day"); n++;
assert.deepEqual(place([notice], [{ ...listed, insurer: "Wren Life" }]), [[], 1], "another insurer's policy of that number"); n++;
assert.deepEqual(place([{ ...notice, policy_number: null }], [listed]), [[], 0], "no number to tell them apart: not said twice"); n++;
assert.deepEqual(place([notice], [{ ...listed, numbers: [null] }]), [[], 0]); n++;
const older = { ...notice, payout: ["Maturity value: S$25,000.00"] };
assert.deepEqual(place([{ ...notice, day: 20 }, { ...older, day: 10 }], [listed]), [[["a", notice.payout]], 0], "the notice printed last only"); n++;
assert.deepEqual(place([{ ...older, day: 10 }, { ...notice, day: 20 }], [listed]), [[["a", notice.payout]], 0], "whichever was uploaded last"); n++;
assert.deepEqual(place([notice, { ...older, day: 10 }], [listed]), [[], 0], "a day not printed: which stands is not known"); n++;
assert.deepEqual(place([{ ...notice, day: 10 }, { ...older, day: 10 }], [listed]), [[], 0]); n++;
console.log(`maturity-notice-test: ${n} passed`);
