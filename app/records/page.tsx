"use client";

import { askTwice } from "@/lib/format/ask-twice";
import { eachPaymentPeriod } from "@/lib/format/premium-each-payment";
import { oneOffPeriodWords } from "@/lib/format/one-off-period";
import { Icon } from "@/components/icons";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { useHouseholdRole } from "@/components/household-role";
import { UnreadUploadsLine, noPremiumConfirmedLine, notReadWords, readingPremiumLine, stillReadingUploadsLine, useUploadCounts } from "@/components/unread-uploads";
import { formatMoney } from "@/lib/format/currency";
import { premiumRowDetail } from "@/lib/format/premium-source";
import type { CountedPremium, CountedPremiums } from "@/lib/policies/counted-premiums";
import { asksToUpload, mayBeLockedUnowned, receiptsCanHelp } from "@/lib/policies/left-out-upload";
import { applicationPremiumLine, noPremiumInDocumentsLine, laterPremiumOnlyLine } from "@/lib/format/read-no-dates";
import { lockedUnownedLine, personNotRead } from "@/lib/format/home-view";
import { allFromMedisave, blockMoney, medisaveLine, personMedisaveLine, recordAmountsShown, type BlockMoney } from "@/lib/format/premium-medisave";
import { recordWhen, recordsNeedingStart, singaporeToday } from "@/lib/policies/record-when";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { endPassedLine, startsLaterLine } from "@/lib/policies/premium-end-words";
import { heldPremiumLine, type HeldPremium } from "@/lib/policies/held-for-others-line";
import { unlinkedPremiumLine } from "@/lib/policies/unlinked-premium-line";
import { nextOnRows } from "@/lib/policies/next-premium-line";
import { noteParts, partsWithoutTotal } from "@/lib/format/premium-note";
import { ownedForOthersLines, sharedElsewhereHeadline, heldOutsideLine, sharedWith, sharedWithLine } from "@/lib/policies/shared-premium-lines";

type RecordRow = { id: string; family_member_name: string | null; covered_names?: string | null; insurer: string | null; product_name: string | null; policy_number: string | null; amount: string; currency: string; frequency: string | null; payment_date: string | null; period_start: string | null; starts_on?: string | null; notes: string | null };
type Person = { id: string; display_name: string; relationship: string; premiums: CountedPremiums; notRead?: { count: number; locked: number; failed?: number }; read?: number; applications?: number; lapses?: string[] };

// A premium is shown in its record's currency only when the record states one; premiums in two currencies are never added.
// A row's figures in one style: "S$250/mo · S$3,000 / year", never "S$250.00/mo · S$3,000" (TE2 round 132 #3).
// and a person's rows, totals and MediSave lines in one style together (TE2 round 149 #2): `money` is the block's formatter.
const rowMoney=(i:CountedPremium,money:BlockMoney)=>money(i.currencyStated===false?null:i.currency);

// saidAbove: the person's line already says MediSave pays all of it, so no row repeats "All of the S$X a year is paid from
// MediSave" (TE2 round 141 #1).
function PremiumRow({ item, once, saidAbove, added, money }: { item: CountedPremium & { next?: string[] }; once?: boolean; saidAbove?: boolean; /** A total is shown above these rows. */ added?: boolean; money: BlockMoney }) {
  return <div className="premium-breakdown-row"><div className="payment-brand">{(shownInsurer(item.insurer)??"IN").slice(0,2).toUpperCase()}</div><div><strong>{item.product_name??shownInsurer(item.insurer)??"Insurance policy"}</strong><span>{premiumRowDetail(item)}</span>{!once&&!saidAbove&&medisaveLine(item,money)&&<span data-testid="premium-medisave">{medisaveLine(item,money)}</span>}{item.paidBy&&<span data-testid="premium-paid-by">{item.paidBy}</span>}{item.salaryShare&&<span data-testid="premium-salary-share">{item.salaryShare}</span>}{item.next?.map(line=><span data-testid="premium-next" key={line}>{line}</span>)}{item.premiumLetter&&<span data-testid="premium-letter">{item.premiumLetter}</span>}{!once&&item.endPassed&&<span data-testid="premium-end-passed">{endPassedLine(item.endPassed)}</span>}{!once&&item.startsLater&&<span data-testid="premium-starts-later">{startsLaterLine(item.startsLater,added===true)}</span>}</div>
    <div className="premium-breakdown-value">{once?<><strong>{rowMoney(item,money)(item.amount)}</strong><span data-testid="premium-once">{oneOffPeriodWords(item)?`paid once, ${oneOffPeriodWords(item)}`:"paid once"}</span></>:eachPaymentPeriod(item)?<><strong>{rowMoney(item,money)(item.total)}<small> {eachPaymentPeriod(item)}</small></strong><span>{rowMoney(item,money)(item.annual)} / year</span></>:<><strong>{rowMoney(item,money)(item.monthly)}<small>/mo</small></strong><span>{rowMoney(item,money)(item.annual)} / year</span></>}</div></div>;
}

// A premium paid monthly gives an exact monthly figure; one paid yearly, quarterly or half-yearly gives its year's
// premium spread over 12 months, and the total says so rather than present an average as a bill.
const paidMonthly=(i:CountedPremium)=>Math.abs(i.annual-i.total*12)<0.005;
/** A person whose monthly total spreads a yearly, half-yearly or quarterly premium over 12 months. */
const spreadsOverYear=(p:CountedPremiums)=>p.totals.length>0&&p.items.some(i=>i.currencyStated!==false&&!paidMonthly(i));

/** One of the page's large amounts. Its length is what lets a long one be set smaller instead of split (globals.css). */
const Figure=({children}:{children:string})=><strong style={{"--figure-length":children.length} as CSSProperties}>{children}</strong>;

/** Each person's total, the first thing under their name: per month and per year, one line per stated currency (premiums
 * in two currencies are never added), and "so far" while a policy's premium is still missing. */
function PersonTotal({ p, money }: { p: CountedPremiums; money: BlockMoney }) {
  // MediSave pays all of it: the figures are what MediSave pays, never a cash total to pay (TE2 round 108 #3).
  const label=allFromMedisave(p)?(p.complete?"Paid from MediSave":"Paid from MediSave so far"):p.complete?"Total":"Total so far";
  return <div className="premium-person-total">
    <div className="premium-person-figures">
      {/* Each currency's month and year figures in one style: "S$910" beside "S$10,920", never "S$910.00" (TE2 round 132 #3). */}
      <div><small>{label} each month</small>{p.totals.map(t=><Figure key={t.currency}>{money(t.currency)(t.monthly)}</Figure>)}</div>
      <div><small>{label} each year</small>{p.totals.map(t=><Figure key={t.currency}>{money(t.currency)(t.annual)}</Figure>)}</div>
    </div>
    {/* No "N premiums from your policy schedules": each card below names its source (TE2 round 30 #11). */}
    {/* How a yearly premium enters the monthly figure is said once for the page, not under each person (round 41 #4). */}
    {p.totals.length>1?<p>Each currency is totalled separately.</p>:null}
    {/* The total is not all cash: how much MediSave pays, once, beside it (TE2 on #1206). */}
    {personMedisaveLine(p,money)&&<p data-testid="premium-total-medisave">{personMedisaveLine(p,money)}</p>}
  </div>;
}

function LeftOutNote({ note, total, elsewhere }: { note: string; total: boolean; elsewhere?: string }) {
  // Folded (DC 15 Dec: "UI still looks very cluttered"): the heading says a total leaves something out; which and why open on a tap.
  return <details className="premium-left-out" data-testid="premium-left-out">
    <summary className="premium-left-out-title"><Icon name="receipt"/>{total?"Not counted in the total":"Premiums left out"}</summary>
    <ul>{(total?noteParts(note,elsewhere):partsWithoutTotal(noteParts(note,elsewhere))).map((x, i) => <li key={i}>{x.lead}{x.names ? <strong>{x.names}</strong> : null}{x.rest}</li>)}</ul>
  </details>;
}

/** A person with no premium on file (nothing counted, nothing paid once, not paid under another person's policy). */
const noPremium=(p:CountedPremiums)=>!p.items.length&&!p.oneOff.length&&!(p.countedElsewhere?.length&&!p.missing.length);

function PersonPremiums({ person, step, people, unownedLocked }: { person: Person; step: "owner" | "member" | null; people: Person[]; unownedLocked: number }) {
  // The next premium of a counted policy is on that policy's row, never only inside the fold (TE2 round 159 #2).
  const p=nextOnRows(person.premiums);
  const money=blockMoney(p);
  // A premium that also covers other people (a shared certificate) is counted once, here: the line says so (TE2 round 21).
  const shared=p.totals.length?sharedWithLine(sharedWith(person,people)):null;
  const heldOutside=p.totals.length?heldOutsideLine(p.items.filter(i=>i.currencyStated)):null;
  // The headline "Shares a premium counted in X's total" already says where it is counted: the folded note does not say it
  // again (TE2 round 50 #3). It leads also when one of their own policies prints no premium, so a person on someone else's
  // plan is not told only "Upload a policy schedule" (TE2 round 51 #1).
  const sharedHeadline=!p.totals.length&&!p.items.length&&!!p.countedElsewhere?.length&&(!p.missing.length||(!p.oneOff.length&&!p.employerPaidLine));
  const leftOutOnly=!sharedHeadline&&!!p.note&&!p.items.length&&!(p.countedElsewhere?.length&&!p.missing.length)&&!p.oneOff.length&&!p.employerPaidLine;
  // No premium for now is on file, only one that starts after today: said, so the folded note's later premium never reads as all there is (TE2 round 138 #1).
  const laterOnly=leftOutOnly&&p.laterOnly===true;
  const note=sharedHeadline&&p.elsewhereNote&&p.note?p.note.replace(p.elsewhereNote,"").trim()||null:p.note;
  // Every unread document of theirs waits only for its password: that is the step, not another upload (TE2 round 60 #3).
  const waitsForPassword=person.notRead&&person.notRead.locked>=person.notRead.count?personNotRead(person.display_name,person.notRead.count,person.notRead.locked,person.notRead.locked,step==="owner"):null;
  // All they have on file could not be read: said beside the name, with where the next step is, not only "Upload a policy
  // schedule" (TE2 round 179 #1). Documents gives each file's own step.
  const couldNotRead=person.notRead&&!waitsForPassword&&!person.read&&(person.notRead.failed??0)>=person.notRead.count?personNotRead(person.display_name,person.notRead.count,person.notRead.failed??0,person.notRead.locked,step==="owner",true):null;
  const noteShown=!!note&&!(p.employerPaidLine&&!p.totals.length);
  // Nothing of theirs on file while a PDF uploaded for no one waits for its password: it may be theirs, as Home says (TE2 round 81 #4).
  const lockedUnowned=mayBeLockedUnowned(person)?lockedUnownedLine(person.display_name,unownedLocked,step==="owner"):null;
  // Their only papers that could print a premium are applications whose cover has not started: said once, no upload ask (TE2 round 121 #3).
  const applicationOnly=asksToUpload(p)&&!!person.applications&&!person.notRead?.count&&!p.reading;
  const uploadRow=asksToUpload(p)&&!applicationOnly?(p.reading?<div className="empty-row" data-testid="premium-still-reading">{readingPremiumLine(person.display_name,p.reading)}</div>:lockedUnowned?<div className="empty-row" data-testid="premium-locked-unowned">{lockedUnowned.text} {lockedUnowned.step}{step==="owner"?<> <Link href="/policies" className="text-link">Open Documents</Link></>:null}</div>:waitsForPassword?<div className="empty-row" data-testid="premium-needs-password">{waitsForPassword.title} {waitsForPassword.step}</div>:couldNotRead?<div className="empty-row" data-testid="premium-not-read">{couldNotRead.title}{step==="owner"?<> <Link href="/policies" className="text-link">Open Documents</Link></>:" The household owner can open it on Documents."}</div>:<div className="empty-row" data-testid="no-premium-on-file">{step==="owner"?<>Upload a policy schedule, renewal notice or receipt on <Link href="/policies" className="text-link">Documents</Link>.</>:<>The household owner can upload a policy schedule, renewal notice or receipt.</>}</div>):null;
  // A premium not received, with the day the policy ends without it, as Home says it (TE2 round 174 #2).
  const lapses=person.lapses?.map(line=><p className="note premium-cost-line" data-testid="premium-lapses" key={line}>{line}</p>);
  // Nothing of their own on file at all, but a premium under someone else prints them as its policy owner or payer: that
  // is said, in place of "No premium found yet. Upload a policy schedule…" (TE2 round 147 #2).
  const owned=mayBeLockedUnowned(person)&&!lockedUnowned&&!p.reading&&!person.applications?ownedForOthersLines(person,people):[];
  if(owned.length) return <section className="section premium-breakdown-panel">
    <div className="section-heading"><div><h2>{person.display_name}</h2>
      {lapses}
      {owned.map(line=><p className="note premium-cost-line" data-testid="premium-owned-for-others" key={line}>{line}</p>)}</div></div>
  </section>;
  return <section className="section premium-breakdown-panel">
    <div className="section-heading"><div><h2>{person.display_name}</h2>
      {/* Premiums left out with a reason get no line here: "Not counted in the total" right below says it (TE2 round 44 #4). */}
      {lapses}
      {laterOnly&&<p className="note premium-cost-line" data-testid="premium-later-only">{laterPremiumOnlyLine(person.display_name)}</p>}
      {!p.totals.length&&!leftOutOnly&&<p className="note premium-cost-line">{p.items.length?"These premiums are not added up: none of them says which currency it is in.":sharedHeadline?sharedElsewhereHeadline(person.display_name,p.countedElsewhere!,p.missing.length>0||p.oneOff.length>0):p.oneOff.length?"No monthly or yearly total: "+(p.oneOff.length===1?"the premium below is":"the premiums below are")+" paid once.":p.employerPaidLine?p.employerPaidLine:applicationOnly?applicationPremiumLine(person.display_name,person.applications!):person.read&&asksToUpload(p)&&!p.reading?noPremiumInDocumentsLine(person.display_name,person.read):"No premium found yet."}</p>}</div></div>
    {p.totals.length>0&&<PersonTotal p={p} money={money}/>}
    {shared&&<p className="note" data-testid="premium-shared-with">{shared}</p>}
    {heldOutside&&<p className="note" data-testid="premium-held-outside">{heldOutside}</p>}
    {p.paidByOthersLine&&<p className="note" data-testid="premium-paid-by-others">{p.paidByOthersLine}</p>}
    <div className="premium-breakdown-list">
      {p.items.map(i=><PremiumRow item={i} saidAbove={allFromMedisave(p)&&p.complete===true} added={p.totals.length>0} money={money} key={i.id}/>)}
      {p.oneOff.map(i=><PremiumRow item={i} once money={money} key={i.id}/>)}
      {/* No upload is asked for a premium that is on file but left out (lapsed, employer-paid, two documents that disagree): the note says why (TE2, PR 1017). */}
      {!noteShown&&step&&uploadRow}
    </div>
    {/* An employer-paid premium said in the line above is not said again, folded, below (TE2 round 40 #5). */}
    {noteShown&&<LeftOutNote note={note} total={p.totals.length>0} elsewhere={p.elsewhereNote}/>}
    {/* After the note that says which policy is left out and why: the specific line first, then the step (TE2 round 79 #5). */}
    {noteShown&&step&&uploadRow}
  </section>;
}

export default function RecordsPage() {
  const today = singaporeToday();
  const [records,setRecords] = useState<RecordRow[]|null>(null); const [failed,setFailed] = useState(false);
  // Several records of one policy (its yearly schedules) say their start, so last year's never reads as current (TE2 round 113 #1).
  const datedRecords = recordsNeedingStart(records ?? []);
  const [people,setPeople] = useState<Person[]|null>(null); const [unownedLocked,setUnownedLocked] = useState(0); const [unlinked,setUnlinked] = useState<string[]>([]); const [held,setHeld] = useState<HeldPremium[]>([]); const [peopleFailed,setPeopleFailed] = useState(false);
  // Only the household owner can add a document, so only a confirmed owner is told to upload one: a confirmed member is
  // told the owner can, and until the role is known the page says neither.
  const role = useHouseholdRole(), isOwner = role === "owner";
  // A person whose documents print a premium that isn't counted (a note says why) or a policy still missing one is not
  // "nothing found": they keep their own section and its note (Test engineer, PR 836).
  // A record whose currency the premiums above resolved (its page's printed currency, or the household's when it prints
  // none) shows that currency here too, never "(currency unknown)" beside the same premium counted above (TE2 #966).
  const shownCurrency = new Map<string, string>((people ?? []).flatMap((person) => [...person.premiums.items, ...person.premiums.oneOff].filter((i) => i.currencyStated !== false).map((i) => [i.id, i.currency] as [string, string])));
  // Records left out of the total (paid up, lapsed) keep the currency the summary resolved for them too (TE2 on PR 1300).
  for (const person of people ?? []) for (const [id, c] of Object.entries(person.premiums.recordCurrencies ?? {})) if (!shownCurrency.has(id)) shownCurrency.set(id, c);
  const recordAmounts = recordAmountsShown((records ?? []).map((r) => ({ id: r.id, amount: r.amount, currency: shownCurrency.get(r.id) ?? r.currency })), (people ?? []).map((person) => person.premiums));
  const allEmpty = !!people?.length && people.every((person) => noPremium(person.premiums) && !person.premiums.note && !person.premiums.missing.length);
  // An owner whose uploads were not read is told so, with the way to Documents, not asked to upload as if nothing was (new-household score round 3).
  // Asked once the premiums have loaded, empty or not: a total shown while an upload is unread may leave out a premium in it,
  // and the page says so (new-household score round 10, 15 Dec).
  const counts = useUploadCounts(role !== null && (!!people || peopleFailed));
  const unread = counts === undefined || counts === null ? counts : counts.unread;
  // Documents were read and none of them confirmed a premium: said so, never "nothing shows here" because of the unread
  // ones, and never an upload ask (TE2 round 78 #3).
  const readDocs = counts?.read ?? 0;
  // Uploads still being read, with none read or left unread: said so, never an upload ask (TE2 round 109 #2).
  // Counts uploads being read, or policies whose every document is (the server's reading count, TE2 on #1288).
  const heldReading = (people ?? []).reduce((n, person) => n + (person.premiums.reading ?? 0), 0);
  const readingDocs = (counts?.reading ?? 0) || heldReading;
  // The premiums are added up on the server, which takes longer for a household with many documents: after a few seconds the
  // page says it is still working, so a long wait never looks frozen (Live tester 28 Nov: a blank wait of 14 seconds).
  const [slow,setSlow] = useState(false);
  useEffect(()=>{ const t=setTimeout(()=>setSlow(true),4000); return ()=>clearTimeout(t); },[]);

  // Nothing is said about payments until they have loaded: "No payments found yet" before the list arrives is wrong.
  useEffect(()=>{
    void askTwice("/api/premiums/summary").then((x)=>x.json()).then((r)=>{setPeople(r.people ?? []);setUnownedLocked(Number(r.unownedLocked)||0);setUnlinked(r.unlinked ?? []);setHeld(r.held ?? []);}).catch(()=>setPeopleFailed(true));
    void fetch("/api/premiums").then((x)=>{ if(!x.ok) throw new Error(); return x.json(); }).then((r)=>setRecords(r.records ?? [])).catch(()=>setFailed(true));
  },[]);

  return (
    <div className="page">
      <header className="page-header compact"><div><h1><span className="title-icon"><Icon name="payments"/></span>Premiums</h1><p className="lead">What each person&apos;s cover costs.</p></div></header>
      {peopleFailed && <div className="alert error" role="alert">What your cover costs could not be loaded. Please refresh the page in a moment.</div>}
      {!people && !peopleFailed && <div className="empty-card" role="status">Loading what your cover costs…{slow?" Still working. This is taking longer than usual.":""}</div>}
      {!allEmpty&&people?.map((person)=><PersonPremiums person={person} step={role} people={people} unownedLocked={unownedLocked} key={person.id}/>)}
      {/* Said once for the page, not under each person with a premium paid once (TE2 round 53 #4). A person whose only
          premiums are paid once is told so in their own line ("No monthly or yearly total: …"), so the page note is for a
          one-off listed beside premiums that are counted (TE2 round 86 #4: two lines saying the same). */}
      {!allEmpty&&people?.some(person=>person.premiums.oneOff.length>0&&(person.premiums.totals.length>0||person.premiums.items.length>0||!!person.premiums.countedElsewhere?.length))&&<p className="note" data-testid="premiums-once-note">A premium paid once is listed but not counted in the monthly or yearly cost.</p>}
      {!allEmpty&&people?.some(person=>spreadsOverYear(person.premiums))&&<p className="note" data-testid="premiums-spread-note">Premiums not paid monthly are spread over 12 months in the monthly total.</p>}
      {/* Nobody has a premium on file yet (a new household): the next step is said once, not under each person. */}
      {/* Nobody has a premium on file yet (a new household): one card says so and gives the next step once, instead of a
          heading per person each saying "No premium found yet." (Live sweep, 15 Dec). Never says anyone has no cover. */}
      {allEmpty&&<div className="empty-card premiums-nothing-yet" data-testid="no-premiums-yet"><span className="nothing-yet-slot" aria-hidden="true"><Icon name="payments"/></span><strong>No premium found yet{people!.length>1?" for anyone in your household":` for ${people![0].display_name}`}.</strong>
        {/* The next step waits for the unread count, like the button below, so it never says "Upload…" and then swaps (Test engineer, PR 848). */}
        {role&&unread!==undefined&&<p data-testid="no-premiums-next-step">{heldReading?<span data-testid="premiums-still-reading">{stillReadingUploadsLine(readingDocs,!isOwner)}</span>:readDocs?noPremiumConfirmedLine(readDocs,unread??0,!isOwner,counts?.locked??unread??0):unread?<UnreadUploadsLine count={unread} member={!isOwner}/>:readingDocs?<span data-testid="premiums-still-reading">{stillReadingUploadsLine(readingDocs,!isOwner)}</span>:role==="owner"?<>Upload a policy schedule, renewal notice or receipt, and what each person&rsquo;s cover costs is listed here.</>:<>The household owner can upload a policy schedule, renewal notice or receipt, and what each person&rsquo;s cover costs is listed here.</>}</p>}
        {isOwner&&unread!==undefined&&!unread&&!readDocs&&!readingDocs&&<Link href="/policies" className="button primary"><Icon name="upload"/>Upload a document</Link>}</div>}
      {/* Said once for the page, not under each person: what the household can do about a premium a total leaves out (Live tester 12 Dec: the notes gave no next step). */}
      {!allEmpty&&!!people?.length&&!!unread&&<p className="note" data-testid="premiums-unread-note">{unread===1?`One of ${isOwner?"your":"the household’s"} uploads`:`${unread} of ${isOwner?"your":"the household’s"} uploads`} {notReadWords(unread,counts?.locked??unread)}, so a premium in {unread===1?"it":"them"} isn’t counted here. {isOwner?<>Documents shows what to do for {unread===1?"it":"each one"}. <Link href="/policies" className="text-link">Open Documents</Link></>:<>The household owner can see what to do on Documents.</>}</p>}
      {/* A policy linked to no one has its premium in no person's total: named here, with where to say whose it is (TE2 round 176 #5). */}
      {!!unlinked.length&&<p className="note" data-testid="premiums-unlinked">{unlinkedPremiumLine(unlinked)} {isOwner?<>Say whose {unlinked.length===1?"it is":"they are"} on <Link href="/policies" className="text-link">Documents</Link>.</>:<>The household owner can say whose {unlinked.length===1?"it is":"they are"}.</>}</p>}
      {/* A policy one of the family holds for someone outside it, such as a helper's (TE2 round 203 #3). */}
      {held.map((h)=><p className="note" data-testid="premiums-held" key={h.name}>{heldPremiumLine(h)}{h.open&&(isOwner?<> Say whose it is on <Link href="/policies" className="text-link">Documents</Link>.</>:<> The household owner can say whose it is.</>)}</p>)}
      {/* Not when every premium an upload can get counted already has its own "Upload a policy schedule…" row under its person:
          the same advice three times on one page (TE2 round 51 #3). */}
      {isOwner&&!allEmpty&&people?.some((person)=>person.premiums?.uploadCanHelp===true&&!asksToUpload(person.premiums))&&<p className="note" data-testid="left-out-next-step">To have a premium that is left out counted, upload a document that prints its amount and how often it is paid, such as the latest renewal notice or receipt, on <Link href="/policies" className="text-link">Documents</Link>.</p>}
      {people && !people.length && <div className="empty-card" data-testid="no-people">{role==="owner"?<>Add the people your policies cover in <Link href="/family" className="text-link">Family</Link> first, then upload their documents.</>:<>No one has been added to this household yet.{role==="member"?" The household owner adds people and uploads their documents.":null}</>}</div>}
      {/* Payment records wait until the premiums above have loaded (or failed): they arrive after the page does and would push this section down (Live tester, 26 Nov: layout shift 0.48 on Records). */}
      {/* Not when the card above already says no premium was found for anyone, or that no one has been added yet, and there
          are no records either: the same empty state twice (TE2 round 88 #4). */}
      {(people||peopleFailed)&&!((allEmpty||people?.length===0)&&records&&!records.length)&&<section className="section">
        {/* Folded when there are records (DC 15 Dec: cluttered): each premium is already listed above under its person; the
            records open on a tap. Loading, failure and "none yet" stay in view. */}
        {records&&records.length>0?<details className="payment-records" data-testid="payment-records">
        <summary className="section-heading"><div className="icon-heading"><span className="title-icon"><Icon name="receipt"/></span><h2>Payment records</h2><span className="payment-records-count">{records.length} {records.length===1?"record":"records"}</span></div></summary>
        <div className="payment-list">
          {records.map((r)=><div className="payment-row" key={r.id}><div className="payment-brand">{(shownInsurer(r.insurer)??"IN").slice(0,2).toUpperCase()}</div><div className="payment-main"><strong>{r.product_name??shownInsurer(r.insurer)??"Insurance payment"}</strong><span>{/* A record linked to no one person (a family plan's one premium) names the people its document covers (TE2 round 63 #4). */}{[r.family_member_name??r.covered_names,r.policy_number].filter(Boolean).join(" · ")}</span></div><div className="payment-amount"><strong>{recordAmounts.get(r.id)}</strong><span data-testid="payment-frequency">{recordWhen(r,today,datedRecords.has(r.id))}</span></div></div>)}
        </div>
        </details>:<div className="section-heading"><div><div className="icon-heading"><span className="title-icon"><Icon name="receipt"/></span><h2>Payment records</h2></div></div></div>}
        <div className="payment-list">
          {failed && <div className="alert error" role="alert">Your payments could not be loaded. Please refresh the page in a moment.</div>}
          {!records && !failed && <div className="empty-card" role="status">Loading your payments…</div>}
          {/* No upload ask here when the card above already gives it (TE2 round 44 #4). */}
          {records && !records.length && <div className="empty-card">No payment records yet.{unread||unread===undefined||allEmpty||readingDocs||(people&&!receiptsCanHelp(people))?null:role==="owner"?<> Upload the latest receipt or renewal notice from an insurer on <Link href="/policies" className="text-link">Documents</Link>.</>:role==="member"?" The household owner can upload the latest receipt or renewal notice from an insurer.":null}</div>}
        </div>
      </section>}
    </div>
  );
}
