/** TE2 round 161 #1: "Insured person: Rosalinda Cruz", "Employer: Sarah Goh", uploaded for Sarah, was Sarah's own cover. When
 * the document prints the chosen person in another part than the insured, the upload choice doesn't link it. Pure; the
 * real reading is in scripts/v1-ingestion-regressions.ts. No model call.  npm run policies:insured-is-another-test */
import assert from "node:assert/strict";
import { insuredIsAnother } from "@/lib/policies/insured-is-another";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };
const sarah = { id: "s", display_name: "Sarah Goh", preferred_name: null };
const page = (...lines: string[]) => ["POLICY SCHEDULE", "Policyholder: Rosalinda Cruz", "Insured person: Rosalinda Cruz", ...lines, "Accidental death: S$60,000"].join("\n");
const is = (text: string, insured = "Rosalinda Cruz", member: Parameters<typeof insuredIsAnother>[2] = sarah) => insuredIsAnother(text, insured, member);

for (const l of ["Employer: Sarah Goh", "Employer\tSarah Goh", "Name of employer: Mdm Sarah Goh", "Employer's name: GOH SARAH", "Policy holder: Sarah Goh", "Policy Owner : Sarah Goh (NRIC ending 123A)", "Sponsor: Sarah Goh", "Premium payer: Sarah Goh", "Beneficiary: Sarah Goh", "Contact person: Sarah Goh"])
  test(`someone else: ${l}`, () => assert.equal(is(page(l)), true));
for (const [why, l] of [["no such line", ""], ["another employer", "Employer: Example Trading Pte Ltd"], ["in a sentence", "Please ask your employer or Sarah Goh for a copy."], ["only part of the name", "Employer: Sarah"], ["also an insured", "Employer: Sarah Goh\nInsured member: Sarah Goh"], ["the agent", "Agent: Sarah Goh"]] as const)
  test(`CONTROL as before: ${why}`, () => assert.equal(is(page(l)), false));
// Critic on #1490: other layouts of the same thing.
for (const l of ["Insured person: Rosalinda Cruz\tEmployer: Sarah Goh", "Insured person: Rosalinda Cruz   Employer: Sarah Goh", "Insured person: Rosalinda Cruz Employer: Sarah Goh", "Employer\nSarah Goh", "Insured's employer: Sarah Goh", "Helper's employer: Sarah Goh", "Employer / Policyholder: Sarah Goh", "Employer: Ms. Sarah Goh S1234567D", "Insured (Employer): Sarah Goh"])
  test(`someone else, laid out: ${JSON.stringify(l)}`, () => assert.equal(is(page(l)), true));
// ... and papers where the insured really is the uploader.
for (const who of ["The policyholder", "Policy owner", "Same as policyholder", "As above", "Main Insured", "Sarha Gohh"]) test(`CONTROL the insured is printed as: ${who}`, () => assert.equal(is(`Policyholder: Sarah Goh\nInsured person: ${who}`, who), false));
for (const text of ["Policyholder: Sarah Goh\nInsured person: Teo Siew Lan @ Sarah Goh", "Policyholder: Sarah Goh\nInsured person: Teo Siew Lan (also known as Sarah Goh)", "Policyholder: Sarah Goh (formerly Teo Siew Lan)\nInsured person: Teo Siew Lan", "Policyholder: Sarah Goh\nInsured person: Teo Siew Lan\nRelationship to policyholder: Self", "Policyholder: Sarah Goh\nInsured person: Teo Siew Lan\nRelationship\tSelf", "Policyholder and insured: Sarah Goh\nEmployer: Sarah Goh", "Policyholder / Insured person: Sarah Goh"])
  test(`CONTROL one person, two names: ${JSON.stringify(text)}`, () => assert.equal(is(text, "Teo Siew Lan"), false));
test("a relationship of another kind changes nothing", () => assert.equal(is("Policyholder: Sarah Goh\nInsured person: Teo Siew Lan\nRelationship to policyholder: Mother", "Teo Siew Lan"), true));
test("CONTROL a name that shares a word may be the same person", () => { assert.equal(is(page("Policyholder: Sarah Goh"), "Sarah Lim"), false); assert.equal(is(page("Policyholder: Sarah Goh"), "Goh Mei Hua"), false); });
test("CONTROL the name she goes by", () => assert.equal(is(page("Policyholder: Sarah Goh"), "Bee Hua Tan", { ...sarah, preferred_name: "Bee" }), false));
test("CONTROL another script, a one-word name, nobody chosen", () => { assert.equal(is(page("Policyholder: Sarah Goh"), "\u5433\u7f8e\u534e"), false); assert.equal(is(page("Policyholder: Sarah Goh"), "Rosalinda"), false); assert.equal(insuredIsAnother(page("Employer: Sarah Goh"), "Rosalinda Cruz", undefined), false); });

if (failures.length) console.error(failures.map((f) => " FAIL " + f).join("\n"));
console.log(`insured is another: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
