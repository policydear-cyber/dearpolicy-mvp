/** A premium row from a policy's schedule, when a later premium for that very policy has already started (a renewal notice
 * printing "New premium from 1 October 2026: £32.00 monthly (before: £30.00)"), is not what the household pays now: the
 * Payments page counts the later one. Before this, the chat's premium card showed the schedule's £30 while Payments counted
 * £32 (TE2, 17 Dec, pr1024-simple.md Q4). The row is rewritten, before the model sees the table, to the premium Payments
 * counts for that policy, read from the page that prints it; when no page of that document prints it, the row keeps no
 * figure, so the old premium is never shown as today's.
 *
 * Narrow on purpose. Only this plan's premiums count: those whose record names the row's product or cover (a plan and its
 * riders share one number), or names no product. A row changes only when all of these hold:
 * - it is a cover's own premium line (ChatRow.premium; not a part or a first-year premium), and the cover prints its
 *   policy number (5 or more letters and digits);
 * - Payments counts, for that person, number and plan, no premium from the row's own document, and every one it counts
 *   is from another document of the same number, starting after the row's document's start and on or before today.
 * Then the row shows that premium when it is the only one, names the row's product, was read from a schedule,
 * certificate, renewal notice, endorsement or insurer letter, states its currency, is paid regularly, and a page of its
 * document prints it. Otherwise (a receipt, a bare "$", an unclear frequency, two premiums, no product named, no page)
 * the row keeps no figure: never the older premium as today's. A premium Payments counts only for another plan of the
 * number leaves the row as printed.
 * Nothing here is worked out: the figure is the one Payments counts, and the page is one that prints it. */
import type { ChatRow } from "@/lib/benefit-table/chat";
import type { BenefitTable } from "@/lib/benefit-table/assemble";
import type { Household } from "@/lib/simple-chat/library";
import type { PremiumItem } from "@/lib/policies/premium-summary";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { amountAppears, amountPrintedWith } from "@/lib/chat/assertions";
import { longDate } from "@/lib/chat/policy-status";
import { printedDay } from "@/lib/benefit-table/dates";

/** Roles whose premium is the policy's premium from its start (not a payment made). */
const PREMIUM_NOW_ROLES = new Set(["personal_schedule", "certificate", "renewal_statement", "endorsement", "insurer_letter"]);
const iso = (x: string | null | undefined) => (x && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
/** A cover's start as printed ("01/10/2025", "1 October 2025"), as an ISO date. */
const printedIso = (x: string | null | undefined) => { const d = x ? printedDay(x) : null; return d == null ? null : new Date(d * 86_400_000).toISOString().slice(0, 10); };
const numberOf = (n: string | null | undefined) => { const k = normalizedIdentifier(n); return k.length >= 5 ? k : null; };

type Found = { row: ChatRow; number: string; start: string; documentId: string };

/** The premium rows that may have a later premium already started: the cover's number is printed and another document of
 * the household prints the same number with a start after the row's document's start, on or before today. Pure; used to
 * decide whether Payments' count is needed at all (most turns: no). */
export function rowsWithLaterPaper(rows: readonly ChatRow[], table: BenefitTable, household: Household, todayIso: string): Found[] {
  const out: Found[] = [];
  for (const r of rows) {
    if (!r.premium || r.figure.kind !== "printed") continue;
    const cover = table.people.find((p) => p.id === r.personId)?.covers.find((c) => c.coverKey === r.coverKey && c.premium === (r.figure as { amount: number }).amount
      && (c.premiumSource ?? c.source).documentId === r.source.documentId && (c.premiumSource ?? c.source).page === r.source.page && (c.premiumSource ?? c.source).excerpt === r.source.excerpt);
    const number = numberOf(cover?.policyNumber);
    const doc = household.documents[r.docIndex];
    const start = printedIso(cover?.startDate) ?? iso(doc?.effectiveDate);
    if (!number || !doc || !start) continue;
    const later = household.documents.some((d) => d.policyId !== doc.policyId && !d.supersededAt && numberOf(d.policyNumber) === number
      && !!iso(d.effectiveDate) && iso(d.effectiveDate)! > start && iso(d.effectiveDate)! <= todayIso);
    if (later) out.push({ row: r, number, start, documentId: doc.policyId });
  }
  return out;
}

/** The line of a page that prints the amount (with its currency, or bare), or null. */
function printingLine(text: string, amount: number, currency: string): string | null {
  for (const line of text.split(/\n+/)) {
    if (amountAppears(amount, line) && amountPrintedWith(amount, currency, line) !== "other") return line.trim();
  }
  return null;
}

/** Rewrites, in place, each found row whose premium Payments counts from a later started document (see the header).
 * `counted`: each person's counted premium items, by family member id (null: not read; the row is left as it is).
 * Returns the rows changed, for the turn's report. */
export function useStartedPremium(found: readonly Found[], counted: ReadonlyMap<string, readonly PremiumItem[] | null>, household: Household, todayIso: string): ChatRow[] {
  const changed: ChatRow[] = [];
  for (const { row, number, start, documentId } of found) {
    const items = counted.get(row.personId);
    if (!items) continue;
    // Only this plan's premiums: a premium record names its product, and a plan and its riders share one number (Critic and
    // TE2 #1030: a renewal printing only the base plan's premium was put on the rider's row). A record naming no product
    // may be this plan's or a rider's: it can never be shown on the row, only stop the older figure being shown.
    const key = (x: string | null | undefined) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const ofNumber = items.filter((i) => numberOf(i.policy_number) === number && (!key(i.product_name) || [row.cover, row.product].some((n) => key(n) === key(i.product_name))));
    if (!ofNumber.length || ofNumber.some((i) => i.policy_id === documentId)) continue;
    const startOf = (i: PremiumItem) => iso(i.period_start) ?? iso((i as { document_start?: string | null }).document_start);
    const later = ofNumber.filter((i) => { const s = startOf(i); return !!s && s > start && s <= todayIso; });
    if (later.length !== ofNumber.length) continue;
    const old = row.figure as { amount: number; currency: string | null };
    // The one premium of this plan Payments counts now, read from a paper that prints the premium from a date (a
    // schedule, certificate, renewal notice, endorsement or letter), in a stated currency and paid regularly. Anything else
    // Payments counts in its place (a receipt, a bare "$", an unclear frequency, two premiums, one naming no product) is
    // still not the older figure: the row keeps no figure (TE2 #1030 MED).
    const usable = later.filter((i) => !!key(i.product_name) && PREMIUM_NOW_ROLES.has(i.source_role ?? "") && i.currencyStated && !i.oneOff && !i.shortPeriod && !i.unclearFrequency);
    const i = later.length === 1 && usable.length === 1 ? usable[0] : null;
    if (i && i.amount === old.amount && i.currency === old.currency) continue;
    const docIndex = i ? household.documents.findIndex((d) => d.policyId === i.policy_id) : -1;
    const doc = docIndex >= 0 ? household.documents[docIndex] : null;
    // The record's own page first, then the first page of its document that prints the figure.
    const own = (i as { source_page?: number | null } | null)?.source_page ?? null;
    const page = i && doc ? [...doc.pages.filter((p) => p.page === own), ...doc.pages.filter((p) => p.page !== own)].find((p) => printingLine(p.text, i.amount, i.currency)) : undefined;
    if (i && doc && page) {
      const from = longDate(startOf(i)!);
      row.benefit = `Premium${i.frequency ? `, ${i.frequency.toLowerCase()}` : ""} (from ${from})`;
      row.figure = { kind: "printed", amount: i.amount, currency: i.currency, unit: "lump_sum" };
      row.source = { documentId: doc.policyId, document: doc.name, page: page.page, excerpt: printingLine(page.text, i.amount, i.currency)! };
      row.docIndex = docIndex;
      delete row.fromSettings;
    } else {
      // Payments counts another premium for this policy, but it cannot be told apart or tied to a printed line here: no
      // figure, rather than the schedule's older one shown as today's.
      row.figure = { kind: "none", why: "replaced by a later premium for this policy, which the Payments page counts" };
    }
    changed.push(row);
  }
  return changed;
}
