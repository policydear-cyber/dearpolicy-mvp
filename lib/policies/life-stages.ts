/** A person's policies across the stages of their life, for the Life stages page (DC 19 Nov 2026, feedback item 4: "how
 * long more he needs to pay and how much he can receive at maturity or a projection amount at each stage of life").
 *
 * Built only from what the documents print and the server has already checked against its page:
 *  - when each policy's cover ends (lib/policies/policy-dates.ts, including the household's renewal proof or answer);
 *  - when premiums stop, the premium term in its own words, and the maturity date (CheckedCover premiumEndDate,
 *    premiumTerm, maturityDate: lib/benefit-table/check.ts termDates);
 *  - values printed for an age or a policy year (TableRow.valueAt with a "value" or "projected" figure: check.ts valueAt).
 * Nothing is added up, worked out or projected here: no "total still to pay" (premiums change), no value for an age the
 * document does not print, and a projection is always said to be one, with the rate it is illustrated at when printed.
 * A policy whose end is not printed is never treated as ending. Ages come from the person's date of birth on record; with
 * none, the page shows dates only.
 *
 * Pure: no database, no network.  Test: scripts/policies/life-stages-test.ts */

import { endedKindOf, type EndedKind } from "@/lib/policies/ended-card-line";
import { dayOf, dayText, type PolicyDate } from "@/lib/policies/policy-dates";
import type { PastBirthday, PersonEnd } from "@/lib/policies/person-end-words";
import { ageLimitFor, type AgeLimit } from "@/lib/policies/age-limit-rules";
import { statedCurrencyCode } from "@/lib/format/currency";

/** One cover line of the person's benefit table, with its printed term dates. */
export type LifeCover = { documentId: string; coverKey: string; name: string; premiumEndDate?: string | null; premiumTerm?: string | null; maturityDate?: string | null; page: number | null };
/** One printed value of the person's table placed by an age or policy year its page prints. */
export type LifeValueRow = { coverKey: string; benefit: string; amount: number; currency: string | null;
  column?: string | null; /** Other policy years where the same running total is printed again (benefit table collapseRepeats). */ repeatedAt?: number[];
  kind: "value" | "projected"; basis?: "non_guaranteed" | "illustrated"; age?: number; policyYear?: number; rate?: string; documentId: string; document: string; page: number };

export type LifeEvent = { kind: "premiums_end" | "matures" | "cover_ends"; on: string; onText: string; age: number | null; policy: string; cover: string | null; page: number | null };
export type LifeValue = { benefit: string; amount: number; currency: string | null; projected: boolean; basis: string | null; age: number | null; policyYear: number | null; rate: string | null; /** Later policy years (or ages, see repeatedAxis) with the same printed amount. */ repeatedAt: number[]; repeatedAxis: "policy year" | "age"; document: string; page: number };
export type LifePolicy = {
  key: string; name: string; insurer: string | null; state: PolicyDate["state"];
  /** The last day of cover as printed, or as the renewal receipt prints it; null when no end is printed. */
  endsOn: string | null; endsText: string | null; endAge: number | null;
  /** Cover that has not started yet: its printed first day, as Home says it ("Cover from 10 Jan 2027 until 24 Jan 2027").
   * Only beside a printed end, and never for a renewed policy, whose end is the renewal receipt's (TE2 round 149 #3: a trip
   * starting in January read only "Until 24 Jan 2027"). The server's own PolicyDate.startsText; never worked out here. */
  startsText?: string;
  /** The end comes from a renewal notice or statement on file, not from a payment: said beside it (TE2 #1081 LOW). */
  renewalOnFile?: { untilText: string };
  /** The term the policy prints in words instead of an end date ("Cover: whole life"; TE2 round 74 #3): its cover runs past
   * every stage, as printed. */
  lifeTerm?: import("@/lib/policies/lifetime-term").LifetimeTerm;
  /** No end date, but a yearly renewal day as printed ("Renews each year on 1 Aug"; TE2 round 84 #2). */
  renewsYearly?: string;
  /** The insurer's letter ends this person's cover on it, not the policy (person-end-dates.ts; TE2 round 156 #2). */
  personEnd?: PersonEnd;
  /** The age its own document says this person's cover stops at, the sentence as printed (age-limit.ts; TE2 round 156 #5). */
  ageLimit?: string;
  /** Its paper prints that cover stops with the job, as printed (ends-with-job.ts). */ endsWithJob?: string;
  /** PolicyDate.pastBirthday and changeBy (own-days.ts). */ pastBirthday?: PastBirthday; changeBy?: string; /** PolicyDate.continues and endsEarly. */ continues?: string; endsEarly?: string;
  /** With no end printed: "Lapsed on 3 Sep 2026", as its document prints (PolicyDate.lapsed). */
  lapsed?: string;
  /** When premiums stop, as printed (the latest of its covers), and the premium term in its own words when no date is. */
  premiumsEnd: { on: string; onText: string; age: number | null } | null; premiumTerm: string | null;
  /** Its own premium is printed as payable for life. */ premiumsForLife?: true;
  /** "Premiums are payable for 30 years." and they are over (TE2 round 201 #1). */ premiumYearsOver?: number;
  /** Its document prints it paid up, with no premium end date read (premium-summary.ts paidUpDocumentIds). */ paidUp?: true;
  /** Every premium its documents print is paid once (paid-once.ts), and no end or term of premiums is printed. */ paidOnce?: true;
  matures: { on: string; onText: string; age: number | null } | null;
  /** The insurer's maturity notice for this policy: its own payout lines, as printed (maturity-notice.ts). */ maturityNotice?: string[];
  values: LifeValue[];
  /** Cash its schedule prints as paid on a day still ahead, each line as printed (printed-payouts.ts). */ payouts?: string[];
};
export type LifeStage = {
  /** The stage runs from `from` (today for the first) up to `to` (null for the last stage). */
  from: { on: string; onText: string; age: number | null }; to: { on: string; onText: string; age: number | null } | null;
  /** Policies whose printed cover end is after the stage starts: dates as printed, never a verdict that cover is in force. */
  inPlace: string[];
  /** Renewed policies whose new end date is not printed: said in the first stage only, never carried forward (Critic MED-4). */
  renewedNoEnd: string[];
  /** Policies whose end is not printed: never shown as ending. */
  endNotPrinted: string[];
  /** Policies still paying premiums through the stage, as printed (premium end after it). */
  paying: string[];
  /** What happens at the stage's start, as printed. */
  events: LifeEvent[];
};
export type LifeStages = { age: number | null; policies: LifePolicy[];
  /** Policies printed for one period of a year or less: their end is a renewal, not a stage, so they are not placed in the
   * stages (TE2 round 62 #2: "cover ends", then a stage of "None", for a yearly health plan). Their own card keeps the date. */
  periodOnly: string[]; /** Policies that print no date, term or value at all: named once, never drawn or repeated in every stage. */ noDates: string[]; /** Of noDates, those with only some of their own pages on file. */ noDatesPart: ({ name: string } & NonNullable<PolicyDate["pagesOnFile"]>)[]; /** Of noDates, those whose renewal notice asks to be paid by a day to come. */ noDatesPay?: { name: string; payByText: string; payBefore?: true }[]; stages: LifeStage[]; renewalDue: string[]; notRenewed: string[];
  /** Ended or matured, as the insurer's own page says (printed-ended.ts): not shown, named once. */ ended?: { name: string; matured: boolean; kind?: EndedKind; /** Only this person's cover on it ended. */ personEnd?: PersonEnd }[];
  /** Trips that are over, as their card on Home says: not shown, nothing asked, named once with their last day. */ tripsOver?: { name: string; endsText: string }[];
  /** Of renewalDue and notRenewed, the one-off covers (a single trip) and plans past their printed maturity date: never
   * asked "Renewed?" (TE2 round 101 #3, round 107 #3). */
  oneOff: string[] };

const isoOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
/** Whole years from a date of birth to a day, or null with no date of birth. */
export function ageOn(born: number | null, day: number): number | null {
  if (born == null || day < born) return null;
  const b = new Date(born * 86_400_000), d = new Date(day * 86_400_000);
  let years = d.getUTCFullYear() - b.getUTCFullYear();
  if (d.getUTCMonth() < b.getUTCMonth() || (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate())) years -= 1;
  return years;
}

/** The currency a value's own heading states with a lettered sign ("(S$)", "(US$)", "(A$)"), when the table left it without one.
 * A bare "$" never names a currency, so it is never given its cover's (DC's standing rule): the amount stays "currency not
 * stated". Never a default. */
export function currencyOfValue(v: Pick<LifeValueRow, "benefit" | "column" | "currency">): string | null {
  if (v.currency) return v.currency;
  const text = `${v.benefit} ${v.column ?? ""}`.trim();
  // One sign only, none beside a figure ("per $1,000"), with letters right before it.
  if ([...text.matchAll(/\$/g)].length !== 1 || /\$\s*\d/.test(text)) return null;
  const prefixed = text.match(/\b([A-Za-z]{1,3})\$/);
  return prefixed ? statedCurrencyCode(`${prefixed[1]!.toUpperCase()}$`) : null;
}

/** The latest printed day among some texts, with its text, or null. */
function latest(texts: (string | null | undefined)[]): number | null {
  const days = texts.map(dayOf).filter((d): d is number => d != null);
  return days.length ? Math.max(...days) : null;
}

/** The person's policies and their life stages. `dates`: the person's policy dates (keys already as the page shows them);
 * `coverKeyDocs`: each table cover's own document, so a value row printed on an illustration is placed on the policy whose
 * schedule holds that cover. */
export function lifeStages(input: { dates: PolicyDate[]; covers: LifeCover[]; values: LifeValueRow[]; dateOfBirth: string | null; today: number; /** By document id (age-limit.ts loadAgeLimits), and who the person is to the household. */ ageLimits?: ReadonlyMap<string, readonly AgeLimit[]>; relationship?: string | null; paidOnce?: ReadonlyMap<string, boolean>; /** Document ids (paidUpDocumentIds). */ paidUp?: ReadonlySet<string>; /** By document id: the printed years of premiums, now over (endedPremiumsOf). */ premiumYearsOver?: ReadonlyMap<string, number>; /** By document id (loadPrintedPayouts). */ payouts?: ReadonlyMap<string, readonly string[]> }): LifeStages {
  const born = dayOf(input.dateOfBirth);
  const at = (day: number) => ({ on: isoOf(day), onText: dayText(day), age: ageOn(born, day) });
  const docOfCover = new Map(input.covers.map((c) => [c.coverKey, c.documentId]));
  const once = (ids: readonly string[]) => { const said = ids.flatMap((id) => input.paidOnce?.get(id) ?? []); return said.length > 0 && said.every(Boolean); };
  const shown = input.dates.filter((p) => p.state !== "not_renewed" && p.state !== "renewal_due" && p.state !== "ended");
  // A printed age limit still ahead: not on a trip, nor when the policy's own printed end already falls after it.
  const limitOf = (p: PolicyDate, end: number | null): string | null => {
    // A letter giving this person's own last day says more than the age rule.
    if (p.shortTerm || p.severalPolicies || p.personEnd || p.pastBirthday || !input.ageLimits) return null;
    const seen = new Map(p.documentIds.flatMap((id) => input.ageLimits!.get(id) ?? []).map((l) => [l.sentence.toLowerCase(), l]));
    const limit = ageLimitFor([...seen.values()], { relationship: input.relationship ?? null, age: ageOn(born, input.today) });
    return limit && (end == null || (ageOn(born, end) ?? 0) <= limit.age) ? limit.sentence : null;
  };
  // None for a policy printed as lapsed; and where two of its papers print the same payout differently, which one holds is not known.
  const payoutsOf = (p: PolicyDate) => {
    if (p.severalPolicies || p.lapsed) return [];
    const byDoc = p.documentIds.map((id) => [...(input.payouts?.get(id) ?? [])]).filter((l) => l.length);
    const named = (l: string) => l.toLowerCase().split(/[:\d$£€]/)[0].trim(), said = byDoc.map((ls) => new Set(ls.map((l) => l.toLowerCase())));
    if (byDoc.some((ls, i) => byDoc.some((others, j) => i !== j && ls.some((l) => !said[j].has(l.toLowerCase()) && others.some((o) => named(o) === named(l)))))) return [];
    return [...new Map(byDoc.flat().map((l) => [l.toLowerCase(), l])).values()];
  };
  const all: LifePolicy[] = shown.map((p) => {
    const docs = new Set(p.documentIds);
    const covers = input.covers.filter((c) => docs.has(c.documentId));
    // A renewal notice on file printing the next period is named beside the cover's own end, as Home names it ("renewal on
    // file to 14 Jan 2028"), while the old end has not passed (TE2 round 57 #1). It never carries the cover on to its end:
    // a notice asks for payment, so only a payment shows the renewal (TE2 round 86 #2: "Until 14 Jan 2028" from an unpaid
    // notice saying "Pay by 14/01/2027 to keep your cover"; Critic #1081).
    const onFile = p.state === "until" || p.state === "ends_soon" ? p.nextTerm ?? null : null;
    const end = p.state === "renewed" ? dayOf(p.renewal?.until ?? null) : dayOf(p.endsOn);
    const premiumDay = latest(covers.map((c) => c.premiumEndDate));
    const yearsOver = premiumDay == null && !p.severalPolicies ? p.documentIds.map((id) => input.premiumYearsOver?.get(id)).find((n) => !!n) : undefined;
    const terms = [...new Set(covers.map((c) => c.premiumTerm?.trim()).filter((t): t is string => !!t))];
    const maturityDay = latest(covers.map((c) => c.maturityDate));
    const values = input.values.filter((v) => docs.has(docOfCover.get(v.coverKey) ?? "") && (v.age != null || v.policyYear != null))
      .map((v): LifeValue => ({ benefit: v.benefit, amount: v.amount, currency: currencyOfValue(v), projected: v.kind === "projected", basis: v.kind === "projected" ? (v.basis ?? "illustrated") : null,
        age: v.age ?? null, policyYear: v.policyYear ?? null, rate: v.rate ?? null, repeatedAt: [...new Set((v.repeatedAt ?? []).filter((n) => Number.isInteger(n) && n > (v.policyYear ?? v.age ?? 0)))].sort((a, b) => a - b), repeatedAxis: v.policyYear != null ? "policy year" : "age", document: v.document, page: v.page }))
      .sort((a, b) => (a.policyYear ?? a.age ?? 0) - (b.policyYear ?? b.age ?? 0) || Number(a.projected) - Number(b.projected));
    return { key: p.key, name: p.name, insurer: p.insurer, state: p.state, endsOn: end != null ? isoOf(end) : null, endsText: end != null ? dayText(end) : null, // A plan printed for a year or less at a time (home, car, travel, a yearly health plan) ends a period, not a stage of
      // life: its end is said by date alone, with no age (TE2 round 66 #5: "Home and Contents · Until 2 Jun 2027 (age 40)").
      endAge: end != null && !p.periodTerm ? ageOn(born, end) : null, ...(p.startsText && end != null && p.state !== "renewed" ? { startsText: p.startsText } : {}), ...(onFile && end != null && dayOf(onFile.until) != null && dayOf(onFile.until)! > end ? { renewalOnFile: { untilText: onFile.untilText } } : {}), ...(end == null && p.lifeTerm ? { lifeTerm: p.lifeTerm } : {}), ...(end == null && !p.lifeTerm && p.renewsYearly ? { renewsYearly: p.renewsYearly } : {}), ...(end == null && p.lapsed ? { lapsed: p.lapsed } : {}),
      ...(p.personEnd ? { personEnd: p.personEnd } : {}),
      ...(limitOf(p, end) ? { ageLimit: limitOf(p, end)! } : {}),
      ...(p.endsWithJob ? { endsWithJob: p.endsWithJob } : {}), ...(p.pastBirthday ? { pastBirthday: p.pastBirthday } : {}), ...(p.changeBy ? { changeBy: p.changeBy } : {}), ...(p.continues ? { continues: p.continues } : {}), ...(p.endsEarly ? { endsEarly: p.endsEarly } : {}),
      premiumsEnd: premiumDay != null ? at(premiumDay) : null, premiumTerm: premiumDay == null && terms.length === 1 ? terms[0] : yearsOver ? `${yearsOver} years` : null, ...(yearsOver ? { premiumYearsOver: yearsOver } : {}), ...(premiumDay == null && !terms.length && !p.severalPolicies && once(p.documentIds) ? { paidOnce: true as const } : {}),
      ...(premiumDay == null && !p.severalPolicies && p.documentIds.some((id) => input.paidUp?.has(id)) ? { paidUp: true as const } : p.premiumsForLife && premiumDay == null && !terms.length ? { premiumsForLife: true as const } : {}),
      // Else its last printed date, when the page prints it as the maturity date (TE2 round 98 #2: no "Matures" row).
      matures: maturityDay != null ? at(maturityDay) : p.maturesOnEnd && end != null && p.state !== "renewed" ? at(end) : null, values, ...(payoutsOf(p).length ? { payouts: payoutsOf(p) } : {}) };
  });

  // A policy that prints no date, term or value says nothing about any stage: named once, not in every stage.
  const undated = (p: LifePolicy) => !p.endsOn && !p.lifeTerm && !p.renewsYearly && !p.lapsed && !p.premiumsEnd && !p.paidUp && !p.matures && !p.premiumTerm && !p.values.length && !p.payouts && !p.endsWithJob && p.state !== "renewed";
  const policies = all.filter((p) => !undated(p));
  const noDates = all.filter(undated).map((p) => p.name);
  const noDatesPay = all.filter(undated).flatMap((p) => { const ask = input.dates.find((d) => d.key === p.key)?.renewalPayBy; return ask ? [{ name: p.name, ...ask }] : []; });
  // The date may be on a page not on file, as Home says of the same policy (TE2 round 154 #3).
  const undatedKeys = new Set(all.filter(undated).map((p) => p.key));
  const noDatesPart = shown.flatMap((p) => (undatedKeys.has(p.key) && p.pagesOnFile ? [{ name: p.name, ...p.pagesOnFile }] : []));

  // A policy printed for one period of a year or less is renewed period by period: its end is not a stage boundary.
  // Only a plan that prints nothing beyond that period: one that also prints when premiums stop, when it matures, a premium
  // term or a value is a long plan printing its current policy year, and stays in the stages as before (Critic on PR 1109).
  const periodKeys = new Set(input.dates.filter((d) => d.periodTerm).map((d) => d.key)
    .filter((k) => { const p = policies.find((x) => x.key === k); return !!p && !p.premiumsEnd && !p.matures && !p.premiumTerm && !p.values.length; }));
  const staged = policies.filter((p) => !periodKeys.has(p.key));
  const periodOnly = policies.filter((p) => periodKeys.has(p.key)).map((p) => p.name);

  // Stage boundaries: each printed event still ahead (premiums stop, matures, cover ends).
  const events: (LifeEvent & { day: number })[] = [];
  for (const p of staged) {
    const add = (kind: LifeEvent["kind"], on: string | null) => {
      const day = dayOf(on);
      if (day != null && day > input.today) events.push({ kind, day, on: isoOf(day), onText: dayText(day), age: ageOn(born, day), policy: p.name, cover: null, page: null });
    };
    add("premiums_end", p.premiumsEnd?.on ?? null); add("matures", p.matures?.on ?? null); add("cover_ends", p.endsOn);
  }
  events.sort((a, b) => a.day - b.day);
  const bounds = [...new Set(events.map((e) => e.day))];
  const starts = [input.today, ...bounds];
  const endDay = (p: LifePolicy) => dayOf(p.endsOn);
  const stages: LifeStage[] = starts.map((from, i) => {
    const to = bounds[i] ?? null;
    const inPlace = staged.filter((p) => { const e = endDay(p); return (e != null && e > from) || (e == null && p.lifeTerm === "Whole life"); }).map((p) => p.name);
    const renewedNoEnd = i === 0 ? staged.filter((p) => endDay(p) == null && p.state === "renewed").map((p) => p.name) : [];
    const endNotPrinted = staged.filter((p) => endDay(p) == null && p.state !== "renewed" && !p.lifeTerm && !p.renewsYearly && !p.lapsed).map((p) => p.name);
    const paying = staged.filter((p) => { const d = dayOf(p.premiumsEnd?.on ?? null); return d != null && d > from && (endDay(p) == null || endDay(p)! > from); }).map((p) => p.name);
    return { from: at(from), to: to != null ? at(to) : null, inPlace, renewedNoEnd, endNotPrinted, paying,
      events: i === 0 ? [] : events.filter((e) => e.day === from).map(({ day: _day, ...e }) => e) };
  });
  return { age: ageOn(born, input.today), policies, periodOnly, noDates, noDatesPart, ...(noDatesPay.length ? { noDatesPay } : {}), stages,
    renewalDue: input.dates.filter((p) => p.state === "renewal_due" && !p.tripOver).map((p) => p.name),
    ...(input.dates.some((p) => p.tripOver) ? { tripsOver: input.dates.filter((p) => p.tripOver).map((p) => ({ name: p.name, endsText: p.endsText! })) } : {}),
    notRenewed: input.dates.filter((p) => p.state === "not_renewed").map((p) => p.name),
    /** Ended or matured, as the insurer's own page says (printed-ended.ts): not shown, and named once. */
    ended: input.dates.filter((p) => p.state === "ended").map((p) => ({ name: p.name, matured: !!p.endedPrinted?.matured, ...(p.endedPrinted ? { kind: endedKindOf(p.endedPrinted) } : {}), ...(p.personEnd ? { personEnd: p.personEnd } : {}) })),
    oneOff: input.dates.filter((p) => (p.state === "renewal_due" || p.state === "not_renewed") && !p.tripOver && (p.shortTerm || p.maturesOnEnd)).map((p) => p.name) };
}
