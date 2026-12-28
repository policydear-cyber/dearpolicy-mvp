/**
 * TE2 round 19, item 8. Before claim evidence is reviewed, a claim reason's figure is withheld. "Your document shows
 * S$70,000 of Critical Illness cover for <person> (page 1)" read "shows an amount that is only shown after claim evidence
 * has been reviewed of … cover"; it now reads "shows Critical Illness cover". And a preliminary answer showed its notice
 * twice: once in its own block and again as the answer's disclaimer. Scripted; the page line is source-pinned.
 *   node --import tsx scripts/chat/claim-sentence-once-test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { scrubMonetaryText, WITHHELD_AMOUNT_TEXT } from "@/lib/chat/monetary-boundary";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; void name; };
t("the shown amount of a cover is left out, and the sentence still reads", () => {
  const out = scrubMonetaryText("Your document shows S$70,000 of Harbour Shield (Critical Illness) cover for Rangi Whakatāne (page 1). Keep the specialist's report.");
  assert.equal(out, "Your document shows Harbour Shield (Critical Illness) cover for Rangi Whakatāne (page 1). Keep the specialist's report.");
  assert.ok(!out.includes(WITHHELD_AMOUNT_TEXT));
  assert.equal(scrubMonetaryText("Your schedule shows USD 1,250.50 of Travel cover for Ilse."), "Your schedule shows Travel cover for Ilse.");
});
t("a figure in any other place is still withheld, never shown", () => {
  const out = scrubMonetaryText("It pays S$70,000 on diagnosis.");
  assert.ok(out.includes(WITHHELD_AMOUNT_TEXT) && !/70,000/.test(out));
  assert.ok(!/70,000/.test(scrubMonetaryText("The plan shows S$70,000 for this.")));
});
t("\"of which\" and \"of <amount>\" keep their sense: the figure is withheld, never the words around it (TE2 #905 LOWs)", () => {
  const a = scrubMonetaryText("Your schedule shows S$70,000 of which S$20,000 is early stage.");
  assert.ok(!/70,000|20,000/.test(a) && /of which/.test(a) && !/shows which/.test(a), a);
  const b = scrubMonetaryText("The statement lists S$1,000 of S$5,000 used so far.");
  assert.ok(!/1,000|5,000/.test(b) && / of /.test(b), b);
});
t("only a cover's name loses the figure's words: a share, an excess or a bare second number keeps its sense (TE2 #915 D1-D3)", () => {
  for (const [line, kept] of [
    ["It lists S$1,000 of the S$5,000 limit used.", / of the /],
    ["It shows S$1,000 of 5,000 used.", / of /],
    ["It states S$500 of each claim is excess.", / of each claim is excess/],
    ["It shows S$2,000 of that, for the first year.", / of that/],
    ["It shows S$2,000 of whose share is paid.", / of whose/],
    ["It shows S$2,000 of its Hospital cover.", / of its /],
    ["It shows S$2,000 of Clinic charges were paid back.", / of Clinic charges/],
  ] as const) {
    const out = scrubMonetaryText(line);
    // (a bare "5,000" is no currency amount, so the boundary leaves it, as everywhere; only the withheld S$ figure goes)
    assert.ok(!/S\$|1,000|\b500\b|2,000/.test(out) && kept.test(out) && out.includes(WITHHELD_AMOUNT_TEXT) && !/shows 5,000/.test(out), line + " -> " + out);
  }
  // a cover's own name still reads cleanly, any case
  assert.equal(scrubMonetaryText("It SHOWS S$5,000 of Accident Benefit for Ilse."), "It SHOWS Accident Benefit for Ilse.");
});
t("the preliminary notice shows once: the page skips the disclaimer that repeats it", () => {
  const page = readFileSync("app/chat/page.tsx", "utf8");
  assert.match(page, /data-testid="preliminary-assessment">\s*<div role="note"><strong>No claim estimate yet<\/strong><p>Evidence still needs review\.<\/p><p>\{PRELIMINARY_ASSESSMENT_NOTICE\}<\/p>/);
  assert.match(page, /message\.answer\?\.disclaimer&&message\.answer\.disclaimer\.trim\(\)!==GENERIC_DISCLAIMER&&!\(message\.answer\.assessmentKind==="preliminary"&&message\.answer\.disclaimer\.trim\(\)===PRELIMINARY_ASSESSMENT_NOTICE\)&&/);
});
console.log(`claim sentence once: ${passed} passed, 0 failed`);
