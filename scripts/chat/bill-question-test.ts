// TE2 round 42 #1: a premium-total question must never be taken for a hospital bill question.
import assert from "node:assert/strict";
import { billQuestion } from "../../lib/chat/plain-questions";

let checks = 0;
const is = (q: string, want: boolean) => { assert.equal(billQuestion(q), want, q); checks++; };
// Cost of the cover: never a bill.
for (const q of ["How much do we pay in premiums each year in total?", "How much do we pay in premiums in total?", "How much do I pay in premium in total?",
  "How much do we pay each year in total?", "How much do we pay in total every month?", "In total, how much do I pay yearly for my insurance?",
  "How much do we pay in contributions each year in total?", "What do we pay annually in total?", "How much do I pay in total per year?",
  "How much is the excess and how much do I pay in total?", "How much do we pay in total each quarter?"]) is(q, false);
// A bill: still a bill question.
for (const q of ["The bill is S$12,000, how much do I pay?", "The hospital bill total is $8,400, how much will my shield pay?", "What would I pay on a S$5,000 bill?",
  "The total is 3000 dollars, how much do I pay?", "If the hospital charges come to a total of S$20,000 a year, how much do I pay?", "How much do I pay first on a bill?",
  "The invoice total each year is S$900, how much do we pay?"]) is(q, true);
console.log(`bill-question-test: ${checks} checks passed`);
