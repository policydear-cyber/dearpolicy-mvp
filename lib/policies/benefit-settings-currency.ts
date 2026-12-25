import { query } from "@/lib/db/client";
import { currenciesNamed, householdCurrencyPages } from "@/lib/documents/household-currency";
import { moneyShapedFigure } from "@/lib/documents/image-currency";
import { householdCurrencyOf } from "@/lib/household/currency";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { normalizedIdentifier } from "@/lib/policies/document-name";

/** Benefits reads a bare amount in the household's own currency, as Coverage and Premiums do (DC 22 Nov: a bare "$" is the
 * set currency; TE2 round 160: "Critical illness benefit: $150,000" was S$150,000 on Coverage and "150,000 (currency not
 * stated)" here). The same rule decides (householdCurrencyPages): any other lettered currency on the page, or, for a page
 * that names none, anywhere in the document or in another document of the same policy, and nothing is filled. Only the
 * sentence shown changes: the stored rule keeps no currency, and nothing is worked out from it. */
export type BareAmount = { policyId: string; page: number | null; value: number | null; quote: string | null; currency: string | null; kind: string };

/** "10,000 points", "within 1,500 km", "Units held: 10,000", "Clause 4.10": with no "$" beside it, a figure is money only when
 * the word after it is a limit's own ("per year", "each claim", "payable") and nothing on the line counts or measures
 * something else (Critic on #1483: points and kilometres were said in S$). */
const MEASURED = /\b(?:points?|miles?|mileage|km|kms|kilomet(?:re|er)s?|kg|kgs|kilograms?|kilos?|grams?|lbs?|pounds\s+weight|units?|shares?|met(?:re|er)s?|cm|mm|feet|ft|sq\.?\s?(?:ft|m)|steps?|lit(?:re|er)s?|ml|mg|calories|kcal|clause|section|article|paragraph|page|version|rating|score|index|ratio|factor|multiple|exchange\s+rate|tokens?|credits|stamps?|coins?|sessions?|hours?|minutes?|days?\s+(?:covered|of\s+cover|insured)|(?:number|no\.?|count)\s+of|interest|rates?|balance|rewards?|network|doctors?|nurses?|(?<!\b(?:per|each|every|any\s+one)\s(?:insured\s)?)(?:visits?|members?|employees?)|staff|persons\s+(?:insured|covered)|headcount|beds?|clinics?|cc|kw|bhp|odometer)\b/i;
const AFTER_MONEY = /^\s*(?:$|[.;:()\]|*†‡]|,(?!\d)|[-–—/]|(?:per|each|every|a|an|for|in|on|if|of|to|or|and|with|within|until|up|upon|only|payable|paid|maximum|max|minimum|limit|annual(?:ly)?|yearly|monthly|weekly|daily|total|overall|lump|one|any|as|after|from|less|subject|whichever|under|by|the|this|is|will|when|during|combined|aggregate|lifetime|nil|not|yes|no)\b|\d)/i;
/** ... and the line itself names what pays money: "Rewards balance: 10,000" and "Network doctors: 1,200" name none. */
const NAMES_MONEY = /\b(?:sums?\s+(?:insured|assured)|benefits?|limits?|sub-?limits?|cover(?:age)?|expenses?|cash|death|disab\w+|dismemberment|critical|illness(?:es)?|hospitali[sz]ation|surg\w+|treatments?|accident\w*|medical|dental|outpatient|maternity|evacuation|repatriation|funeral|fees?|charges?|bills?|costs?|allowance|income|payout|compensation|loss|theft|damage|liability|cancellation|delay|baggage|luggage|belongings|room\s+and\s+board|room\s*&\s*board|deductible|excess|co-?pay\w*|premiums?|claims?)\b/i;
function countsSomething(printed: string, value: number): boolean {
  // "Item 4 Baggage 3,000": the row's own number is no measure.
  const line = printed.replace(/^\s*(?:item|section|clause|benefit)\s+\d{1,2}[a-z]?[.):]?\s+(?=\p{L})/iu, "");
  if (MEASURED.test(line)) return true;
  return [...line.matchAll(/(?<![\w.,])\d[\d,]*(?:\.\d+)?/g)].some((m) => Math.abs(Number(m[0].replace(/,/g, "")) - value) < 0.005 && !AFTER_MONEY.test(line.slice(m.index! + m[0].length)));
}

/** The row prints its amount as money: "$150,000", "150,000.00". Never a plain number, a count or a percentage. */
export function printsBareMoney(quote: string | null | undefined, value: number | null | undefined): boolean {
  if (value == null || !Number.isFinite(value) || value <= 0) return false;
  const line = String(quote ?? "").normalize("NFKC");
  // A currency lettered on the row itself is the row's, never the household's.
  if (currenciesNamed(line).some((c) => c !== "$")) return false;
  return (moneyShapedFigure(line, value) && NAMES_MONEY.test(line) && !countsSomething(line, value)) || [...line.matchAll(/(?<![A-Za-z$])\$\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.,]*\d|\s*(?:%|k\b|m\b|million|thousand))/gi)].some((m) => Math.abs(Number(m[1].replace(/,/g, "")) - value) < 0.005);
}

/** For each row's page ("policyId:page"), the household's currency and whether the page itself states it. Two queries, and
 * none when every row states its currency or the household chose none. */
export async function settingsCurrencyFor(accountId: string, rows: readonly BareAmount[]): Promise<(row: BareAmount) => { code: string; stated: boolean } | null> {
  const bare = rows.filter((r) => !r.currency && r.page != null && ["fixed", "expense_cap", "daily", "term"].includes(r.kind) && printsBareMoney(r.quote, r.value));
  const household = bare.length ? await householdCurrencyOf(accountId) : null;
  if (!household) return () => null;
  const documents = (await query<{ id: string; policy_number: string | null }>(`SELECT p.id::text AS id,p.policy_number FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")}`, [accountId])).rows;
  const numberOf = new Map(documents.map((d) => [d.id, normalizedIdentifier(d.policy_number)]));
  const own = new Set(bare.map((r) => r.policyId)), numbers = new Set([...own].map((id) => numberOf.get(id)).filter(Boolean));
  const wanted = documents.filter((d) => own.has(d.id) || (numberOf.get(d.id) && numbers.has(numberOf.get(d.id)!))).map((d) => d.id);
  const pages = (await query<{ policy_id: string; page_number: number; text: string | null }>("SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) ORDER BY page_number", [accountId, wanted])).rows;
  const allowed = new Map([...own].map((id) => {
    const n = numberOf.get(id);
    return [id, householdCurrencyPages(pages.filter((p) => p.policy_id === id).map((p) => ({ pageNumber: p.page_number, text: p.text ?? "" })), household,
      pages.filter((p) => p.policy_id !== id && !!n && numberOf.get(p.policy_id) === n).map((p) => p.text ?? ""))] as const;
  }));
  const keys = new Set(bare);
  return (row) => (keys.has(row) ? allowed.get(row.policyId)?.get(row.page!) ?? null : null);
}
