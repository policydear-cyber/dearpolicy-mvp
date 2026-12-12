/** A long Coverage page has no search of its own, so from 20 benefits it points to the Benefits page, which finds a
 * benefit by name (Live tester 12 Dec: 577 benefits on Coverage and nothing to find one with). A short page, and a page
 * with no cover, say nothing. Rendered from made-up households. No model, network or database.
 *   npm run -s benefit-table:find-benefit-link-test */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, FIND_LINK_FROM } from "@/components/benefit-table-coverage";

const src = (id: string) => ({ documentId: id, document: `Doc ${id}`, page: 1, excerpt: "Sum" });
const cover = (pid: string, key: string) => ({ personId: pid, coverKey: key, product: "Plan " + key, cover: "Plan " + key, plan: null, riderOf: null, policyNumber: null,
  sumInsured: 1000, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source: src("d" + key) });
const row = (key: string, i: number) => ({ coverKey: key, source: src("d" + key), benefit: `Benefit number ${i}`, section: "Benefits", pays: "covered", figure: { kind: "amount", amount: 1000 + i, currency: "SGD" } as never, qualifier: null, fromDay: null, maxDays: null, conditions: [] });
const person = (id: string, name: string, n: number) => ({ id, name, covers: n >= 0 ? [cover(id, "k" + id)] : [], rows: Array.from({ length: Math.max(n, 0) }, (_, i) => row("k" + id, i)) });
const html = (people: ReturnType<typeof person>[]) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people, documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] } as never }));
const LINK = /<p class="muted" data-testid="table-find-benefit">Looking for one benefit\? <a class="text-link" href="\/schedule">Find it by name on the Benefits page<\/a>\.<\/p>/;
const count = (h: string) => (h.match(/data-testid="table-find-benefit"/g) ?? []).length;

let passed = 0;
assert.equal(FIND_LINK_FROM, 20); passed++;
const long = html([person("a", "Ana Example", FIND_LINK_FROM)]);
assert.match(long, LINK, "F1 at the threshold the line shows, with a link to the Benefits page"); passed++;
assert.equal(count(long), 1, "F2 once on the page"); passed++;
assert.equal(count(html([person("a", "Ana Example", FIND_LINK_FROM - 1)])), 0, "F3 one fewer: a short page says nothing"); passed++;
const split = html([person("a", "Ana Example", 12), person("b", "Ben Example", 8)]);
assert.equal(count(split), 1, "F4 the count is the page's, across people, and still one line"); passed++;
assert.ok(split.indexOf("table-find-benefit") < split.indexOf('id="person-a"'), "F5 it sits above the first person, not at the page foot"); passed++;
assert.equal(count(html([person("a", "Ana Example", -1), person("b", "Ben Example", -1)])), 0, "F6 nobody with cover: only the empty state"); passed++;
assert.doesNotMatch(long.slice(long.indexOf("table-find-benefit"), long.indexOf("table-find-benefit") + 200), /S\$|SGD|covered|\d{3,}/, "F7 the line carries no amount, currency or verdict"); passed++;
console.log(`find-benefit-link: ${passed} passed, fetches 0`);
