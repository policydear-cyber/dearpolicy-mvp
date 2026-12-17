/** Payment records: a schedule or renewal notice states a premium (no payment date), and the receipt for that premium
 * records paying it (its paid date). The two are one payment: listed as two, a household reads it as paid twice (TE2
 * round 54 #3: "268 · Annual" twice for one policy). The stated row folds into the receipt's when they print the same
 * policy number, amount, currency and how often it is paid; the receipt's row keeps its paid date and takes the person
 * from the stated row when it names no one. Never folded: two rows that are both paid (two payments), rows naming
 * different people, a receipt that names no one when several people's stated premiums match it (a shared policy number
 * does not merge people; Critic on PR 1068), a receipt paid outside the stated premium's period (an old receipt never
 * stands for today's premium), a stated premium that has not started yet (the next premium, TE2 round 52 #2), or a row with no
 * policy number. Pure. */
export type PaymentRow = {
  id: string; family_member_id?: string | null; family_member_name: string | null; policy_number: string | null;
  amount: string | null; currency: string | null; frequency: string | null; payment_date: string | null; period_start: string | null; starts_on?: string | null;
};

const numberKey = (n: string | null) => (n ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const often = (f: string | null) => (f ?? "").toLowerCase().replace(/[^a-z]/g, "").replace(/^(?:yearly|annually|peryear|perannum)$/, "annual").replace(/^(?:permonth)$/, "monthly");

const DAY = 86_400_000;
const dayMs = (d: string) => Date.parse(d.slice(0, 10) + "T00:00:00Z");
/** Days one premium of this frequency covers (an unknown frequency is taken as a year). */
function periodDays(f: string | null): number {
  const o = often(f);
  if (/month/.test(o)) return 31;
  if (/quarter/.test(o)) return 92;
  if (/half|semi/.test(o)) return 184;
  return 366;
}

/** The receipt was paid for the stated premium's period: from 60 days before its printed start to one period after it;
 * with no printed start, within one period (plus a month's grace) before today. */
function paidInPeriod(stated: PaymentRow, paidOn: string, today: string): boolean {
  const start = (stated.starts_on ?? stated.period_start ?? "").slice(0, 10);
  const paid = dayMs(paidOn);
  if (!Number.isFinite(paid)) return false;
  const days = periodDays(stated.frequency);
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    const s = dayMs(start);
    return paid >= s - 60 * DAY && paid <= s + days * DAY;
  }
  const t = dayMs(today);
  return paid <= t + DAY && paid >= t - (days + 31) * DAY;
}

export function foldStatedPremiums<T extends PaymentRow>(rows: T[], today: string): T[] {
  const drop = new Set<string>();
  const named = new Map<string, { id: string | null; name: string }>();
  for (const receipt of rows) {
    if (!receipt.payment_date) continue;
    const key = numberKey(receipt.policy_number);
    if (key.length < 4) continue;
    const candidates = rows.filter((stated) => {
      if (stated.payment_date || drop.has(stated.id) || numberKey(stated.policy_number) !== key) return false;
      const start = (stated.starts_on ?? stated.period_start ?? "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(start) && start > today) return false;
      return stated.amount != null && receipt.amount != null && Number(stated.amount) === Number(receipt.amount) && (stated.currency ?? "").toUpperCase() === (receipt.currency ?? "").toUpperCase()
        && (!receipt.frequency || !stated.frequency || often(receipt.frequency) === often(stated.frequency))
        && (!receipt.family_member_name || !stated.family_member_name || receipt.family_member_name === stated.family_member_name)
        && paidInPeriod(stated, receipt.payment_date!, today);
    });
    if (!candidates.length) continue;
    // A receipt naming no one, matched by stated premiums of different people: whose it is cannot be told, so none folds.
    if (!receipt.family_member_name && new Set(candidates.map((c) => c.family_member_name ?? "")).size > 1) continue;
    const stated = candidates[0];
    drop.add(stated.id);
    if (!receipt.family_member_name && stated.family_member_name) named.set(receipt.id, { id: stated.family_member_id ?? null, name: stated.family_member_name });
  }
  return rows.filter((r) => !drop.has(r.id)).map((r) => {
    const who = named.get(r.id);
    return who ? { ...r, family_member_id: r.family_member_id ?? who.id, family_member_name: who.name } : r;
  });
}
