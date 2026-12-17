/**
 * The prose gate's policy-kind check reads a person's name in place of "your": "Ann’s accident policy pays S$400,000"
 * about a figure the proof prints only for death cover is refused, as "Your accident policy pays…" already was (r7 chaos
 * seed 2, H3-S085: the sentence reached a detail line once a joint life cover counted as Death). Made-up text; no model.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { modelProseProblem } from "@/lib/chat/model-text";

const proof = "Death of the first life assured S$400,000. Hospital income S$150 per day.";
test("a named person's policy of the wrong kind is refused, like 'your'", () => {
  assert.equal(modelProseProblem("Your accident policy pays S$400,000 for this.", { proof }), "policy kind does not match the figure");
  assert.equal(modelProseProblem("Ann’s accident policy pays S$400,000 for this.", { proof }), "policy kind does not match the figure");
  assert.equal(modelProseProblem("Ann's travel policy pays S$400,000 for this.", { proof }), "policy kind does not match the figure");
});
test("the kind the proof ties to the figure stays", () => {
  assert.equal(modelProseProblem("Ann’s life policy pays S$400,000 on the first death.", { proof: proof + " Joint life policy." }), null);
});
test("a short English sentence with no function word is not taken for another language (TE2 #1037)", () => {
  const p2 = "AIA life policy S$400,000. Travel insurance S$5,000.";
  assert.equal(modelProseProblem("AIA's life policy pays S$400,000.", { proof: p2 }), null);
  assert.equal(modelProseProblem("Ann's travel insurance pays S$5,000.", { proof: p2 }), null);
  for (const other of ["Polisi anda akan membayar sepenuhnya.", "Polisi insurance Ann bayar S$400,000.", "Ang life policy ni Ann ay nagbabayad ng S$400,000.",
    "Ang insurance ni Ann ay S$5,000.", "Asuransi jiwa Ann policy membayar S$400,000.", "Ann ki life policy S$400,000 pays karti hai.", "Votre police couvre le pays entier."])
    assert.equal(modelProseProblem(other, { proof: p2 }), "another language", other);
});
test("a common surname that is also another language's word (Ng, Ang, Yang, Le) is a name, not another language (TE2 #1043)", () => {
  const p3 = "Travel insurance S$5,000. Insured: Ng Mei Ling, Ang Wei Ming.";
  assert.equal(modelProseProblem("Ng Mei Ling's travel insurance pays S$5,000.", { proof: p3 }), null);
  assert.equal(modelProseProblem("Ang Wei Ming's travel insurance pays S$5,000.", { proof: p3 }), null);
  assert.equal(modelProseProblem("Yang Li's travel insurance pays S$5,000.", { proof: "Travel insurance S$5,000 for yang li.", names: ["Yang Li"] }), null);
  // A name does not let another language's other words through.
  assert.equal(modelProseProblem("Ang life policy ni Ng Mei Ling ay pays S$5,000.", { proof: p3 }), "another language");
});
test("a member's name counts only capitalised; a name printed in capitals counts; a hyphenated name is whole (TE2 #1045)", () => {
  const p4 = "Life policy S$400,000.";
  assert.equal(modelProseProblem("Life policy ng Ann pays S$400,000.", { proof: p4 + " ann ng mei ling", names: ["Ng Mei Ling", "Ann Lim"] }), "another language");
  assert.equal(modelProseProblem("Ng Mei Ling's life policy pays S$400,000.", { proof: p4 + " LIFE ASSURED: NG MEI LING" }), null);
  assert.equal(modelProseProblem("Ki-woo's life policy pays S$400,000.", { proof: p4 + " for park ki-woo", names: ["Park Ki-woo"] }), null);
  assert.equal(modelProseProblem("Ang life policy pays S$400,000 kay Ann.", { proof: p4 + " Insured: Ang Mo, Ann" }), "another language");
});
