/** A policy's own status field that says it lapsed is read by chat's printedStatus (TE2 round 68: "Policy status: LAPSED
 * (15/10/2026)" and a bare "Status: Lapsed" read as unknown, so chat could call a lapsed plan current). A date in figures
 * after "lapsed on" is read too. A rider's or benefit's status, a list of status lines, and a condition are not the policy
 * lapsing. Invented documents; pure functions; no database, no network.
 *   npm run -s chat:status-field-lapse-test */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { inactiveList, printedStatus, statusSentence } from "@/lib/chat/policy-status";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const st = (text: string) => printedStatus([{ page: 2, text }], null, "2026-12-22");
const HEAD = "SENIOR HOSPITAL & SURGICAL PLAN\nPolicy No: KH-SH-55120\nLife Insured: Yusof bin Hassan\n";

test("L1 a status field with a date in brackets or after it: lapsed on that date, as printed", () => {
  for (const [line, iso, printed] of [["Policy status: LAPSED (15/10/2026)", "2026-10-15", "15/10/2026"], ["Status of policy - Lapsed w.e.f. 15 Oct 2026", "2026-10-15", "15 Oct 2026"],
    ["Plan Status: Lapsed since 1 March 2026", "2026-03-01", "1 March 2026"], ["Policy status: Lapsed 15 Oct 2026", "2026-10-15", "15 Oct 2026"], ["Status: Lapsed on 15 October 2026 (premium not paid within the grace period).", "2026-10-15", "15 October 2026"]] as const) {
    const s = st(HEAD + line + "\n");
    assert.equal(s.state, "lapsed", line); assert.equal(s.date, iso, line); assert.equal(s.printed, printed, line); assert.equal(s.page, 2);
  }
});
test("L2 \"lapsed on\" with a date in figures", () => {
  const s = st("Your policy lapsed on 15/10/2026 because the premium was not paid.");
  assert.equal(s.state, "lapsed"); assert.equal(s.date, "2026-10-15"); assert.equal(s.printed, "15/10/2026");
});
test("L3 an undated status field: lapsed with no date, said plainly without one", () => {
  for (const line of ["Status: Lapsed", "Policy Status: LAPSED", "Coverage status - Lapsed"]) {
    const s = st(HEAD + line + "\n");
    assert.equal(s.state, "lapsed", line); assert.equal(s.date, null); assert.equal(s.printed, null);
  }
  const s = st(HEAD + "Status: Lapsed\n");
  assert.equal(statusSentence("Senior Hospital & Surgical", s), "Senior Hospital & Surgical is printed as lapsed (page 2), with no date; the insurer can confirm from when it stopped paying.");
  assert.equal(inactiveList([{ name: "Senior Hospital & Surgical", status: s }]), "Senior Hospital & Surgical (printed as lapsed)");
  assert.doesNotMatch(statusSentence("X", s) ?? "", /null|undefined/);
});
test("L4 not the policy lapsing: a rider's or benefit's status, a list of status lines, a part after lapsed, a condition", () => {
  for (const text of [HEAD + "Rider status: Lapsed (01/05/2026)\n", HEAD + "Hospital Cash Rider\nStatus: Lapsed\n",
    HEAD + "Status: In force\nWaiver rider\nStatus: Lapsed\n", HEAD + "Policy status: Lapsed for the supplementary benefit\n",
    "If the policy lapsed on 15/10/2026 you may apply to reinstate it.", HEAD + "Status: Active\n", HEAD + "Policy status: In force\n"])
    assert.notEqual(st(text).state, "lapsed", text);
});
test("L4b Critic on PR 1142: a named cover's status, a reinstatement, prose, a form template and an explicit in-force line", () => {
  for (const text of [HEAD + "Critical Illness Cover S$100,000\nStatus: Lapsed\n", HEAD + "Critical Illness Cover\nStatus: Lapsed\n",
    HEAD + "Policy status: Lapsed, reinstated on 1 Nov 2026\n", HEAD + "Policy status: Lapsed policies may be reinstated within 2 years\n",
    HEAD + "Status: Lapsed / In force / Terminated (tick one)\n", HEAD + "Policy status: In force\n\nStatus: Lapsed\n",
    HEAD + "Policy status: LAPSED (15/10/2026)\nThe policy was reinstated with effect from 1 December 2026.\n"])
    assert.notEqual(st(text).state, "lapsed", text);
  assert.equal(st(HEAD + "Policy status: Lapsed (premium not paid)\n").state, "lapsed", "a bracketed note after the value");
});
test("L4c a rider's status line, with or without a blank line between, on its own line or before lapsed (layman loop on PR 1142)", () => {
  for (const text of [HEAD + "Hospital Rider\n\nStatus: Lapsed on 15 October 2026\n", HEAD + "Hospital Rider\nStatus: Lapsed on 15/10/2026\n",
    HEAD + "Hospital Rider\n\nStatus: Lapsed\n", HEAD + "Waiver add-on status: Lapsed (01/05/2026)\n", "Rider lapsed on 1 May 2026. The basic plan remains in force.",
    HEAD + "Supplementary benefit lapsed on 15/10/2026\n"])
    assert.notEqual(st(text).state, "lapsed", text);
  assert.equal(st("Your policy lapsed on 17 March 2026, and all benefits ceased.").state, "lapsed", "a part named after lapsed is its effect");
});
test("L4d TE2 on PR 1142: a possibility or condition is not a lapse; a reinstatement in the same document wins", () => {
  for (const text of ["Your policy may be lapsed on 15/10/2026 if the premium remains unpaid.", HEAD + "Policy status: Lapsed on 15/10/2026 if the premium is not paid\n",
    "The policy will be lapsed on 15 October 2026 unless the premium is paid."])
    assert.notEqual(st(text).state, "lapsed", text);
  // The policy's own benefit rows above a bare status are its schedule, not a part's: lapsed, as the pages say
  // (printedPolicyLapse, PR 1146). A benefit heading with no figure ("Hospital Income Benefit") is still that benefit's.
  assert.equal(st(HEAD + "Benefit limit: RM 50,000 per year\nStatus: Lapsed on 15 October 2026\n").state, "lapsed");
  assert.notEqual(st(HEAD + "Hospital Income Benefit\nDaily benefit RM200\nStatus: Lapsed on 15 October 2026\n").state, "lapsed");
  // An optional or additional benefit's row, with its figure, is that benefit's status (TE2 on PR 1167).
  for (const row of ["Optional benefit: Hospital Cash RM 100 a day", "Additional Benefit: Accidental death RM 100,000", "Optional Benefit: Waiver of premium"])
    assert.notEqual(st(HEAD + row + "\nStatus: Lapsed on 15 October 2026\n").state, "lapsed", row);
  const r = st("Your policy lapsed on 15 October 2026.\nThe policy was reinstated with effect from 1 December 2026.");
  assert.equal(r.state, "reinstated"); assert.equal(r.lapsedPrinted, "15 October 2026");
  assert.equal(st("Your policy lapsed on 15 October 2026.\nPolicies reinstated on 1 January 2027 need a health form.").state, "lapsed", "terms for policies in general (Critic)");
  assert.equal(st("Your policy lapsed on 15 October 2026.\nYour policy will be reinstated with effect from 1 February 2027 once the form is received.").state, "lapsed", "a date after today");
  assert.equal(st("Your policy lapsed on 15 October 2026.\nIf your policy is reinstated on 1 November 2026, a form is needed.").state, "lapsed", "a condition (Critic LOW)");
  const t = "Policy number: KH-SH-7781004\nPolicy status: Lapsed on 15 October 2026\n";
  assert.equal(st(t + "Your policy KH-OTHER-9912 was reinstated on 1 December 2026.").state, "lapsed", "another policy's reinstatement (TE2)");
  assert.equal(st(t + "Your policy KH-SH-7781004 was reinstated on 1 December 2026.").state, "reinstated", "its own number");
});
test("L4e reinstatement advice on a lapse notice keeps the field's lapse; an actual reinstatement does not (TE2 on PR 1142)", () => {
  assert.equal(st(HEAD + "Policy status: LAPSED (15/10/2026)\nYou may apply to reinstate the policy within 2 years of the lapse date.\n").state, "lapsed");
  assert.equal(st(HEAD + "Policy status: Lapsed\nReinstatement requires evidence of good health.\n").state, "lapsed");
  assert.notEqual(st(HEAD + "Policy status: Lapsed (15/10/2026)\nThe policy was reinstated on 01/12/2026.\n").state, "lapsed");
});
test("L5 the long-date sentence is read as before", () => {
  const s = st("Your policy lapsed on 17 March 2026.");
  assert.equal(s.state, "lapsed"); assert.equal(s.printed, "17 March 2026");
});
test("L6 the pages' rule is not made looser by an undated or bracketed status (printedPolicyLapse needs its own sentence)", () => {
  assert.equal(printedPolicyLapse([{ page: 1, text: HEAD + "Status: Lapsed\n" }]), null);
});

if (failures.length) { console.error(failures.join("\n")); console.error(`status-field-lapse: ${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`status-field-lapse: ${passed} passed`);
