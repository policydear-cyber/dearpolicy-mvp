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

/** The row prints its amount as money: "$150,000", "150,000.00". Never a plain number, a count or a percentage. */
export function printsBareMoney(quote: string | null | undefined, value: number | null | undefined): boolean {
  if (value == null || !Number.isFinite(value) || value <= 0) return false;
  const line = String(quote ?? "").normalize("NFKC");
  // A currency lettered on the row itself is the row's, never the household's.
  if (currenciesNamed(line).some((c) => c !== "$")) return false;
  return moneyShapedFigure(line, value) || [...line.matchAll(/(?<![A-Za-z$])\$\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.,]*\d|\s*(?:%|k\b|m\b|million|thousand))/gi)].some((m) => Math.abs(Number(m[1].replace(/,/g, "")) - value) < 0.005);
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
