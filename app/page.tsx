"use client";
import { relationshipLabel } from "@/lib/family/relationship-label";
import { planNotCover } from "@/lib/coverage/plan-not-cover";
import { rememberPerson, rememberedPerson, rememberHomeSeen } from "@/components/device-memory";
import { unclaimedOnHome } from "@/lib/home/unclaimed-here";
import Link from "next/link";
import { useEffect,useMemo,useRef,useState } from "react";
import { customerError } from "@/components/customer-text";
import { send } from "@/components/customer-fetch";
import { useCanManageHousehold, useHouseholdRole, useIsHouseholdOwner } from "@/components/household-role";
import { documentCardTitle } from "@/lib/policies/document-name";
import { HomeAsk, HomeAttention } from "@/components/home-attention";
import { useGuidedEntryMode } from "@/components/guided-entry-mode";
import { HomeNotFound, homeGaps } from "@/components/home-not-found";
import { HomePolicyDates, askPolicyDatesEarly, forgetEarlyDates } from "@/components/home-policy-dates";
import { homeView, lockedUnownedLine, personNotRead } from "@/lib/format/home-view";
import { Icon, coverCard, coverIcon, type IconName } from "@/components/icons";
import { PolicySheet } from "@/components/policy-sheet";
import { homeCardSource, homeGridColumns } from "@/lib/coverage/home-card";
import { UpgradePrompt } from "@/components/plan-status";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { unclaimedRowDetail } from "@/lib/policies/document-filter";
import { documentsOnFile, notAPolicyLine, applicationLine } from "@/lib/home/documents-on-file";
import { approvalUntilLine, lapseNoticeLine, lapseWarningLine, letterAskLine, type LapseNoticeDoc } from "@/lib/policies/lapse-notice-line";
import { uploadedFor } from "@/lib/policies/uploaded-for";
import { waitingForPerson } from "@/lib/home/waiting-for-person";
import { unreadUploadsWords, useLockedUploads } from "@/components/unread-uploads";

type Member={id:string;display_name:string;preferred_name?:string|null;relationship:string;under_18?:boolean;over_70?:boolean;policy_count:number;cover_count?:number;application_count?:number};
type Coverage={category:string;status:"covered"|"on_file"|"not_covered";startsText?:string;endedText?:string;partOf?:string[];paperOnly?:{papers:string[];title:string;scheme?:true}[];reviewRequired:boolean;amount:number|null;displayAmount:string|null;currency:string|null;count:number;policyNames:string[];sources?:string[];derived:boolean;parts?:TilePart[]|null;known?:KnownSum|null;planNote?:string|null;jointNote?:string|null;gapNote?:string|null;onFileDocuments?:string[]};
type TilePart={name:string;amount:number|null;currency:string|null;accelerates?:boolean;conditional?:boolean;period?:string|null;noFigure?:boolean};
type KnownSum={amount:number;currency:string;without:string[];otherTile?:string[]};
type PremiumItem={id:string;insurer:string|null;product_name:string|null;amount:number;currency:string;currencyStated?:boolean;frequency:string|null;annual:number;monthly:number;shared:boolean;fromTable?:boolean;detail?:string|null;source?:string|null};
type Reminder={kind:string;title:string;detail:string;href:string};
type Unclaimed={id:string;original_filename:string;product_name:string|null;insurer:string|null;document_role:string|null;upload_choice?:string|null;names?:string[];nameNotes?:string[];notInsurance?:boolean};
type Dashboard={family:Member[];activeMember:Member|null;coverages:Coverage[];reading?:number;premiums:{monthly:number|null;annual:number|null;currency?:string|null;note?:string|null;totals?:{currency:string;monthly:number;annual:number}[];items:PremiumItem[]};reminders:Reminder[];namedWaiting?:{count:number;documentId:string|null};unclaimed:Unclaimed[];quality:{needsReview:number;referenceDocs:number;personalDocs:number};notFullyRead?:string|null;personNotRead?:{count:number;failed:number;locked?:number};uploadsNotRead?:number;uploadsBroken?:boolean;unownedLocked?:number;gapsPending?:boolean;lapseNotices?:LapseNoticeDoc[];lapseWarnings?:{documentId:string;productName:string|null;lapsesOn:string}[];exclusions?:string[];payAsks?:string[];letterAsks?:{documentId:string;title:string|null;sentence:string;byText:string;approval?:true;to?:string;declined?:true;added?:true;paper?:true}[];saidDied?:boolean;error?:string};
// A card shows a figure only in the currency its document states, never a default (RM180 is not S$180).
// A heading with its icon in front, in place of the uppercase label that used to sit above it.
const Titled=({icon,children}:{icon:IconName;children:React.ReactNode})=><div className="icon-heading"><span className="title-icon"><Icon name={icon}/></span>{children}</div>;

export default function DashboardPage(){
 const guidedMode=useGuidedEntryMode();
 const [activeId,setActiveId]=useState(""),[loaded,setData]=useState<Dashboard|null>(null),[loading,setLoading]=useState(true);
 // Another person was tapped and their cover is still on its way: the page is already theirs, with their name and a loading
 // line, and nothing of the last person's (live check, 26 Dec: for 4 to 5 s it looked as if the tap did nothing).
 const chosen=loading&&activeId&&activeId!==loaded?.activeMember?.id?loaded?.family?.find(m=>m.id===activeId):undefined,switching=!!chosen;
 const data=useMemo<Dashboard|null>(()=>loaded&&chosen?{...loaded,activeMember:{...chosen,cover_count:0},coverages:[],reading:0,saidDied:false}:loaded,[loaded,chosen]);
 // Only the newest request may change the page, so a late quiet re-fetch never shows a person the household has since
 // switched away from; quiet re-fetches follow whoever is chosen now (want), and say so (poll=1) so they start no reading.
 const seq=useRef(0),want=useRef<string|undefined>(undefined);
 // Whether Home's ask box is on screen, so the phone's floating Ask button can step aside instead of covering it.
 const [askInView,setAskInView]=useState(false);
 async function load(memberId?:string,quiet=false){const n=++seq.current;if(!quiet){setLoading(true);if(memberId)askPolicyDatesEarly(memberId);}else forgetEarlyDates();const params=new URLSearchParams();if(memberId)params.set("familyMemberId",memberId);if(quiet)params.set("poll","1");
  const q=params.toString()?`?${params}`:"";let payload:Dashboard;
  try{
   const response=await send(`/api/dashboard${q}`,{timeoutMs:120_000/* twice the server's own limit, so a slow answer is never cut off */});
   payload=await response.json().catch(()=>({error:"The dashboard service returned an unreadable response ("+response.status+")."}) as Dashboard);
   if(!response.ok&&!payload.error)payload={...payload,error:"The dashboard could not be loaded ("+response.status+")."};
  }catch{payload={error:"unavailable"} as Dashboard;}
  if(n!==seq.current)return;
  // A quiet fetch (the reading poll, coming back to the tab) that fails keeps the page as it was; only a fetch the person asked for shows the error.
  setData(prev=>quiet&&payload.error&&prev&&!prev.error?{...prev}:payload); /* a new object, so the reading poll arms again */if(!want.current&&payload.activeMember?.id)want.current=payload.activeMember.id;if(!activeId&&payload.activeMember?.id)setActiveId(payload.activeMember.id);setLoading(false);}
 // Opens on the person last chosen on this device (TE2 round 97 #1); the server falls back to its opening person for an id that is no one in the household.
 useEffect(()=>{const last=rememberedPerson()??undefined;if(last)want.current=last;void load(last);},[]); // eslint-disable-line react-hooks/exhaustive-deps
 // The tiles follow the documents: while one is still being read, fetch again quietly until its cover shows (for at most
 // ten minutes), and fetch again whenever the page comes back into view, so a policy uploaded elsewhere shows here.
 const readingSince=useRef<number|null>(null);
 useEffect(()=>{if(!data?.reading){readingSince.current=null;return;}readingSince.current??=Date.now();if(Date.now()-readingSince.current>600000)return;
  const timer=setTimeout(()=>{void load(want.current,true);},8000);return()=>clearTimeout(timer);},[data]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{const onVisible=()=>{if(document.visibilityState==="visible")void load(want.current,true);};document.addEventListener("visibilitychange",onVisible);
  return()=>document.removeEventListener("visibilitychange",onVisible);},[]); // eslint-disable-line react-hooks/exhaustive-deps

 // An uploaded document nobody has claimed is proof the household holds it; the
 // only thing missing is whose it is, and that is one click. Until it is
 // answered the document is used for nothing at all, which is why it is on the
 // portfolio rather than buried in the document list.
 const [claiming,setClaiming]=useState("");
 // Only the household owner says whose a document is (components/household-role); a member is told who can.
 const canManage=useCanManageHousehold();
 // The empty slot's "choose whose they are" wording waits for the server to confirm the owner, so a member never sees it
 // flash while the role loads (Test engineer, PR 817).
 const isOwner=useIsHouseholdOwner();
 // The empty-household welcome waits for the role: the owner gets the steps, a member gets who adds documents, and
 // while the role is unknown (loading, or its request failed) neither, so a member never sees owner-only buttons.
 const role=useHouseholdRole();
 const [claimError,setClaimError]=useState("");
 async function claim(policyId:string,familyMemberId:string){
  setClaiming(policyId);setClaimError("");
  try{
   const response=await send("/api/policies/link-person",{method:"POST",headers:{"content-type":"application/json"},
     body:JSON.stringify({policyId,familyMemberId,declared:true})});
   const payload=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(payload.error||"Could not link that document.");
   await load(want.current);
  }catch(error){setClaimError(customerError(error,"Could not link that document. Please try again in a moment."));}
  finally{setClaiming("");}
 }
 async function choose(id:string){want.current=id;setActiveId(id);rememberPerson(id);await load(id);} const confirmed=useMemo(()=>data?.coverages?.filter(c=>c.status==="covered")??[],[data]);const active=data?.activeMember;
 // Nothing uploaded yet: no cost, no "everything looks current", no
 // per-person protection grid -- just the next step.
 const documentCount=(data?.quality?.personalDocs??0)+(data?.quality?.referenceDocs??0)+(data?.unclaimed?.length??0);
 // The welcome is for a household with nothing on file. Choosing a person who has nothing yet (a child just added) keeps
 // the household's page, and says so for that person, with any premium already found for them.
 const view=homeView({personDocs:documentCount-(data?.unclaimed?.length??0),family:data?.family??[],unclaimed:data?.unclaimed?.length??0,covered:confirmed.length,premiums:data?.premiums?.items??[]});
 const emptyPortfolio=!loading&&!data?.error&&!!data&&view.empty;
 // Re-run when the empty view gives way to Home, whose ask box is a new element.
 useEffect(()=>{if(typeof IntersectionObserver==="undefined")return;let io:IntersectionObserver|null=null;const watch=()=>{const box=document.getElementById("ask");if(!box)return false;io=new IntersectionObserver(([e])=>setAskInView(!!e?.isIntersecting),{threshold:.15});io.observe(box);return true;};
  if(watch())return()=>io?.disconnect();let tries=0;const t=window.setInterval(()=>{if(watch()||++tries>=20)window.clearInterval(t);},500);return()=>{window.clearInterval(t);io?.disconnect();};},[emptyPortfolio]);
 const returning=!!data&&!data.error&&!view.empty;
 // A new household's first Home is the getting-started steps. Until this browser has shown this household's cover once,
 // the first load shows only the loading card: not "Your family's protection" with Add person and Upload, which then
 // swapped to the steps a moment later (first-use phone walk, 24 Dec). Read before the first paint, so a returning
 // household's heading never blinks.
 useEffect(()=>{if(returning)rememberHomeSeen();},[returning]);
 // While Home loads with nothing to show yet, both openings are in the page and CSS picks one BEFORE the first paint,
 // from the flag app/layout.tsx copies onto <html> (data-home-seen): a browser that has shown this household's cover
 // keeps the heading, people and Upload in place (no jump when the page wakes up: Test engineer, PR 1375); any other
 // sees only the loading card, so a new household never gets the returning page for a moment.
 const pending=loading&&!data;
 const personEmpty=returning&&!switching&&view.personEmpty;
 // Asked once, on the Home of the person it was uploaded for, or else the Home the household opens on, and on an empty
 // person's Home, where it may be theirs (TE2 round 70 #5).
 const unclaimedHere=unclaimedOnHome(data?.unclaimed??[],data?.family??[],active?.id,personEmpty);
 // The name the household calls them (Family "goes by"), as Life stages and chat do; the person picker keeps the full name (TE2 round 100 #4).
 const name=active?(active.preferred_name?.trim()||active.display_name):null;
 const covered=(data?.coverages??[]).filter(c=>c.status==="covered");
 const people=<section className="member-strip"><div className="member-pills" role="group" aria-label="Whose cover">{data?.family?.map((m,i)=><button key={m.id} data-person={i%4} aria-pressed={m.id===(active?.id??activeId)} className={`member-pill ${m.id===(active?.id??activeId)?"active":""}`} onClick={()=>choose(m.id)}><span className="member-dot">{m.display_name.slice(0,1).toUpperCase()}</span><span><b>{m.display_name}</b><small className="as-written">{relationshipLabel(m.relationship,role==="member")}</small></span></button>)}{canManage&&<Link className="member-pill add" href="/family?add=1#add-family"><Icon name="plus"/> Add person</Link>}</div></section>;
 // Uploads made but none read: the note and steps below say what to do, so the hero doesn't ask for a third upload (new-household score round 6).
 const heroLead=guidedMode==="unavailable"?"Keep your family’s policy documents together. Guided policy checks aren’t available right now.":guidedMode==="guided"?(data?.uploadsNotRead??0)>0?"Once a document can be read, choose a person and a listed topic to check a fact and its source page.":"Keep your family’s policy documents together, link each to the right person and check selected facts against their source pages.":(data?.uploadsNotRead??0)>0?"Once DearPolicy can read one of your documents, it shows who is covered for what and answers your questions with the page each answer comes from.":<>Upload your family&rsquo;s insurance documents. DearPolicy shows who is covered for what, and answers your questions with the page each answer comes from.</>;
 return <div className="page dashboard-page">
  {/* When the page could not load, it says so once and shows nothing else about the household: no "no document on file" card, no ask box (Live tester, 26 Nov: it said both that it could not load and that no document was on file). */}
  {data?.error&&<div className="alert error" role="alert"><strong>DearPolicy couldn&rsquo;t load your family&rsquo;s cover just now.</strong><small>Your documents are safe. Please try again in a moment.</small><button type="button" className="button secondary alert-retry" data-testid="home-try-again" disabled={loading} onClick={()=>void load(want.current)}>{loading?"Trying…":"Try again"}</button></div>}
  {emptyPortfolio?<>
   {/* Once someone is listed, put the first upload before Add person and the completed step.
       A document already waiting to be read keeps its own next step below. */}
   <header className="page-header portfolio-hero">{role==="owner"?<div><h1>Let&rsquo;s read your first policy.</h1>
    {!!data?.family?.length&&(data?.uploadsNotRead??0)===0&&<Link href="/policies" className="button primary" style={{marginBlock:"var(--sp-3)",maxWidth:"100%",textAlign:"center",overflowWrap:"anywhere"}}>Upload a document</Link>}
    <p className="lead" data-testid="home-hero-lead">{heroLead}</p></div>:role==="member"?<MemberNothingYet notRead={data?.uploadsNotRead??0} broken={data?.uploadsBroken===true}/>:<div><h1>Nothing has been read yet.</h1></div>}
    {/* Drawn sheets (docs/brand.md): decoration only, no household figure; shown beside the title on wide screens. */}
    <div className="chat-fan hero-fan" aria-hidden="true"><PolicySheet card="hospital" icon="documents" title="Policy"/><PolicySheet card="ci" icon="documents" title="Schedule"/><PolicySheet card="accident" icon="documents" title="Wording"/></div></header>
   {!!data?.family?.length&&people}
   {role==="owner"&&<EmptyPortfolio hasFamily={!!data?.family?.length} people={data?.family?.length??0} notRead={data?.uploadsNotRead??0} broken={data?.uploadsBroken===true}/>}
  </>:<>
  {/* The person's protection cards come first, with the ask box beside them (DC 16 Nov): what each person has, and the
      main feature, before anything else. Each card is covered, with its amount only when the amount is confirmed, and
      names what pays, so a card with no single amount is never an empty box (DC 17 Nov); the evidence and every figure
      are one tap away on Coverage. A cover no document gives this person has no card. */}
  <div className="home-top" data-loading={loading&&!data?"true":undefined}>
   <section className="home-cards" aria-labelledby={pending?undefined:"home-cards-title"}>
    {pending&&<h1 className="sr-only home-first-only" data-testid="home-first-load">Home</h1>}
    <div className={`home-cards-head${pending?" home-seen-only":""}`}><h1 id="home-cards-title">{name?`${name}\u2019s protection`:"Your family\u2019s protection"}</h1>{canManage&&<Link href="/policies" className="text-link"><Icon name="upload"/>Upload</Link>}</div>
    {pending?<div className="home-seen-wrap">{people}</div>:people}
    {!loading&&!!data?.reading&&<p className="summary-sub">{data.reading===1?"A document is":`${data.reading} documents are`} still being read. This page updates automatically.</p>}
    {/* Their covers stay on file for a claim, but none is called current (TE2 round 207 #1: a late husband's Home said "Covered"). */}
    {!loading&&data?.saidDied===true&&covered.length>0&&<p className="summary-sub" data-testid="home-said-died">A letter on file says {name??"this person"} has died, so these covers are shown as on file.</p>}
    {/* An insurer's notice that this person's policy lapsed, as printed (TE2 round 61 #2). */}
    {!loading&&!!data?.lapseNotices?.length&&<ul className="summary-sub home-lapse-notes" data-testid="home-lapse-notes">{data.lapseNotices.map(n=><li key={n.id}>{lapseNoticeLine(documentCardTitle(n),n)}</li>)}</ul>}
    {/* An insurer's notice that a premium is unpaid and the policy lapses on a printed date still ahead: the date to pay by (TE2 round 146 #1). */}
    {!loading&&!!data?.lapseWarnings?.length&&<ul className="summary-sub home-lapse-notes" data-testid="home-lapse-warnings">{data.lapseWarnings.map(w=><li key={w.documentId}>{lapseWarningLine(w.productName,w.lapsesOn)}</li>)}</ul>}
    {!loading&&!!data?.payAsks?.length&&<ul className="summary-sub home-lapse-notes" data-testid="home-pay-asks">{data.payAsks.map(line=><li key={line}>{line}</li>)}</ul>}
    {/* Papers an insurer's letter asks for by a printed date still ahead, in its own words (TE2 round 158 #1). */}
    {!loading&&!!data?.letterAsks?.length&&<ul className="summary-sub home-lapse-notes" data-testid="home-letter-asks">{data.letterAsks.map(a=><li key={a.documentId+a.sentence}>{a.approval?approvalUntilLine(a.title,a.byText):letterAskLine(a.title,a.sentence,a.to,a.declined,a.paper)}</li>)}</ul>}
    {/* A letter that adds an exclusion to a policy the cards call "Covered": Coverage has its words (TE2 round 171). */}
    {!loading&&!!data?.exclusions?.length&&<ul className="summary-sub home-lapse-notes" data-testid="home-exclusions">{data.exclusions.map(line=><li key={line}>{line} <Link href={`/coverage?member=${encodeURIComponent(active?.id??"")}`} className="text-link">Read it on Coverage</Link></li>)}</ul>}
    {switching?<HomeLoading key={activeId} name={name}/>:loading&&!data?<HomeLoading/>:data?.error?null:personEmpty?<PersonNothingYet name={name??"This person"} paidFor={view.paidFor} waiting={isOwner||role==="member"?waitingForPerson(data?.unclaimed??[],active?.id,data?.family??[]):0} owner={isOwner} named={isOwner||role==="member"?data?.namedWaiting:undefined} notRead={data?.personNotRead} lockedUnowned={data?.unownedLocked??0} canUpload={canManage}/>:covered.length?<div className="coverage-grid" data-testid="home-cards" data-cols={homeGridColumns(covered.length)}>{covered.map(c=>{const source=homeCardSource(c);return <Link href={`/coverage?member=${encodeURIComponent(active?.id??"")}&category=${encodeURIComponent(c.category)}`} className="coverage-card covered" data-card={coverCard(c.category)} key={c.category}><div className="coverage-top"><span className="coverage-icon"><Icon name={coverIcon(c.category)}/></span><div className="coverage-name">{c.category}</div></div>{source&&<span className="coverage-source" title={source}>{source}</span>}{c.jointNote&&<span className="coverage-joint" data-testid="home-joint-note">{c.jointNote}</span>}{c.gapNote&&<span className="coverage-joint" data-testid="home-gap-note">{c.gapNote}</span>}{c.startsText?<strong className="coverage-status" data-testid="home-cover-starts"><Icon name="clock"/>Starts {c.startsText}</strong>:c.endedText?<strong className="coverage-status" data-testid="home-cover-ended"><Icon name="clock"/>Ended {c.endedText}</strong>:data?.saidDied===true||planNotCover(c.category)?<strong className="coverage-status" data-testid="home-plan-on-file"><Icon name="documents"/>On file</strong>:<strong className="coverage-status"><Icon name="documents"/>Cover found</strong>}</Link>;})}</div>
     :<div className="empty-card" data-testid="home-no-cards">{(active?.policy_count??0)>0&&(active?.cover_count??0)>0&&(data?.lapseNotices?.filter(n=>n.document_role==="other").length??0)>=(active?.cover_count??0)?<>No cover card for {name??"this person"}: the only policy paper on file is the insurer’s notice above.{canManage&&<> <Link href="/policies" className="text-link">If it was reinstated, upload the insurer's letter</Link></>}</>:(active?.policy_count??0)>0&&active?.cover_count===0&&(active?.application_count??0)>0?<>{applicationLine(name??"This person",active.application_count??0,role==="owner"&&active.relationship==="self")}</>:(active?.policy_count??0)>0&&active?.cover_count===0?(()=>{const l=notAPolicyLine(name??"This person",active.policy_count,role==="owner"&&active.relationship==="self",canManage,data?.letterAsks?.some(a=>a.added));return <>{l.text}{l.upload&&<Link href="/policies" className="text-link">{l.upload}</Link>}</>;})():(active?.policy_count??0)>0&&data?.reading?<>No cover card for {name??"this person"} yet.</>:(active?.policy_count??0)>0?<>No cover card for {name??"this person"}. {documentsOnFile(active!.policy_count??0,role==="owner"&&active?.relationship==="self")} on file: {guidedMode!=="unavailable"&&<><Link href={`/chat?member=${encodeURIComponent(active!.id)}`} className="text-link">{guidedMode==="guided"?"check a listed policy fact":<>ask DearPolicy what {active!.policy_count===1?"it covers":"they cover"}</>}</Link> or </>}<Link href="/policies" className="text-link">open Documents</Link>.</>:<>No document for {name??"this person"} is on file yet. <Link href="/policies" className="text-link">Upload a policy</Link></>}</div>}
    {/* Gaps (DC 17 Nov): the main kinds of cover with no card, once the person has a card and nothing is still being read,
        so a gap is never shown for a document DearPolicy has not finished. Never "not covered". */}
    {!loading&&!personEmpty&&covered.length>0&&!data?.reading&&<HomeNotFound {...homeGaps(data?.coverages??[],active?.relationship,active?.under_18===true,active?.over_70===true)} memberId={active?.id??""} name={name} note={data?.notFullyRead} pending={data?.gapsPending===true} saidDied={data?.saidDied===true}/>}
    {/* With no card at all, only the paper that names a cover is said, never a list of gaps (TE2 round 192 #2). */}
    {!loading&&!personEmpty&&!covered.length&&!data?.reading&&<HomeNotFound missing={[]} paperOnly={homeGaps(data?.coverages??[]).paperOnly} memberId={active?.id??""} name={name} pending={data?.gapsPending===true} saidDied={data?.saidDied===true}/>}
    {/* When each policy ends, as printed; a passed date asks for proof of renewal (DC 19 Nov). */}
    {!loading&&!personEmpty&&returning&&<HomePolicyDates memberId={active?.id} onChanged={()=>void load(want.current,true)} saidDied={data?.saidDied===true}/>}
  {guidedMode==="legacy"&&<>{!emptyPortfolio&&!data?.error&&<Link href={`/chat${active?.id?`?member=${encodeURIComponent(active.id)}`:""}`} className="home-ask-fab button primary" aria-label="Ask DearPolicy" data-hidden={askInView?"true":undefined} aria-hidden={askInView?true:undefined} tabIndex={askInView?-1:undefined}><Icon name="ask"/>Ask DearPolicy</Link>}</>}
  {guidedMode==="guided"&&!emptyPortfolio&&!data?.error&&<Link href={`/chat${active?.id?`?member=${encodeURIComponent(active.id)}`:""}`} className="home-ask-fab button primary" aria-label="Check a policy" data-hidden={askInView?"true":undefined} aria-hidden={askInView?true:undefined} tabIndex={askInView?-1:undefined}><Icon name="ask"/>Check a policy</Link>}
   </section>
   {!data?.error&&<HomeAsk memberId={active?.id} name={name} viewerIsPerson={role==="owner"&&active?.relationship==="self"} kinds={covered.map(c=>c.category)} under18={active?.under_18===true} noDocuments={personEmpty||(!covered.length&&active?.cover_count===0)} saidDied={data?.saidDied===true}/>}
  </div>
  {/* Not for a member: choosing whose a document is is the owner's task, and a card they cannot act on is noise (TE2 round 42 #5). */}
  {!!data&&!!unclaimedHere.length&&role!=="member"&&<section className="section unclaimed-panel" id="whose-documents"><div className="section-heading"><div><Titled icon="person"><h2>Whose {unclaimedHere.length===1?"document is this":"documents are these"}?</h2></Titled></div></div>
   {/* Owner and member wording waits for the server to confirm the role; until then (or if it can't be read) the lead
       says only what is true for everyone, so a member never reads "Choose..." (Test engineer, PR 830). */}
   {/* Ask still reads an unlinked document (as linked to no one), so it is "not shown as anyone's cover", never "not used" (TE2 round 50 #4). */}<p className="unclaimed-lead">{role==="owner"?<>Choose who {unclaimedHere.length===1?"this document belongs":"these documents belong"} to. Until you do, {unclaimedHere.length===1?"it isn\u2019t":"they aren\u2019t"} shown as anyone&rsquo;s cover.</>:<>{unclaimedHere.length===1?"This document isn\u2019t":"These documents aren\u2019t"} linked to anyone yet, so {unclaimedHere.length===1?"it isn\u2019t":"they aren\u2019t"} shown as anyone&rsquo;s cover.</>}</p>
   {/* Only when there is more than one person to choose (TE2 round 87 #1). */}
   {isOwner&&(data?.family?.length??0)>1&&<p className="unclaimed-more">Covers several people? <Link href="/policies" className="text-link">Choose them on Documents →</Link></p>}
   {claimError&&<div className="alert error" role="alert">{claimError}</div>}
   <div className="unclaimed-list">{unclaimedHere.map(doc=>{const chosen=uploadedFor({uploadChoice:doc.upload_choice,linkedIds:[]},data.family);
    // The person chosen at upload is offered first: the household already said who it is for (TE2 round 60 #2).
    const people=chosen?[chosen,...data.family.filter(m=>m.id!==chosen.id)]:data.family;
    const detail=[unclaimedRowDetail(documentCardTitle(doc),shownInsurer(doc.insurer),doc.document_role),chosen&&`Uploaded for ${chosen.display_name}`].filter(Boolean).join(" · ");
    return <div className="unclaimed-row" key={doc.id}>
    <div><strong>{documentCardTitle(doc)}</strong>{detail?<span>{detail}</span>:null}{doc.names?.length?<span data-testid="unclaimed-names">Names {doc.names.map(n=>`\u201c${n}\u201d`).join(", ")}</span>:null}{doc.nameNotes?.map(line=><span key={line} data-testid="unclaimed-name-note">{line}</span>)}{doc.notInsurance&&<span data-testid="unclaimed-not-insurance">This doesn’t look like an insurance paper. If it isn’t one, <Link className="text-link" href={`/policies#doc-${doc.id}`}>delete it on Documents</Link>.</span>}</div>
    {canManage&&<div className="declare-owner">{people.map(m=><button key={m.id} type="button" className={`button ${m.id===chosen?.id?"primary":"secondary"}`} disabled={claiming===doc.id} onClick={()=>void claim(doc.id,m.id)}>{m.display_name}</button>)}{/* The name's own question is not asked a second time below, so its other answers are here (TE2 round 177 #2). */}{doc.names?.length?<Link className="button secondary" href={`/policies#doc-${doc.id}`}>Not in my family</Link>:null}</div>}
   </div>;})}</div></section>}
  {returning&&<HomeAttention memberId={active?.id} family={data?.family??[]} askedAbove={data&&role!=="member"?unclaimedHere.filter(d=>d.names?.length===1).map(d=>d.id):[]}/>}
  {/* One short upgrade line for an owner on Free, after what the household came for (components/plan-status.tsx). */}
  {returning&&<UpgradePrompt place="home"/>}
  </>}
  {/* Phone: Ask stays one tap away, but steps aside while Home's own ask box is on screen, and an empty household has
      nothing to ask about yet (its first step is to add people or upload), so the button never covers that box or a step. */}

 </div>;
}

/** One person with no document on file in a household that has some: what to upload for them, never "not covered". */
function PersonNothingYet({name,paidFor,waiting,owner,named,canUpload,notRead,lockedUnowned=0}:{name:string;paidFor:string[];waiting:number;owner:boolean;named?:{count:number;documentId:string|null};canUpload:boolean;notRead?:{count:number;failed:number;locked?:number};lockedUnowned?:number}){
 const list=paidFor.length>1?`${paidFor.slice(0,-1).join(", ")} and ${paidFor[paidFor.length-1]}`:paidFor[0];
 /* Documents already uploaded but not yet given to anyone (the "Whose documents" panel further down) may be this
    person's: the next step is to choose whose they are, not to upload them again, so that is the button. On a phone the
    panel sits below the ask box, out of sight (Live sweep, 15 Dec). Never says they are this person's. */
 /* A document of theirs is on file but was not read (blank or locked scan, stalled): say that, never "nothing on file";
    the next step is a clearer copy, or for a locked PDF its password on Documents (TE2 round 49 #3, PR 1036). */
 const unread=personNotRead(name,notRead?.count??0,notRead?.failed??0,notRead?.locked??0,canUpload,true);
 if(unread)return <div className="empty-card" data-testid="person-nothing-yet" data-not-read="true"><span className="nothing-yet-slot" aria-hidden="true"><Icon name="documents"/></span><strong>{unread.title}</strong>
  {unread.step&&<p>{unread.step}</p>}
  {canUpload&&(unread.locked?<Link href="/policies" className="button primary"><Icon name="documents"/>Open Documents</Link>:<Link href="/policies" className="button primary"><Icon name="upload"/>Upload a document</Link>)}</div>;
 /* A household document prints a name that may be this person's and waits for the owner to say who it is (TE2 round 68 #3):
    the owner confirms it there; a member is told it waits on the owner. Never says the document is theirs. Uploads waiting
    for whose they are come first (their card below asks the owner to choose; Critic on PR 1143). */
 if((named?.count??0)>0&&waiting===0)return <div className="empty-card" data-testid="person-nothing-yet" data-named="true"><span className="nothing-yet-slot" aria-hidden="true"><Icon name="documents"/></span><strong>No policy document for {name} is on file yet.</strong>
  <p>{named!.count===1?"A document names someone who may be":`${named!.count} documents name someone who may be`} {name}. {owner?`Confirm who ${named!.count===1?"it is":"they are"} so DearPolicy can show ${name}’s cover.`:`${named!.count===1?"It is":"They are"} waiting for the household owner to confirm who that is.`}</p>
  {owner&&<Link href={named!.documentId?`/policies#doc-${named!.documentId}`:"/policies"} className="button primary"><Icon name="person"/>Confirm who it is</Link>}</div>;
 if(waiting>0)return <div className="empty-card" data-testid="person-nothing-yet" data-waiting="true"><span className="nothing-yet-slot" aria-hidden="true"><Icon name="documents"/></span><strong>No policy document for {name} is on file yet.</strong>
  {/* Only a confirmed owner chooses whose a document is; a confirmed member is told it waits on the household owner, with no
      button (TE2 round 68 #3). While the role loads, waiting is 0 and neither is shown. */}
  {owner?<><p>{waiting===1?"A document you uploaded is":`${waiting} documents you uploaded are`} waiting for you to say whose {waiting===1?"it is":"they are"}.</p>
  <a href="#whose-documents" className="button primary"><Icon name="person"/>Choose whose {waiting===1?"it is":"they are"}</a>
  <Link href="/policies" className="text-link">Or upload another document</Link></>:<p>{waiting===1?"A document is":`${waiting} documents are`} waiting for the household owner to say whose {waiting===1?"it is":"they are"}.</p>}</div>;
 /* A PDF uploaded for no one waits for its password: it may be this person's, so its step comes before an upload ask
    (TE2 round 76 #5). Never says it is theirs. */
 const locked=lockedUnownedLine(name,lockedUnowned,canUpload);
 if(locked)return <div className="empty-card" data-testid="person-nothing-yet" data-locked-unowned="true"><span className="nothing-yet-slot" aria-hidden="true"><Icon name="documents"/></span><strong>No policy document for {name} is on file yet.</strong>
  <p>{locked.text} {locked.step}</p>
  {canUpload&&<Link href="/policies" className="button primary"><Icon name="documents"/>Open Documents</Link>}</div>;
 return <div className="empty-card" data-testid="person-nothing-yet"><span className="nothing-yet-slot" aria-hidden="true"><Icon name="documents"/></span><strong>No policy document for {name} is on file yet.</strong>
  {/* Uploading is the household owner's (components/household-role): a member is told who can, with no button (TE2 round 31). */}
  <p>{paidFor.length?<>DearPolicy found a premium for {list}, so {name} may hold cover it has not read. {canUpload?"Upload":"The household owner can upload"} {paidFor.length>1?"their":"its"} policy schedule or certificate to see what {paidFor.length>1?"they cover":"it covers"}.</>:<>{canUpload?"Upload":"The household owner can upload"} a policy schedule or certificate that names {name} to see what it covers.</>}</p>
  {canUpload&&<Link href="/policies" className="button primary"><Icon name="upload"/>Upload a document</Link>}</div>;
}

/** The first load: says what is loading, and after a few seconds that it is still going, so a slow load never reads as stuck. */
function HomeLoading({name}:{name?:string|null}={}){
 const [slow,setSlow]=useState(false),whose=name?`${name}\u2019s`:"your";
 useEffect(()=>{const t=window.setTimeout(()=>setSlow(true),5000);return()=>window.clearTimeout(t);},[]);
 return <div className="empty-card home-loading" role="status" data-testid="home-loading">{slow?`Still loading ${whose} cover. On a slow connection this can take a few more seconds.`:`Loading ${whose} cover…`}</div>;
}

/** An invited member cannot add people or upload, so before anything is read they get what will happen, not the owner's steps. */
function MemberNothingYet({notRead=0,broken=false}:{notRead?:number;broken?:boolean}){
 const guidedMode=useGuidedEntryMode();
 // Uploads made but none read: the member is told so, and who acts on them, never "Nothing has been uploaded yet"
 // (new-household score round 7).
 if(notRead>0)return <div data-testid="member-nothing-yet"><h1>Nothing has been read yet.</h1><p className="lead" data-testid="member-uploads-not-read">{unreadUploadsWords(notRead,true,broken?0:notRead)}. The household owner can see what to do for {notRead===1?"it":"each one"} on Documents. {guidedMode==="legacy"?"Once DearPolicy has read a document, this page shows who is covered for what, and you can ask about it.":guidedMode==="guided"?"Once a document can be read, you can choose a person and check listed policy facts.":"You can read the original papers in Documents."} <Link href="/policies" className="text-link">Open Documents</Link></p></div>;
 return <div data-testid="member-nothing-yet"><h1>Nothing has been uploaded yet.</h1><p className="lead">The household owner adds the insurance documents. {guidedMode==="legacy"?"Once DearPolicy has read them, this page shows who is covered for what, and you can ask about them.":guidedMode==="guided"?"Once a document can be read, you can choose a person and check listed policy facts.":"The original papers will be in Documents."}</p></div>;
}

/** The portfolio before anything is uploaded: what to do first, in order. */
function EmptyPortfolio({hasFamily,people=0,notRead=0,broken=false}:{hasFamily:boolean;people?:number;notRead?:number;broken?:boolean}){
 const guidedMode=useGuidedEntryMode();
 // The step to do now is a white sheet with the page's one button; a step done is ticked; a step still to come is an
 // empty dashed slot, like a sheet not yet in the wallet.
 const state=(n:number)=>n<(hasFamily?2:1)?"done":n===(hasFamily?2:1)?"current":"later";
 // A locked PDF's cause is known, so it is said (TE2 PR 942 MED): nothing else on this first-run Home names it.
 const locked=Math.min(useLockedUploads(notRead>0).size,notRead);
 return <section className="section empty-portfolio" data-testid="empty-portfolio">
  <h2 className="sr-only">Getting started</h2>
  {/* Uploads that could not be read (a blank scan, a locked PDF) leave the household "empty", but they are never left
      unsaid: the owner is told and sent to Documents, where each one's next step is (new-household score, 15 Dec). */}
  {notRead>0&&<div className="empty-card" data-testid="home-uploads-not-read"><strong>{unreadUploadsWords(notRead,false,broken?0:notRead)}.</strong>{locked>0?<> {locked===notRead?(notRead===1?"It needs its password.":"They need their passwords."):locked===1?"One needs its password.":`${locked} need their passwords.`}</>:null} <Link href="/policies" className="text-link">Open Documents</Link></div>}
  <ol className="getting-started">
   <li className={state(1)}><span className="step-mark" aria-hidden="true">{hasFamily?<Icon name="check"/>:"1"}</span><div><strong><Icon name={hasFamily?"checkCircle":"family"}/>{hasFamily?(people===1?"1 person added":`${people} people added`):"Add the people your policies cover"}</strong>{!hasFamily&&<span>Yourself is enough to start.</span>}{!hasFamily&&<Link href="/family" className="button primary">Add family members</Link>}</div></li>
   {/* Uploads made but none read yet: the step says what will work, never "Upload a policy document" as if nothing
       happened (new-household score round 2, 15 Dec). */}
   <li className={state(2)}><span className="step-mark" aria-hidden="true">2</span><div><strong><Icon name="upload"/>{notRead>0?"Upload a document DearPolicy can read":"Upload a policy document"}</strong><span>{notRead>0?"The insurer\u2019s original PDF, or a clear scan or photo of each page, reads best.":"A policy schedule, certificate, renewal notice or benefits booklet. A PDF, a scan or a photo is fine."}</span>{hasFamily&&notRead>0&&<Link href="/policies" className="button primary">Upload another document</Link>}</div></li>
   <li className={state(3)}><span className="step-mark" aria-hidden="true">3</span><div><strong><Icon name="ask"/>{guidedMode==="legacy"?"Ask a question":guidedMode==="guided"?"Check a policy fact":"Read your policy"}</strong><span>{guidedMode==="legacy"?<>In your own words. For example, &ldquo;What should I do after a car accident?&rdquo;</>:guidedMode==="guided"?"Choose a listed topic, then find the printed fact and source page.":"Guided policy checks aren’t available right now."}</span></div></li>
  </ol>
 </section>;
}

