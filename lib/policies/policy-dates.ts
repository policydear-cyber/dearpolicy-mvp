/** When each policy ends or renews, for Home's "Policy dates" list (DC 19 Nov 2026: "it is important information to show"
 * for real users; the earlier "assume every policy is in force" was for testing).
 *
 * Only dates a document prints are used, each already checked against its page when it was read: a cover's own start and
 * end in the benefit table (lib/benefit-table/check.ts dateOnPage), else the policy's printed expiry or renewal date
 * (lib/rag/ingest.ts crossCheckPrintedFacts). No date is ever worked out or guessed; a policy printing none says so.
 *
 * A printed end date that has passed never makes a policy "ended" on its own (DC 19 Nov: a renewal often comes with only a
 * receipt, and the insurer sends no new wording). It asks the household for proof of renewal instead. A premium record of
 * the same policy (its document, or its policy number with the same insurer and person) paid or running after that date is
 * that proof: the policy shows as renewed, with the receipt's own period end when the receipt prints one, else only the
 * payment date. The schedule and wording keep giving the terms.
 *
 * Pure: no database, no network. Works for any insurer and any date style the reader keeps ("17-Nov-2101", "27 JUN 2112",
 * "04/10/2026", "2026-10-04").
 *   Test: scripts/policies/policy-dates-test.ts */

import { printedDay } from "@/lib/benefit-table/dates";
import { canonicalDeathInsurer } from "@/lib/claims/death-evidence";
import { normalizedIdentifier } from "@/lib/policies/document-name";

/** A printed date as a day count (UTC midnight), or null. Accepts what printedDay accepts plus "17-Nov-2101" and
 * "17 Nov. 2101" shapes. */
export function dayOf(text: string | null | undefined): number | null {
  if (!text) return null;
  const direct = printedDay(text);
  if (direct != null) return direct;
  const spaced = text.trim().replace(/^(\d{1,2})[-./\s]+([A-Za-z]{3,9})\.?[-./\s]+(\d{4})$/, "$1 $2 $3");
  return spaced === text.trim() ? null : printedDay(spaced);
}
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "17 Nov 2101" for a day count. */
export function dayText(day: number): string {
  const d = new Date(day * 86_400_000);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const isoOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);

export type DatedDocument = { id: string; effective_date: string | null; renewal_or_expiry_date: string | null };
export type DatedContract = { id: string; ownerId: string; name: string; insurer: string | null; documents: (DatedDocument & { policy_number: string | null; group_policy_number?: string | null; document_role?: string | null })[];
  /** The household's renewal notices and renewal statements of the same policy (renewalPapersOf): not the policy's own
   * documents, but the date one prints is the policy's renewal date when no document of its own prints one. */
  renewalPapers?: DatedDocument[] };
/** Roles of a paper that prints when the policy renews. */
const RENEWAL_PAPER_ROLES = new Set(["renewal_notice", "renewal_statement"]);
/** Roles whose printed dates are a statement period, never the cover's end. */
const STATEMENT_PERIOD_ROLES = new Set(["annual_statement"]);
/** The renewal notices and renewal statements (by stored role) among `documents` that are not `contract`'s own, print the
 * same policy number as one of its documents and, when both name one, the same insurer (TE2 round 39 #4: "End date not
 * printed" beside a renewal notice of the same policy printing "renews on 1 March 2027"). */
export function renewalPapersOf(contract: DatedContract, documents: (DatedDocument & { policy_number: string | null; document_role: string | null; insurer: string | null })[]): DatedDocument[] {
  const own = new Set(contract.documents.map((d) => d.id));
  const numbers = new Set(contract.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean));
  const insurer = contract.insurer ? canonicalDeathInsurer(contract.insurer) : null;
  return documents.filter((d) => !own.has(d.id) && RENEWAL_PAPER_ROLES.has(d.document_role ?? "") && numbers.has(normalizedIdentifier(d.policy_number))
    && !!normalizedIdentifier(d.policy_number) && (!insurer || !d.insurer || canonicalDeathInsurer(d.insurer) === insurer));
}
/** One cover line of the person's benefit table: its own printed dates and where they are printed. */
export type DatedCover = { documentId: string; name: string; startDate: string | null; endDate: string | null; page: number | null };
export type PaymentRecord = { policy_id: string | null; source_document_id: string | null; family_member_id: string | null; insurer: string | null; policy_number: string | null;
  payment_date: string | null; period_start: string | null; period_end: string | null; created_at: string | null };

/** not_renewed: the household said it did not renew the policy after its printed end date (lib/policies/not-renewed.ts):
 * their own statement, shown as theirs, and taken back with Undo. */
/** ended: after its printed end date, the insurer's own page on file says the policy has ended or matured
 * (printed-ended.ts printedPolicyEnd): quoted as printed, never the household's word, and with nothing to undo. */
export type PolicyDateState = "until" | "ends_soon" | "renewal_due" | "renewed" | "no_date" | "not_renewed" | "ended";
export type PolicyDate = {
  key: string; name: string; insurer: string | null; state: PolicyDateState;
  /** The policy's own documents (its schedule, certificate or newer copies). */
  documentIds: string[];
  /** The last printed end date of the policy's covers (ISO), and its document and page. */
  endsOn: string | null; endsText: string | null; source: { documentId: string; page: number | null } | null;
  /** A policy printing no end date whose term is printed in words instead ("Cover: whole life"; lifetime-term.ts). */
  lifeTerm?: import("@/lib/policies/lifetime-term").LifetimeTerm; /** A whole life policy whose own premium is printed as payable for life. */ premiumsForLife?: true;
  /** A policy printing no end date but a yearly renewal day ("renews yearly on 1 August"; lifetime-term.ts), said as printed:
   * "Renews each year on 1 Aug". */
  renewsYearly?: string;
  /** Its last printed date is printed as its maturity date (an endowment or savings plan; maturity-date.ts): Home says it
   * matures then, as printed, not only that cover runs until then (TE2 round 98 #2). */
  maturesOnEnd?: true;
  /** A policy printing no end date whose own document prints that it lapsed ("Status: Lapsed on 3 September 2026";
   * printed-lapse.ts printedPolicyLapse): "Lapsed on 3 Sep 2026", said as printed (TE2 round 86 #1). */
  lapsed?: string;
  /** A policy printing no end date whose one document is a copy stopping short of its own printed "Page x of N"
   * (premium-page-missing.ts partialCopy): the date may be on a page not on file, so it is never "not printed" (TE2 round 93 #5). */
  pagesOnFile?: { have: number[]; total: number };
  /** State "ended": the sentences the insurer's page prints, and whether they say it matured (TE2 round 107 #2). */
  endedPrinted?: { sentences: string[]; matured: boolean; cancelled?: boolean; surrendered?: boolean; lapsed?: boolean; /** The insurer ended it before the end date its schedule prints: only the letter is quoted. */ early?: boolean; documentId: string };
  /** This person's cover ends or has ended by the insurer's letter while the policy goes on for others
   * (person-end-dates.ts). With state "ended" it is never `endedPrinted`: the policy itself has not ended. */
  personEnd?: import("@/lib/policies/person-end-words").PersonEnd;
  /** Its own paper prints that cover stops with the job: that sentence, as printed (ends-with-job.ts, TE2 round 172 #3). */
  endsWithJob?: string;
  /** Home and Life stages only (own-days.ts, TE2 round 199): a child's birthday its paper names, already past; and its printed last day to change the plan. */
  pastBirthday?: import("@/lib/policies/person-end-words").PastBirthday; changeBy?: string;
  /** Home and Life stages only (cover-continues.ts, TE2 round 204): the insurer's letter says the cover goes on past endsOn, in its own words. */
  continues?: string;
  /** The insurer's letter ends the whole policy on endsOn, a day still to come and sooner than its schedule prints: its sentence. */
  endsEarly?: string;
  /** Days from today to endsOn (negative once it has passed). */
  daysLeft: number | null;
  startedOn: string | null;
  /** Covers of the policy that end before the policy's last date, each with its own printed date. */
  sooner: { name: string; endsOn: string; endsText: string; ended: boolean }[];
  /** The premium record that shows the policy was renewed after endsOn. `until` only when that record prints a period end. */
  renewal: { paidOn: string | null; paidText: string | null; until: string | null; untilText: string | null; documentId: string | null } | null;
  /** A renewal notice or statement of the same policy on file printing the period that follows endsOn (TE2 round 57 #1:
   * "Cover until 28 Feb 2027" while the renewal printing 1 Mar 2027 to 29 Feb 2028 was on file). */
  nextTerm?: { from: string; fromText: string; until: string; untilText: string; documentId: string;
    /** The day that notice asks to be paid by, on Home only (renewal-pay-by.ts). */ payByText?: string; /** It asks for payment before that day. */ payBefore?: true };
  /** The day a renewal notice that prints no next period asks to be paid by, on Home; on a policy printing no end date, on Home and
   * Life stages (renewal-pay-by.ts). */
  renewalPayBy?: { payByText: string; payBefore?: true; /** That day has gone, and so has the cover it was for: said as past, with only a receipt or schedule asked for. */ passed?: true };
  /** The cover has run out and this renewal's notice is on file, without one day to name: Home does not ask for the notice again. */
  renewalNoticeOnFile?: true;
  /** A payment made since that notice is on file as well: its receipt is not asked for. */
  renewalPaymentOnFile?: true;
  /** Set when one of its documents prints more than one of the person's policies: "I didn't renew it" is not offered. */
  severalPolicies?: boolean;
  /** Set when the policy's printed term, from its first start to its last end, is a short one (a single trip): once it has
   * passed, Home asks whether it ended, never whether it was renewed (TE2 round 53 #2). Its status is unchanged: every
   * policy stays in force until the household says otherwise (DC, 31 Oct). `startedText` is its first printed start. */
  shortTerm?: true; startedText?: string | null;
  /** With shortTerm: cover for a school year. Its premium may be a yearly one, so Premiums still says its end has passed. */
  schoolYear?: true;
  /** A trip that is over, as its card on Home says ("Ended 4 Oct 2026"): nothing is asked (lib/policies/trips-over.ts). */
  tripOver?: true;
  /** Set when the start of what runs to the last end is printed and is after today: the cover has yet to start (TE2 round 67 #2). */
  startsText?: string;
  /** With startsText: every cover and paper of the policy starts after today, so none of it is in force yet. Without it,
   * startsText is one later cover's start beside others that run now (Critic on #1477). */
  noneStarted?: true;
  /** Some cover of the policy prints no end, nor does its document: its last printed date is another cover's (a rider's on a
   * whole life plan), not the policy's own. */
  openEnded?: true;
  /** Set when its printed term, from its first start to its last end, is a year or less (a yearly plan, a trip): its end
   * is the end of one period, which is renewed or not, never the end of a stage of life (TE2 round 62 #2). */
  periodTerm?: true;
};
/** At most this many days from a policy's printed start to its end is a short term (a trip), as the benefit table's
 * SHORT_TERM_DAYS (lib/benefit-table/assemble.ts). */
const SHORT_TERM_DAYS = 183;
/** At most this many days from a policy's printed start to its end is one period of a year or less (a leap year and a
 * few days' grace included). */
const PERIOD_TERM_DAYS = 370;

/** How many days ahead an end date counts as soon (a renewal notice usually comes a month or two before). */
export const ENDS_SOON_DAYS = 60;

/** Whether a premium record belongs to this contract: its own document, or its printed policy number with the same insurer,
 * never another person's (the rule lib/policies/currentness.ts matchPremiumEvidence uses). */
function sameContract(contract: DatedContract, row: PaymentRecord): boolean {
  if (row.family_member_id && row.family_member_id !== contract.ownerId) return false;
  const ids = new Set(contract.documents.map((d) => d.id));
  if (row.policy_id && ids.has(row.policy_id)) return true;
  const number = normalizedIdentifier(row.policy_number);
  if (!number) return false;
  const own = new Set(contract.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean));
  const group = new Set(contract.documents.map((d) => normalizedIdentifier(d.group_policy_number)).filter(Boolean));
  // A scheme's group number is shared by every member on it: it counts only for a record that names this person (Critic L2).
  if (!own.has(number) && !(group.has(number) && row.family_member_id === contract.ownerId)) return false;
  const insurer = canonicalDeathInsurer(contract.insurer), theirs = canonicalDeathInsurer(row.insurer);
  if (insurer && theirs) return insurer === theirs;
  // With an insurer missing on either side, a number alone counts only when it is long enough not to collide (Critic L3).
  return number.length >= 6;
}

/** The product a policy's reading prints, to name a policy whose documents store none (TE F4): the base cover whose printed
 * policy number is the policy's own; else, only when its document's base covers print exactly one product, that one. A
 * document printing several policies never lends one policy another's name (Critic MED-10). Null: keep the stored name. */
export function printedProductName(contract: Pick<DatedContract, "documents">, covers: { documentId: string; product: string | null; policyNumber: string | null; riderOf: string | null }[]): string | null {
  const ids = new Set(contract.documents.map((d) => d.id));
  const numbers = new Set(contract.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean));
  const base = covers.filter((c) => ids.has(c.documentId) && !c.riderOf && c.product?.trim());
  const own = [...new Set(base.filter((c) => numbers.has(normalizedIdentifier(c.policyNumber))).map((c) => c.product!.trim()))];
  if (own.length === 1) return own[0];
  if (own.length > 1) return null;
  for (const id of ids) {
    // A cover printing another policy's number is that policy's, never this one's (Critic MED-10b).
    const products = [...new Set(base.filter((c) => c.documentId === id && (!numbers.size || !normalizedIdentifier(c.policyNumber) || numbers.has(normalizedIdentifier(c.policyNumber)))).map((c) => c.product!.trim()))];
    if (products.length === 1) return products[0];
    if (products.length > 1) return null;
  }
  return null;
}

/** The person's contracts that share a document with another of their contracts: a document that holds more than one
 * of their policies, which "I didn't renew it" must not take off Home as a whole (Critic MED-3, MED-6). */
export function sharingDocuments(contracts: Pick<DatedContract, "id" | "documents">[]): Set<string> {
  const owners = new Map<string, Set<string>>();
  for (const c of contracts) for (const d of c.documents) owners.set(d.id, new Set([...(owners.get(d.id) ?? []), c.id]));
  return new Set([...owners.values()].filter((ids) => ids.size > 1).flatMap((ids) => [...ids]));
}

/** A premium record shows renewal past `endDay` only when it pays for the next term (Critic MED-1, TE F1):
 *  - a record that prints its period is decided by that period alone: it runs past endDay by more than a week (an old
 *    term printed "1 Dec 2025 to 1 Dec 2026" against a schedule's "30 Nov 2026" is not a renewal: Critic L1), or it starts
 *    no more than a week before endDay. When or whether it was paid or uploaded late never matters;
 *  - a record printing no period counts only when it was paid on or after endDay. A payment before the date, even one
 *    uploaded after it (a monthly payer's last instalment, a trip's own purchase receipt), proves nothing about the next
 *    term, so the household is still asked. */
export const PERIOD_SLACK_DAYS = 7;
export function renewalAfter(rows: PaymentRecord[], endDay: number): PaymentRecord | null {
  let best: { row: PaymentRecord; day: number } | null = null;
  for (const row of rows) {
    const paid = dayOf(row.payment_date), start = dayOf(row.period_start), end = dayOf(row.period_end);
    // A start printed with no end needs to start on or after endDay: a monthly instalment printed with its start alone is
    // not the next term (Critic, b05d380 LOW). The week's slack applies only when an end is printed too.
    const renews = end != null || start != null
      ? (end != null && end > endDay + PERIOD_SLACK_DAYS && (start == null || start >= endDay - PERIOD_SLACK_DAYS)) || (end == null && start != null && start >= endDay)
      : paid != null && paid >= endDay;
    if (!renews) continue;
    const day = end ?? start ?? paid ?? 0;
    if (!best || day > best.day) best = { row, day };
  }
  return best?.row ?? null;
}

/** The dates of one policy. `today` is a day count in Singapore (lib/benefit-table/dates.ts singaporeDay). */
/** `notRenewed` holds the household's "I didn't renew it" answers (lib/policies/not-renewed.ts notRenewedKey): one counts only
 * for the same policy and the same printed end date, and only while no renewal evidence after that date is on file. */
export function policyDates(contract: DatedContract, covers: DatedCover[], payments: PaymentRecord[], today: number, notRenewed?: ReadonlySet<string>): PolicyDate {
  // A renewal notice or statement grouped into the policy by its printed number is still a paper about the next period,
  // never proof that the policy runs to it: while another of the policy's own documents is there, it dates nothing and is
  // read as a renewal paper (TE2 #1081: the r57 notice sat among the policy's own documents, so it was never looked at).
  const ownPapers = contract.documents.filter((d) => RENEWAL_PAPER_ROLES.has(d.document_role ?? ""));
  // A policy with only its renewal papers on file, each printing a coming period that has not started (TE2 round 82 #2:
  // "Current period: 15/01/2026 to 14/01/2027" above the renewal "15/01/2027 to 14/01/2028"), is dated like a renewal paper
  // beside the policy's own documents: today's cover runs to the day before that period, which is named as the renewal.
  // Never "Cover from 15 Jan 2027 until 14 Jan 2028", which reads as no cover until January. Only a period starting within
  // about a year is a renewal; one further off (a misread year) dates nothing this way.
  const onlyComing = ownPapers.length > 0 && ownPapers.length === contract.documents.length
    && ownPapers.every((d) => { const from = dayOf(d.effective_date), until = dayOf(d.renewal_or_expiry_date); return from != null && until != null && from > today && until > from; })
    && Math.min(...ownPapers.map((d) => dayOf(d.effective_date)!)) - today <= 400;
  // Two coming notices (this year's and next year's): today's cover runs to the day before the earliest (Critic #1207).
  const firstComing = onlyComing ? Math.min(...ownPapers.map((d) => dayOf(d.effective_date)!)) : null;
  const paperIds = ownPapers.length < contract.documents.length || onlyComing ? new Set(ownPapers.map((d) => d.id)) : new Set<string>();
  const papers: DatedDocument[] = [...(contract.renewalPapers ?? []), ...contract.documents.filter((d) => paperIds.has(d.id))];
  // A yearly statement's dates are the statement's own period, not when cover ends: a super fund's member statement for
  // 1 Jul 2025 to 30 Jun 2026 asked "Renewed? Cover was until 30 Jun 2026" of cover that runs on (TE2 #1090 MED). It
  // never dates the policy, so a policy with only its statement prints no end date.
  const dating = contract.documents.filter((d) => !paperIds.has(d.id) && !STATEMENT_PERIOD_ROLES.has(d.document_role ?? ""));
  const ids = new Set(dating.map((d) => d.id));
  const own = covers.filter((c) => ids.has(c.documentId));
  type End = { day: number; name: string; documentId: string; page: number | null };
  const ends: End[] = own.flatMap((c) => { const day = dayOf(c.endDate); return day == null ? [] : [{ day, name: c.name, documentId: c.documentId, page: c.page }]; });
  // A policy no cover line dates falls back to its document's printed expiry or renewal date, else to the date a renewal
  // notice or statement of the same policy prints.
  // A document whose printed start is after today (next period's renewal statement or notice) does not date today's cover
  // while another of the policy's dated documents has started (TE2 round 52 #1, the path with no benefit table).
  const startedDated = dating.some((d) => dayOf(d.renewal_or_expiry_date) != null && (dayOf(d.effective_date) ?? Infinity) <= today);
  if (!ends.length) for (const d of dating) { const day = dayOf(d.renewal_or_expiry_date); if (day != null && !(startedDated && (dayOf(d.effective_date) ?? -Infinity) > today)) ends.push({ day, name: contract.name, documentId: d.id, page: null }); }
  // A renewal paper printing a next period that starts after today (TE2 round 72 #5: "15/03/2027 for the year to 14/03/2028"
  // beside a schedule printing no end) dates today's cover to the day before that period starts; its own end is the next
  // period's, named beside it as the renewal (nextTerm), never "Cover until" today.
  if (!ends.length) for (const d of papers) {
    const day = dayOf(d.renewal_or_expiry_date), from = dayOf(d.effective_date);
    if (day == null || (firstComing != null && from !== firstComing)) continue;
    ends.push({ day: from != null && from > today && day > from ? from - 1 : day, name: contract.name, documentId: d.id, page: null });
  }
  const starts = [...own.map((c) => dayOf(c.startDate)), ...dating.map((d) => dayOf(d.effective_date))].filter((d): d is number => d != null);
  const startedOn = starts.length ? isoOf(Math.min(...starts)) : null;
  const base = { key: contract.id, name: contract.name, insurer: contract.insurer, documentIds: contract.documents.map((d) => d.id), startedOn };
  if (!ends.length) return { ...base, state: "no_date", endsOn: null, endsText: null, source: null, daysLeft: null, sooner: [], renewal: null };
  const last = ends.reduce((a, b) => (b.day > a.day ? b : a));
  const soonerByName = new Map<string, number>();
  for (const e of ends) if (e.day < last.day && e.name !== contract.name) soonerByName.set(e.name, Math.max(soonerByName.get(e.name) ?? -Infinity, e.day));
  // A cover printed with two end dates (a renewal schedule beside the old one) keeps only its latest: an earlier copy is not
  // a cover that ends sooner when the same cover runs on to the policy's last date.
  for (const e of ends) if (e.day === last.day) soonerByName.delete(e.name);
  const sooner = [...soonerByName].map(([name, day]) => ({ name, endsOn: isoOf(day), endsText: dayText(day), ended: day < today })).sort((a, b) => a.endsOn.localeCompare(b.endsOn));
  // Only the start of what runs to that last end: the covers printed with it, else the document that printed the end itself.
  // A late rider's or an endorsement's own start is not the policy's, so a yearly policy is never read as short (Critic #1060).
  // Every one of them must print its start: one that prints none may have started long before (Critic #1060).
  const toLast = own.filter((c) => dayOf(c.endDate) === last.day);
  const ownStarts = toLast.every((c) => dayOf(c.startDate) != null) ? toLast.map((c) => dayOf(c.startDate)!) : [];
  const unknownStart = toLast.length > 0 && !ownStarts.length;
  const endDoc = ownStarts.length || unknownStart || last.page != null ? null : contract.documents.find((d) => d.id === last.documentId && dayOf(d.renewal_or_expiry_date) === last.day);
  const fromDoc = endDoc ? dayOf(endDoc.effective_date) : null;
  const first = ownStarts.length ? Math.min(...ownStarts) : fromDoc;
  const short = first != null && last.day >= first && last.day - first <= SHORT_TERM_DAYS ? { shortTerm: true as const, startedText: dayText(first) } : {};
  const period = first != null && last.day >= first && last.day - first <= PERIOD_TERM_DAYS ? { periodTerm: true as const } : {};
  const daysLeft = last.day - today;
  const paper = (id: string) => contract.documents.find((d) => d.id === id);
  const noneStarted = starts.every((d) => d > today) && own.every((c) => dayOf(c.startDate) != null || dayOf(paper(c.documentId)?.effective_date ?? null) != null);
  const openEnded = own.some((c) => dayOf(c.endDate) == null && dayOf(paper(c.documentId)?.renewal_or_expiry_date ?? null) == null);
  // The next period a renewal paper of the same policy prints: it starts within a week of the day after the last end and
  // ends after it. Never a paper whose dates are the current period's, or one that starts months later.
  const next = papers.flatMap((d) => {
    const from = dayOf(d.effective_date), until = dayOf(d.renewal_or_expiry_date);
    return from != null && until != null && until > last.day && Math.abs(from - (last.day + 1)) <= PERIOD_SLACK_DAYS ? [{ from, until, documentId: d.id }] : [];
  }).reduce<{ from: number; until: number; documentId: string } | null>((a, b) => (!a || b.until > a.until ? b : a), null);
  const nextTerm = next ? { nextTerm: { from: isoOf(next.from), fromText: dayText(next.from), until: isoOf(next.until), untilText: dayText(next.until), documentId: next.documentId } } : {};
  const dated = { endsOn: isoOf(last.day), endsText: dayText(last.day), source: { documentId: last.documentId, page: last.page }, daysLeft, sooner, ...short, ...period,
    ...(first != null && first > today ? { startsText: dayText(first) } : {}), ...(first != null && first > today && noneStarted ? { noneStarted } : {}), ...(openEnded ? { openEnded } : {}) };
  if (daysLeft >= 0) return { ...base, ...dated, ...nextTerm, state: daysLeft <= ENDS_SOON_DAYS ? "ends_soon" : "until", renewal: null };
  const proof = renewalAfter(payments.filter((row) => sameContract(contract, row)), last.day);
  // Past the end with no payment: a renewal notice is an invitation and proves nothing was renewed, so the household is
  // still asked, with the renewal on file named beside the question while its own period runs. Their "I didn't renew it"
  // always wins, and then no renewal period is said at all (Critic #1081 MED).
  if (!proof) {
    if (notRenewed?.has(`${contract.id}|${isoOf(last.day)}`)) return { ...base, ...dated, state: "not_renewed", renewal: null };
    return { ...base, ...dated, ...(next && next.until >= today ? nextTerm : {}), state: "renewal_due", renewal: null };
  }
  const paid = dayOf(proof.payment_date), until = dayOf(proof.period_end);
  return { ...base, ...dated, state: "renewed", renewal: { paidOn: paid != null ? isoOf(paid) : null, paidText: paid != null ? dayText(paid) : null,
    until: until != null && until > last.day ? isoOf(until) : null, untilText: until != null && until > last.day ? dayText(until) : null, documentId: proof.source_document_id ?? proof.policy_id } };
}

/** The household's list: policies needing proof of renewal first, then the soonest end, then those printing no date, then
 * those the household said it did not renew. */
export function householdPolicyDates(contracts: DatedContract[], covers: DatedCover[], payments: PaymentRecord[], today: number, notRenewed?: ReadonlySet<string>): PolicyDate[] {
  return contracts.map((c) => policyDates(c, covers, payments, today, notRenewed))
    .sort(inDateOrder);
}
const STATE_RANK: Record<PolicyDateState, number> = { renewal_due: 0, ends_soon: 1, until: 2, renewed: 2, no_date: 3, not_renewed: 4, ended: 4 };
/** What needs an answer first, then by end date; what is over, last. */
export function inDateOrder(a: PolicyDate, b: PolicyDate): number {
  return STATE_RANK[a.state] - STATE_RANK[b.state] || (a.endsOn ?? "9999").localeCompare(b.endsOn ?? "9999") || a.name.localeCompare(b.name);
}
