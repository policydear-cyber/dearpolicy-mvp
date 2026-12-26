/** Covers a person holds for the very thing asked, that the answer never names (live check, 26 Dec: "How much is my death
 * cover?" left out a life plan of S$100,000 whose name says nothing of death, and "My A&E bill was $800" got "No cover in
 * your documents pays this A&E bill" beside a medical reimbursement cover of S$2,000). The older note (alsoInDocuments)
 * names only covers of the same kind as a card in the answer. Here the household's own question says what is asked.
 * Names only, never an amount and never a promise that a cover pays. Pure: any household, any insurer. */
import { bareSum, baseName, coverDisplayName, namedIn, rowKind, type ChatRow } from "@/lib/benefit-table/chat";

export type Unsaid = { cover: string; people: string[] };
type Said = { text: string; fullText?: string; amount?: unknown; personName?: string | null; kind: string; id: string };

const DEATH = /\b(?:death|die[sd]?|dying|pass(?:es|ed)?\s+away|life\s+(?:cover|insurance|assurance))\b/i;
const MEDICAL = /\b(?:A\s*&\s*E|emergency|clinics?|doctors?|GPs?|hospitals?|medical|specialists?|treatment)\b/i;
const BILL = /\b(?:bills?|billed|charged|receipts?|invoices?)\b/i;
/** Words for what a visit cost, a bill only beside a figure: "My A&E visit cost $800", "I paid $90 at the clinic". */
const COST = /\b(?:costs?|paid|spent|charges|fees?)\b/i, FIGURE = /\$\s?\d|\b\d{2,}\b/;
/** What the household pays for a policy, or does with it: no cover is asked about ("Why was I charged S$300 for my hospital
 * plan?", "What is the surrender value of my life insurance?"). */
const OWN_POLICY = /\bpremiums?\b|\bsurrender\w*|\bcash[\s-]*(?:in\b|value)|\bnominat\w*|\b(?:charged|pay(?:ing)?|paid|costs?)\b[^.!?]*\b(?:plans?|polic(?:y|ies)|insurance|assurance)\b/i;
/** A thing or an animal that dies is not a life insured. */
const NOT_A_LIFE = /\b(?:pet|dog|cat|phone|battery|car|laptop|fridge)\b/i;
/** Care with limits of its own: a medical expense cover does not answer for it. */
const OTHER_CARE = /\b(?:dental|dentist|physio\w*|optical|spectacles|vet|pet|car|motor)\b/i;
const ABROAD = /\b(?:overseas|abroad|travel\w*|trips?|holiday|flight)\b|\boutside\s+(?!(?:the\s+|a\s+)?(?:hospitals?|clinics?|panel|network|office|normal|work\w*)\b)/i;
/** A cover that repays medical bills, by its own name. */
const REPAYS_BILLS = /\bmedical\s+(?:expenses?|reimbursements?|bills?|costs?)\b/i;

/** What the question asks about, or null. */
export function askedFor(message: string): "death" | "medical_bill" | null {
  if (MEDICAL.test(message) && !OTHER_CARE.test(message) && !(OWN_POLICY.test(message) && !/\b(?:bills?|billed|receipts?|invoices?)\b/i.test(message))
    && (BILL.test(message) || (COST.test(message) && FIGURE.test(message)))) return "medical_bill";
  return DEATH.test(message) && !OWN_POLICY.test(message) && !NOT_A_LIFE.test(message) ? "death" : null;
}

/** `cards`: the ids of the rows the answer shows a card for. `people`: whom the turn is about. */
export function coversNotSaid(message: string, rows: ChatRow[], cards: string[], statements: Said[], bottomLine: string, people: string[]): Unsaid[] {
  const asked = askedFor(message);
  if (!asked) return [];
  const about = new Set(people.map(baseName)), key = (r: ChatRow) => `${baseName(r.person)}|${r.coverKey}`;
  const shown = new Set(rows.filter((r) => cards.includes(r.id) && !r.premium).map(key));
  const out = new Map<string, string[]>();
  // Covers named for what is asked come before those known only by their sum insured: a long list is cut short at its end.
  for (const r of [...rows].sort((a, b) => Number(bareSum(a)) - Number(bareSum(b)))) {
    const who = baseName(r.person);
    if (!about.has(who) || shown.has(key(r)) || r.premium || r.notInForce || r.coverEnded) continue;
    if (r.figure.kind !== "printed" && r.figure.kind !== "worked_out") continue;
    const names = `${r.cover ?? ""} ${r.benefit}`;
    // A waiver pays the premiums, never the household.
    if (/\bwaiv/i.test(names)) continue;
    if (asked === "death" ? !(bareSum(r) || rowKind(r) === "death")
      : !REPAYS_BILLS.test(names) || OTHER_CARE.test(`${names} ${r.product ?? ""} ${r.section ?? ""}`) || (ABROAD.test(`${names} ${r.product ?? ""} ${r.section ?? ""}`) && !ABROAD.test(message))) continue;
    // A cover named by nothing but the bill's own words is named with its plan, so it can be asked for.
    const raw = (r.cover || r.product || "").trim(), name = coverDisplayName(raw);
    if (!name) continue;
    // Named for this person, or for no one: one person's cover named is not the other's.
    const text = [bottomLine, ...statements.filter((s) => !s.personName || baseName(s.personName) === who).map((s) => `${s.text} ${s.fullText ?? ""}`)].join(" ").toLowerCase();
    if (namedIn(raw, text, true) || (r.product && asked === "death" && namedIn(r.product, text, true))) continue;
    const had = out.get(name) ?? [];
    if (!had.includes(who)) out.set(name, [...had, who]);
  }
  return [...out.entries()].map(([cover, who]) => ({ cover, people: who }));
}

/** The covers to be named, those held for the very thing asked first (a long list is cut short at its end), each once. */
export function withUnsaid(named: Unsaid[] | undefined, more: Unsaid[]): Unsaid[] {
  const out = more.map((x) => ({ ...x, people: [...x.people] }));
  for (const m of named ?? []) {
    const had = out.find((x) => x.cover.toLowerCase() === m.cover.toLowerCase());
    if (!had) out.push(m);
    else had.people.push(...m.people.filter((p) => !had.people.includes(p)));
  }
  return out;
}

const and = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
export const mayPayBillNote = (covers: Unsaid[]) =>
  `Your documents list ${and(covers.slice(0, 5).map((c) => `${c.cover} (${and(c.people)})`))}, which may repay a medical bill if ${covers.length > 1 ? "their" : "its"} conditions are met. Ask about ${covers.length > 1 ? "them" : "it"} by name to see the limit and what must have happened.`;
export const MAY_PAY_LINE = "A cover in your documents may pay this bill, if its conditions are met.";

/** A sentence that says no cover pays the bill. */
const NO_COVER_PAYS = /\b(?:no|none|neither|nothing)\b[^.!?]*\b(?:cover\w*|benefits?|polic(?:y|ies)|documents?|plans?)\b[^.!?]*\b(?:pays?|covers?|repays?|reimburses?)\b[^.!?]*\bbills?\b|^\W*not\s+(?:shown\s+to\s+be\s+)?covered\b[^.!?]*\bbills?\b|\bno\s+cover\s+for\s+(?:this|that|the|your)\b[^.!?]*\bbills?\b|\bbills?\b[^.!?]*\b(?:is|are|was)(?:\s+not|n[\u2019']t)\s+(?:shown\s+(?:to\s+be|as)\s+)?(?:covered|paid)\b/i;
/** What makes such a sentence true whatever other covers there are: the document's own reason (an exclusion, a date, a lapsed
 * policy), only a part of the bill (its deductible, "the first S$100"), a limit ("no policy pays more than the bill"), or
 * care a medical expense cover does not answer for. Those words are the documents', and hiding them would promise too much. */
const TRUE_ANYWAY = /\bexclu\w*|\b(?:before|after|until|waiting\s+period|lapsed|ended|expired|no\s+longer|more\s+than|above|over|twice|again|also|both|deductibles?|excess|co-?pay\w*|co-?insurance|first|part|portion|rest|share|balance|remain\w*|cosmetic|pregnan\w*|maternity|pre-?existing)\b/i;
const wordsOf = (name: string) => baseName(name).toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1);
/** Is the sentence about someone who holds none of the covers? "No cover in Ben's documents pays this bill" stays true beside
 * Ann's cover. A sentence that names a holder too, or nobody, is about them all. Shared family names tell nobody apart. */
function onlyOthers(text: string, holders: string[], members: string[]): boolean {
  const said = new Set(wordsOf(text.replace(/[\u2019']s\b/g, ""))), held = new Set(holders.flatMap(wordsOf));
  const others = members.filter((m) => !holders.some((h) => baseName(h) === baseName(m))), theirs = new Set(others.flatMap(wordsOf));
  return [...theirs].some((w) => said.has(w) && !held.has(w)) && ![...held].some((w) => said.has(w) && !theirs.has(w));
}
const sentences = (text: string) => text.split(/(?<=[.!?])\s+/);

/** The answer with the covers it left out named, and without the words that said no cover pays the bill. `members`: everyone
 * in the household, so that words about someone without such a cover stay. */
export function sayMedicalCovers<T extends Said>(answer: { statements?: T[]; bottomLine?: string | null; summary?: string }, covers: Unsaid[], make: (id: string, text: string) => T, members: string[] = []): void {
  if (!covers.length) return;
  const holders = [...new Set(covers.flatMap((c) => c.people))];
  const wrong = (text: string) => NO_COVER_PAYS.test(text) && !TRUE_ANYWAY.test(text) && !onlyOthers(text, holders, members);
  const without = (text: string) => sentences(text).filter((s) => !wrong(s)).join(" ").trim();
  const line = answer.bottomLine ?? answer.summary ?? "", kept = without(line);
  if (kept !== line.trim()) { answer.bottomLine = kept ? `${MAY_PAY_LINE} ${kept}` : MAY_PAY_LINE; answer.summary = answer.bottomLine; }
  // Only the words that no cover pays go: what the same point says of another cover ("its A&E benefit is for illness only") stays.
  answer.statements = [make("medical-cover-not-said", mayPayBillNote(covers)), ...(answer.statements ?? []).flatMap((s) => {
    if (s.kind !== "not_found" || (s.personName && !holders.some((h) => baseName(h) === baseName(s.personName!))) || !sentences(s.text).some(wrong)) return [s];
    const left = without(s.text);
    return left ? [{ ...make(s.id, left), ...(s.personName ? { personName: s.personName } : {}) }] : [];
  })];
}
