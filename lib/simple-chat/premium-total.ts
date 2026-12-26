/** A question that asks what the household pays a year ("each year", "per year", "annual", "in total") and is answered
 * with premium cards gets each person's yearly total as the Payments page counts it: the same computation
 * (lib/policies/counted-premiums.ts), so chat and Payments never give two answers. Live 15 Dec: "How much do we pay in
 * premiums each year?" got eleven premium cards, many monthly, and the words "they are not added into a yearly total",
 * while Payments showed S$4,520.16 and S$7,190.88 a year. The server adds; the model never does. */
import type { AnswerStatement } from "@/components/answer-cards";
import { formatMoney } from "@/lib/format/currency";
import type { CountedPremiums } from "@/lib/policies/counted-premiums";
import type { ClaimPerson } from "@/lib/claims/person";
import { NOT_STARTED } from "@/lib/simple-chat/current-premium";

/** The question asks for a figure over a year, or a total. */
export const ASKS_YEARLY = /\b(?<!\bwithin\s)(?:per|a|each|every)\s+(?:year|annum)\b|\byearly\b|\bannual(?:ly)?\b|\bp\.a\.|\btotal\b(?!\s+(?:and\s+)?permanent)|\baltogether\b|\bin\s+all\b|\badd(?:ed)?\s+(?:it\s+|them\s+|these\s+)?up\b/i;

/** A sentence of the model's that says the figures are not added up ("they are not added into a yearly total"): once the
 * server's total is shown, that clause goes (TE #865 G1). From the clause's own start (after ";" or ",") to the sentence's
 * end; the whole sentence when the clause starts it, unless what would go holds an amount or a condition (then it stays). */
/** Also "but not a yearly total" and "a yearly figure would have to be worked out" (live 16 Dec, PR 965 recheck: the
 * answer opened with both above the yearly-total cards). Only about a yearly or overall total: "not a total loss cover",
 * "no total cap on claims" or "the deductible would have to be calculated by the insurer" are other things (Critic #972). */
const TOTAL_WORD = String.raw`(?:yearly|annual|overall|combined|grand)\s+(?:total|figure|amount|sum|cost)`;
/** "Would have to be worked out" is cut only of a yearly premium total or figure: "the annual amount would have to be
 * calculated by the insurer from your hospital bills" is a claim, not a premium total (TE2 #972). */
const WORKED_TOTAL = String.raw`(?:yearly|annual|overall|combined|grand)\s+(?:(?:premium\s+)?(?:total|figure)|premiums?(?:\s+(?:amount|cost|sum))?)`;
/** A negation of a yearly total or figure, directly or through a verb that gives, shows or adds one: "they don't give a
 * yearly total", "without a yearly figure" (live 16 Dec, PR 972 recheck). Never through "pay" or "cover" ("The plan does
 * not pay a yearly figure for hospital bills" is a benefit: Critic #976), and never "the annual amount" of a benefit.
 * "Shown as printed, not as one yearly total" stood right above two yearly totals (live 26 Dec, PR 1566 recheck). */
const NEG_TOTAL = String.raw`(?:\b(?:no|not|never|without|rather\s+than|instead\s+of)\b|n['’]t\b)\s+(?:(?:as|give|gives|show|shows|state|states|print|prints|list|lists|include|includes|add|provide|provides|have|has|come\s+with|comes\s+with)\s+)?(?:(?:a|an|any|one|the)\s+)?(?:single\s+)?(?:yearly|annual|overall|combined|grand)\s+(?:premium\s+)?(?:total|figure)\b`;
const NOT_ADDED = new RegExp(String.raw`${NEG_TOTAL}|\b(?:not|never)\s+(?:been\s+)?(?:added|totall?ed|summed|combined)\b(?!\s+(?:to|into)\s+(?:your|the)\s+(?:account|policy|claim))`
  + String.raw`|\b(?:no|not\s+(?:a|any|one)|isn['’]t\s+(?:a|any))\s+${TOTAL_WORD}\b|\bno\s+total\b(?!\s+(?:cap|limit|loss|amount|payout|benefit|sum|claim|deductible|excess))`
  // "a single yearly total for the household is not shown" (live 17 Dec, PR 995 recheck): said above the totals the cards give.
  + String.raw`|\b(?:yearly|annual|overall|combined|grand)\s+(?:premium\s+)?(?:total|figure)\b[^.;:!?]{0,40}?\b(?:is|are)\s+not\s+(?:shown|given|printed|stated|listed|available)\b`
  + String.raw`|\b${WORKED_TOTAL}\b[^.;:!?]*?\b(?:would|will|must|has|have|needs?)\s+(?:(?:have|need)\s+)?to\s+be\s+(?:worked\s+out|calculated|computed|added(?:\s+up)?|totall?ed|summed)\b`, "i");
/** What a whole sentence must never lose with it: an amount or a condition (Critic #972: a cut never takes a condition from its amount). */
/** Also a time condition ("once the insurer confirms", "after", "until") and a reason a premium is not counted ("as it is paid
 * from MediSave", "paid by the employer", "its currency is not printed"; not a bare "because": the live 15 Dec line "because the
 * premiums are charged at different frequencies" is only the not-added excuse) (TE2 #972). */
const KEEPS = /\d|\b(?:waiting|if|unless|only|except|provided|per|limit|cap|excluded?|insurer|once|when|after|before|until|confirm\w*|medisave|employer|currency|lapsed?|cancell?ed|ended|expired?|terminated)\b/i;
export function withoutNotAdded(text: string): string {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
  return sentences.map((sentence) => {
    const at = sentence.search(NOT_ADDED);
    if (at < 0) return sentence;
    const cut = Math.max(sentence.lastIndexOf(";", at), sentence.lastIndexOf(",", at));
    // A clause inside the sentence that another joined clause follows (", and two premiums don't say how often they are
    // paid") goes alone: the clause after it is kept (live 16 Dec, PR 972 recheck).
    const next = sentence.slice(at).search(/[,;]\s+(?:and|but|while|although|though)\b/i);
    const from = Math.max(cut, 0);
    const dropped = next >= 0 ? sentence.slice(from, at + next) : sentence.slice(from);
    if (KEEPS.test(dropped)) return sentence;
    if (next >= 0 && cut <= 0) {
      // The negated clause starts the sentence: the joined clause after it becomes the sentence (Critic #976), unless any
      // part holds an amount or a condition ("..., but only if both are paid monthly"): then it stays whole.
      if (KEEPS.test(sentence)) return sentence;
      const rest = sentence.slice(at + next).replace(/^[,;]\s+(?:and|but|while|although|though)\s+/i, "");
      return /\w/.test(rest) ? rest.charAt(0).toUpperCase() + rest.slice(1) : sentence;
    }
    if (cut <= 0) return "";
    if (next >= 0) return sentence.slice(0, cut).trimEnd() + sentence.slice(at + next);
    return sentence.slice(0, cut).trimEnd() + "." + (/\s$/.test(sentence) ? " " : "");
  }).join("").trim();
}

export const YEARLY_TOTAL_ID = "premium-yearly-total";

/** The bottom line when the model's only line said the figures are not added up: the total is shown now. */
export const TOTAL_SHOWN_LINE = "Each person's yearly total, as the Premiums page counts it, is shown before their premiums.";

/** The yearly-total cards for the people whose premium cards the answer shows, in the order they first appear. `count`
 * gives a person's premiums as Payments counts them (null when it cannot be read: then no card for that person). A total
 * is given only in one stated currency and above zero; whatever the total leaves out is said under it, in Payments' words. */
/** `onePlan`: the question names one policy, cover or rider ("my Shield premium per year"): then the person's whole total
 * would read as that plan's, so no total is given (TE #865 D1). */
export async function yearlyPremiumStatements(statements: readonly AnswerStatement[], message: string, family: readonly ClaimPerson[],
  sameName: (a: string, b: string) => boolean, count: (member: ClaimPerson) => Promise<CountedPremiums | null>, onePlan = false): Promise<AnswerStatement[]> {
  if (!ASKS_YEARLY.test(message) || onePlan) return [];
  // A next premium that has not started (current-premium.ts NOT_STARTED) is not part of what is paid now: never a policy shown.
  const charged = statements.filter((s) => s.amount && (s as { charged?: true }).charged && s.personName && !s.text.includes(NOT_STARTED));
  const people = [...new Set(charged.map((s) => s.personName!))];
  const out: AnswerStatement[] = [];
  for (const name of people) {
    const member = family.find((f) => sameName(f.display_name, name));
    if (!member) continue;
    const counted = await count(member).catch(() => null);
    if (!counted || counted.annual == null || !counted.currency || !(counted.annual > 0)) continue;
    // Only when the answer's cards for this person come from at least as many documents as the policies Payments counts:
    // a total over policies the answer never shows would read as the shown ones' (TE #865 D1).
    const shown = new Set(charged.filter((s) => s.personName === name).map((s) => s.source?.policyName ?? s.text));
    const policies = new Set(counted.items.map((i) => i.policy_id ?? i.policy_number ?? i.product_name ?? i.insurer ?? ""));
    if (shown.size < policies.size) continue;
    const text = "Total premiums a year, as counted on the Premiums page.";
    const notes = [counted.note, counted.oneOff.length ? `One-off premiums (${[...new Set(counted.oneOff.map((i) => i.product_name ?? i.insurer ?? "one policy"))].join(", ")}) are not in it.` : null].filter((x): x is string => !!x);
    out.push({
      id: `${YEARLY_TOTAL_ID}-${out.length + 1}`, kind: "calculation", text, fullText: text, personName: name,
      amount: { text: formatMoney(Math.round(counted.annual * 100) / 100, counted.currency), currencyResolved: true, illustration: false },
      basis: notes.join(" ") || null, conditions: [], asOf: null, source: null, group: null, charged: true,
    } as AnswerStatement);
  }
  return out;
}

/** The totals stand before the first premium card: they are what was asked, and the premiums they add up follow (live 26 Dec:
 * "What do I pay a year?" showed eleven premium cards before the two totals). */
export function totalsFirst<T extends { amount?: unknown }>(statements: readonly T[], totals: readonly T[]): T[] {
  const at = statements.findIndex((s) => s.amount && ((s as { charged?: true }).charged || PREMIUM_CARD.test((s as { text?: string }).text ?? "")));
  return at < 0 ? [...statements, ...totals] : [...statements.slice(0, at), ...totals, ...statements.slice(at)];
}
/** A card that names a premium, where no premium row was tied to it: two monthly premiums still stood above the yearly total
 * (live 26 Dec, PR 1578 recheck). Never a benefit that waives or gives back premiums. Only decides the order. */
const PREMIUM_CARD = /^(?!.*\b(?:waiv\w*|refund\w*|return\w*|relief|holiday|benefit|cover)\b).*\bpremiums?\b/i;

/** The question names a policy of the household's by its product name ("PruLink Enhanced Protector premium a year"): then
 * it is about that policy, not the person's whole cost (TE #865 D1). Whole product names only, as printed. */
export function namesOneProduct(message: string, household: { documents: { productName?: string | null; supersededAt?: string | null }[] }): boolean {
  const said = message.toLowerCase().replace(/\s+/g, " ");
  return household.documents.some((d) => {
    const name = (d.productName ?? "").toLowerCase().replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    return !d.supersededAt && name.length >= 4 && said.includes(name);
  });
}

/** A next step that asks the household to add the premiums up themselves ("…, then add up each policy's yearly cost
 * yourselves"), once the server's yearly totals are shown: that part goes, the rest of the step stays (live 17 Dec, PR 995
 * recheck). A step that was only that goes whole. Only adding up of premiums or costs, never of a claim or a bill. */
// Only adding up of premiums or costs, and only when nothing follows it in the step: a purpose ("to see your total cover"),
// a condition ("excluding the one you cancelled", "once they reply") or another use keeps the step whole (Critic #1002).
const PREMIUM_NOUN = String.raw`(?:premiums?|costs?|contributions?)`;
const ADD_UP_PREMIUMS = new RegExp(String.raw`(?:^|,\s*|\s+)(?:and\s+)?(?:then\s+)?add(?:ing)?\s+up\s+(?:each|every|all|the|your)\b[^.;!?]{0,50}?\b${PREMIUM_NOUN}\b(?:\s+(?:yourselves|yourself))?\s*[.!]?\s*$`, "i");
const ADD_THEM_UP = /(?:^|,\s*|\s+)(?:and\s+)?(?:then\s+)?add(?:ing)?\s+(?:them|these|those)\s+up(?:\s+(?:yourselves|yourself))?\s*[.!]?\s*$/i;
export function withoutAddUpStep(step: string): string {
  if (/\b(?:claims?|bills?|invoices?|receipts?|payouts?)\b/i.test(step)) return step;
  const m = ADD_UP_PREMIUMS.exec(step) ?? (new RegExp(String.raw`\b${PREMIUM_NOUN}\b`, "i").test(step) ? ADD_THEM_UP.exec(step) : null);
  if (!m) return step;
  const rest = step.slice(0, m.index).trim();
  if (!/[a-z]{3}/i.test(rest)) return "";
  return /[.!?]$/.test(rest) ? rest : rest + ".";
}
