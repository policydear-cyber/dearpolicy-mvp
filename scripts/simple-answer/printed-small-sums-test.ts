/** Ask shows a benefit of S$101 to S$999, or one printed with no comma, on a page that gives its currency once: "Ambulance 300"
 * under "All amounts are in S$" was left out of the answer, and so was every row of a table whose first column only numbers it
 * (chat loop probe, 25 Dec). Where the number could be days, people or a year it stays left out. Scripted: made-up documents
 * and a fixed model statement, no real model. */
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

function shows(lines: string[], quote: string, amount: string): string {
  const doc = { policyId: "p1", name: "p1.pdf", insurer: "Cedar Mutual", productName: "Cedar Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Ama Mensah", linkedPeople: ["Ama Mensah"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Cedar Mutual", ...lines].join("\n") }] };
  const house = { accountId: "66666666-6666-4666-8666-666666666666", currency: null, members: [{ name: "Ama Mensah", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here it is.", nextSteps: [], question: null, statements: [{ kind: "amount", person: "Ama Mensah", document: "D1", quote, text: "It is covered.", amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  return (verifyAnswer(house, readModelAnswer(raw)!, ["What do I get?"]).answer.statements ?? []).find((s) => s.amount)?.amount?.text ?? "-";
}
let passed = 0;
const failures: string[] = [];
function expect(lines: string[], row: string, claim: string, want: string) {
  const got = shows(lines, row, claim);
  if (got === want) passed++; else failures.push(`${lines.join(" / ").replace(/\t/g, " | ")}: got ${got}, want ${want}`);
}
const NOTE = "All amounts are in S$", HEAD = "Benefit\tLimit";

// Care given in sessions: 156 is a year of dialysis three times a week.
for (const row of ["Kidney dialysis\t156", "Physiotherapy\t120", "Chemotherapy\t120", "TCM treatment\t104"]) expect([NOTE, HEAD, row], row, `S$${row.split("\t")[1]}`, "-");
for (const row of ["Kidney dialysis\t500", "Physiotherapy\t300"]) expect([NOTE, HEAD, row], row, `S$${row.split("\t")[1]}`, `S$${row.split("\t")[1]}`);
expect([NOTE, "Days covered", HEAD, "Ambulance\t120"], "Ambulance\t120", "S$120", "-");

// A cover or a cost no one counts in days, under each way a page gives its currency once.
for (const note of [NOTE, "All amounts are in Singapore dollars.", "Currency: SGD", "Policy currency: SGD", "Amounts in S$", "Schedule of benefits (S$)", "Benefits payable (S$)"]) {
  for (const row of ["Ambulance\t300", "Trip cancellation\t500", "Windscreen\t500", "Mobile phone\t750"]) {
    const sum = `S$${row.split("\t")[1]}`;
    expect([note, HEAD, "Medical expenses\t50,000", row], row, sum, sum);
  }
}
for (const label of ["Loss of jewellery and valuables", "Loss of one eye", "Removal of debris", "Fire", "Funeral expenses", "Vet fees", "Compassionate visit", "Passport replacement", "Second opinion", "Physiotherapy"]) expect([NOTE, HEAD, `${label}\t750`], `${label}\t750`, "S$750", "S$750");
expect([NOTE, HEAD, "Trip cancellation\t5000"], "Trip cancellation\t5000", "S$5,000", "S$5,000");
expect(["Currency: SGD", HEAD, "Co-payment\t10%", "Ambulance\t300"], "Ambulance\t300", "S$300", "S$300");
expect([NOTE, "Benefit\tLimit\tRemarks", "Dental\t500\tPer year"], "Dental\t500\tPer year", "S$500", "S$500");
expect([NOTE, "Benefit\tLimit\tWaiting period", "Ambulance\t300\t30 days"], "Ambulance\t300\t30 days", "S$300", "S$300");
expect([NOTE, "Benefit\tLimit\tPaid for", "Ambulance\t300\t365"], "Ambulance\t300\t365", "S$365", "-");

// A first column that only numbers the rows.
expect([NOTE, "Section\tBenefit\tMaximum limit", "1\tMedical expenses\t50,000", "1a\tDental\t500"], "1a\tDental\t500", "S$500", "S$500");
expect(["Currency: SGD", "S/N\tCover\tSum insured", "1\tFire\t100000", "2\tHome contents\t50000"], "2\tHome contents\t50000", "S$50,000", "S$50,000");
expect(["Section\tBenefit\tLimit (S$)", "1\tDental\t500"], "1\tDental\t500", "S$500", "S$500");
expect([NOTE, "No.\tBenefit\tLimit", "12\tDental\t500"], "12\tDental\t500", "S$12", "-");
expect([NOTE, "Section\tBenefit\tLimit (RM)", "1\tDental\t500"], "1\tDental\t500", "S$500", "-");
expect([NOTE, "Item\tBenefit\tDays", "1\tDental\t500"], "1\tDental\t500", "S$500", "-");

// Rows straight under a title that gives the currency.
expect(["Benefits payable (S$)", "Dental\t500", "Funeral\t5,000"], "Dental\t500", "S$500", "S$500");
expect(["Benefits payable (S$)", "Dental\t500", "Funeral\t5,000"], "Funeral\t5,000", "S$5,000", "S$5,000");
expect(["Members (S$)", "Dental\t500"], "Dental\t500", "S$500", "-");
expect(["Benefits payable (S$)", "Benefit\tDays", "Dental\t500"], "Dental\t500", "S$500", "-");

// What may be days, people, a year, a share or a code stays left out.
for (const row of ["Hospital cover\t120", "Room and board\t120", "Maternity benefit\t280", "Home nursing\t120", "Permanent disability\t150", "Windscreen claims\t120", "Fire extinguishers\t150", "Building age\t120", "Building\t1995", "Building\t2000", "Glass area\t5000", "Baggage allowance kg\t300", "Equipment serial\t5000", "Dental\t0120", "Workers insured\t3000", "Fracture\t120 days", "Medicine\t500 mg", "Vaccination\t60", "Outstanding loan\t500"]) {
  const n = Number(row.split("\t")[1].replace(/\D/g, ""));
  expect(["Currency: SGD", HEAD, row], row, `S$${n.toLocaleString("en-US")}`, "-");
}
expect([NOTE, "Figures in S$'000", HEAD, "Dental\t500"], "Dental\t500", "S$500", "-");
expect(["Currency: SGD", "Overseas benefits (RM)", HEAD, "Dental\t500"], "Dental\t500", "S$500", "-");
expect(["Currency: SGD", "Section B - Overseas", "Rs", HEAD, "Dental\t500"], "Dental\t500", "S$500", "-");
expect(["Currency: SGD", "Benefit\tAmount\tBasis", "Death benefit\t1000\tx salary"], "Death benefit\t1000\tx salary", "S$1,000", "-");
expect(["Currency: SGD", HEAD, "Dental\t500", "Dental\t500"], "Dental\t500", "S$500", "-");
expect(["Currency: SGD", "BenefitLimitUSD", "Dental\t5,000"], "Dental\t5,000", "S$5,000", "-");

// Rows written "Label: figure", titles in plain words, and sums paid by the day, week or accident.
const PLAIN = "What you are covered for, and how much we pay (S$)";
for (const [row, sum] of [["Medical expenses (each person): 1,000", "S$1,000"], ["Medical expenses: 2,000 per accident", "S$2,000"], ["Weekly income: 200 a week for up to 104 weeks", "S$200"], ["Broken bones: up to 3,000", "Up to S$3,000"]]) expect([PLAIN, "Accidental death: 100,000", row], row, sum.replace("Up to ", ""), sum);
expect(["All amounts are in S$.", "Accidental death: 100,000", "Towing: up to 500"], "Towing: up to 500", "S$500", "Up to S$500");
for (const [row, sum] of [["Intensive care unit\t2,000 per day", "S$2,000"], ["Kidney dialysis\t1,100 per month", "S$1,100"], ["Pre-hospital treatment (within 180 days)\t2,500", "S$2,500"], ["Policy year limit\t600,000", "S$600,000"]]) expect([NOTE, HEAD, "Surgery\t5,000", row], row, sum, sum);
const GROUP = ["(Amounts in S$)", "Benefit\tPlan 1\tPlan 2", "Surgery\t5,000\t9,000", "Panel GP visit\tFully covered\tFully covered"];
expect([...GROUP, "Specialist (per year)\t1,000\t2,000"], "Specialist (per year)\t1,000\t2,000", "S$1,000", "S$1,000");
// The same shapes with a count, a length, a phone number or a distance.
for (const row of ["Weekly income: 200 a week for up to 104 weeks"]) expect([PLAIN, "Accidental death: 100,000", row], row, "S$104", "-");
for (const row of ["Ambulance: 995", "Number of visits: 500", "Home nursing: 56 per week", "Towing: 500 km", "Panel clinics: 1,200", "Policy year: 1,200", "Steps: 10,000 a day", "Clinics (within 5 km): 1,200"]) {
  const n = row.split(": ")[1].match(/\d[\d,]*/)![0];
  expect(["All amounts are in S$.", "Accidental death: 100,000", row], row, `S$${n}`, "-");
}
for (const row of ["GP visits\t12\t24", "Hospital days\t120\t180", "Employees\t1,000\t2,000"]) expect([...GROUP, row], row, `S$${row.split("\t")[1]}`, "-");

// A page that says its figures are a percentage, and a title over what the household pays (Critic).
for (const title of ["Benefits below are shown as a % of the sum insured.", "All benefits are % of the sum insured", "Compensation (%)"]) expect(["All amounts are in S$.", title, "Accidental death: 100", "Death: 150"], "Death: 150", "S$150", "-");
expect(["All amounts are in S$.", "Co-payment: 10% of each bill", "Towing: 500"], "Towing: 500", "S$500", "S$500");
for (const title of ["What you pay before we pay (S$)", "Your share, and what we pay (S$)"]) expect([title, "Accidental death: 100,000", "Medical expenses: 2,000"], "Medical expenses: 2,000", "S$2,000", "-");

// A round sum with its comma is no year.
for (const row of ["Surgery\t2,000", "Room charges\t2,000", "Accidental dental treatment\t2,100", "Emergency room treatment\t1,900"]) expect([NOTE, HEAD, "Medical expenses\t50,000", row], row, `S$${row.split("\t")[1]}`, `S$${row.split("\t")[1]}`);
for (const row of ["Cover ends\t2,049", "Commencement\t2,000", "Expiry\t2,000", "Maturity\t2,049", "Members\t2,000", "Policy year\t2,000"]) expect([NOTE, HEAD, "Medical expenses\t50,000", row], row, `S$${row.split("\t")[1]}`, "-");

// An excess and a premium are sums at any size.
for (const [row, sum] of [["Own damage excess: 600", "S$600"], ["Windscreen excess: 100", "S$100"], ["Standard excess: 750", "S$750"]]) expect(["All amounts are in S$.", "Accidental death: 100,000", row], row, sum, sum);
expect(["Currency: SGD", HEAD, "Medical expenses\t50,000", "Annual premium\t850"], "Annual premium\t850", "S$850", "S$850");
for (const row of ["Annual premium\t2027", "Total premium payments\t12", "Premium term\t850", "Excess baggage kg\t100"]) { const n = Number(row.split("\t")[1]); expect(["Currency: SGD", HEAD, "Medical expenses\t50,000", row], row, `S$${n.toLocaleString("en-US")}`, "-"); }

for (const f of failures) console.error("FAIL", f);
if (failures.length) process.exit(1);
console.log(`printed small sums: ${passed} checks passed`);
