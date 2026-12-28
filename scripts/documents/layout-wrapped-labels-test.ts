/** Page cross-check: a schedule row whose label the text layer wraps or splits onto a line of its own (words only, right
 * above or below the row) is confirmed when the image reading prints the same row on one line, with the same words and
 * figures in the same order. Every figure must still match; a neighbour with figures, a wrong word, a split between two
 * figures, or a second row borrowing the same words is still refused and masked. Made-up documents in several markets.
 * Pure logic. No database, no network, no model.
 *   npm run -s documents:layout-wrapped-labels-test */
import assert from "node:assert/strict";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => unknown) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { checkLines, crossCheckPages, NOT_CHECKED, scrambleSigns, suspectPages } = await import("@/lib/documents/layout-check");
  const confirmed = (text: string, image: string, page = 2) => {
    const r = checkLines(text, image, page);
    assert.equal(r.agree, true, `expected agreement, got: ${r.why}\n${r.text}`);
    assert.ok(!(r.text ?? text).includes(NOT_CHECKED), `nothing masked:\n${r.text}`);
  };
  // Refused: the page does not agree, and the row's line loses its figures (masked, or the whole page left unchecked).
  const refused = (text: string, image: string, row: string, page = 2) => {
    const r = checkLines(text, image, page);
    assert.equal(r.agree, false, "expected the row to be refused");
    const line = r.text?.split("\n").find((l) => l.startsWith(row));
    assert.ok(r.text === null || (line !== undefined && line.includes(NOT_CHECKED) && !/\d/.test(line.replace(NOT_CHECKED, ""))), `"${row}" masked:\n${r.text}`);
  };

  // Positive: the label's second half wraps below the row (Singapore schedule, five columns).
  await test("W1 S$ schedule: 'Comprehensive Critical' + 'Illness Benefit' on the next line", () => confirmed(
    "Schedule of Benefits\nBenefit\tSum Assured\tPremium\tExpiry\nComprehensive Critical\t300,000.00\t269.05\t19/10/2036\nIllness Benefit\nTotal Premium\t269.05",
    "Schedule of Benefits\nBenefit\tSum Assured\tPremium\tExpiry\nComprehensive Critical Illness Benefit\t300,000.00\t269.05\t19/10/2036\nTotal Premium\t269.05"));
  // Positive: the currency word printed on its own line above the row (any market).
  await test("W2 premium row with ': Malaysian Ringgit' split onto the line above", () => confirmed(
    "Contract Details\n: Malaysian Ringgit\nMonthly Contribution\t: 182.40\tCurrency\nSum Covered\t: 250,000.00",
    "Contract Details\nMonthly Contribution\t: 182.40\t\tCurrency\t: Malaysian Ringgit\nSum Covered\t: 250,000.00"));
  // Positive: a UK schedule whose label wraps between words, before the figures (£ marks are left out of the compare).
  await test("W3 £ schedule: 'Accidental Death and' + 'Dismemberment' below", () => confirmed(
    "Your Cover\nAccidental Death and\t£150,000\nDismemberment\nHospital Cash per day\t£75",
    "Your Cover\nAccidental Death and Dismemberment\t£150,000\nHospital Cash per day\t£75"));
  // Positive: the first half of the label is the line above.
  await test("W4 RM schedule: 'Hospital and Surgical' above 'Benefit RM 500,000'", () => confirmed(
    "Benefits\nHospital and Surgical\nBenefit\tRM 500,000\nRoom and Board per day\tRM 300",
    "Benefits\nHospital and Surgical Benefit\tRM 500,000\nRoom and Board per day\tRM 300"));

  // The confirmed row is handed on whole: the text the page stores carries the row's full label on the figure's line, the
  // words-only line is emptied, and the line count is kept (Critic H1, TE B1).
  const handedOn = (text: string, image: string, row: string, page = 2) => {
    confirmed(text, image, page);
    const out = checkLines(text, image, page).text!;
    assert.equal(out.split("\n").length, text.split("\n").length, `line count kept:\n${out}`);
    assert.ok(out.split("\n").includes(row), `row handed on as "${row}":\n${out}`);
    for (const l of out.split("\n")) if (l.trim() && !/\d/.test(l)) assert.ok(text.split("\n").filter((t) => !/\d/.test(t)).includes(l), `no stray words:\n${out}`);
    return out;
  };
  await test("T1 S$ wrap below: the stored row reads 'Comprehensive Critical Illness Benefit'", () => {
    const out = handedOn("Schedule of Benefits\nBenefit\tSum Assured\tPremium\tExpiry\nComprehensive Critical\t300,000.00\t269.05\t19/10/2036\nIllness Benefit\nTotal Premium\t269.05",
      "Schedule of Benefits\nBenefit\tSum Assured\tPremium\tExpiry\nComprehensive Critical Illness Benefit\t300,000.00\t269.05\t19/10/2036\nTotal Premium\t269.05",
      "Comprehensive Critical Illness Benefit\t300,000.00\t269.05\t19/10/2036");
    assert.ok(!out.split("\n").includes("Illness Benefit"), "the lent line is emptied");
  });
  await test("T2 qualifier above: 'Accidental' + 'Death Benefit 500,000' is stored as Accidental Death Benefit", () => handedOn(
    "Schedule\nAccidental\nDeath Benefit\t500,000.00\nPremium\t120.00", "Schedule\nAccidental Death Benefit\t500,000.00\nPremium\t120.00",
    "Accidental Death Benefit\t500,000.00"));
  await test("T3 bracketed qualifier below joins before the figure", () => handedOn(
    "Schedule\nBenefit\tSum Insured\nDeath\t500,000.00\n(accidental causes only)\nTotal Premium\t120.00",
    "Schedule\nBenefit\tSum Insured\nDeath (accidental causes only)\t500,000.00\nTotal Premium\t120.00",
    "Death (accidental causes only)\t500,000.00"));
  await test("T4 a wrap between two rows goes to the row the image gives it", () => {
    handedOn("Schedule\nCritical Illness\t100,000.00\nEarly Stage\nCritical Illness\t25,000.00",
      "Schedule\nCritical Illness\t100,000.00\nEarly Stage Critical Illness\t25,000.00", "Early Stage Critical Illness\t25,000.00");
    handedOn("Schedule\nCritical Illness\t100,000.00\nEarly Stage\nCritical Illness\t25,000.00",
      "Schedule\nCritical Illness Early Stage\t100,000.00\nCritical Illness\t25,000.00", "Critical Illness Early Stage\t100,000.00");
  });
  await test("T5 'Waiver of' above 'Premium Benefit £1,200' keeps the waiver words on the row", () => handedOn(
    "Benefits\nWaiver of\nPremium Benefit\t£1,200\nLife cover\t£200,000", "Benefits\nWaiver of Premium Benefit\t£1,200\nLife cover\t£200,000",
    "Waiver of Premium Benefit\t£1,200"));
  await test("T6 Malay, NZ$ and German suffix wraps", () => {
    handedOn("Jadual\nManfaat Kematian\tRM 300,000\nAkibat Kemalangan\nSumbangan\tRM 80.00", "Jadual\nManfaat Kematian Akibat Kemalangan\tRM 300,000\nSumbangan\tRM 80.00",
      "Manfaat Kematian Akibat Kemalangan\tRM 300,000");
    handedOn("Your cover\nDeath\tNZ$400,000\ndue to accident\nPremium\tNZ$55.00", "Your cover\nDeath due to accident\tNZ$400,000\nPremium\tNZ$55.00",
      "Death due to accident\tNZ$400,000");
    handedOn("Leistungen\nTodesfallleistung\t€ 100.000\nEhepartner\nBeitrag\t€ 40", "Leistungen\nTodesfallleistung Ehepartner\t€ 100.000\nBeitrag\t€ 40",
      "Todesfallleistung Ehepartner\t€ 100.000");
  });
  await test("T7 mirrored and multi-column rows: words go where the image prints them", () => {
    handedOn("Schedule\n300,000.00\tComprehensive Critical\nIllness Benefit\n120.00\tPremium", "Schedule\n300,000.00\tComprehensive Critical Illness Benefit\n120.00\tPremium",
      "300,000.00\tComprehensive Critical Illness Benefit");
    handedOn("Cover\nDeath\t100,000\tAccidental\t50,000\nDisablement\nPremium\t30", "Cover\nDeath\t100,000\tAccidental Disablement\t50,000\nPremium\t30",
      "Death\t100,000\tAccidental Disablement\t50,000");
  });

  // The page as stored at upload (crossCheckPages, the ingest path) is the rebuilt page, not the split text layer.
  await test("S1 the stored page carries the rebuilt row; a page that matched line for line is kept as it was", async () => {
    const split = "Schedule\nAccidental\nDeath Benefit\t500,000.00\nPremium\t120.00", image = "Schedule\nAccidental Death Benefit\t500,000.00\nPremium\t120.00";
    const plain = "Schedule\nDeath Benefit\t200,000.00\nPremium\t120.00";
    const pages: { pageNumber: number; text: string; unchecked?: boolean; partChecked?: boolean }[] = [{ pageNumber: 2, text: split }, { pageNumber: 3, text: plain }];
    const out = await crossCheckPages(pages, [2, 3], async () => [{ pageNumber: 2, text: image, extractionMethod: "ocr" }, { pageNumber: 3, text: plain, extractionMethod: "ocr" }]);
    assert.ok(out[0].text.split("\n").includes("Accidental Death Benefit\t500,000.00"), out[0].text);
    assert.ok(!out[0].unchecked && !out[0].partChecked, "the page is fully checked");
    assert.equal(out[1], pages[1], "an unchanged page is the same object");
  });

  // Negative: a different figure on the image line still fails.
  await test("N1 wrapped label, image prints a different sum: refused", () => refused(
    "Schedule\nComprehensive Critical\t300,000.00\t269.05\nIllness Benefit",
    "Schedule\nComprehensive Critical Illness Benefit\t350,000.00\t269.05", "Comprehensive Critical"));
  // Negative: the neighbour line carries a figure, so it is a row of its own and is never joined.
  await test("N2 neighbour with a figure is not borrowed", () => refused(
    "Schedule\nComprehensive Critical\t300,000.00\nIllness Benefit 2\nTotal\t300,000.00",
    "Schedule\nComprehensive Critical Illness Benefit\t300,000.00\nTotal\t300,000.00", "Comprehensive Critical"));
  // Negative: words inserted between two figures are a different pairing.
  await test("N3 words only between two figures: refused", () => refused(
    "Schedule\nDeath\t100,000.00\t50,000.00\nAccidental",
    "Schedule\nDeath\t100,000.00 Accidental 50,000.00", "Death"));
  // Negative: the image prints other words on the line (the wrapped words are not the label's).
  await test("N4 the wrapped words differ from the image's label: refused", () => refused(
    "Schedule\nComprehensive Critical\t300,000.00\nIllness Rider",
    "Schedule\nComprehensive Critical Illness Benefit\t300,000.00", "Comprehensive Critical"));
  // Negative: a words line lends its words once, so two rows cannot both borrow it.
  await test("N5 one words line lent to one row only", () => {
    const r = checkLines(
      "Schedule\nCritical\t100,000.00\nIllness Benefit\nCritical\t100,000.00",
      "Schedule\nCritical Illness Benefit\t100,000.00\nCritical Illness Benefit\t100,000.00", 2);
    assert.equal(r.agree, false, "the second row must not borrow the same words");
  });
  // Negative: a words line two lines away is not the row's wrap.
  await test("N6 a words line that is not next to the row is not joined", () => refused(
    "Schedule\nComprehensive Critical\t300,000.00\nPremium Term\t10\nIllness Benefit",
    "Schedule\nComprehensive Critical Illness Benefit\t300,000.00\nPremium Term\t10", "Comprehensive Critical"));
  // Negative: a row under another shared heading in the image is not this row.
  await test("N7 same words under a different shared heading: refused", () => refused(
    "Life Assured A\nComprehensive Critical\t300,000.00\nIllness Benefit\nLife Assured B\nHospital Cash\t100",
    "Life Assured A\nHospital Cash\t100\nLife Assured B\nComprehensive Critical Illness Benefit\t300,000.00", "Comprehensive Critical"));
  // The image reader splits one row over two lines the text layer keeps whole (live 14 Dec: four amount rows of a schedule
  // page held back). The two image lines are one row only when together they are the row, word for word, figure for figure.
  await test("J1 image wraps a long cover name over two lines", () => confirmed(
    "Schedule\nComprehensive Critical Illness Benefit\t300,000.00\t25\t2045\nDeath Benefit\t5,000.00\t25\t2045",
    "Schedule\nComprehensive Critical Illness\nBenefit 300,000.00 25 2045\nDeath Benefit 5,000.00 25 2045"));
  await test("J2 image sets a row's last cells on a line of their own", () => confirmed(
    "Schedule\nComprehensive Critical Illness Benefit\t300,000.00\t25\t2045\nDeath Benefit\t5,000.00\t25\t2045",
    "Schedule\nComprehensive Critical Illness Benefit 300,000.00\n25 2045\nDeath Benefit 5,000.00\n25 2045"));
  await test("JN1 split rows whose figures belong to the other row: refused", () => refused(
    "Schedule\nCritical Illness Benefit\t300,000.00\t25\nDeath Benefit\t5,000.00\t30",
    "Schedule\nCritical Illness Benefit 5,000.00\n25\nDeath Benefit 300,000.00\n30", "Critical Illness Benefit"));
  await test("JN2 the row's cells above its name are not joined", () => refused(
    "Schedule\nDeath Benefit\t5,000.00\t25\t2045\nPremium\t120.00",
    "Schedule\n25 2045\nDeath Benefit 5,000.00\nPremium 120.00", "Death Benefit"));
  // TE #785: a join must not vouch for what the image never read as one row, nor pair anything differently.
  const H = "Schedule\n", CI = "Comprehensive Critical Illness Benefit\t300,000.00\t25\t2045";
  await test("JN3 two rows the text layer fused into one line stay refused (TE MED W4)", () => refused(
    H + "Death Benefit\t5,000.00\tPremium\t120.00", H + "Death Benefit 5,000.00\nPremium 120.00", "Death Benefit"));
  await test("JN4 figures in another order are not joined (W2)", () => refused(
    H + "Death Benefit\t5,000.00\t300,000.00", H + "Death Benefit 300,000.00\n5,000.00", "Death Benefit"));
  await test("JN5 a word that only starts the same is not the same word (W8)", () => refused(
    H + "Sum Insured\t5,000.00\t25", H + "Summary Insured 5,000.00\n25", "Sum Insured"));
  await test("JN6 only two lines next to each other are joined (W13 three lines, W15 empty line between)", () => {
    refused(H + CI, H + "Comprehensive Critical\nIllness Benefit 300,000.00\n25 2045", "Comprehensive");
    refused(H + CI, H + "Comprehensive Critical Illness\n\nBenefit 300,000.00 25 2045", "Comprehensive");
  });
  await test("JN7 halves out of reading order are not joined (W16)", () => refused(
    H + CI, H + "Benefit 300,000.00 25 2045\nComprehensive Critical Illness", "Comprehensive"));
  await test("JN8 another row's figures on the second half are not taken in (W19)", () => refused(
    H + "Death Benefit\t5,000.00\t25", H + "Death Benefit 5,000.00\n25 Cancer Benefit 7,000.00", "Death Benefit"));
  // Control: rows that already match line for line are unchanged.
  await test("C1 one-line rows still agree", () => confirmed(
    "Schedule\nDeath Benefit\t200,000.00\nPremium\t120.00", "Schedule\nDeath Benefit\t200,000.00\nPremium\t120.00"));

  // ---- 3. Explicitly keyed payment schedules, not a scrambled table ----
  const datedPremium = "Payment Schedule\nPremium history\nPayment date\tPremium\n01.01.2025\t1,204.50\n01.02.2025\t1,305.60\n01.03.2025\t1,406.70";
  const flagged = (text: string) => suspectPages([{ pageNumber: 1, text, extractionMethod: "native" }]);
  await test("D1 exact tab-separated valid payment dates are row keys, not detached amounts", () => {
    assert.deepEqual(scrambleSigns(datedPremium), []);
    assert.deepEqual(flagged(datedPremium), []);
    const leap = datedPremium.replace("01.02.2025", "29.02.2024");
    assert.deepEqual(flagged(leap), []);
    const same = checkLines(datedPremium, datedPremium, 1);
    assert.equal(same.agree, true, `exact dated premium rows agree: ${same.why}`);
    assert.equal(same.text, datedPremium, "the exact date and premium remain paired");
  });
  await test("D2 only the exact labelled, complete two-column date/premium table is exempt", () => {
    for (const changed of [
      datedPremium.replace("Payment date\tPremium", "Sum assured\tPremium"),
      datedPremium.replace("01.02.2025", "01.01.2025"),
      datedPremium.replace("01.02.2025", "30.02.2025"),
      datedPremium.replace("01.02.2025", "29.02.2025"),
      datedPremium.replace("01.02.2025\t1,305.60", "01.02.2025\tUS$1,204.50"),
      datedPremium.replace("01.02.2025", "0.02.2025"),
      datedPremium.replace("01.02.2025", "250,000"),
      datedPremium.replace("Payment date\tPremium", "Payment date\tPremium\tCover"),
      datedPremium.replace("01.02.2025\t1,305.60", "01.02.2025\t1,204.50\t50,000"),
      datedPremium.replace("01.02.2025\t1,305.60", "01.02.2025\t1204.5"),
      datedPremium.replace("01.02.2025\t1,305.60", "01.02.2025\t1,204.501,204.50"),
    ]) assert.deepEqual(flagged(changed), [1], "ambiguous table must still be checked");
    assert.deepEqual(flagged("Benefits\nDeath Benefit\nTotal Disability\nCritical Illness\n200,000.00\n200,000.00\n100,000.00"), [1]);
    // The source verifier still compares date and premium together, in the same row.
    const originalSecond = "01.02.2025\t1,305.60";
    for (const image of [
      datedPremium.replace("01.01.2025\t1,204.50", "01.01.2025\t1,305.60").replace(originalSecond, "01.02.2025\t1,204.50"),
      datedPremium.replace(originalSecond + "\n", ""),
      datedPremium.replace(originalSecond, "01.02.2025\t1,305.61"),
      datedPremium.replace(originalSecond, "02.02.2025\t1,305.60"),
    ]) {
      const checked = checkLines(datedPremium, image, 1);
      assert.equal(checked.agree, false, "a different date/amount pairing must not confirm");
      assert.ok(!checked.text || !checked.text.split("\n").includes(originalSecond), "unconfirmed row is not handed on");
    }
  });

  if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`layout-wrapped-labels: ${passed} passed, 0 failed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
