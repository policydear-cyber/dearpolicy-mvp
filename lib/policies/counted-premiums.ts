/**
 * The premiums Home's "Current insurance cost" counts for one person, with where each was read and the totals, so Home
 * and Payments show the same figures from one computation. A premium is counted from a premium record, or from the
 * premium line the policy's own schedule prints (the person's benefit table), never only one of them on one page.
 * Totals are per stated currency (a ringgit premium is not Singapore dollars; RM + £ is no total), and a premium whose
 * record does not state its currency is listed but left out of every total, with a note naming it. No model call.
 */
import { STILL_READING } from "@/lib/benefit-table/person-reading";
import { premiumSalaryShares } from "@/lib/policies/premium-salary-share";
import { premiumPaidBy } from "@/lib/policies/premium-owner";
import { firstFourAndMore, summarisePremiums, type PremiumItem, type PremiumSummaryMemo, type TablePremiumCover } from "@/lib/policies/premium-summary";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { premiumSourceKind, type PremiumSourceKind } from "@/lib/format/premium-source";
import type { ClaimPerson } from "@/lib/claims/person";

export type CountedPremium = PremiumItem & { source: PremiumSourceKind | null;
  /** Its policy's printed end, when that has passed and Home still asks "Renewed?" (lib/policies/premium-end-passed.ts). */
  endPassed?: string;
  /** Its policy's first day as printed, when no part of it has started (lib/policies/premium-end-passed.ts). */
  startsLater?: string;
  /** What an insurer's letter says of its new premium, quoted (lib/policies/premium-letter.ts). */
  premiumLetter?: string };
export type CountedPremiums = { monthly: number | null; annual: number | null; currency: string | null;
  /** Policies left out while every document of theirs is still being read (PremiumSummary.reading). */
  reading?: number;
  totals: { currency: string; monthly: number; annual: number }[]; items: CountedPremium[];
  /** Premiums the record says are paid once (a single trip): listed with their source, never in the monthly or yearly cost. */
  oneOff: CountedPremium[];
  /** Left out of the totals and named with their figure in `note`. */
  shortPeriod?: PremiumItem[]; unclear?: PremiumItem[];
  cashAnnual: number | null; medisaveAnnual: number | null; missing: string[];
  /** This person's policies whose premium is on file under another family member (counted in that person's total). */
  countedElsewhere: { name: string; owner: string }[]; complete: boolean; note: string | null;
  /** The sentence of `note` that says where countedElsewhere is counted (premium-summary.ts). */
  elsewhereNote?: string;
  /** True when uploading a document could get a left-out premium counted. A record with no currency is not such a case. */
  uploadCanHelp: boolean;
  /** Each premium record's resolved currency, counted or left out (PremiumSummary.recordCurrencies): Payment records shows it. */
  recordCurrencies?: Record<string, string>;
  /** Every premium left out is one its document says the employer pays (premium-summary.ts): no upload is asked for. */
  employerPaidOnly?: boolean;
  /** The one line Premiums shows for a person whose only premiums the employer pays (premium-summary.ts employerPaidLine). */
  employerPaidLine?: string;
  /** Beside premiums of their own, the plain line for premiums an employer (or school …) pays (premium-summary.ts). */
  paidByOthersLine?: string;
  /** Premiums whose document starts after today (PremiumSummary.upcoming): never in the totals; the chat names each as the
   * next premium (lib/simple-chat/current-premium.ts). */
  upcoming?: CountedPremium[];
  /** PremiumSummary.laterOnly: every premium on file starts after today. */
  laterOnly?: true };

/** Each person's covers in the household's benefit table (by family member id), or null when the table is not live here. */
/** `marks`, when given, is filled with where the time went in milliseconds by step (numbers only). */
/** `waiting`, when given, is filled with the ids of documents still being read (person-reading.ts STILL_READING). */
export async function tableCoversByMember(accountId: string, marks?: Record<string, number>, waiting?: Set<string>): Promise<Map<string, TablePremiumCover[]> | null> {
  let lap = Date.now();
  const mark = (step: string) => { if (marks) { const now = Date.now(); marks[step] = now - lap; lap = now; } };
  const { benefitTableLive, appDb } = await import("@/lib/benefit-table/app");
  mark("importApp");
  if (!(await benefitTableLive(accountId))) return null;
  mark("live");
  const { tableFor } = await import("@/lib/benefit-table/service");
  mark("importService");
  const loaded = await tableFor(appDb, accountId, marks);
  if (waiting) for (const d of loaded.documents) if (STILL_READING.has(d.state)) waiting.add(d.id);
  return new Map(loaded.table.people.map((p) => [p.id, p.covers]));
}

/** The premiums counted for one person. `tableCovers` is that person's benefit-table covers, or null when the table is not live. */
/** `memo`, shared across one household's people, reads what they share once. */
export async function countedPremiums(accountId: string, member: ClaimPerson, tableCovers: TablePremiumCover[] | null, memo?: PremiumSummaryMemo, waiting?: ReadonlySet<string>): Promise<CountedPremiums> {
  // Every premium component (plan and rider under one policy number), with the MediSave portion added back where the
  // evidence prints it, and the policies with no premium evidence named -- never the rider alone. A policy with no
  // premium record is counted from the premium its own document prints (the benefit table's checked line).
  const summary = await summarisePremiums(accountId, member, tableCovers ? { covers: tableCovers, today: singaporeDay(new Date()), ...(waiting ? { waiting } : {}) } : undefined, memo);
  // Each counted premium says where it was read (a policy schedule, or a payment record by its source document's role;
  // null when not known), so the page names the real source or the neutral "from your documents".
  // Who pays, when the document prints another family member as its policy owner (TE2 round 98 #3); a failed read says nothing.
  const docOf = (i: { record_doc_id?: string | null; policy_id: string | null }) => i.record_doc_id ?? i.policy_id ?? null;
  const ownerDocs = [...new Set([...summary.items, ...summary.oneOff].map(docOf).filter((x): x is string => !!x && /^[0-9a-f-]{36}$/i.test(x)))];
  // The employee's share of a group plan, paid from salary, as its own document prints it (TE2 round 144 #3).
  const shareOf = new Map<string, number>();
  for (const i of summary.items) { const d = docOf(i); if (d && /^[0-9a-f-]{36}$/i.test(d) && !shareOf.has(d)) shareOf.set(d, i.amount); }
  const outsiders = new Map<string, string>();
  const [paidBy, shares] = await Promise.all([premiumPaidBy(accountId, ownerDocs, member.id, outsiders).catch(() => new Map<string, string>()),
    premiumSalaryShares(accountId, shareOf).catch(() => new Map<string, string>())]);
  // "Paid by X", and the employee's salary share where the premium's own page prints it (only for that same figure).
  const withPayer = <T extends { record_doc_id?: string | null; policy_id: string | null; amount: number }>(i: T) => {
    const d = docOf(i); const p = d ? paidBy.get(d) : undefined; const s = d && shareOf.get(d) === i.amount ? shares.get(d) : undefined;
    return { ...i, ...(p ? { paidBy: p } : {}), ...(d && outsiders.has(d) ? { heldOutside: outsiders.get(d) } : {}), ...(s ? { salaryShare: s } : {}) };
  };
  const items = summary.items.map((i) => ({ ...withPayer(i), source: premiumSourceKind(i) }));
  const totals = new Map<string, { currency: string; monthly: number; annual: number }>(), unstated: string[] = [];
  for (const i of items) {
    if (!i.currencyStated) { unstated.push(i.product_name ?? i.insurer ?? "One policy"); continue; }
    const t = totals.get(i.currency) ?? { currency: i.currency, monthly: 0, annual: 0 }; t.monthly += i.monthly; t.annual += i.annual; totals.set(i.currency, t);
  }
  const list = [...totals.values()].sort((a, b) => b.annual - a.annual);
  const one = list.length === 1 ? list[0] : null;
  // Nothing on file is 0; premiums in two currencies, or none with a stated currency, have no one figure (null).
  const none = !items.length;
  const unstatedNote = unstatedCurrencyNote(unstated, !!summary.note);
  return { ...(summary.reading ? { reading: summary.reading } : {}), monthly: one?.monthly ?? (none ? 0 : null), annual: one?.annual ?? (none ? 0 : null), currency: one?.currency ?? null, totals: list, items, oneOff: summary.oneOff.map((i) => ({ ...withPayer(i), source: premiumSourceKind(i) })),
    ...(summary.laterOnly ? { laterOnly: true as const } : {}),
    ...(summary.upcoming?.length ? { upcoming: summary.upcoming.map((i) => ({ ...i, source: premiumSourceKind(i) })) } : {}),
    // The figures its note prints, so the page's block shares their style.
    ...(summary.shortPeriod.length ? { shortPeriod: summary.shortPeriod } : {}), ...(summary.unclear.length ? { unclear: summary.unclear } : {}),
    ...(summary.recordCurrencies ? { recordCurrencies: summary.recordCurrencies } : {}),
    cashAnnual: summary.cashAnnual, medisaveAnnual: summary.medisaveAnnual, missing: summary.missing, countedElsewhere: summary.countedElsewhere ?? [], ...(summary.elsewhereNote ? { elsewhereNote: summary.elsewhereNote } : {}), complete: summary.complete && !unstated.length,
    ...(summary.paidByOthersLine ? { paidByOthersLine: summary.paidByOthersLine } : {}),
    note: [summary.note, unstatedNote].filter(Boolean).join(" ") || null, uploadCanHelp: summary.uploadCanHelp === true,
    ...(summary.employerPaidOnly ? { employerPaidOnly: true } : {}), ...(summary.employerPaidLine && !unstatedNote ? { employerPaidLine: summary.employerPaidLine } : {}) };
}

/** The note for premiums whose record names no currency: each name once, the first four and a count of the rest (never a
 * silent cut, TE pr721), "its record" only when it is one policy. Pure. */
export function unstatedCurrencyNote(unstated: string[], also: boolean): string | null {
  const names = [...new Set(unstated)];
  if (!names.length) return null;
  return `The total ${also ? "also " : ""}leaves out ${firstFourAndMore(names)}: ${names.length === 1 ? "its record does not say" : "their records do not say"} which currency the premium is in.`;
}
