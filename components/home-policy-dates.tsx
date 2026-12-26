"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { PolicyDate } from "@/lib/policies/policy-dates";
import { pastBirthdayLine, personEndLine } from "@/lib/policies/person-end-words";
import { undatedNames } from "@/lib/policies/undated-names";
import { useHouseholdRole } from "@/components/household-role";

/** Home's "Policy dates": when each of the person's policies ends, as its documents print it (lib/policies/policy-dates.ts).
 * A date that has passed asks for proof of renewal, never says the policy ended (DC 19 Nov: a renewal often comes with only
 * a receipt). The household's owner may answer "I didn't renew it" instead (DC 19 Nov), shown as their own statement with
 * Undo. A policy printing no end date says so; several share one line. Loads on its own, so the cards above never wait for it; shows nothing while
 * loading or if the list cannot be loaded. Only the household owner can add a document, so the upload button is offered
 * only once the server confirms the owner; a confirmed member is told the owner can upload the proof; until the role is
 * known neither is shown. `onChanged`: an answer moves the policy out of current cover, so Home reloads. */
/** What "End date not printed" means and what would change it (Live tester 12 Dec: the list had no meaning or next step).
 * It says only that no calendar date was found, which is also true of a policy printing "to age 99" or "lifetime" (Test
 * engineer #718): never that nothing is printed, that a policy has no end, is still in force, or runs for life. */
// Only the next step: the row's own "End date not printed" already says no date was found (TE2 round 87 #5).
const datesOf = (memberId: string) => fetch(`/api/policies/dates?member=${encodeURIComponent(memberId)}`);
/** Asked for beside the cards when Home opens on a person, so the list need not wait for them first (live check, 26 Dec: it
 * came seconds after them). Used once, by the list's first load, and only while it is fresh. */
const EARLY_MS = 20_000;
let early: { memberId: string; at: number; answer: Promise<Response | null> } | null = null;
export function askPolicyDatesEarly(memberId: string): void { early = { memberId, at: Date.now(), answer: datesOf(memberId).catch(() => null) }; }
/** Home has asked for its cards again: a list first shown by that answer (the first document has just been read) asks afresh. */
export function forgetEarlyDates(): void { early = null; }
async function takeEarly(memberId: string): Promise<Response | null> {
  const asked = early; early = null;
  return asked?.memberId === memberId && Date.now() - asked.at < EARLY_MS ? asked.answer : null;
}
const UNDATED_MEANING_ONE = "A schedule or renewal notice that prints the end date would show it here.";
const UNDATED_MEANING_MANY = "A schedule or renewal notice that prints their end dates would show them here.";

export function HomePolicyDates({ memberId, onChanged, saidDied = false }: { memberId?: string | null; onChanged?: () => void; /** A letter on file says they have died. */ saidDied?: boolean }) {
  const [list, setList] = useState<PolicyDate[] | null>(null);
  const [canAnswer, setCanAnswer] = useState(false);
  const role = useHouseholdRole(), canUpload = role === "owner";
  const [busy, setBusy] = useState(""), [error, setError] = useState("");
  const load = useCallback(async (live: () => boolean = () => true) => {
    if (!memberId) return;
    try {
      const r = (await takeEarly(memberId)) ?? await datesOf(memberId);
      const p = r.ok ? await r.json() : null;
      if (!live()) return;
      setList(Array.isArray(p?.policies) ? p.policies : []); setCanAnswer(p?.canAnswer === true);
    } catch { if (live()) setList([]); }
  }, [memberId]);
  useEffect(() => { let live = true; setList(null); setError(""); void load(() => live); return () => { live = false; }; }, [load]);
  async function answer(p: PolicyDate, notRenewed: boolean) {
    if (!memberId || !p.endsOn) return;
    setBusy(p.key); setError("");
    try {
      const r = await fetch("/api/policies/dates/not-renewed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ member: memberId, key: p.key, endsOn: p.endsOn, notRenewed }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof body.error === "string" ? body.error : "");
      await load(); onChanged?.();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "That didn't save. Please try again in a moment.");
      // A refused answer (another tab answered, or a receipt arrived): show the list as it now stands.
      await load().catch(() => undefined);
    }
    finally { setBusy(""); }
  }
  // Life stages sends a passed end date here to be answered ("#policy-dates"): once the list is on screen, go to it.
  const shown = !!list?.length;
  // Once: the hash is taken off the address after the jump, so switching person on Home does not jump here again.
  useEffect(() => {
    if (!shown || window.location.hash !== "#policy-dates") return;
    document.getElementById("policy-dates")?.scrollIntoView({ block: "start" });
    history.replaceState(history.state, "", window.location.pathname + window.location.search);
  }, [shown]);
  if (!list?.length) return null;
  // A policy printing its term in words ("Cover: whole life") is not one printing no date: it has its own row (TE2 round 74 #3).
  const noDate = (p: PolicyDate) => p.state === "no_date" && !p.lifeTerm && !p.renewsYearly && !p.lapsed && !p.pagesOnFile && !p.endsWithJob && !p.renewalPayBy;
  const undated = undatedNames(list.filter(noDate)), undatedCount = list.filter(noDate).length;
  return <section className="home-dates" id="policy-dates" data-testid="home-policy-dates" aria-labelledby="home-dates-title">
    <div className="home-dates-head"><h2 id="home-dates-title">Policy dates</h2><Link href={`/life-stages?member=${encodeURIComponent(memberId ?? "")}`} className="text-link">Life stages →</Link></div>
    {error && <p className="home-dates-error" role="alert">{error}</p>}
    <ul>{list.map((p, i) => noDate(p)
      // Policies printing no end date share one row, where the first of them stood: the same chip is not repeated per policy;
      // each name on its own line (a name may hold a comma or semicolon, so names are never joined into one sentence).
      ? (list.findIndex(noDate) === i && undatedCount > 1
        ? <li key="undated" className="home-date no_date" data-state="no_date" data-testid="home-dates-undated">
          <div className="home-date-head"><strong>{undatedCount} policies</strong><DateChip p={p} /></div>
          <ul className="home-dates-names">{undated.map((n) => <li key={n}>{n}</li>)}</ul>
          {/* What the chip means opens on a tap (DC 15 Dec: Home looked cluttered); which policies lack a date stays in view (Critic, PR 874). */}
          <details className="home-date-why"><summary>Why no date?</summary><p data-testid="home-dates-undated-meaning">{UNDATED_MEANING_MANY}</p></details>
        </li>
        : undatedCount > 1 ? null : <li key={p.key} className="home-date no_date" data-state="no_date"><div className="home-date-head"><strong>{p.name}</strong><DateChip p={p} /></div><details className="home-date-why"><summary>Why no date?</summary><p data-testid="home-dates-undated-meaning">{UNDATED_MEANING_ONE}</p></details></li>)
      : <li key={p.key} className={`home-date ${p.state}`} data-state={p.state}>
      <div className="home-date-head"><strong>{p.name}</strong><DateChip p={p} /></div>
      {/* No cover runs "until" a day for someone who has died: the date stays, as the policy prints it (TE2 round 207 #1). */}
      {saidDied && (p.state === "until" || p.state === "ends_soon") && p.endsText ? <p data-testid="home-date-printed-end">Printed end date: <b>{p.endsText}</b>.</p> : <DateLine p={p} owner={canAnswer} role={role} />}
      {p.personEnd && <p data-testid="home-date-person-end">{personEndLine(p.personEnd, p.endsOn)}</p>}
      {p.endsWithJob && <p data-testid="home-date-job-end">Also printed: &ldquo;{p.endsWithJob}&rdquo;</p>}
      {p.pastBirthday && <p data-testid="home-date-past-birthday">{pastBirthdayLine(p.pastBirthday)}</p>}
      {p.endsEarly && <p data-testid="home-date-ends-early">The insurer&rsquo;s letter says: &ldquo;{p.endsEarly}&rdquo;</p>}
      {p.continues && <p data-testid="home-date-continues">The insurer&rsquo;s letter says: &ldquo;{p.continues}&rdquo;</p>}
      {p.changeBy && <p data-testid="home-date-change-by">Also printed: &ldquo;{p.changeBy}&rdquo;</p>}
      {!!p.sooner.length && p.state !== "renewal_due" && p.state !== "not_renewed" && p.state !== "ended" && <small>{p.sooner.length === 1 ? "One cover ends sooner" : "Some covers end sooner"}: {p.sooner.map((s) => `${s.name} ${s.ended ? "was until" : "until"} ${s.endsText}${s.ended ? ", as printed" : ""}`).join("; ")}.</small>}
      {p.state === "renewal_due" && !p.tripOver && (canUpload || (canAnswer && !p.severalPolicies)) && <div className="home-date-actions">
        {canUpload && !p.maturesOnEnd && <Link href="/policies" className="button secondary compact" data-testid="home-dates-upload">{p.shortTerm ? "Upload the new certificate" : "Upload proof of renewal"}</Link>}
        {canAnswer && !p.severalPolicies && <button type="button" className="home-date-link" disabled={busy === p.key} onClick={() => void answer(p, true)}>{p.maturesOnEnd ? <>It has matured</> : p.shortTerm ? <>It has ended</> : <>I didn&rsquo;t renew it</>}</button>}
      </div>}
      {p.state === "not_renewed" && canAnswer && <div className="home-date-actions"><button type="button" className="home-date-link" disabled={busy === p.key} onClick={() => void answer(p, false)}>Undo</button></div>}
    </li>)}</ul>
  </section>;
}

/** "Only page 1 of 3 on file", "Only pages 1 and 2 of 4 on file": what is missing is the pages, not only a date (TE2 round 154 #2). */
export function pagesOnFileChip(part: { have: number[]; total: number }): string {
  const list = part.have.length === 1 ? String(part.have[0]) : `${part.have.slice(0, -1).join(", ")} and ${part.have[part.have.length - 1]}`;
  return `Only ${part.have.length === 1 ? "page" : "pages"} ${list} of ${part.total} on file`;
}

function DateChip({ p }: { p: PolicyDate }) {
  if (p.tripOver) return <span className="home-date-chip info" data-testid="home-date-trip-over">Ended</span>;
  if (p.state === "renewal_due") return <span className="home-date-chip warn">{p.maturesOnEnd ? "Matured?" : p.shortTerm ? "Ended?" : "Renewed?"}</span>;
  if (p.state === "renewed") return <span className="home-date-chip good">Renewed</span>;
  if (p.state === "no_date" && p.lapsed) return <span className="home-date-chip warn" data-testid="home-date-lapsed">{p.lapsed}, as printed</span>;
  if (p.state === "no_date" && p.lifeTerm) return <span className="home-date-chip info" data-testid="home-date-life-term">{p.lifeTerm}, as printed</span>;
  if (p.state === "no_date" && p.renewsYearly) return <span className="home-date-chip info" data-testid="home-date-renews-yearly">{p.renewsYearly}, as printed</span>;
  // Only some pages of its one document are on file: the date may be on another (TE2 round 93 #5).
  if (p.state === "no_date" && p.pagesOnFile) return <span className="home-date-chip unresolved" data-testid="home-date-pages-on-file">{pagesOnFileChip(p.pagesOnFile)}</span>;
  if (p.state === "no_date" && p.renewalPayBy) return <span className="home-date-chip warn" data-testid="home-date-renewal-notice">Renewal notice</span>;
  if (p.state === "no_date") return <span className="home-date-chip unresolved">End date not printed</span>;
  if (p.state === "not_renewed") return <span className="home-date-chip info">{p.maturesOnEnd ? "Matured" : p.shortTerm ? "Ended" : "Not renewed"}</span>;
  if (p.state === "ended") return <span className="home-date-chip info" data-testid="home-date-ended">{p.personEnd ? "Cover ended" : p.endedPrinted?.matured ? "Matured" : p.endedPrinted?.lapsed ? "Lapsed" : p.endedPrinted?.surrendered ? "Surrendered" : p.endedPrinted?.cancelled ? "Cancelled" : "Ended"}</span>;
  return null;
}

export function DateLine({ p, owner, role }: { p: PolicyDate; owner: boolean; role: "owner" | "member" | null }) {
  if (p.state === "no_date" && p.renewalPayBy) return <p data-testid="home-date-notice-pay-by">The renewal notice asks for payment {p.renewalPayBy.payBefore ? "before" : "by"} <b>{p.renewalPayBy.payByText}</b>.</p>;
  // One person's cover ended while the policy goes on: the letter's line under it says so, and nothing says the policy ended.
  if (p.state === "no_date" || (p.state === "ended" && p.personEnd)) return null;
  // A plan whose last date is printed as its maturity date matures then, so it is asked whether it matured, never whether
  // it was renewed; it stays shown as cover until the household answers (DC 31 Oct; TE2 round 107 #3).
  if (p.state === "renewal_due" && p.maturesOnEnd) return <p>Its maturity date, <b>{p.endsText}</b>, has passed, as printed.</p>;
  if (p.state === "not_renewed" && p.maturesOnEnd) return <p>{owner ? <>You said it has matured.</> : <>The household said it has matured.</>} Its maturity date was <b>{p.endsText}</b>, as printed, so it isn&rsquo;t shown as current cover.</p>;
  // A single trip's cover is not renewed: the household is asked whether it ended or was extended (TE2 round 53 #2).
  if (p.state === "renewal_due" && p.shortTerm) return <p>Cover was for <b>{p.startedText}</b> to <b>{p.endsText}</b>, as printed.{role === "owner" ? " If it was extended, upload the new certificate or receipt." : role === "member" ? " If it was extended, the household owner can upload the new certificate or receipt." : null}</p>;
  if (p.state === "not_renewed" && p.shortTerm) return <p>{owner ? <>You said it has ended.</> : <>The household said it has ended.</>} Cover was until <b>{p.endsText}</b>, as printed, so it isn&rsquo;t shown as current cover.</p>;
  // A renewal notice on file is named, never taken as the renewal itself: only a payment shows it was renewed (Critic #1081).
  if (p.state === "renewal_due" && p.nextTerm) return <p>Cover was until <b>{p.endsText}</b>, as printed. A renewal for <b>{p.nextTerm.fromText}</b> to <b>{p.nextTerm.untilText}</b> is on file.{p.nextTerm.payByText ? <> It asks for payment {p.nextTerm.payBefore ? "before" : "by"} <b>{p.nextTerm.payByText}</b>.</> : null}{role === "owner" ? " If you renewed it, upload the receipt." : role === "member" ? " If it was renewed, the household owner can upload the receipt." : null}</p>;
  // Its renewal notice is on file: never asked for again (TE2 round 195).
  if (p.state === "renewal_due" && p.renewalPayBy) return <p>Cover was until <b>{p.endsText}</b>, as printed. The renewal notice {p.renewalPayBy.passed ? "asked" : "asks"} for payment {p.renewalPayBy.payBefore ? "before" : "by"} <b>{p.renewalPayBy.payByText}</b>.{role === "owner" ? " If you renewed it, upload the receipt or new schedule." : role === "member" ? " If it was renewed, the household owner can upload the receipt or new schedule." : null}</p>;
  if (p.state === "renewal_due" && p.renewalPaymentOnFile) return <p>Cover was until <b>{p.endsText}</b>, as printed.{role === "owner" ? " If you renewed it, upload the new schedule." : role === "member" ? " If it was renewed, the household owner can upload the new schedule." : null}</p>;
  if (p.state === "renewal_due" && p.renewalNoticeOnFile) return <p>Cover was until <b>{p.endsText}</b>, as printed.{role === "owner" ? " If you renewed it, upload the receipt or new schedule." : role === "member" ? " If it was renewed, the household owner can upload the receipt or new schedule." : null}</p>;
  if (p.state === "renewal_due") return <p>Cover was until <b>{p.endsText}</b>, as printed.{role === "owner" ? " If you renewed it, upload the receipt, renewal notice or new schedule." : role === "member" ? " If it was renewed, the household owner can upload the receipt, renewal notice or new schedule." : null}</p>;
  // The insurer's own page says it ended or matured: quoted as printed, never the household's word (TE2 round 107 #2).
  // A cancelled policy's printed end date was never reached: only the letter is quoted (TE2 round 128).
  // So is a policy that prints no end date of its own (a maturity letter for it: TE2 on #1384 saw "Cover was until , as printed").
  if (p.state === "ended" && (p.endedPrinted?.cancelled || p.endedPrinted?.early || !p.endsText)) return <p data-testid="home-date-ended-line">The insurer&rsquo;s letter says: &ldquo;{p.endedPrinted?.sentences.join(" ")}&rdquo; So it isn&rsquo;t shown as current cover.</p>;
  if (p.state === "ended") return <p data-testid="home-date-ended-line">Cover was until <b>{p.endsText}</b>, as printed. The insurer&rsquo;s letter says: &ldquo;{p.endedPrinted?.sentences.join(" ")}&rdquo; So it isn&rsquo;t shown as current cover.</p>;
  if (p.state === "not_renewed") return <p>{owner ? <>You said you didn&rsquo;t renew it.</> : <>The household said it wasn&rsquo;t renewed.</>} Cover was until <b>{p.endsText}</b>, as printed, so it isn&rsquo;t shown as current cover.</p>;
  if (p.state === "renewed") return <p>Cover was until {p.endsText}. Renewed{p.renewal?.paidText ? <>: premium paid <b>{p.renewal.paidText}</b></> : null}{p.renewal?.untilText ? <> · cover until <b>{p.renewal.untilText}</b>, from the receipt</> : null}.</p>;
  const days = p.daysLeft ?? 0;
  // An endowment or savings plan whose last date is printed as its maturity date matures then (TE2 round 98 #2).
  if (p.maturesOnEnd) return <p>Matures on <b>{p.endsText}</b>, as printed{p.state === "ends_soon" ? (days === 0 ? " · today" : days === 1 ? " · tomorrow" : ` · in ${days} days`) : null}.</p>;
  return <p>{p.startsText ? <>Cover from <b>{p.startsText}</b> until <b>{p.endsText}</b></> : <>Cover until <b>{p.endsText}</b></>}{/* Cover still to start: a count of days to its end reads as days to its start (TE2 round 153 #2). */}{p.state === "ends_soon" && !p.startsText ? (days === 0 ? " · ends today" : days === 1 ? " · tomorrow" : ` · in ${days} days`) : null}{p.nextTerm?.payByText ? <>. The renewal notice asks for payment {p.nextTerm.payBefore ? "before" : "by"} <b>{p.nextTerm.payByText}</b>, for cover to <b>{p.nextTerm.untilText}</b>.</> : p.renewalPayBy ? <>. The renewal notice asks for payment {p.renewalPayBy.payBefore ? "before" : "by"} <b>{p.renewalPayBy.payByText}</b>.</> : p.nextTerm ? <> · renewal notice for cover to <b>{p.nextTerm.untilText}</b></> : null}</p>;
}
