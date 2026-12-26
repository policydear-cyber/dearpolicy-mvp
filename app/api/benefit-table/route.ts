import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { appDb, benefitTableLive, queueStoredImageChecks, queueUnfinishedFigureChecks, requeueStuckTableReadings } from "@/lib/benefit-table/app";
import { pagesOnFileNotes } from "@/lib/policies/pages-on-file";
import { figureText } from "@/lib/benefit-table/assemble";
import { holdReason, tableFor } from "@/lib/benefit-table/service";
import { scheduleRequestDrain } from "@/lib/jobs/request-drain";
import { malwareScanningIntentionallyDisabled } from "@/lib/scanning/adapter";
import { distinctDocumentNames,documentName } from "@/lib/policies/document-name";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { scheduleLinesFor } from "@/lib/ledger/schedule-lines";
import { readingFor, STILL_READING } from "@/lib/benefit-table/person-reading";
import { readingLinksSql } from "@/lib/benefit-table/person-reading-sql";
import { premiumsEndedDocuments } from "@/lib/policies/premium-summary";
import { unreadPagesByDocument } from "@/lib/policies/unread-pages";
import { paidToOtherNotes } from "@/lib/policies/paid-to-other";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { nameToCheckNotes } from "@/lib/policies/name-to-check-notes";
import { limitLeftNotes } from "@/lib/policies/limit-left";
import { numbersOnOtherPapers } from "@/lib/policies/letter-person";
import { termsLetters } from "@/lib/policies/terms-letter";
import { coverStartDays } from "@/lib/coverage/start-notes";
import { policyLoanNotes } from "@/lib/policies/policy-loan";
import { bonusStatements } from "@/lib/policies/bonus-statement";
import { endedTripsOf } from "@/lib/policies/trips-over";
import { notRenewedByPerson } from "@/lib/policies/policy-dates-load";
import { readingCacheReady } from "@/lib/policies/read-failures";
/** Roles of documents that set out terms and never name whose cover it is (Coverage empty state, round 28). */
const TERMS_ROLES=new Set(["policy_wording","product_summary","scheme_terms"]);
const NO_COVER_PAPER=new Set([...NO_COVER_READING_ROLES,"claim_receipt","claim_form"]);
/** A paper that holds no cover; never an annual statement that prints a person's own cover (lib/documents/messy.ts, TE2 round 59 #2). */
const noCoverPaper=(f:{document_role:string|null;holds_cover?:true})=>NO_COVER_PAPER.has(f.document_role??"")&&!f.holds_cover;

export const runtime="nodejs";
export const ROUTE_AUTH = "household-member" as const;

/** Each person's benefit table (lib/benefit-table), assembled from the stored readings, links and confirmations on every
 * request. Switched off, or before its tables are applied, it answers {enabled:false} and Coverage shows the old view. */
export async function GET(request:NextRequest){
  try{
    const ctx=await requireHouseholdContext(request),accountId=ctx.householdId;
    if(!(await benefitTableLive(accountId)))return NextResponse.json({enabled:false});
    // A carried reading or link run whose run died is queued again (bounded, later each time; no part is paid for twice).
    await requeueStuckTableReadings(accountId).catch(()=>0);
    // Page-image check on (off by default): a document read before it was switched on is queued for its check, without
    // being read again; until then its figures show as still being checked. Off, this does nothing.
    const imageChecks=await queueStoredImageChecks(accountId).catch(()=>0);
    const {table,documents,links,figureChecks}=await tableFor(appDb,accountId);
    // A document still being read (a long reading's next run, or the run that links its sections) goes on now, after this
    // response, rather than waiting for another page or the daily run (lib/jobs/request-drain.ts: bounded, throttled).
    // A figure still being checked in a reading whose check has already run (a figure a later version recognises, or a
    // check that died) gets its check now, without the document being read again; never left "still being checked".
    const unfinished=await queueUnfinishedFigureChecks(accountId,(figureChecks??[]).filter(f=>f.status==="checking").map(f=>f.documentId)).catch(()=>0);
    if(imageChecks>0||unfinished>0||documents.some(d=>d.state==="waiting"))
      scheduleRequestDrain();
    const chosenBy=new Map(links.map(l=>[l.section,l.chosenBy]));
    // Each person's schedule lines, the ones Home's tiles count, so Family lists the same kinds of cover (kindsOfTable). Optional.
    const lines=await scheduleLinesFor(accountId).catch(()=>[]);
    // Who each document still being read is for (linked to them, or uploaded for them and linked to no one; never a
    // "Not sure" upload), so a person with no cover
    // yet is told their document is still being read rather than that nothing is shown (TE2 round 22). Optional.
    const readingIds=documents.filter(d=>STILL_READING.has(d.state)).map(d=>d.id);
    const readingLinks=readingIds.length?await appDb(readingLinksSql(await readingCacheReady().catch(()=>false)),[accountId,readingIds])
      .then(r=>r.map(x=>({doc:String(x.doc),member:String(x.member)}))).catch(()=>[]):[];
    // Each document by the name the household knows it by (the Documents page and chat use the same), never a made-up file name.
    // ID numbers in quotes and excerpts are masked as chat masks them; row and link keys are left exactly as stored.
    // Two documents of one list that share a title (a schedule and its endorsement) are told apart by kind (TE2 r52 #3).
    // Only documents the page lists are compared: a read schedule is never listed, so its same-titled renewal statement
    // (not listed either) gives neither a suffix (TE2 #1066 LOW).
    const listed=documents.filter(d=>d.state!=="read"&&!(d.state==="no_table"&&noCoverPaper(d.file)));
    // Policies Home no longer counts (surrendered, cancelled, lapsed, not renewed): the page leaves their covers out and says
    // so. The covers themselves are still sent: Documents says what every document was found to pay for. Optional.
    const ended=await notRenewedByPerson(accountId).catch(()=>new Map<string,{policy:Set<string>;own:Set<string>}>());
    // A premium is not still charged on a policy whose own page prints that its premiums have ended (TE2 round 163 #4). Only
    // where the document prints one premium: a plan's end is not its rider's. Optional.
    const premiumsEnded=await premiumsEndedDocuments(accountId).catch(()=>new Set<string>());
    const priced=(id:string)=>new Set(table.people.flatMap(p=>p.covers.filter(c=>c.source.documentId===id&&c.premium!=null).map(c=>`${c.premium}|${c.product}`))).size;
    const endedPremium=new Set([...premiumsEnded].filter(id=>priced(id)===1));
    // A schedule that stops short of its own page count says so on its card, as Home does (TE2 round 170). Optional.
    const partial=await pagesOnFileNotes(accountId,table.people).catch(()=>new Map<string,Map<string,string>>());
    // A with-profits policy's statement of its death benefit with bonuses, quoted on that cover (TE2 round 163 #2). Optional.
    const insurerOf=new Map(documents.map(d=>[d.id,d.file.insurer??null]));
    // A number on two people's papers: a letter counts for the one it prints as insured (Critic on #1503).
    const sharedFor=(id:string)=>numbersOnOtherPapers(table.people,id,normalizedIdentifier);
    const bonuses=new Map(await Promise.all(table.people.map(async p=>[p.id,await bonusStatements(accountId,p,insurerOf,sharedFor(p.id)).catch(()=>new Map<string,string>())] as const)));
    // Cover that pays a lender or a company, in the document's own words (TE2 round 166 #3 and #4). Optional.
    const household=table.people.map(p=>p.name);
    const paidTo=new Map(await Promise.all(table.people.map(async p=>[p.id,await paidToOtherNotes(accountId,p,household,insurerOf,sharedFor(p.id)).catch(()=>new Map<string,string>())] as const)));
    // A loan against the policy, which takes from what it pays, in the insurer's words (TE2 round 167 #2). Optional.
    const loans=new Map(await Promise.all(table.people.map(async p=>[p.id,await policyLoanNotes(accountId,p,insurerOf,sharedFor(p.id)).catch(()=>new Map<string,string>())] as const)));
    // What is left of this year's limit after a claim, in the insurer's words (TE2 round 168). Optional.
    const today=singaporeDay(new Date());
    const limits=new Map(await Promise.all(table.people.map(async p=>[p.id,await limitLeftNotes(accountId,p,insurerOf,sharedFor(p.id),today).catch(()=>new Map<string,string>())] as const)));
    // The plan has started, this person's cover has not: the day its certificate prints, as Home says it (TE2 round 198). Optional.
    const startsOn=await coverStartDays(accountId,[...table.people.flatMap(p=>p.covers),...table.unmatchedCovers],today).catch(()=>new Map<string,string>());
    // An excess, limit or cover that changes from a printed day, in the insurer's words (TE2 round 169). Optional.
    const terms=new Map(await Promise.all(table.people.map(async p=>[p.id,await termsLetters(accountId,p,insurerOf,sharedFor(p.id)).catch(()=>new Map<string,string>())] as const)));
    // A policy in the name of somebody not in Family says so beside its amount, as Home and Documents do (TE2 round 187). Optional.
    const toCheck=await nameToCheckNotes(accountId).catch(()=>new Map<string,Map<string,string>>());
    // A trip that is over says when it ended, as its card on Home does (live check, 26 Dec). Optional.
    const trips=new Map(await Promise.all(table.people.map(async p=>[p.id,await endedTripsOf(accountId,p.id,[...new Set(p.covers.map(c=>c.source.documentId))]).catch(()=>new Map<string,{day:string}>())] as const)));
    // Pages of a read document that could not be read: Home and Documents say so, and what they print is not here either
    // (TE2 round 173). Optional.
    const unreadNotes=await unreadPagesByDocument(accountId).catch(()=>new Map<string,number[]>());
    const unreadOf=(d:{id:string;state:string;unreadPages?:number[];file:{document_role:string|null;holds_cover?:true}})=>[...new Set([...(d.unreadPages??[]),...((d.state==="read"||d.state==="read_in_part")&&!noCoverPaper(d.file)?unreadNotes.get(d.id)??[]:[])])].sort((a,b)=>a-b);
    const names=distinctDocumentNames(listed),nameOf=(d:{id:string;file:Parameters<typeof documentName>[0]})=>names.get(d.id)??documentName(d.file);
    return NextResponse.json(maskShownText({enabled:true,documents:documents.map(d=>({id:d.id,name:nameOf(d),state:d.state==="read"&&unreadOf(d).length?"read_in_part" as const:d.state,
      // A paper that holds no cover (a receipt, a renewal or annual statement, a letter, a bill): saying it "isn't shown on
      // this page" tells the household nothing, so the page leaves it out of that line (TE2 r52 #4).
      ...(noCoverPaper(d.file)?{noCover:true as const}:{}),
      // A document of terms only (a wording, a product summary, a scheme's terms): it never names whose cover it is, so a
      // household holding only these is told to add the schedule, not to upload a wording it has (round 28).
      ...(TERMS_ROLES.has(d.file.document_role??"")?{terms:true as const}:{}),
      // A document on hold for its malware scan says why, as its Documents page card does.
      hold:d.state==="held"?holdReason(d.file,malwareScanningIntentionallyDisabled()):null,
      // Read with pages it could not read: those pages, which the page names (Critic and TE #404).
      ...(unreadOf(d).length?{unreadPages:unreadOf(d)}:{})})),
      people:table.people.map(p=>({...p,covers:p.covers.map(c=>({...c,...(startsOn.has(c.source.documentId)?{startsOn:startsOn.get(c.source.documentId)}:{}),...(endedPremium.has(c.source.documentId)?{premiumsEnded:true as const}:{}),...(trips.get(p.id)?.has(c.source.documentId)?{tripEnded:trips.get(p.id)!.get(c.source.documentId)!.day}:{}),...(partial.get(p.id)?.has(c.coverKey)?{pagesOnFile:partial.get(p.id)!.get(c.coverKey)}:{}),...(bonuses.get(p.id)?.has(c.coverKey)?{bonusStatement:bonuses.get(p.id)!.get(c.coverKey)}:{}),...(paidTo.get(p.id)?.has(c.coverKey)?{paidTo:paidTo.get(p.id)!.get(c.coverKey)}:{}),...(loans.get(p.id)?.has(c.coverKey)?{policyLoan:loans.get(p.id)!.get(c.coverKey)}:{}),...(limits.get(p.id)?.has(c.coverKey)?{limitLeft:limits.get(p.id)!.get(c.coverKey)}:{}),...(terms.get(p.id)?.has(c.coverKey)?{termsLetter:terms.get(p.id)!.get(c.coverKey)}:{}),...(toCheck.get(p.id)?.has(c.source.documentId)?{nameToCheck:toCheck.get(p.id)!.get(c.source.documentId)}:{})})),rows:p.rows.map(r=>({...r,figureText:figureText(r.figure)})),scheduleLines:lines.filter(l=>l.familyMemberId===p.id).map(l=>({policyId:l.policyId,category:l.category})),
        ...(ended.get(p.id)?.policy.size?{ended:[...ended.get(p.id)!.policy]}:{}),...(ended.get(p.id)?.own.size?{endedForThem:[...ended.get(p.id)!.own]}:{}),
        reading:readingFor(p.id,documents.map(d=>({id:d.id,name:nameOf(d),state:d.state})),readingLinks)})),
      covers:[...new Map(table.people.flatMap(p=>p.covers).map(c=>[c.coverKey,{key:c.coverKey,product:c.product,cover:c.cover,plan:c.plan,riderOf:c.riderOf??null}])).values()],
      unmatchedCovers:table.unmatchedCovers,ambiguousCovers:table.ambiguousCovers,illustrationCovers:table.illustrationCovers,
      unlinkedSections:table.unlinkedSections.map(u=>({...u,chosenBy:chosenBy.get(u.section.key)??null})),
      staleConfirmations:table.staleConfirmations,
      // Only with the figure guards on (lib/benefit-table/guard-flag.ts): the figures the household is asked to check.
      ...(figureChecks?{figureChecks}:{})}));
  }catch(error){
    const authResponse=routeErrorResponse(error);
    if(authResponse.status===500)return NextResponse.json({error:"Could not load your coverage"},{status:500});
    return authResponse;
  }
}
