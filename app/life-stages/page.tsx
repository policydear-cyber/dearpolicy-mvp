"use client";
import { heldEndLine, type HeldEnd } from "@/lib/policies/held-for-others-line";
import { letterAskLine } from "@/lib/policies/lapse-notice-line";
import { rememberedPerson } from "@/components/device-memory";
import Link from "next/link";
import { headingAge } from "@/lib/family/age-words";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatMoney } from "@/lib/format/currency";
import type { LifeStages, LifePolicy, LifeStage, LifeValue } from "@/lib/policies/life-stages";
import { pastBirthdayLine, personEndLine, personEndNotShown } from "@/lib/policies/person-end-words";
import { endedWords } from "@/lib/policies/ended-card-line";
import { onlyPagesOnFile } from "@/lib/policies/premium-page-missing";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { listOfNames } from "@/lib/format/name-list";
import { useCanManageHousehold, useHouseholdRole } from "@/components/household-role";
import { UnreadUploadsLine, useUnreadUploads } from "@/components/unread-uploads";
import { personNotRead } from "@/lib/format/home-view";
import { readButNoDatesLine, readingDatesLine, moreBeingReadLine } from "@/lib/format/read-no-dates";
import { OLDEST_AGE, timelineEnd, datedCoverWords, timelineHow, timelineWorthDrawing } from "@/lib/policies/timeline-shown";

/** Life stages: one person's policies from now on, as their documents print them (lib/policies/life-stages.ts). A timeline
 * shows each policy to its printed end, when premiums stop and when it matures; a table shows what stays in place at each
 * stage; and each policy's values printed for an age or policy year are listed as printed, a projection always said to be
 * one. Nothing is added up or worked out. Members may view it. */
/** A coming maturity printed only on the insurer's notice (lib/policies/maturity-notice.ts): its date and its own payout lines. */
type Maturing = { name: string | null; insurer: string | null; on: string; onText: string; payout: string[] };
type Payload = LifeStages & { member: { id: string; name: string | null } | null; maturing?: Maturing[]; babyAge?: string; onFile?: number; notRead?: { count: number; failed: number; locked: number }; held?: HeldEnd[]; paidNow?: { documentId: string; title: string | null; sentence: string }[]; reading?: number; saidDied?: boolean; error?: string };

const DAY = 86_400_000;
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

function LifeStagesContent() {
  const asked = useSearchParams().get("member") ?? "";
  const [data, setData] = useState<Payload | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true; setData(null); setFailed(false);
    // With no person asked for, the person last chosen on Home on this device (TE2 round 97 #1); one that is no longer in
    // the household finds nobody, so the household's opening person is asked for instead.
    const last = asked ? "" : rememberedPerson() ?? "";
    const get = (member: string) => fetch(`/api/policies/life-stages${member ? `?member=${encodeURIComponent(member)}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))) as Promise<Payload>;
    get(asked || last).then((p) => (last && !p.member ? get("") : p))
      .then((p: Payload) => { if (live) setData(p); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [asked]);
  const name = data?.member?.name ?? "";
  // Adding people is the household owner's (components/household-role): a member is told who adds them (TE2 round 32).
  const canManage = useCanManageHousehold();
  const home = data?.member ? `/?familyMemberId=${encodeURIComponent(data.member.id)}` : "/";
  return <div className="page life-stages">
    <header className="page-header compact"><div>
      {/* With nobody shown the title is "Life stages" itself: no eyebrow saying it twice (TE2 round 32 #6). */}
      {name ? <div className="eyebrow">Life stages</div> : null}
      <h1>{name ? `${name}${headingAge(data?.age, data?.babyAge)}` : "Life stages"}</h1>
      <p className="lead">End dates, when premiums stop and maturity payouts, from your documents.</p>
    </div><div className="hero-actions"><Link href={home} className="button secondary">← Home</Link></div></header>
    {failed ? <div className="alert error" role="alert">DearPolicy couldn&rsquo;t load this page just now. Your documents are safe. Please refresh in a moment.</div>
      : !data ? <section className="section"><div className="empty-card" role="status">Loading life stages…</div></section>
      : !data.member ? <section className="section"><div className="empty-card" data-testid="life-stages-no-person">{asked ? <>This person isn&rsquo;t in your household. <Link href="/family" className="text-link">See who is in Family</Link></>
        // No person asked for and none found: the household has nobody in it yet (new-household score, 15 Dec).
        : canManage ? <>Add the people your policies cover in Family first. Each person&rsquo;s policy dates then show here. <Link href="/family" className="text-link">Open Family</Link></>
        : <>No one has been added to the household yet. Each person&rsquo;s policy dates show here once the household owner adds them.</>}</div></section>
      : <Body data={data} />}
  </div>;
}

function Body({ data }: { data: Payload }) {
  const { policies, stages, renewalDue, notRenewed, noDates } = data;
  const periodOnly = data.periodOnly ?? [];
  const oneOff = new Set(data.oneOff ?? []);
  const renewDue = renewalDue.filter((n) => !oneOff.has(n)), endedDue = renewalDue.filter((n) => oneOff.has(n));
  const notRenewedNames = notRenewed.filter((n) => !oneOff.has(n)), endedNames = notRenewed.filter((n) => oneOff.has(n));
  // Already named above as "Not shown": the card below never says nothing was found (TE2 on #1464).
  const namedAbove = renewalDue.length + notRenewed.length + (data.ended ?? []).length + (data.tripsOver ?? []).length > 0;
  const home = `/?familyMemberId=${encodeURIComponent(data.member!.id)}`;
  // Whole life, as printed, is a printed term: drawn to the edge, never "None of these policies prints an end" (TE2 on #1198).
  const anyDate = policies.some((p) => p.endsOn || p.premiumsEnd || p.matures || p.lifeTerm);
  const anyPaying = stages.some((s) => s.paying.length > 0);
  // Nothing on file for this person: an owner whose uploads were not read is told so, with the way to Documents,
  // not asked to upload as if nothing was (new-household score round 3, 15 Dec).
  const maturing = data.maturing ?? [];
  // Which of those have pages missing: the date may be on one of them (TE2 round 154 #3).
  const missingPages = (data.noDatesPart ?? []).map((x) => ` ${onlyPagesOnFile(x, noDates.length > 1 ? x.name : undefined).replace(/^o/, "O")}.`).join("")
    + (data.noDatesPay ?? []).map((x) => ` The renewal notice for ${x.name} asks for payment ${x.payBefore ? "before" : "by"} ${x.payByText}.`).join("");
  const nothingOnFile = !policies.length && !noDates.length && !renewalDue.length && !notRenewed.length && !(data.ended ?? []).length && !(data.tripsOver ?? []).length && !maturing.length;
  const role = useHouseholdRole();
  // A document of this person's is on file and could not be read: said as Home says it, never "No policies on file" (TE2 round 172 #2).
  const notRead = data.notRead ? personNotRead(data.member?.name ?? "This person", data.notRead.count, data.notRead.failed, data.notRead.locked, role !== "member", true) : null;
  const unread = useUnreadUploads(role !== null && nothingOnFile, { noneRead: true });
  return <>
    {/* A one-off cover (a single trip) is asked "Ended?", as on Home, never "Renewed?" (TE2 round 101 #3). */}
    {[renewDue, endedDue].map((names, i) => !!names.length && <div key={i} className="life-note warn" role="status">
      <strong>{i ? "Ended?" : "Renewed?"}</strong> The printed end date of {listOfNames(names)} has passed, so {names.length === 1 ? "it isn't" : "they aren't"} shown here. <Link href={`${home}#policy-dates`}>Answer under Policy dates on Home</Link>
    </div>)}
    {!!notRenewedNames.length && <p className="muted">Not shown: {listOfNames(notRenewedNames)}, which the household said wasn&rsquo;t renewed.</p>}
    {/* The insurer's own page says it ended or matured (TE2 round 107 #2). */}
    {(data.ended ?? []).map((e) => <p key={e.name} className="muted" data-testid="life-ended">{e.personEnd ? personEndNotShown(e.name, e.personEnd) : <>Not shown: {e.name}, which the insurer&rsquo;s letter says {endedWords(e.kind ?? (e.matured ? "matured" : "ended"))}.</>}</p>)}
    {(data.tripsOver ?? []).map((t) => <p key={`${t.name}|${t.endsText}`} className="muted" data-testid="life-trip-over">Not shown: {t.name}, which ended on {t.endsText}.</p>)}
    {!!endedNames.length && <p className="muted">Not shown: {listOfNames(endedNames)}, which the household said {endedNames.length === 1 ? "has" : "have"} ended.</p>}
    {data.saidDied && !!policies.length && <p className="muted" data-testid="life-said-died">A letter on file says {data.member!.name ?? "this person"} has died, so no ages or timeline are shown.</p>}
    {data.age == null && !data.saidDied && !!policies.length && <p className="muted">Add {data.member!.name ? `${data.member!.name}’s` : "a"} date of birth in <Link href="/family">Family</Link> to see ages here.</p>}
    {/* Several fold to one line, their names open on a tap (DC 15 Dec: "UI still looks very cluttered"); one stays a line. */}
    {/* With nothing else to show, the empty card below names them once (TE2 round 61 #5). */}
    {!!policies.length && noDates.length === 1 && <p className="muted">No end, premium or maturity date was found in {listOfNames(noDates)}, so it isn’t shown below.{missingPages}</p>}
    {!!policies.length && noDates.length > 1 && <details className="life-nodates" data-testid="life-nodates"><summary>{noDates.length} policies aren’t shown below</summary><p className="muted">No end, premium or maturity date was found in {listOfNames(noDates)}, so they aren’t shown below.{missingPages}</p></details>}
    {/* Beside the policies shown or named, others are still being read: said once, so the page is not read as complete (TE2 round 147 #4). */}
    {!!data.reading && (!!policies.length || !!noDates.length || !!maturing.length) && <p className="muted" data-testid="life-more-reading">{moreBeingReadLine(data.member!.name ?? "this person", data.reading)}</p>}
    {/* Money an insurer pays month by month, and the day it stops, as its letter says it (TE2 round 209 #3). */}
    {!!data.paidNow?.length && <section className="section life-section" aria-labelledby="life-paid-title" data-testid="life-paid-now">
      <h2 id="life-paid-title">Money from an insurer</h2>
      <ul className="life-policies">{data.paidNow.map((m) => <li key={m.documentId} className="life-policy"><p>{letterAskLine(m.title, m.sentence)}</p></li>)}</ul>
    </section>}
    {/* A maturity the insurer's notice prints, with no schedule on file that dates it (TE2 round 143 #1): as printed. */}
    {!!maturing.length && <section className="section life-section" aria-labelledby="life-maturing-title" data-testid="life-maturing">
      <h2 id="life-maturing-title">{maturing.length === 1 ? "Maturity notice" : "Maturity notices"}</h2>
      <ul className="life-policies">{maturing.map((m) => <li key={`${m.name}-${m.on}`} className="life-policy">
        <div className="life-policy-head"><strong>{m.name ?? "A policy"}</strong>{shownInsurer(m.insurer) ? <span className="muted">{shownInsurer(m.insurer)}</span> : null}</div>
        <p>Matures on {m.onText}, as the insurer&rsquo;s notice prints it.</p>
        {!!m.payout.length && <ul className="muted">{m.payout.map((line) => <li key={line}>&ldquo;{line}&rdquo;</li>)}</ul>}
      </li>)}</ul>
    </section>}
    {!policies.length ? maturing.length ? null : <section className="section"><div className="empty-card">{noDates.length ? <>No end, premium or maturity date was found in {listOfNames(noDates)}.{missingPages}</> : data.reading ? <span data-testid="life-still-reading">{namedAbove ? moreBeingReadLine(data.member!.name ?? "this person", data.reading) : readingDatesLine(data.member!.name ?? "This person", data.reading)}</span> : namedAbove ? <>No other policies to show for {data.member!.name ?? "this person"}.</> : data.onFile ? <span data-testid="life-read-no-dates">{readButNoDatesLine(data.member!.name ?? "This person", data.onFile)}</span> : notRead ? <span data-testid="life-not-read">{notRead.title} {notRead.step || (role === "member" ? "The household owner can see what to do on Documents." : "Documents shows what to do.")} <Link className="text-link" href="/policies">Open Documents</Link></span> : unread ? <UnreadUploadsLine count={unread} member={role === "member"}/> : role === null || unread === undefined ? <>No policies on file for {data.member!.name ?? "this person"} yet.</> : role === "member" ? <>No policies on file for {data.member!.name ?? "this person"} yet. The household owner can upload a policy schedule, and its dates show here.</> : <>No policies on file for {data.member!.name ?? "this person"} yet. <Link href="/policies">Upload a policy schedule</Link> to see its dates here.</>}</div></section> : <>
      {data.saidDied ? null : <>
      {/* Bars that all end within two years are slivers on a ten-year scale; the cards below give each date (TE2 round 81 #2). */}
      {(!anyDate || timelineWorthDrawing(policies, Date.now())) && <section className="section life-section" aria-labelledby="life-timeline-title">
        <h2 id="life-timeline-title">Timeline</h2>
        {anyDate ? <Timeline policies={policies} age={data.age} /> : <p className="muted">None of these policies prints an end, premium end or maturity date yet.</p>}
      </section>}
      {/* One policy: its card below says when its cover ends, when premiums stop and when it matures; a table of stages
          would only repeat that as "None" and "No change printed" (new-household score round 3, 15 Dec). */}
      {/* A plan printed for a year or less at a time is renewed or not each period: its end is no stage of life (TE2 round 62 #2). */}
      {policies.length - periodOnly.length > 1 && <section className="section life-section" aria-labelledby="life-stages-title">
        <h2 id="life-stages-title">At each stage</h2>
        <div className="life-table-wrap"><table className="life-table">
          {/* A Premiums column with no premium end printed in any stage only repeats "None" (TE2 round 48 #7). */}
          <thead><tr><th scope="col">Stage</th><th scope="col">Printed to end later</th>{anyPaying && <th scope="col">Premiums</th>}<th scope="col">What changes</th></tr></thead>
          <tbody>{stages.map((s, i) => <tr key={s.from.on}>
            <th scope="row">{stageLabel(s, i)}</th>
            <td data-label="Printed to end later">{s.inPlace.length ? s.inPlace.join(", ") : "None"}{s.renewedNoEnd.length ? <small>Renewed; new end date not printed: {s.renewedNoEnd.join(", ")}</small> : null}</td>
            {anyPaying && <td data-label="Premiums">{s.paying.length ? `Still being paid, by the end dates printed: ${s.paying.join(", ")}` : "None still being paid, by the end dates printed"}</td>}
            <td data-label="What changes">{s.events.length ? <ul>{s.events.map((e, j) => <li key={j}>{e.policy}: {e.kind === "premiums_end" ? "premiums stop" : e.kind === "matures" ? "matures" : "cover ends, as printed"}</li>)}</ul> : "No change printed"}</td>
          </tr>)}</tbody>
        </table></div>
        {!!periodOnly.length && <p className="muted" data-testid="life-period-only">{listOfNames(periodOnly)}: cover is for a year or less at a time, so {periodOnly.length === 1 ? "it isn’t" : "they aren’t"} placed in a stage.</p>}
        {!!stages[0]?.endNotPrinted.length && <p className="muted">End date not printed: {listOfNames(stages[0].endNotPrinted)}. {stages[0].endNotPrinted.length === 1 ? "It isn’t" : "They aren’t"} counted as ending in any stage.</p>}
      </section>}
      </>}
      <section className="section life-section" aria-labelledby="life-policies-title">
        <h2 id="life-policies-title">{policies.length > 1 ? "Each policy" : "Policy dates"}</h2>
        <ul className="life-policies">{policies.map((p) => <PolicyCard key={p.key} p={p} />)}</ul>
      </section>
    </>}
    {data.held?.map((h) => <p className="note" data-testid="life-held" key={h.name}>{heldEndLine(h, data.member!.name ?? "This person")}</p>)}
  </>;
}

/** A bar per policy from today to its printed end; premiums shown solid until they stop; a policy with no printed end is
 * drawn dashed to the edge, never as ending. The scale runs ten years at least, to the last printed date in a lifetime: an end
 * at age 155 would push every nearer date into a sliver (TE2 round 206 #4), so its bar runs to the edge and its day is in words. */
function Timeline({ policies, age }: { policies: LifePolicy[]; age: number | null }) {
  const now = Date.now();
  const dates = policies.flatMap((p) => [p.endsOn, p.premiumsEnd?.on, p.matures?.on]).filter((d): d is string => !!d).map(dayMs);
  const last = timelineEnd(dates, now, age);
  const pos = (ms: number) => `${Math.min(100, Math.max(0, ((ms - now) / (last - now)) * 100)).toFixed(2)}%`;
  const years = (last - now) / (365.25 * DAY), step = years > 40 ? 10 : 5;
  const ticks = Array.from({ length: Math.floor(years / step) + 1 }, (_, i) => i * step);
  // The same tests as the bars below, so the legend names exactly what is drawn.
  const drawn = {
    paying: policies.some((p) => p.premiumsEnd != null && dayMs(p.premiumsEnd.on) > now),
    // Only a whole-life term is cover running on; a benefit printed as paid for life says when it pays, not that cover runs.
    cover: policies.some((p) => p.endsOn != null || p.lifeTerm === "Whole life"),
    open: policies.some((p) => p.endsOn == null && p.lifeTerm !== "Whole life" && !p.lapsed),
    mark: policies.some((p) => p.matures != null && dayMs(p.matures.on) > now),
  };
  return <div className="life-timeline">
    {/* "Dashed" only when a dashed bar is drawn (TE2 round 81 #2). */}
    {!!timelineHow(drawn.open, age != null) && <p className="muted" data-testid="life-timeline-how">{timelineHow(drawn.open, age != null)}</p>}
    <ul>{policies.map((p) => {
      const end = p.endsOn ? dayMs(p.endsOn) : null, premium = p.premiumsEnd ? dayMs(p.premiumsEnd.on) : null, matures = p.matures ? dayMs(p.matures.on) : null;
      return <li key={p.key}>
        <span className="life-bar-name">{p.name}<small>{endWords(p)}</small></span>
        <span className="life-bar-track" aria-hidden="true">
          {/* A policy printed as lapsed draws no bar: a dashed one to the edge would read as cover still running (TE2 on PR 1224). */}
          {!(end == null && p.lapsed) && <span className={`life-bar${end == null && p.lifeTerm !== "Whole life" ? " open" : ""}`} style={{ width: end == null ? "100%" : pos(end) }} />}
          {premium != null && premium > now && <span className="life-bar paying" style={{ width: pos(Math.min(premium, end ?? premium)) }} />}
          {matures != null && matures > now && <span className="life-mark" style={{ left: pos(matures) }} />}
        </span>
      </li>;
    })}</ul>
    <div className="life-axis" aria-hidden="true">{ticks.map((t) => <span key={t} style={{ left: pos(now + t * 365.25 * DAY) }}>{age != null ? age + t : t === 0 ? "Now" : `+${t} yrs`}</span>)}</div>
    {/* Only the keys for what is drawn above: a legend naming premiums or maturity beside a lone cover bar reads as if
        they were missing from the chart (new-household score round 4, 15 Dec). */}
    <p className="life-legend" data-testid="life-legend">
      {drawn.paying && <><span className="life-key paying" />Premiums, as printed</>}
      {drawn.cover && <><span className="life-key" />Cover period, as printed</>}
      {drawn.open && <><span className="life-key open" />End not printed</>}
      {drawn.mark && <><span className="life-key mark" />Matures</>}
    </p>
  </div>;
}

function PolicyCard({ p }: { p: LifePolicy }) {
  return <li className="life-policy">
    <div className="life-policy-head"><strong>{p.name}</strong>{shownInsurer(p.insurer) ? <span className="muted">{shownInsurer(p.insurer)}</span> : null}</div>
    <dl>
      <div><dt>Cover</dt><dd>{endWords(p)}</dd></div>
      {/* With the cover's end printed and no premium end, premiums can't run past it: "End not printed" adds nothing there
          (TE2 round 48 #7: one-year and employer-paid policies). Without a cover end it stays. */}
      {(p.premiumsEnd || p.premiumTerm || (!p.endsOn && !p.lapsed)) && <div><dt>Premiums</dt><dd>{p.premiumsEnd ? `Stop ${p.premiumsEnd.onText}${p.premiumsEnd.age ? ` (age ${p.premiumsEnd.age})` : ""}` : p.paidUp ? "Paid up, as printed" : p.premiumYearsOver ? `Paid for ${p.premiumYearsOver} ${p.premiumYearsOver === 1 ? "year" : "years"}, now over` : p.premiumsForLife ? "Payable for life, as printed" : p.premiumTerm ? termWords(p.premiumTerm) : p.paidOnce ? "Paid once" : "End not printed"}</dd></div>}
      {p.matures && <div><dt>Matures</dt><dd>{p.matures.onText}{p.matures.age ? ` (age ${p.matures.age})` : ""}</dd></div>}
    </dl>
    {!!p.maturityNotice?.length && <div data-testid="life-maturity-notice"><p>The insurer&rsquo;s maturity notice says:</p><ul className="muted">{p.maturityNotice.map((line) => <li key={line}>&ldquo;{line}&rdquo;</li>)}</ul></div>}
    {p.personEnd && <p data-testid="life-person-end">{personEndLine(p.personEnd, p.endsOn)}</p>}
    {/* Where this person's cover stops by age, in the document's own words (TE2 round 156 #5). */}
    {p.ageLimit && <p data-testid="life-age-limit">Also printed: &ldquo;{p.ageLimit}&rdquo;</p>}
    {p.endsWithJob && <p data-testid="life-job-end">Also printed: &ldquo;{p.endsWithJob}&rdquo;</p>}
    {p.pastBirthday && <p data-testid="life-past-birthday">{pastBirthdayLine(p.pastBirthday)}</p>}
    {p.endsEarly && <p data-testid="life-ends-early">The insurer&rsquo;s letter says: &ldquo;{p.endsEarly}&rdquo;</p>}
    {p.continues && <p data-testid="life-continues">The insurer&rsquo;s letter says: &ldquo;{p.continues}&rdquo;</p>}
    {p.changeBy && <p data-testid="life-change-by">Also printed: &ldquo;{p.changeBy}&rdquo;</p>}
    {/* Cash printed as paid before maturity (TE2 round 169 #2): the schedule's own lines. */}
    {p.payouts?.length === 1 && <p data-testid="life-payouts">Also printed: &ldquo;{p.payouts[0]}&rdquo;</p>}
    {(p.payouts?.length ?? 0) > 1 && <div data-testid="life-payouts"><p>Also printed:</p><ul className="muted">{p.payouts!.map((line) => <li key={line}>&ldquo;{line}&rdquo;</li>)}</ul></div>}
    {!!p.values.length && <details className="life-values"><summary>Values the documents print ({p.values.length})</summary><div className="life-table-wrap"><table className="life-table values">
      <thead><tr><th scope="col">At</th><th scope="col">What</th><th scope="col">Amount</th><th scope="col">Source</th></tr></thead>
      <tbody>{p.values.map((v, i) => <tr key={i}><th scope="row">{atWords(v)}</th><td data-label="What">{v.benefit}</td>
        <td data-label="Amount"><b className="life-money">{formatMoney(v.amount, v.currency)}</b><small>{basisWords(v)}</small>{v.repeatedAt.length ? <small>Same amount printed again at {v.repeatedAxis} {v.repeatedAt.length > 6 ? `${v.repeatedAt.slice(0, 6).join(", ")} and ${v.repeatedAt.length - 6} more` : listOf(v.repeatedAt.map(String))}</small> : null}</td>
        <td data-label="Source">{v.document}, page {v.page}</td></tr>)}</tbody>
    </table></div></details>}
  </li>;
}

/** A term printed as a bare number has no unit on the page: it is said as printed, never as years or an age. */
function termWords(t: string): string {
  return /^\d+$/.test(t.trim()) ? `Term: ${t.trim()} (the document gives no unit)` : `Term as printed: ${t}`;
}
function endWords(p: LifePolicy): string {
  if (!p.endsOn && p.lapsed) return `${p.lapsed}, as printed`;
  if (!p.endsOn && p.lifeTerm) return `${p.lifeTerm}, as printed`;
  if (!p.endsOn && p.renewsYearly) return `${p.renewsYearly}, as printed`;
  if (!p.endsOn) return p.state === "renewed" ? "Renewed; new end date not printed" : "End not printed";
  return datedCoverWords(p);
}
function stageLabel(s: LifeStage, i: number): string {
  // A baby's own age is in the heading, in words: no "(age 0)" beside a date (TE2 round 150 #3).
  const at = (x: { onText: string; age: number | null }) => (x.age && x.age <= OLDEST_AGE ? `${x.onText} (age ${x.age})` : x.onText);
  const from = i === 0 ? "Now" : `From ${at(s.from)}`;
  return s.to ? `${from} to ${at(s.to)}` : i === 0 ? "From now" : from;
}
function atWords(v: LifeValue): string {
  return [v.age != null ? `Age ${v.age}` : null, v.policyYear != null ? `Policy year ${v.policyYear}` : null].filter(Boolean).join(" · ");
}
function basisWords(v: LifeValue): string {
  if (!v.projected) return "As printed";
  const rate = v.rate ? ` at ${v.rate} a year` : "";
  return v.basis === "non_guaranteed" ? `Projected${rate}, not guaranteed` : `From an illustration${rate}: not an amount held or payable`;
}
function listOf(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export default function LifeStagesPage() {
  return <Suspense fallback={<div className="page">Loading life stages…</div>}><LifeStagesContent /></Suspense>;
}
