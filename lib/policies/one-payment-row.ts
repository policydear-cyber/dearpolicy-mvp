/** Payment records: a schedule or renewal notice states a premium (no payment date), and the receipt for that premium
 * records paying it (its paid date). The two are one payment: listed as two, a household reads it as paid twice (TE2
 * round 54 #3: "268 · Annual" twice for one policy). The stated row folds into the receipt's when they print the same
 * policy number, amount, currency and how often it is paid; the receipt's row keeps its paid date and takes the person
 * from the stated row when it names no one. Never folded: two rows that are both paid (two payments), rows naming
 * different people, a second stated row for a receipt that already stands for one, a stated premium that has not started yet (the next premium, TE2 round 52 #2), or a row with no
 * policy number. Pure. */
export type PaymentRow = {
  id: string; family_member_id?: string | null; family_member_name: string | null; policy_number: string | null;
  amount: string; currency: string; frequency: string | null; payment_date: string | null; period_start: string | null; starts_on?: string | null;
};

const numberKey = (n: string | null) => (n ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const often = (f: string | null) => (f ?? "").toLowerCase().replace(/[^a-z]/g, "").replace(/^(?:yearly|annually|peryear|perannum)$/, "annual").replace(/^(?:permonth)$/, "monthly");

export function foldStatedPremiums<T extends PaymentRow>(rows: T[], today: string): T[] {
  const paid = rows.filter((r) => r.payment_date);
  const drop = new Set<string>();
  const named = new Map<string, { id: string | null; name: string }>();
  // A receipt stands for one stated premium: a second (another person's premium of the same amount) stays listed.
  const used = new Set<string>();
  for (const stated of rows) {
    if (stated.payment_date) continue;
    const key = numberKey(stated.policy_number);
    if (key.length < 4) continue;
    const start = (stated.starts_on ?? stated.period_start ?? "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(start) && start > today) continue;
    const receipt = paid.find((p) => numberKey(p.policy_number) === key && Number(p.amount) === Number(stated.amount)
      && p.currency.toUpperCase() === stated.currency.toUpperCase() && (!p.frequency || !stated.frequency || often(p.frequency) === often(stated.frequency))
      && (!p.family_member_name || !stated.family_member_name || p.family_member_name === stated.family_member_name)
      && !used.has(p.id));
    if (!receipt) continue;
    drop.add(stated.id);
    used.add(receipt.id);
    if (!receipt.family_member_name && stated.family_member_name) named.set(receipt.id, { id: stated.family_member_id ?? null, name: stated.family_member_name });
  }
  return rows.filter((r) => !drop.has(r.id)).map((r) => {
    const who = named.get(r.id);
    return who ? { ...r, family_member_id: r.family_member_id ?? who.id, family_member_name: who.name } : r;
  });
}
