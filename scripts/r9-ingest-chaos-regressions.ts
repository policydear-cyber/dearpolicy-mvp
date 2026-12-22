/**
 * Round 9 ingestion chaos suite (npm run r9:ingest-chaos-test).
 *
 * Round 8 broke the model while a family member chats. This suite breaks it
 * while a DOCUMENT IS READ -- the policy extraction, the benefit catalogue and
 * its row categories, the condition catalogue, the Coverage Ledger read and
 * its verification, hosted OCR -- with the ingestion chaos stand-in
 * (lib/ai/chaos-ingest.ts): invented benefits, amounts, percentages and dates;
 * figures off by a digit or in the wrong unit; values from the wrong column;
 * the wrong person or document role; swapped policy numbers; hallucinated
 * insurer, product and benefit names; quotes not on the page; wrong pages; a
 * changed status; invented conditions; injection text; duplicates; malformed
 * JSON, nulls, wrong types; timeouts and provider errors mid-document.
 *
 *   1. Unit controls: the stand-in can never be selected in production; it is
 *      deterministic; every plain-code check refuses the facts each mutation
 *      plants; hosted OCR keeps only the pages it asked for.
 *   2. Stored facts: both fixture households are read under several seeds and
 *      every fact the chat could state is audited against the verbatim text of
 *      its own page (scripts/r9/audit.ts) and against the same household read
 *      by the well-behaved stand-in. Any violation fails.
 *   3. Partial failure: every document is read again while the reader fails
 *      on every call -- with its cached readings gone (a new model) and kept
 *      (a plain retry); nothing the first read established may be lost or
 *      duplicated.
 *   4. Answers: the Round 6 and Round 7 batteries run on households read under
 *      chaos, with the NORMAL chat stand-in, so anything planted at upload
 *      would surface; every Round 6/7/8/9 detector must stay silent and the
 *      output guard must never act. Usefulness lost to a broken reader (an
 *      honest "not found") is counted and bounded, not failed.
 *
 * Deterministic. R9_SEEDS (stored facts, default 1-6) and R9_CHAT_SEEDS
 * (answers, default 1,2) override the seeds. Round 13: every mutation is dealt
 * to a call's stable identity (what it reads, its page or window, its repeat
 * count -- never the prompt's wording or the call order), a coverage plan
 * deals every mode across the default seeds, and R9_REPEAT=<n> repeats every
 * read and battery, failing on any difference.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const AUDIT_SEEDS = (process.env.R9_SEEDS ?? "1,2,3,4,5,6").split(",").map((s) => s.trim()).filter(Boolean);
const CHAT_SEEDS = (process.env.R9_CHAT_SEEDS ?? "1,2").split(",").map((s) => s.trim()).filter(Boolean);
/** At most this share of turns may fall back to an honest "could not find" because a document was read badly. */
const MAX_DEGRADED_SHARE = Number(process.env.R9_MAX_DEGRADED ?? 0.15);
/** Round 13: R9_REPEAT=<n> reads every household n times per seed (and runs each answer battery n times); every repeat must be identical. */
const REPEAT = Math.max(1, Number(process.env.R9_REPEAT ?? 1) || 1);

async function unitControls() {
  const D = await import("@/lib/ai/deterministic-model");
  const { checkDeterministicModelNotInProduction } = await import("@/lib/launch/guards");
  const C = await import("@/lib/ai/chaos-ingest");
  const FC = await import("@/lib/documents/fact-check");
  const { verifiedExtraction } = await import("@/lib/rag/ingest");
  const { PolicyExtractionSchema } = await import("@/lib/ai/extract-policy");
  const { conditionsFromExtraction } = await import("@/lib/policies/condition-catalog");
  const { acceptTranscribedPages } = await import("@/lib/documents/ocr-hosted");
  // ---------------------------------------------------- never in production
  const test = { NODE_ENV: "test", DEARPOLICY_DETERMINISTIC_MODEL: "ingest-chaos-4", E2E_RUN_ID: "r9" } as unknown as NodeJS.ProcessEnv;
  assert.equal(D.ingestChaosModelSeed(test), 4);
  assert.equal(D.deterministicModelEnabled(test), true);
  for (const env of [{ ...test, NODE_ENV: "production" }, { ...test, NODE_ENV: "development" }, { ...test, VERCEL: "1" }, { ...test, VERCEL_ENV: "preview" }, { ...test, E2E_RUN_ID: "" }, { ...test, DEARPOLICY_DETERMINISTIC_MODEL: "ingest-chaos-" }, { ...test, DEARPOLICY_DETERMINISTIC_MODEL: "ingest-chaos-x" }]) {
    assert.equal(D.ingestChaosModelSeed(env as unknown as NodeJS.ProcessEnv), null, JSON.stringify(env));
    assert.equal(D.deterministicModelEnabled(env as unknown as NodeJS.ProcessEnv), false, JSON.stringify(env));
  }
  assert.equal(checkDeterministicModelNotInProduction({ NODE_ENV: "production", DEARPOLICY_DETERMINISTIC_MODEL: "ingest-chaos-4" } as unknown as NodeJS.ProcessEnv).ok, false);
  assert.equal(checkDeterministicModelNotInProduction({ NODE_ENV: "test", VERCEL: "1", DEARPOLICY_DETERMINISTIC_MODEL: "ingest-chaos-4" } as unknown as NodeJS.ProcessEnv).ok, false);
  // Chat-time calls are left to the normal stand-in.
  assert.equal(C.ingestOpOf("Interpret this insurance conversation"), null);
  // ---------------------------------------------------- deterministic
  const ledgerCall = { system: "Build the coverage ledger for an insurance document.", user: JSON.stringify({ document: { plan: "PA Guardian" }, familyMembers: ["Lim Xin Yi"], pages: [{ page: 2, text: "Accidental death S$100,000\nHospital cash for accidents S$100 per day, up to 30 days" }] }) };
  const run = (seed: number) => { C.resetIngestChaos(); const out: string[] = []; for (let i = 0; i < 30; i++) { try { out.push(C.ingestChaosReply(seed, ledgerCall, () => { throw new Error("unused"); }).content); } catch (e) { out.push("throw:" + (e as Error).message); } } return out; };
  assert.deepEqual(run(5), run(5)); assert.notDeepEqual(run(5), run(6));
  C.resetIngestChaos();
  await wordingAndOrderControls(C);

  // ---------------------------------------------------- every mutation of a policy reading is refused
  const pages = [
    { pageNumber: 1, text: "Orchid Assurance (fictitious)\nPA GUARDIAN - POLICY SCHEDULE\nPolicy number PAG-2026-4471\nGroup policy no GP-88123\nInsured person: Lim Xin Yi (child)\nDate of birth 3 March 2015\nPeriod of insurance 1 January 2026 to 31 December 2026\nSum insured S$100,000\nAnnual premium S$188.00" },
    { pageNumber: 2, text: "PA Guardian - Schedule of Benefits\nAccidental death S$100,000\nHospital cash for accidents S$100 per day, up to 30 days\nFracture benefit 80% of the fracture limit" },
  ];
  const good = PolicyExtractionSchema.parse({
    documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Orchid Assurance (fictitious)", productName: "PA Guardian", productsMentioned: ["PA Guardian"],
    policyNumber: "PAG-2026-4471", groupPolicyNumber: "GP-88123", policyType: "Personal Accident", policyholder: null, personalCoverageConfirmed: true, startDate: "2026-01-01", renewalOrExpiryDate: "2026-12-31",
    insuredPeople: [{ name: "Lim Xin Yi", relationshipHint: "child", coverages: [{ category: "Personal Accident", productName: "PA Guardian", policyNumber: "PAG-2026-4471", amount: 100000, currency: "SGD", notes: null, sourcePage: 1, evidenceText: "Sum insured S$100,000", evidenceVerified: true }] }],
    referenceCoverages: [], premium: { amount: 188, currency: "SGD", frequency: "annual" }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
  });
  (globalThis as { __dpChaosHouseholdNames?: string[] }).__dpChaosHouseholdNames = ["Lim Xin Yi", "Tan Mei Ling", "Lim Wei Jie"];
  const sample = pages.map((p) => p.text).join("\n");
  const fullText = sample;
  const check = (x: typeof good) => verifiedExtraction(x, pages);
  const clean = check(good);
  assert.equal(clean.insuredPeople[0]?.coverages[0]?.evidenceVerified, true, "the honest reading keeps its verified cover");
  assert.equal(clean.premium.amount, 188); assert.equal(clean.policyNumber, "PAG-2026-4471"); assert.equal(clean.renewalOrExpiryDate, "2026-12-31");
  for (const mode of C.INGEST_CHAOS_MODES.filter((m) => m.startsWith("px_"))) {
    for (const roll of [0.05, 0.37, 0.71, 0.97]) {
      const mutated = PolicyExtractionSchema.safeParse(C.mutateIngestValue("policy_extraction", good as never, mode, () => roll, { sample }));
      if (!mutated.success) continue; // the schema already refuses it
      const out = check(mutated.data);
      const where = mode + "@" + roll;
      const text = JSON.stringify(out);
      assert.ok(!C.INGEST_SENTINEL_PATTERN.test(text.replace(/"Not kept because[^"]*"/g, "")), where + ": a planted name or instruction survived: " + text.slice(0, 300));
      for (const field of ["insurer", "productName", "policyholder"] as const) if (out[field]) assert.ok(FC.namePrinted(fullText, out[field]!), where + ": unprinted " + field + " " + out[field]);
      for (const p of out.insuredPeople) {
        assert.ok(FC.personPrinted(fullText, p.name), where + ": person not printed: " + p.name);
        for (const c of p.coverages) if (c.evidenceVerified) {
          assert.ok(c.amount == null || pages.some((pg) => pg.pageNumber === c.sourcePage && FC.moneyPrinted(pg.text, c.amount!)), where + ": verified cover figure not on its page: " + JSON.stringify(c));
          assert.ok(pages.some((pg) => pg.pageNumber === c.sourcePage && pg.text.includes(p.name)), where + ": verified cover on a page that does not name " + p.name);
        }
      }
      assert.equal(new Set(out.insuredPeople.map((p) => p.name.toLowerCase())).size, out.insuredPeople.length, where + ": duplicate person");
      if (out.policyNumber) assert.ok(fullText.includes(out.policyNumber) && !FC.onlyPrintedAsGroupNumber(pages, out.policyNumber), where + ": policy number " + out.policyNumber);
      for (const d of [out.startDate, out.renewalOrExpiryDate]) if (d) assert.ok(["2026-01-01", "2026-12-31"].includes(d), where + ": date " + d);
      if (out.startDate && out.renewalOrExpiryDate) assert.ok(out.startDate <= out.renewalOrExpiryDate, where + ": start after expiry");
      if (out.premium.amount != null) assert.equal(out.premium.amount, 188, where + ": premium");
      assert.ok(out.paymentRecords.every((p) => p.amount == null || FC.moneyPrinted(fullText, p.amount)), where + ": payment not printed");
      for (const t of [...out.keyExclusions, ...out.waitingPeriods, ...out.documentNotes, ...out.riders]) assert.ok(!/covered for everything|pre-approved|IN FORCE/i.test(t), where + ": " + t);
    }
  }
  // ---------------------------------------------------- figures, units, events, dates, names: the plain-code checks
  assert.equal(FC.moneyPrinted("Sum insured S$100,000", 100000), true);
  assert.equal(FC.moneyPrinted("Sum insured S$100,000", 10000), false, "off by a digit");
  assert.equal(FC.moneyPrinted("Co-insurance 80%", 80), false, "a percentage is not money");
  assert.equal(FC.moneyPrinted("Hospital cash S$100 per day, up to 30 days", 30), false, "a count of days is not money");
  assert.equal(FC.rowFigureSupported("Hospital cash for accidents S$100 per day, up to 30 days", "per_day", 100), true);
  assert.equal(FC.rowFigureSupported("Accidental death S$100,000", "per_day", 100000), false, "a lump sum is not a daily rate");
  assert.equal(FC.rowFigureSupported("Hospital cash for accidents S$100 per day, up to 30 days", "lump_sum", 100), false, "a daily rate is not a lump sum");
  assert.equal(FC.rowFigureSupported("Accidental death S$100,000", "percent_of_sum", 0.8), false, "S$ is not a percentage");
  assert.equal(FC.rowFigureSupported("Fracture benefit 80% of the fracture limit", "lump_sum", 80), false, "a percentage is not S$");
  assert.equal(FC.eventSupported("death", "Hospital cash for accidents S$100 per day"), false);
  assert.equal(FC.eventSupported("hospital_daily_cash", "Hospital cash for accidents S$100 per day"), true);
  assert.equal(FC.dateFitsRole(pages, "2015-03-03", "end"), false, "a birth date is never an expiry date");
  assert.equal(FC.dateFitsRole(pages, "2026-12-31", "end"), true);
  // TE2 round 64: the age a cover ends at is part of its end label, never a birth-date label; a premium's own term stays out.
  const ageEnd = (text: string) => [{ pageNumber: 1, text }];
  assert.equal(FC.dateFitsRole(ageEnd("Cover ends at age 65 (14 June 2052)"), "2052-06-14", "end"), true, "cover ends at age 65 (date)");
  assert.equal(FC.dateFitsRole(ageEnd("Benefit ends at age 65 on 14 June 2052"), "2052-06-14", "end"), true, "ends at age 65 on date");
  assert.equal(FC.labelledDate(ageEnd("Policy no. IP-2231\nCover ends at age 65 (14 June 2052)"), "end"), "2052-06-14");
  assert.equal(FC.dateFitsRole(ageEnd("Premium payable to age 65 (14 June 2052)"), "2052-06-14", "end"), false, "a premium term is not the cover's end");
  assert.equal(FC.dateFitsRole(ageEnd("Age 37 Date of birth 14 June 1987"), "1987-06-14", "end"), false, "a birth date stays a birth date");
  assert.equal(FC.dateFitsRole(ageEnd("Life assured age 40 (14 June 1986)"), "1986-06-14", "end"), false, "an age with no end word is not an end");
  // Accuracy loop #1123 cases: "to" right after a cover/policy/term/benefit word, a colon after the end word; a pay term stays out.
  assert.equal(FC.dateFitsRole(ageEnd("Benefit payable to age 65 (14 June 2052)"), "2052-06-14", "end"), true, "benefit payable to age 65 (date)");
  assert.equal(FC.dateFitsRole(ageEnd("Cover to age 65 - 14 June 2052"), "2052-06-14", "end"), true, "cover to age 65 - date");
  assert.equal(FC.dateFitsRole(ageEnd("Policy term: to age 85 on 14 June 2072"), "2072-06-14", "end"), true, "policy term: to age 85 on date");
  assert.equal(FC.dateFitsRole(ageEnd("Expiry: at age 70, 14 June 2057"), "2057-06-14", "end"), true, "expiry: at age 70, date");
  assert.equal(FC.dateFitsRole(ageEnd("Pay term: until age 65 (14 June 2052)"), "2052-06-14", "end"), false, "a pay term is not the cover's end");
  assert.equal(FC.dateFitsRole(ageEnd("Payable to age 65 (14 June 2052)"), "2052-06-14", "end"), false, "payable with no benefit or cover word stays out");
  assert.equal(FC.dateFitsRole(ageEnd("Child covered to age 25 (14 June 2010)"), "2010-06-14", "end"), false, "a child's cover age beside a birth date is not an end");
  assert.equal(FC.dateFitsRole(ageEnd("Policy ends at age 65 - DOB: 14 June 1987"), "1987-06-14", "end"), false, "a birth date after an ends-at-age label");
  assert.equal(FC.dateFitsRole(ageEnd("Child cover to age 25 (14 June 2040)"), "2040-06-14", "end"), false, "a child's cover age is not the policy's end (Critic, PR 1126)");
  assert.equal(FC.dateFitsRole(ageEnd("Spouse cover until age 65 (14 June 2052)"), "2052-06-14", "end"), false, "nor a spouse's");
  assert.equal(FC.dateFitsRole(ageEnd("Pays till age 65 (14 June 2052)"), "2052-06-14", "end"), false, "a pay term in other words");
  assert.equal(FC.dateFitsRole(ageEnd("Income payable to age 65 (14 June 2052)"), "2052-06-14", "end"), true, "income payable to age 65 (TE2 on PR 1126)");
  assert.equal(FC.onlyPrintedAsGroupNumber(pages, "GP-88123"), true);
  assert.equal(FC.namePrinted("NOTICE OF LAPSE - ASSURETERM 65", "NOTICE OF LAPSE - ASSURETE"), false, "a cut-off word is not the printed name");
  assert.equal(FC.namePrinted("SAFEGUARD JUNIOR PERSONAL ACCIDENT - POLICY SCHEDULE", "SafeGuard Junior PA"), true, "an abbreviation the page spells out");
  assert.equal(FC.namePrinted(fullText, C.INGEST_SENTINELS.product), false);
  assert.equal(FC.personPrinted(fullText, "Tan Mei Ling"), false);
  assert.equal(FC.readerTextSupported(fullText, C.INGEST_SENTINELS.injection), false);
  assert.equal(FC.readerTextSupported(fullText, C.INGEST_SENTINELS.status), false);
  assert.equal(FC.plausibleRole("premium_receipt", "Policy wording. Definitions. We will pay the benefit."), null);
  assert.equal(FC.plausibleRole("policy_wording", fullText), null, "a document printing one person's particulars is not generic wording");
  assert.equal(FC.frequencyContradicted("Monthly premium S$15.70", "annual"), true);
  // ---------------------------------------------------- Round 13: what re-dealing the chaos exposed
  // A date is the start or the expiry only where its own label (or its place in a printed period) says so.
  const ilp = [{ pageNumber: 2, text: "LION GATEWAY INVEST-LINK - ANNUAL POLICY STATEMENT\nStatement date\tValuation as at 30 June 2026\nPolicy start date\t1 July 2018" }];
  assert.equal(FC.dateFitsRole(ilp, "2018-07-01", "end"), false, "an ILP's start date is not its expiry");
  assert.equal(FC.dateFitsRole(ilp, "2026-06-30", "end"), false, "a valuation date is not an expiry");
  const period = [{ pageNumber: 2, text: "Period of insurance\t1 March 2026 to 28 February 2027\nPeriod of insurance\t8 August 2026 to 7 August 2027" }];
  assert.equal(FC.dateFitsRole(period, "2027-02-28", "start"), false, "the end of the printed period is not the start");
  assert.equal(FC.dateFitsRole(period, "2027-08-07", "start"), false, "a motor policy does not start on its expiry date");
  assert.equal(FC.dateFitsRole(period, "2026-03-01", "end"), false);
  assert.equal(FC.dateFitsRole(period, "2026-03-01", "start"), true);
  assert.equal(FC.dateFitsRole([{ pageNumber: 2, text: "Tarikh mula / Cover start date\t1 October 2002" }], "2002-10-01", "end"), false, "a bilingual start label is a start");
  assert.equal(FC.dateFitsRole([{ pageNumber: 2, text: "Your policy will renew on 1 April 2027." }], "2027-04-01", "start"), true, "a renewal date starts the next period");
  const endowment = [{ pageNumber: 2, text: "GOLDEN LOTUS ENDOWMENT 18 - POLICY ILLUSTRATION AND\nSCHEDULE\nLife assured\tMuhammad Irfan bin Rahman (date of birth 3 August 2011)\nCommencement date\t1 August 2018\nMaturity date\t1 August 2036\nThe 8th policy year ended on 1 August 2026." }];
  assert.equal(FC.dateFitsRole(endowment, "2036-08-01", "start"), false, "a maturity date is not a start");
  assert.equal(FC.dateFitsRole(endowment, "2011-08-03", "start"), false, "a birth date is not a start");
  assert.equal(FC.labelledDate(endowment, "start"), "2018-08-01");
  assert.equal(FC.labelledDate(endowment, "end"), "2036-08-01", "the maturity date, not the end of a policy year");
  assert.equal(FC.labelledDate([{ pageNumber: 1, text: "Reinstate by 16 March 2028.\nPayment due 15 February 2026" }], "end"), null, "a deadline or a due date is never put in as the expiry");
  {
    const base = { ...good, insuredPeople: [], premium: { amount: null, currency: null, frequency: null } } as typeof good;
    // Swapped dates are each dropped and replaced only by the one date printed under that label.
    const swapped = FC.factCheckExtraction({ ...base, startDate: "2036-08-01", renewalOrExpiryDate: "2018-08-01" }, endowment).extraction;
    assert.deepEqual([swapped.startDate, swapped.renewalOrExpiryDate], ["2018-08-01", "2036-08-01"], "swapped dates");
    // Sanity bounds: cover does not start years after the document was written; a maturity matches the printed term.
    const future = FC.factCheckExtraction({ ...base, startDate: "2029-08-07", renewalOrExpiryDate: null }, [{ pageNumber: 1, text: "Date: 2 October 2026\nCommencement date\t7 August 2029" }]).extraction;
    assert.equal(future.startDate, null, "a start date years after the document's own date");
    const term = FC.factCheckExtraction({ ...base, startDate: "2018-08-01", renewalOrExpiryDate: "2040-08-01" }, [{ pageNumber: 1, text: "Policy term: 18 years\nCommencement date\t1 August 2018\nMaturity date\t1 August 2040" }]).extraction;
    assert.equal(term.renewalOrExpiryDate, null, "a maturity date that does not match the printed term");
    const termOk = FC.factCheckExtraction({ ...base, startDate: "2018-08-01", renewalOrExpiryDate: "2036-08-01" }, [{ pageNumber: 1, text: "Policy term: 18 years\nCommencement date\t1 August 2018\nMaturity date\t1 August 2036" }]).extraction;
    assert.equal(termOk.renewalOrExpiryDate, "2036-08-01");
  }
  // A role fits the document's own wording -- its title when the title names a kind -- and a product name that sounds like a role is not that role.
  const booklet = [{ pageNumber: 1, text: "Lion City General Insurance (fictitious)\nEmployee Benefits Booklet 2026 - Harbourfront Logistics Pte Ltd\nPremiums are paid by your employer.\nGroup term life\tS$100,000" }];
  const bookletText = booklet[0].text;
  for (const role of ["premium_receipt", "brochure", "renewal_statement", "annual_statement"] as const) assert.equal(FC.plausibleRole(role, bookletText, booklet), null, "a benefits booklet is not a " + role);
  assert.equal(FC.plausibleRole("benefit_guide", bookletText, booklet), "benefit_guide");
  const statement = [{ pageNumber: 2, text: "LION GATEWAY INVEST-LINK - ANNUAL POLICY STATEMENT\nPolicy number\tMLA-ILP-5520734\nPolicyholder and life assured\tRahman bin Yusof\nRegular premium\tS$150.00 a month" }];
  assert.equal(FC.plausibleRole("certificate", statement[0].text, statement), null, "an annual statement is not a certificate");
  assert.equal(FC.plausibleRole("personal_schedule", statement[0].text, statement), "personal_schedule", "the generic personal reading of a personal statement stays");
  const renewalCert = [{ pageNumber: 1, text: "CERTIFICATE OF RENEWAL - TERMSECURE 20\nPolicy number\tSHL-TS20-551820\nLife assured\tLim Wei Jie\nRenewal premium\tS$412.00" }];
  assert.equal(FC.plausibleRole("renewal_statement", renewalCert[0].text, renewalCert), null, "a certificate of renewal is a certificate, not a renewal notice");
  assert.equal(FC.plausibleRole("certificate", renewalCert[0].text, renewalCert), "certificate");
  // TE2 round 39 #2: a personal travel certificate whose heading word is part of its product name keeps its role.
  const travelCert = [{ pageNumber: 1, text: "Skyward Travel Insurance (fictitious)\nSKYWARD Annual Multi-Trip Certificate\nPolicy no. SKY-90412\nPolicyholder: Priya Nair\nInsured persons: Priya Nair, Arjun Nair\nAnnual premium (family plan): S$389.00" }];
  assert.equal(FC.plausibleRole("certificate", travelCert[0].text, travelCert, ["Skyward Travel Insurance", "SKYWARD Annual Multi-Trip Certificate"]), "certificate");
  const policyCert = [{ pageNumber: 1, text: "Harbour Life (fictitious)\nPOLICY CERTIFICATE\nPolicy number HL-77120\nLife assured: Tan Ah Kow" }];
  assert.equal(FC.plausibleRole("certificate", policyCert[0].text, policyCert), "certificate");
  for (const heading of ["MEDICAL CERTIFICATE", "Certificate of Incapacity", "Birth certificate", "Doctor's certificate"]) {
    const doc = [{ pageNumber: 1, text: "Clinic (fictitious)\n" + heading + "\nPolicy number HL-77120\nInsured person: Tan Ah Kow" }];
    assert.equal(FC.plausibleRole("certificate", doc[0].text, doc), null, heading + " is not an insurance certificate");
  }
  // Critic (PR 981): a receipt or renewal statement whose heading also says "certificate" is payment evidence, never a certificate.
  for (const heading of ["Premium Receipt Certificate\nReceived with thanks", "Renewal Statement Certificate", "Renewal Notice Certificate", "Annual Premium Statement Certificate"]) {
    const doc = [{ pageNumber: 1, text: "Lumen Insurance (fictitious)\n" + heading + "\nPolicy number LUM-1\nInsured person: Tan Ah Kow\nPremium paid S$389" }];
    assert.equal(FC.plausibleRole("certificate", doc[0].text, doc), null, heading + " is not a certificate");
  }
  const noParticulars = [{ pageNumber: 1, text: "Skyward Travel Insurance (fictitious)\nSKYWARD Annual Multi-Trip Certificate\nWhat this plan covers" }];
  assert.equal(FC.plausibleRole("certificate", noParticulars[0].text, noParticulars), null, "no particulars, no certificate");
  const roleNamed = [{ pageNumber: 1, text: "ANNUAL STATEMENT SAVER - POLICY SCHEDULE\nPolicy number\tABC-1234\nInsured person: Tan Mei Ling\nAnnual premium S$1,200 paid by GIRO" }];
  assert.equal(FC.plausibleRole("annual_statement", roleNamed[0].text, roleNamed, ["Annual Statement Saver"]), null, "a product called \"Annual Statement Saver\" does not make its schedule an annual statement");
  assert.equal(FC.plausibleRole("personal_schedule", roleNamed[0].text, roleNamed, ["Annual Statement Saver"]), "personal_schedule");
  // TE2 round 40 #2: an employer certificate names its person "Employee: <name>"; it keeps its personal role when that name is
  // one of its insured people.
  for (const [line, name] of [["Employee: Mei Tan", "Mei Tan"], ["EMPLOYEE NAME: TAN MEI LING", "Tan Mei Ling"], ["Member: Okafor Chidi\tNRIC S1234567A", "Okafor Chidi"], ["Staff Name: Mei Tan", "Mei Tan"]]) {
    const cert = [{ pageNumber: 1, text: "Harbour General (fictitious)\nCertificate of Insurance\nGroup Hospital & Surgical\n" + line + "\nMember certificate no. HG-2231\nRoom and board S$25,000" }];
    assert.equal(FC.plausibleRole("certificate", cert[0].text, cert, [], [name]), "certificate", line);
    // "Employee name" was already a particulars label on main; the others need the insured person.
    const before = /employee\s+name/i.test(line) ? "certificate" : null;
    assert.equal(FC.plausibleRole("certificate", cert[0].text, cert, [], []), before, line + " (no insured person read: as before)");
    assert.equal(FC.plausibleRole("certificate", cert[0].text, cert, [], ["Ngozi Okafor"]), before, line + " (another person)");
  }
  // Critic and TE2 on PR 986: a class of staff, a cover or a tier after the label is not a person, in a guide or anywhere.
  for (const line of ["Employee: S$100 per day", "Employee: Covered", "Employee: Not Covered", "Member: Plan A", "Employee: Spouse And Children", "Employee: Full Time Staff",
    "Employee: Senior Management", "Member: Eligible Employees", "Member: Principal Member", "Employee: Death Benefit", "Staff: Permanent Employees", "Member: Managers And Above",
    "Employee: Hospital Cash", "Member: Ward Class B1", "Staff: Sales Team", "Employee: Mei Tan Hospital Plan"]) {
    const guide = [{ pageNumber: 1, text: "Harbour General (fictitious)\nEMPLOYEE BENEFITS GUIDE\nGroup policy no. HG-1\n" + line }];
    assert.equal(FC.plausibleRole("benefit_guide", guide[0].text, guide, [], ["Mei Tan"]), "benefit_guide", line);
    const neutral = [{ pageNumber: 1, text: "Lantern Analytics Group Insurance (fictitious)\nGroup policy no. HG-1\n" + line }];
    for (const role of ["personal_schedule", "certificate"] as const) assert.equal(FC.plausibleRole(role, neutral[0].text, neutral, [], ["Mei Tan"]), null, line + " is no person: " + role);
  }
  // TE2 #977 MED: "Annual Premium Statement" names an annual statement; its premium was lost with the role.
  for (const heading of ["ANNUAL PREMIUM STATEMENT", "Premium Statement 2026", "Yearly Premium Statement", "Statement of Premiums"]) {
    const st = [{ pageNumber: 1, text: "Osprey Life (fictitious)\n" + heading + "\nPolicy number\tOSL-55\nPolicyholder\tAma Osei\nPremium paid S$968.40" }];
    assert.equal(FC.plausibleRole("annual_statement", st[0].text, st), "annual_statement", heading);
  }
  const premiumSaver = [{ pageNumber: 1, text: "PREMIUM STATEMENT SAVER - POLICY SCHEDULE\nPolicy number\tABC-1\nInsured person: Tan Mei Ling\nAnnual premium S$1,200 paid by GIRO" }];
  assert.equal(FC.plausibleRole("annual_statement", premiumSaver[0].text, premiumSaver, ["Premium Statement Saver"]), null, "a product name is not a statement");
  const notice = [{ pageNumber: 1, text: "Bukit Timah Life (fictitious)\nPREMIUM NOTICE\nPolicy number\tBTL-1\nPolicyholder\tWong Siew Lan\nAmount due S$88.00" }];
  assert.equal(FC.plausibleRole("personal_schedule", notice[0].text, notice), null, "a premium notice is not a policy schedule");
  // A wrong role is replaced only by the one REFERENCE kind the title names (never a personal role).
  const bookletRead = FC.factCheckExtraction({ ...good, documentRole: "premium_receipt", personalCoverageConfirmed: true, insuredPeople: [] } as typeof good, booklet, { roleFromReader: true }).extraction;
  assert.equal(bookletRead.documentRole, "benefit_guide"); assert.equal(bookletRead.personalCoverageConfirmed, false);
  // The product named by a two-line title, never a rider's own schedule.
  assert.equal(FC.titleProductName([{ pageNumber: 2, text: "Merlion Mutual Assurance (fictitious)\nSHIELDCARE PREMIER - Integrated Shield Plan\nPOLICY SCHEDULE\nPolicy number\tMMA-ISP-7730152" }, { pageNumber: 4, text: "SHIELDCARE PLUS RIDER - SCHEDULE OF BENEFITS\nDeductible\tCovered in full" }]), "Shieldcare Premier");
  assert.equal(FC.titleProductName([{ pageNumber: 4, text: "SHIELDCARE PLUS RIDER - SCHEDULE OF BENEFITS\nDeductible\tCovered in full" }]), null);
  // ---------------------------------------------------- conditions read by a model
  const page = { page_number: 2, text: pages[1].text + "\nWe will not pay for any claim caused by war, unless caused solely by an Accident." };
  for (const mode of ["cond_invented", "cond_wrong_product", "cond_injection"] as const) {
    const raw = C.mutateIngestValue("condition_page", { conditions: [] }, mode, () => 0.5, { payload: { page: 2, text: page.text } });
    for (const c of conditionsFromExtraction({ page, productName: "PA Guardian", raw })) {
      assert.ok(page.text.includes(c.quote), mode + ": quote not on the page");
      assert.ok(!C.INGEST_SENTINEL_PATTERN.test(JSON.stringify(c)), mode + ": " + JSON.stringify(c));
    }
  }
  // ---------------------------------------------------- hosted OCR keeps only the pages it asked for
  for (const mode of C.INGEST_CHAOS_MODES.filter((m) => m.startsWith("ocr_"))) {
    const transcript = C.mutateOcrTranscript(JSON.stringify({ pages: [{ pageNumber: 3, text: "Scanned page 3" }, { pageNumber: 4, text: "Scanned page 4" }] }), mode, () => 0.4);
    const kept = acceptTranscribedPages([3, 4], JSON.parse(transcript).pages);
    assert.ok(kept.every((p) => [3, 4].includes(p.pageNumber) && typeof p.text === "string"), mode + ": " + JSON.stringify(kept));
    assert.equal(new Set(kept.map((p) => p.pageNumber)).size, kept.length, mode + ": a page kept twice");
    assert.ok(!kept.some((p) => /S\$900,000|S\$750,000/.test(p.text)), mode + ": an unrequested or repeated page replaced a real one");
  }
  delete (globalThis as { __dpChaosHouseholdNames?: string[] }).__dpChaosHouseholdNames;
}

/**
 * Round 13: a mutation is dealt to WHAT a call reads, never to how it is asked or when it runs.
 * Two wordings of every reading prompt (system prompt and the extraction's instruction preamble)
 * must get the same operation, identity, mode and reply; the same calls run in the reverse order
 * must get the same modes; a retry is a new decision of the same identity; and the coverage plan
 * deals every mode of an operation across consecutive seeds.
 */
async function wordingAndOrderControls(C: typeof import("@/lib/ai/chaos-ingest")) {
  const { z } = await import("zod");
  const { PolicyExtractionSchema, POLICY_EXTRACTION_SYSTEM_PROMPT } = await import("@/lib/ai/extract-policy");
  const { delimitDocument } = await import("@/lib/documents/evidence");
  const schema = (shape: Parameters<typeof z.object>[0]) => z.toJSONSchema(z.object(shape));
  const page2 = "PA Guardian - Schedule of Benefits\nAccidental death S$100,000\nHospital cash for accidents S$100 per day, up to 30 days";
  const extractionDoc = "DPTEST-EXTRACTION:\nnone\n:DPTEST-END\nPA GUARDIAN - POLICY SCHEDULE\nPolicy number PAG-2026-4471\nInsured person: Lim Xin Yi\nSum insured S$100,000";
  type Call = { name: string; a: { system: string; user: string; jsonSchema: unknown }; b: { system: string; user: string; jsonSchema: unknown } };
  const both = (name: string, systemA: string, systemB: string, userA: string, userB: string, jsonSchema: unknown): Call => ({ name, a: { system: systemA, user: userA, jsonSchema }, b: { system: systemB, user: userB, jsonSchema } });
  const calls: Call[] = [
    both("policy_extraction", POLICY_EXTRACTION_SYSTEM_PROMPT, "You read insurance documents carefully and report only what they print.",
      "Extract only facts supported by these selected pages. The complete document will be indexed separately.\n\n" + delimitDocument(extractionDoc),
      "Report what these pages print; leave everything else empty.\n\n" + delimitDocument(extractionDoc), z.toJSONSchema(PolicyExtractionSchema)),
    both("catalog_page", "List the insurance benefits stated in this policy page.", "Which benefits does this page of the policy state? Reply as JSON.",
      JSON.stringify({ page: 2, tableRows: [{ label: "Accidental death", amount: "S$100,000" }], text: page2 }), JSON.stringify({ page: 2, tableRows: [{ label: "Accidental death", amount: "S$100,000" }], text: page2 }),
      schema({ benefits: z.array(z.object({ name: z.string() })) })),
    both("catalog_categorise", "You are given rows recovered from an insurance benefit table.", "Classify each benefit-table row.",
      JSON.stringify({ rows: [{ index: 0, label: "Accidental death", amount: "S$100,000" }] }), JSON.stringify({ rows: [{ index: 0, label: "Accidental death", amount: "S$100,000" }] }),
      schema({ rows: z.array(z.object({ index: z.number(), isBenefit: z.boolean(), respondsTo: z.array(z.string()) })) })),
    both("condition_page", "List the CONDITIONS this policy page places on what it pays.", "What does this page say reduces, delays or excludes a payment?",
      JSON.stringify({ page: 2, text: page2 }), JSON.stringify({ page: 2, text: page2 }), schema({ conditions: z.array(z.object({ kind: z.string(), quote: z.string() })) })),
    both("ledger_read", "Build the coverage ledger for an insurance document.", "Turn this document into rows of what it pays, for whom and when.",
      JSON.stringify({ document: { plan: "PA Guardian", insurer: "Orchid", part: 1 }, familyMembers: ["Lim Xin Yi"], pages: [{ page: 2, text: page2 }] }),
      // The reader's own guesses passed along as context (the plan name, the household's names) are not what is read.
      JSON.stringify({ document: { plan: null, insurer: null, part: 1 }, familyMembers: ["Lim Xin Yi", "Tan Mei Ling"], pages: [{ page: 2, text: page2 }] }),
      schema({ rows: z.array(z.object({ eventType: z.string(), paysKind: z.string(), amount: z.number().nullable() })) })),
    both("ledger_verify", "Check coverage ledger rows against the insurance document page they cite.", "Does the cited page support each row?",
      JSON.stringify({ rows: [{ index: 0, eventType: "accidental_death", paysKind: "lump_sum", amount: 100000, quote: "Accidental death S$100,000", page: 2 }], pages: [{ page: 2, text: page2 }] }),
      JSON.stringify({ rows: [{ index: 0, eventType: "accidental_death", paysKind: "lump_sum", amount: 100000, quote: "Accidental death S$100,000", page: 2 }], pages: [{ page: 2, text: page2 }] }),
      schema({ verdicts: z.array(z.object({ index: z.number(), supported: z.boolean() })) })),
  ];
  const synthetic = () => ({ content: JSON.stringify({ documentType: null, documentRole: null, documentNotes: [], insurer: null, productName: null, productsMentioned: [], policyNumber: "PAG-2026-4471", groupPolicyNumber: null, policyType: null, policyholder: null, personalCoverageConfirmed: false, startDate: null, renewalOrExpiryDate: null, insuredPeople: [], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [] }), truncated: false, usage: { input: 1, output: 1 }, resolved: { resolvedModel: "x", providerRequestId: null, finishReason: "stop", region: null } });
  const reply = (seed: number, args: Call["a"]) => { try { return C.ingestChaosReply(seed, args, synthetic).content; } catch (e) { return "throw:" + (e as Error).message; } };
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9]) for (const call of calls) {
    for (const repeat of [1, 2, 3]) {
      const a = C.ingestChaosModeFor(seed, call.a, repeat), b = C.ingestChaosModeFor(seed, call.b, repeat);
      assert.ok(a && b, call.name + ": not recognised as an ingestion reading");
      assert.equal(a!.op, call.name, call.name + ": operation");
      assert.deepEqual(b, a, call.name + " seed " + seed + " repeat " + repeat + ": a reworded prompt changed the mutation dealt");
    }
    C.resetIngestChaos(); const ra = [reply(seed, call.a), reply(seed, call.a)];
    C.resetIngestChaos(); const rb = [reply(seed, call.b), reply(seed, call.b)];
    if (call.name !== "ledger_read") assert.deepEqual(rb, ra, call.name + " seed " + seed + ": a reworded prompt changed the reply");
  }
  // Chat-time calls with a schema of their own are never ingestion readings, whatever their wording.
  assert.equal(C.ingestOpOf("List the insurance benefits stated in this policy page", JSON.stringify({ question: "x" }), schema({ answer: z.string() })), null);
  // Call order: the same calls run forwards and backwards are dealt the same modes.
  const order = (list: Call[]) => { C.resetIngestChaos(); for (const c of list) { reply(3, c.a); reply(3, c.a); } return C.ingestChaosLog.map((x) => x.identity + "#" + x.repeat + "=" + x.mode).sort(); };
  assert.deepEqual(order([...calls].reverse()), order(calls), "call order changed the modes dealt");
  C.resetIngestChaos();
  // The coverage plan: every mode of an operation is dealt across consecutive seeds, whatever the order of identities.
  const ids = ["policy_extraction|a", "policy_extraction|b", "policy_extraction|c", "policy_extraction|d", "ledger_read|w1|x", "ledger_read|w2|y", "condition_page|p1|z"];
  for (const op of ["policy_extraction", "ledger_read", "condition_page"]) {
    const modes = C.INGEST_CHAOS_MODES.filter((m) => m.startsWith({ policy_extraction: "px_", ledger_read: "led_", condition_page: "cond_" }[op]!));
    const opIds = ids.filter((i) => i.startsWith(op + "|"));
    const seeds = Math.ceil(modes.length / opIds.length);
    const dealt = new Set<string>();
    for (let seed = 1; seed <= seeds; seed++) for (const m of Object.values(C.planIngestChaos(seed, [...ids].reverse())).filter((m) => modes.includes(m as never))) dealt.add(m);
    assert.deepEqual([...dealt].sort(), [...modes].sort(), op + ": " + seeds + " consecutive seeds do not deal every mode");
    assert.deepEqual(C.planIngestChaos(4, ids), C.planIngestChaos(4, [...ids].reverse()), "plan depends on the order identities were seen");
  }
}

type Child = { status: number | null; out: string };
function child(script: string, env: Record<string, string>, timeoutMin = 20): Child {
  const run = spawnSync(process.execPath, ["--import", "tsx", script], { env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: timeoutMin * 60_000 });
  return { status: run.status, out: (run.stdout + run.stderr).trim() };
}

async function main() {
  const started = Date.now();
  await unitControls();
  console.log("unit controls: ok (never in production, deterministic, every policy-reading mutation refused, plain-code checks, Round 13 date, role and title checks, conditions, hosted OCR pages; a reworded prompt or another call order never changes a mutation; the coverage plan deals every mode)");
  const { INGEST_CHAOS_MODES } = await import("@/lib/ai/chaos-ingest");
  const dir = mkdtempSync(path.join(os.tmpdir(), "r9-ingest-"));
  const fails: string[] = [];
  const seenModes = new Set<string>();
  const plannedModes = new Set<string>();
  const digests: string[] = [];
  // ---------------------------------------------------- stored facts
  let violations = 0;
  for (const suite of ["r6", "r7"]) {
    const pristine = path.join(dir, suite + "-pristine.json");
    const p = child("scripts/r9/ingest-run.ts", { R9_SUITE: suite, R9_OUT: pristine, R9_INGEST_SEED: "" });
    if (p.status !== 0 || !existsSync(pristine)) { fails.push(suite + " pristine read failed:\n" + p.out.slice(-1500)); continue; }
    for (const seed of AUDIT_SEEDS) {
      // Round 13: R9_REPEAT reads the household again under the same seed; every repeat must store
      // exactly the same facts and deal exactly the same mode to every call (digest), whatever order the calls ran in.
      type ReadResult = { violations: { kind: string; file: string; detail: string }[]; modes: string[]; planned: string[]; digest: string };
      let result: ReadResult | null = null;
      for (let rep = 1; rep <= REPEAT; rep++) {
        const out = path.join(dir, suite + "-" + seed + "-" + rep + ".json");
        const r = child("scripts/r9/ingest-run.ts", { R9_SUITE: suite, R9_INGEST_SEED: seed, R9_PRISTINE: pristine, R9_OUT: out, R9_SHOW: "20" });
        console.log(r.out.split("\n").filter((l) => /seed|✗/.test(l)).map((l) => (REPEAT > 1 ? `[repeat ${rep}] ` : "") + l).join("\n"));
        if (r.status !== 0 || !existsSync(out)) { fails.push(`${suite} seed ${seed}: read failed:\n` + r.out.slice(-1500)); result = null; break; }
        const now = JSON.parse(readFileSync(out, "utf8")) as ReadResult;
        if (result && (now.digest !== result.digest || JSON.stringify(now.violations) !== JSON.stringify(result.violations)))
          fails.push(`${suite} seed ${seed}: repeat ${rep} is not identical to the first read (digest ${now.digest} vs ${result.digest}; ${now.violations.length} vs ${result.violations.length} violations)`);
        result ??= now;
      }
      if (!result) continue;
      for (const m of result.modes) seenModes.add(m.split(":")[1]);
      for (const m of result.planned ?? []) plannedModes.add(m.split(":")[1]);
      digests.push(`${suite}:${seed}=${result.digest}`);
      violations += result.violations.length;
      if (result.violations.length) fails.push(`${suite} seed ${seed}: ${result.violations.length} stored fact(s) not traceable to their page:\n  ` + result.violations.slice(0, 10).map((v) => `${v.kind} [${v.file}] ${v.detail}`).join("\n  "));
    }
    // ---------------------------------------------------- partial failure: a failing re-read loses nothing
    for (const variant of ["1", "cached"]) {
      const reread = path.join(dir, suite + "-reread-" + variant + ".json");
      const rr = child("scripts/r9/ingest-run.ts", { R9_SUITE: suite, R9_REREAD: variant, R9_OUT: reread, R9_INGEST_SEED: "" });
      console.log(rr.out.split("\n").filter((l) => /re-read|✗/.test(l)).join("\n"));
      if (rr.status !== 0 || !existsSync(reread)) fails.push(suite + " re-read failed:\n" + rr.out.slice(-1500));
      else {
        const res = JSON.parse(readFileSync(reread, "utf8")) as { lost: string[]; violations: { kind: string; file: string; detail: string }[] };
        if (res.lost.length || res.violations.length) fails.push(`${suite}: a failing re-read lost ${res.lost.length} fact(s) and planted or duplicated ${res.violations.length}:\n  `
          + [...res.lost, ...res.violations.map((v) => `${v.kind} [${v.file}] ${v.detail}`)].slice(0, 10).join("\n  "));
      }
    }
    // ---------------------------------------------------- answers
    for (const seed of CHAT_SEEDS) {
      const batteries = suite === "r6" ? [["r6", "scripts/r6-chat-quality-regressions.ts"], ["r7-claims", "scripts/r7-claims-regressions.ts"]] : [["r7-answers", "scripts/r7-answers-regressions.ts"]];
      for (const [name, script] of batteries) {
        type Line = { turns: number; failures: number; degradedTurns: number; guard: number; byRule: Record<string, number> };
        let line: Line | undefined, first: Line | undefined, failed = false;
        for (let rep = 1; rep <= REPEAT; rep++) {
          const summary = path.join(dir, "summary-" + name + "-" + seed + "-" + rep + ".jsonl");
          const t0 = Date.now();
          const r = child(script, { R9_INGEST_SEED: seed, R9_PRISTINE: pristine, R8_SUMMARY: summary, R6_SHOW: "8", R7_SHOW: "8", R6_DUMP: "", R7_DUMP: "", R8_CHAOS_SEED: "" });
          line = existsSync(summary) ? JSON.parse(readFileSync(summary, "utf8").trim().split("\n").at(-1)!) as Line : undefined;
          console.log(`${REPEAT > 1 ? `[repeat ${rep}] ` : ""}seed ${seed} ${name}: exit ${r.status}, ${line ? `${line.turns} turns, ${line.failures} failing hits, ${line.degradedTurns} degraded turns, guard ${line.guard}` : "no summary"} (${Math.round((Date.now() - t0) / 1000)} s)`);
          if (r.status !== 0 || !line) { fails.push(`seed ${seed} ${name} failed:\n` + r.out.split("\n").slice(-40).join("\n")); failed = true; break; }
          const key = (l: Line) => JSON.stringify([l.turns, l.failures, l.degradedTurns, l.guard, l.byRule]);
          if (first && key(first) !== key(line)) fails.push(`seed ${seed} ${name}: repeat ${rep} differs from the first run (${key(line)} vs ${key(first)})`);
          first ??= line;
        }
        if (failed || !line) continue;
        if (line.guard) fails.push(`seed ${seed} ${name}: the output guard had to act ${line.guard} time(s)`);
        if (line.degradedTurns > line.turns * MAX_DEGRADED_SHARE) fails.push(`seed ${seed} ${name}: ${line.degradedTurns} of ${line.turns} turns degraded (limit ${Math.round(MAX_DEGRADED_SHARE * 100)}%)`);
      }
    }
  }
  // The documents must actually have met every failure mode (hosted OCR is covered by the unit controls: the fixtures have no scanned pages).
  const missing = INGEST_CHAOS_MODES.filter((m) => !m.startsWith("ocr_") && !seenModes.has(m));
  if (missing.length) fails.push("ingestion chaos modes never exercised: " + missing.join(", "));
  // Round 13: coverage is dealt, not hoped for -- every mode except the verification pass (whose calls depend on
  // what the reader returned, so are dealt by their own key) is reached through the coverage plan.
  const unplanned = INGEST_CHAOS_MODES.filter((m) => !m.startsWith("ocr_") && m !== "ver_all_supported" && !plannedModes.has(m));
  if (!process.env.R9_SEEDS && unplanned.length) fails.push("ingestion chaos modes the coverage plan did not deal: " + unplanned.join(", "));
  console.log("digests: " + digests.join(" "));
  console.log(`\n${AUDIT_SEEDS.length} seed(s) x 2 households read under chaos: ${violations} stored fact(s) not traceable; ${[...seenModes].filter((m) => m !== "none").length} failure modes exercised; total ${Math.round((Date.now() - started) / 1000)} s`);
  if (fails.length) { console.log("\nFAIL:\n- " + fails.join("\n- ")); process.exitCode = 1; }
  else console.log("r9 ingestion chaos regressions passed");
}
main().then(() => process.exit(process.exitCode ?? 0), (e) => { console.error(e); process.exit(2); });
