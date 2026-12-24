/**
 * The deterministic model stand-in answers the coverage-ledger reading prompt for a synthetic document one of whose read
 * pages carries its own answer (DPTEST-LEDGER), and still fails like an unavailable model for any other document.
 *
 * Why: after #1307 answered the per-page catalogue prompt, the ledger reading prompt was still unanswered, so every
 * synthetic wording logged "Ledger reading failed … deterministic stand-in does not implement this prompt", got its
 * "could not finish reading" note a moment after turning ready, and the browser journey's card check (household-journey
 * step 5-6, "Ready") raced that note again (browser-e2e on PR 1313, 24 Dec).
 */
import assert from "node:assert/strict";
import { deterministicHostedReply, syntheticLedgerFrom, DeterministicModelUnavailableError } from "@/lib/ai/deterministic-model";
import { LEDGER_SYSTEM } from "@/lib/ledger/extract";
import { unparsedBenefitLines } from "@/lib/policies/catalog-builder";
import { extractPdfPages } from "@/lib/documents/pdf";
import { syntheticWordingPdf } from "../../e2e/support/synthetic";

let cases = 0;
async function t(name: string, fn: () => void | Promise<void>) { try { await fn(); cases++; } catch (e) { throw new Error(name, { cause: e }); } }
// The same input shape extractLedgerRows sends: the pages it reads are those with text no plain-code reader accounted for.
const reply = (pages: { page_number: number; text: string }[]) => deterministicHostedReply({ system: LEDGER_SYSTEM, user: JSON.stringify({
  document: { plan: null, insurer: null, part: 1 }, familyMembers: ["SYNTHETIC Parent"], pages: pages.map((p) => ({ page: p.page_number, text: p.text })) }) });

async function main() {
  const all = (await extractPdfPages(new Uint8Array(await syntheticWordingPdf("wording-A")))).map((p) => ({ page_number: p.pageNumber, text: p.text }));
  const read = all.filter((p) => p.text.trim().length > 40 && unparsedBenefitLines(p.text).length > 0);

  await t("the synthetic wording has pages the ledger reading actually sends (so the prompt is really reached)", () => {
    assert.ok(read.length > 0, "at least one page with unparsed benefit lines");
  });
  await t("one of those read pages carries the ledger answer, read back from the PDF's own text", () => {
    assert.deepEqual(syntheticLedgerFrom(read), { rows: [] });
  });
  await t("the stand-in answers the ledger prompt for those pages", () => {
    assert.deepEqual(JSON.parse(reply(read).content), { rows: [] });
  });
  await t("pages without the marker still fail like an unavailable model (no invented rows)", () => {
    const plain = read.map((p) => ({ ...p, text: p.text.slice(0, p.text.includes("DPTEST-LEDGER:") ? p.text.indexOf("DPTEST-LEDGER:") : undefined) }));
    assert.throws(() => reply(plain), DeterministicModelUnavailableError);
  });
  await t("a marker that is not valid base64 JSON is no answer", () => {
    assert.equal(syntheticLedgerFrom([{ text: "DPTEST-LEDGER: not*base64 :DPTEST-END" }]), null);
    assert.throws(() => reply([{ page_number: 1, text: "Section 1 - Benefit\nDPTEST-LEDGER: not*base64 :DPTEST-END" }]), DeterministicModelUnavailableError);
  });
  console.log(`synthetic ledger: ${cases} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
