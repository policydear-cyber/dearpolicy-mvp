/** Premiums: the employee's share of a group plan, paid from salary, with the employer paying the rest, said only as the
 * premium's own document prints it (TE2 round 144 #3). Pure; names and plans are placeholders. */
import { salaryShareLine } from "@/lib/policies/premium-salary-share";

let failed = 0, passed = 0;
function check(name: string, got: unknown, want: unknown) {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++; console.error(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`);
}

const CERT = (body: string) => [`Certificate of Insurance\nGroup Hospital and Surgical\nInsured Member: Member One\n${body}`];

// The round 144 shape: a salary deduction and the employer paying the balance.
check("salary + balance", salaryShareLine(CERT("Employee contribution: S$25.00 per month, deducted from salary\nThe employer pays the balance of the premium."), 25),
  "Deducted from salary. The employer pays the rest.");
check("salary + remainder passive", salaryShareLine(CERT("Your contribution: S$25.00 a month (salary deduction).\nThe remainder of the premium is paid by your employer."), 25),
  "Deducted from salary. The employer pays the rest.");
check("label over figure, payroll", salaryShareLine(CERT("Employee contribution\nSGD 25.00 monthly\nvia payroll\nThe company pays the rest."), 25),
  "Deducted from salary. The employer pays the rest.");
check("salary only", salaryShareLine(CERT("Premium: S$25.00 per month, deducted from salary"), 25), "Deducted from salary.");
check("salary + employer contribution figure", salaryShareLine(CERT("Employee contribution: S$25.00 per month, deducted from salary\nEmployer contribution: S$60.00 per month"), 25),
  "Deducted from salary. The employer pays a share too.");
check("share + balance, no salary", salaryShareLine(CERT("Employee share: £25.00 per month\nYour employer pays the balance."), 25),
  "The employee's share. The employer pays the rest.");
check("comma thousands", salaryShareLine(CERT("Employee contribution: S$1,200.00 a year, deducted from your salary"), 1200), "Deducted from salary.");

// Never said.
check("share alone says nothing", salaryShareLine(CERT("Employee contribution: S$25.00 per month"), 25), null);
check("another figure on the salary line", salaryShareLine(CERT("Employee contribution: S$30.00 per month, deducted from salary"), 25), null);
check("spouse's line", salaryShareLine(CERT("Spouse premium: S$25.00 per month, deducted from salary"), 25), null);
check("dependant line", salaryShareLine(CERT("Dependant contribution: S$25.00 a month via payroll"), 25), null);
check("choice of payment", salaryShareLine(CERT("Premium: S$25.00 per month, deducted from salary or paid by GIRO"), 25), null);
check("conditional deduction", salaryShareLine(CERT("Premium: S$25.00 per month, deducted from salary if you opt in"), 25), null);
check("employer's own figure is not the employee's", salaryShareLine(CERT("Employer contribution: S$25.00 per month, deducted from salary"), 25), null);
check("salary word on a benefit line elsewhere", salaryShareLine(CERT("Premium: S$25.00 per month\nIncome loss benefit: 75% of monthly salary"), 25), null);
check("no figure match", salaryShareLine(CERT("Deducted from salary each month."), 25), null);
check("zero amount", salaryShareLine(CERT("Premium: S$0.00 per month, deducted from salary"), 0), null);
// The employer part is dropped, never guessed, when its sentence is hedged.
check("hedged balance", salaryShareLine(CERT("Employee contribution: S$25.00 per month, deducted from salary\nThe employer pays the balance for the first 2 years."), 25),
  "Deducted from salary.");
check("percentage balance", salaryShareLine(CERT("Employee contribution: S$25.00 per month, deducted from salary\nThe employer pays the balance up to 80%."), 25),
  "Deducted from salary.");
check("conditional balance", salaryShareLine(CERT("Employee contribution: S$25.00 per month, deducted from salary\nIf eligible, the company pays the remainder."), 25),
  "Deducted from salary.");

// Critic on PR 1352: any other word in the employer's sentence may be a condition or a reversal: no employer part.
for (const tail of ["The employer no longer pays the balance of the premium.", "The employer pays the balance while you remain employed.",
  "The employer pays the rest as long as you are in service.", "The employer pays the balance for staff on permanent contracts.",
  "The employer pays the balance for senior management.", "The employer pays the rest for the hospital rider.",
  "The employer pays the balance from 1 April 2027.", "The employer will pay the balance of the premium."])
  check(`employer part not exact: ${tail}`, salaryShareLine(CERT(`Employee contribution: S$25.00 per month, deducted from salary\n${tail}`), 25), "Deducted from salary.");
check("employer contribution line with more words", salaryShareLine(CERT("Employee contribution: S$25.00 per month, deducted from salary\nEmployer contribution: S$60.00 per month for permanent staff"), 25), "Deducted from salary.");
// A deduction on the next line counts only when that line begins with it.
check("next line about a grade", salaryShareLine(CERT("Premium: S$25.00 per month\nSalary deductions apply to employees on the Gold grade."), 25), null);
check("same line about a grade", salaryShareLine(CERT("Premium: S$25.00 per month, salary deduction applies to Gold grade only"), 25), null);
check("next line begins with the deduction", salaryShareLine(CERT("Employee contribution: S$25.00 per month\nDeducted from salary"), 25), "Deducted from salary.");
console.log(`salary-share: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
