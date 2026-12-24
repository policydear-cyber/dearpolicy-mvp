/**
 * The deterministic model stand-in answers the per-page benefit catalogue prompt for a synthetic page that carries its
 * own answer (DPTEST-CATALOG), and still fails like an unavailable model for any other page.
 *
 * Why: the stand-in had no answer for that prompt, so every synthetic wording's benefit reading failed a moment after
 * the document turned ready. The browser journey's card check (household-journey step 5-6, "Ready") then passed or
 * failed on timing: "Benefits not read yet" once the failure note landed before the reload (CI, 23-24 Dec).
 */
import assert from "node:assert/strict";
import { deterministicHostedReply, syntheticCatalogFrom, DeterministicModelUnavailableError } from "@/lib/ai/deterministic-model";
import { CATALOG_SYSTEM_PROMPT_FOR_TESTS } from "@/lib/policies/catalog-builder";
import { hasQuote } from "@/lib/chat/facts";
import { extractPdfPages } from "@/lib/documents/pdf";
import { syntheticWordingPdf } from "../../e2e/support/synthetic";

let cases = 0;
async function t(name: string, fn: () => void | Promise<void>) { try { await fn(); cases++; } catch (e) { throw new Error(name, { cause: e }); } }
const reply = (text: string, page = 2) => deterministicHostedReply({ system: CATALOG_SYSTEM_PROMPT_FOR_TESTS(), user: JSON.stringify({ page, tableRows: [], text: text.slice(0, 3200) }) });

async function main() {
  const pages = await extractPdfPages(new Uint8Array(await syntheticWordingPdf("wording-A")));
  const benefitsPage = pages.find((p) => /Section 1 - Hospitalisation Benefit/.test(p.text));
  assert.ok(benefitsPage, "the synthetic wording has its benefits page");
  const text = benefitsPage.text;

  await t("the synthetic wording's benefits page carries its catalogue answer, read back from the PDF's own text", () => {
    const catalog = syntheticCatalogFrom(text) as { benefits: { name: string; quote: string; formulaKind: string; formulaValue: number | null }[] } | null;
    assert.ok(catalog, "marker found in the extracted page text");
    assert.deepEqual(catalog.benefits.map((b) => [b.name, b.formulaKind, b.formulaValue]), [["Hospitalisation Benefit", "none", null], ["Critical Illness Benefit", "sum_insured", 1]]);
  });
  await t("every quote it gives is printed verbatim on that page (the catalogue keeps only those)", () => {
    const catalog = syntheticCatalogFrom(text) as { benefits: { quote: string }[] };
    for (const b of catalog.benefits) assert.ok(hasQuote(text, b.quote), b.quote);
  });
  await t("the stand-in answers the catalogue prompt for that page", () => {
    const value = JSON.parse(reply(text).content) as { benefits: unknown[] };
    assert.equal(value.benefits.length, 2);
  });
  await t("a page without the marker still fails like an unavailable model (no invented benefits)", () => {
    const plain = text.slice(0, text.indexOf("DPTEST-CATALOG:"));
    assert.ok(/We will pay 100% of the Sum Insured/.test(plain), "the control page still prints the benefit rules");
    assert.throws(() => reply(plain), DeterministicModelUnavailableError);
  });
  await t("a damaged marker is never partly read", () => {
    assert.equal(syntheticCatalogFrom("DPTEST-CATALOG: not*base64 :DPTEST-END"), null);
    assert.throws(() => reply("Section 1 - Benefit\nDPTEST-CATALOG: not*base64 :DPTEST-END"), DeterministicModelUnavailableError);
  });
  console.log(`synthetic catalogue: ${cases} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
