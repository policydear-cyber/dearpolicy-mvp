/**
 * Where Home's "Current insurance cost" comes from, said by the kinds of the premiums it counts. A premium is read either
 * from the premium line a policy's own schedule prints (lib/policies/premium-summary.ts tablePremiumItems, fromTable) or
 * from a premium record. A premium record is named by the role of the document it was read from, because premium records
 * also hold premiums read off a personalised schedule at upload (lib/rag/ingest.ts) and rows from a schedule's own payment
 * table (lib/policies/linking.ts), not only receipts. Allow-list: a payment-evidence document (lib/documents/messy.ts
 * PAYMENT_ROLES) with a payment date or period is a payment record; a certificate is a certificate; a personalised
 * schedule, or a premium the benefit table read from a policy's own pages with no role known, is a policy schedule; any other role, or none, has no kind, and the caption then says the neutral "from your documents".
 * Pure: safe for client components.
 */
import { PAYMENT_ROLES } from "@/lib/documents/messy";

export type PremiumSourceKind = "policy_schedule" | "certificate" | "endorsement" | "renewal_notice" | "annual_statement" | "payment_record";

/** Roles of a household's own personalised policy document that print its premium. */
const SCHEDULE_ROLES: ReadonlySet<string> = new Set(["personal_schedule", "certificate"]);

/** The kind of one counted premium, or null when its source is not known to be one of the kinds above. */
export function premiumSourceKind(item: { fromTable?: boolean | null; source_role?: string | null; payment_date?: string | null;
  period_start?: string | null; period_end?: string | null }): PremiumSourceKind | null {
  const role = item.source_role ?? "";
  // A certificate is called a certificate, so the household can find the paper the premium was read from (TE2 r56 #4).
  if (role === "certificate") return "certificate";
  // A renewal notice is named as one, dated or not: it prints the premium for the coming period, it is not a payment made
  // (TE2 round 82 #4: "From your documents" beside "From the policy schedule").
  if (role === "renewal_statement") return "renewal_notice";
  // An endorsement (a change to the policy, such as a newborn added mid-year) is named as one, so the household can find
  // the paper that added the premium (TE2 round 86 #5: "From your documents").
  if (role === "endorsement") return "endorsement";
  if (item.fromTable === true) return "policy_schedule";
  if (SCHEDULE_ROLES.has(role)) return "policy_schedule";
  if (PAYMENT_ROLES.has(role) && (item.payment_date || item.period_start || item.period_end)) return "payment_record";
  // An annual statement that prints the premium without a payment date or period (an investment-linked plan's yearly
  // statement: "Regular premium S$300 monthly") is named as one, so the household can find the paper (TE2 round 146 #5:
  // "From your documents" beside "From the policy schedule"). One that records a payment stays a payment record, above.
  if (role === "annual_statement") return "annual_statement";
  return null;
}

const NAMES: Record<PremiumSourceKind, [string, string]> = {
  policy_schedule: ["policy schedule", "policy schedules"],
  certificate: ["certificate", "certificates"],
  endorsement: ["endorsement", "endorsements"],
  renewal_notice: ["renewal notice", "renewal notices"],
  annual_statement: ["annual statement", "annual statements"],
  payment_record: ["payment record", "payment records"],
};
const ORDER: PremiumSourceKind[] = ["policy_schedule", "certificate", "endorsement", "renewal_notice", "annual_statement", "payment_record"];
const NEUTRAL = "from your documents";

/** "from your policy schedules", "from your payment record", "from your policy schedules and payment records"; any kind
 * not listed above (or no kind at all) gives "from your documents". */
export function premiumSourceCaption(kinds: ReadonlyArray<string | null | undefined>): string {
  if (!kinds.length || kinds.some((k) => !k || !Object.prototype.hasOwnProperty.call(NAMES, k))) return NEUTRAL;
  const parts = ORDER.map((kind) => {
    const n = kinds.filter((k) => k === kind).length;
    return n ? NAMES[kind][n === 1 ? 0 : 1] : null;
  }).filter((p): p is string => !!p);
  return parts.length ? "from your " + parts.join(" and ") : NEUTRAL;
}

const ROW: Record<PremiumSourceKind, string> = { policy_schedule: "From the policy schedule", certificate: "From the certificate", endorsement: "From the endorsement", renewal_notice: "From the renewal notice", annual_statement: "From the annual statement", payment_record: "From a payment record" };

/** The line under one premium, the same on Home and Payments: where it was read, its insurer and any detail the summary
 * adds (a MediSave split, a rider). Whether a premium also covers other people is said once, by name, in the person's own
 * line ("Includes a premium that also covers ..."), never as a label here (TE2 round 50 #5, PR 1042). */
export function premiumRowDetail(item: { source?: string | null; insurer?: string | null; shared?: boolean | null; detail?: string | null }): string {
  const source = item.source && Object.prototype.hasOwnProperty.call(ROW, item.source) ? ROW[item.source as PremiumSourceKind] : "From your documents";
  return [source, item.insurer, item.detail].filter(Boolean).join(" · ");
}
