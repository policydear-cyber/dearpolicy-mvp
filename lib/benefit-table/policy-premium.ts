/** One premium line printed once for a policy and attached to each of its covers (a schedule's one "Annual Premium" for
 * a plan and its rider) is said once on Coverage, not on every card: two cards each saying "Premium S$240 annual" read as
 * S$480 (new-household score round 41 #3). Pure. */
type Src = { documentId: string; page: number; excerpt: string };
type CoverLike = { premium: number | null; premiumCurrency?: string | null; currency?: string | null; premiumFrequency?: string | null;
  premiumSource?: Src | null; riderOf?: string | null };

/** For one person's covers: the index → how that card shows its premium. "whole": it says the premium once for every cover
 * that shares it, with how many; "again": another card already says it, so this one does not. Covers not in the map show
 * their own premium as before. Only a premium taken from the page's own premium line (premiumSource: one plain premium line
 * per page and life, lib/benefit-table/check.ts) is shared: the same amount, currency and frequency from the same line of
 * the same page. A premium with no line of its own is never folded: two covers can each cost the same. */
export function sharedPolicyPremiums(covers: CoverLike[]): Map<number, { kind: "whole" | "again"; count: number }> {
  const groups = new Map<string, number[]>();
  covers.forEach((c, i) => {
    if (c.premium == null || !c.premiumSource) return;
    const code = c.premiumCurrency === undefined ? c.currency ?? null : c.premiumCurrency;
    const key = [c.premiumSource.documentId, c.premiumSource.page, c.premiumSource.excerpt.trim(), c.premium, code ?? "", (c.premiumFrequency ?? "").toLowerCase()].join("|");
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const out = new Map<number, { kind: "whole" | "again"; count: number }>();
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    // Said on the plan's own card, not a rider's that may sit folded away.
    const first = idx.find((i) => !covers[i].riderOf) ?? idx[0];
    for (const i of idx) out.set(i, { kind: i === first ? "whole" : "again", count: idx.length });
  }
  return out;
}

/** How often a premium is paid, as the card says it after the amount: one plain way for every card ("a year", "a month"),
 * whether the document prints "year", "per annum", "annual" or "Yearly" (new-household score round 42 #3, TE2 #994: one card
 * read "HKD 4,800 year" and the next "USD 600 annual"). Anything else, or with more words, is kept as printed. */
export function premiumHowOften(printed: string): string {
  const t = printed.trim();
  const one = /^(?:(?:per|each|every|a)\s+)?(year|month|quarter|half[\s-]?year|annum|week)$/i.exec(t)?.[1].toLowerCase()
    ?? ({ annual: "year", annually: "year", yearly: "year", monthly: "month", quarterly: "quarter", weekly: "week",
      "half-yearly": "half-year", "half yearly": "half-year", "semi-annual": "half-year", "semi-annually": "half-year" } as Record<string, string>)[t.toLowerCase()];
  if (!one) return t;
  return one === "annum" ? "a year" : `a ${one.replace(/\s+/, "-")}`;
}
