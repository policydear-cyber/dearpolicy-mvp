import type { ChatRow } from "@/lib/benefit-table/chat";
import type { Household } from "./library";

/**
 * The chat shows a bare amount in the household's set currency only for a figure the stored reading already gave that
 * currency (verify.ts householdCurrencyFor, HouseholdDocument.settingCurrencyFigures). Those figures came only from the older
 * reading's rows (policy_coverages), so a row the benefit table shows in the set currency on Coverage ("S$120 a day,
 * Currency from your account settings.") showed in the chat as "$120, Currency not stated" (fresh review, 12 Dec 2026).
 *
 * The benefit table makes the same decision when it is shown (lib/benefit-table/household-currency.ts: the household chose a
 * currency, and nothing the document, its policy's other documents or its insurer's wording prints names another), and
 * marks each row it filled (`fromSettings`). Those rows' figures are added here, by page and person, so the chat and
 * Coverage say one thing. Nothing else changes: the chat still checks the page itself before it uses the currency
 * (householdCurrencyPages), the figure must be the very one the row prints for that person, and a row the table did not
 * fill adds nothing.
 */
export function settingFiguresFromRows(household: Household, rows: ChatRow[]): void {
  for (const r of rows) {
    if (!r.fromSettings || r.figure.kind !== "printed") continue;
    const doc = household.documents[r.docIndex];
    if (!doc || doc.policyId !== r.source.documentId) continue;
    const have = (doc.settingCurrencyFigures ??= []), amount = r.figure.amount;
    if (!have.some((f) => f.page === r.source.page && f.person === r.person && Math.abs(f.amount - amount) < 0.005))
      have.push({ page: r.source.page, amount, person: r.person });
  }
}
