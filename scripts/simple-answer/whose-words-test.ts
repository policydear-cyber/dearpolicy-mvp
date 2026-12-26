/** Ask never says about one member what only another member's document prints ("Kofi's dental treatment is not covered" from
 * Ama's schedule): the card says what the document prints, and names the person it is for (chat loop probe, 25 Dec). Scripted:
 * made-up documents and a fixed model statement, no real model. */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

const DENTAL = "Dental treatment is not covered.", SURGERY = "Surgery is paid in full.", FAMILY = "Dependants are covered for hospital treatment.";
const doc = (id: string, people: string[], productName: string, lines: string[]) => ({ policyId: id, name: `${id}.pdf`, insurer: "Cedar Mutual", productName, policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: people[0], linkedPeople: people, supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Cedar Mutual", productName, ...people.map((p) => `Insured: ${p}`), ...lines].join("\n") }] });
const house = {
  accountId: "64646464-6464-4646-8646-646464646464", currency: null,
  members: [{ name: "Ama Mensah", relationship: "self" }, { name: "Kofi Mensah", relationship: "spouse" }, { name: "Esi Mensah", relationship: "child" }],
  documents: [doc("a", ["Ama Mensah"], "Shield One", [DENTAL, SURGERY, FAMILY]), doc("b", ["Kofi Mensah"], "Care Two", ["Physiotherapy is covered."]), doc("c", ["Ama Mensah", "Kofi Mensah"], "Joint Three", ["Travel delay is covered."])],
} as unknown as Household;
function answered(text: string, o: { document?: string; quote?: string; person?: string | null; line?: string; asked?: string } = {}) {
  const raw = { bottomLine: o.line ?? "Here it is.", nextSteps: [], question: null, statements: [{ kind: "fact", person: o.person === undefined ? "Ama Mensah" : o.person, document: o.document ?? "D1", quote: o.quote ?? DENTAL, text, amount: null, percentOf: null, conditions: [], alternativeGroup: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, [o.asked ?? "What do our plans say?"]);
  return { line: answer.bottomLine ?? "", cards: (answer.statements ?? []).map((s) => ({ who: s.personName, text: s.text })) };
}
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message.split("\n").slice(0, 8).join(" ") : e}`); } }
const refused = (text: string, o: Parameters<typeof answered>[1] = {}, plan = "Shield One", who: string | null = "Ama Mensah") => test(`refused: "${text}"`, () => {
  const { cards } = answered(text, o);
  assert.deepEqual(cards, [{ who, text: `${plan} prints: “${o.quote ?? DENTAL}”` }]);
});
const kept = (text: string, o: Parameters<typeof answered>[1] = {}) => test(`kept: "${text}"`, () => {
  assert.deepEqual(answered(text, o).cards.map((c) => c.text), [text]);
});

refused("Kofi's dental treatment is not covered.");
refused("Kofi is not covered for dental treatment.");
refused("Your husband's dental treatment is not covered.");
refused("Your spouse is not covered for dental treatment.");
refused("Esi has no cover for dental treatment.");
refused("Your daughter's plan does not cover dental treatment.");
refused("Kofi and Esi are not covered for dental treatment.");
refused("Kofi's surgery is paid in full.", { quote: SURGERY });
refused("Dental treatment is not covered for Kofi Mensah.");
refused("Ama's physiotherapy is covered.", { document: "D2", quote: "Physiotherapy is covered.", person: "Kofi Mensah" }, "Care Two", "Kofi Mensah");
refused("Esi's physiotherapy is covered.", { document: "D2", quote: "Physiotherapy is covered.", person: "Esi Mensah" }, "Care Two", "Kofi Mensah");
refused("Kofi's dental treatment is not covered.", { person: null }, "Shield One", null);

refused("Kofi is also not covered for dental treatment.");
kept("Dental treatment is not covered.");
kept("Your dental treatment is not covered.");
kept("Ama's dental treatment is not covered.");
kept("Kofi's physiotherapy is covered.", { document: "D2", quote: "Physiotherapy is covered.", person: "Kofi Mensah" });
kept("Your husband's physiotherapy is covered.", { document: "D2", quote: "Physiotherapy is covered.", person: "Kofi Mensah" });
kept("Kofi's travel delay is covered.", { document: "D3", quote: "Travel delay is covered.", person: "Kofi Mensah" });
kept("Ama and Kofi are covered for travel delay.", { document: "D3", quote: "Travel delay is covered." });
// The document itself speaks of the family.
kept("Kofi is covered for hospital treatment as a dependant.", { quote: FAMILY });
kept("Esi is covered for hospital treatment.", { quote: FAMILY });
// Said to be Ama's document, or that Kofi is not on it: true, and useful.
kept("This plan names only Ama, so Kofi is not covered by it.");
kept("Kofi is not listed on this plan.");
kept("This is your plan, not Kofi's.");
kept("Kofi has his own plan.");
kept("Kofi receives the death benefit if you die.");
kept("I can't find dental cover for Kofi here.");
kept("This plan doesn't mention Kofi, so ask his insurer about dental cover.");
// "Your children" may be more than one, and "your insurer", "your parents' plan" point at nobody on file.
kept("Your insurer does not cover dental treatment.");

// Everyone at once, from a document for one.
refused("You are both covered for surgery.", { quote: SURGERY });
refused("You're both covered for surgery.", { quote: SURGERY });
refused("Everyone in your family is covered for surgery.", { quote: SURGERY });
refused("The two of you have no dental cover.");
kept("You are both covered for travel delay.", { document: "D3", quote: "Travel delay is covered." });
kept("Everyone is covered for hospital treatment.", { quote: FAMILY });
kept("If both of you travel, surgery is paid in full.", { quote: SURGERY });
kept("Everyone needs a referral before surgery.", { quote: SURGERY });
refused("Ama and Kofi are covered for surgery.", { quote: SURGERY });
refused("Neither Ama nor Kofi is covered for dental treatment.");
refused("Neither of you is covered for dental treatment.");
refused("Kofi will be paid in full for surgery.", { quote: SURGERY });
refused("Kofi, your surgery is paid in full.", { quote: SURGERY });
kept("Ama, your surgery is paid in full.", { quote: SURGERY });
kept("Ama and Kofi are both covered for travel delay.", { document: "D3", quote: "Travel delay is covered." });
// Another plan's name on this plan's words.
refused("Care Two does not cover dental treatment.");
refused("Dental treatment is not covered by Joint Three.");
refused("Your Care Two plan does not cover dental treatment.");
kept("Shield One does not cover dental treatment.");
kept("Unlike Care Two, Shield One does not cover dental treatment.");
kept("Dental treatment is not covered. Check Care Two as well.");
kept("Two doctors must agree before surgery is paid in full.", { quote: SURGERY });
test("the line above names no plan the card is not from", () => assert.ok(!/Care Two/.test(answered(DENTAL, { line: "Care Two does not cover dental treatment." }).line)));
test("the line above does not speak for both from Ama's plan", () => assert.ok(!/both/.test(answered(DENTAL, { line: "You are both without dental cover." }).line)));

// The line above the cards, where every card is another member's.
test("the line above says nothing of Kofi from Ama's plan", () => assert.ok(!/Kofi/.test(answered(DENTAL, { line: "Kofi's dental treatment is not covered." }).line)));
test("the line above says nothing of the husband from Ama's plan", () => assert.ok(!/husband/.test(answered(DENTAL, { line: "Your husband is not covered for dental treatment." }).line)));
test("the line above keeps what Ama's plan says of Ama", () => assert.equal(answered(DENTAL, { line: "Ama's dental treatment is not covered." }).line, "Ama's dental treatment is not covered."));
test("the line above keeps that no document names Kofi's cover", () => assert.equal(answered(DENTAL, { line: "I can't find dental cover for Kofi in your documents." }).line, "I can't find dental cover for Kofi in your documents."));

for (const f of failures) console.error("FAIL", f);
console.log(`whose words: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
