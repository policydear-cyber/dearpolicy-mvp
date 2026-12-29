"use client";

import { retryOutcome, retryOutcomeText, type RetryOutcome } from "@/lib/schedule/retry-outcome";
import { splitAfter, splitHeld } from "@/lib/policies/held-rows";
import { Icon } from "@/components/icons";
import { useCanManageHousehold, useIsHouseholdOwner } from "@/components/household-role";
import Link from "next/link";
import { benefitGroupKey,groupHeading } from "@/lib/policies/group-heading";
import { isCodeName } from "@/lib/policies/document-name";
import { scheduleGroupId,scheduleJumpEntries } from "@/lib/policies/schedule-jump";
import { namesInWords } from "@/lib/policies/benefits-not-listed";
import { useEffect,useMemo,useRef,useState } from "react";
import { StuckDocuments,stuckDocuments,stuckTitle,type ReadingDocument } from "@/components/reading-status";
import { customerError } from "@/components/customer-text";
import { printedAmountLine,unreadAmountLine } from "@/lib/policies/unread-amount-line";
import { sharedPolicyNote,sharedPolicyText } from "@/lib/policies/shared-policy";
import { pointsToScheduleSum,SCHEDULE_SUM_POINTER } from "@/lib/policies/no-amount-pointer";
import { AlternativeAmountsBlock,hasAlternatives,type AlternativeAmounts } from "@/components/alternative-amounts";
import { CurrencyPicker } from "@/components/currency-picker";
import { SOME_AMOUNTS_USE_SETTINGS } from "@/lib/documents/household-currency-options";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { groupTermNote } from "@/lib/policies/term-note";
import type { PolicyDate } from "@/lib/policies/policy-dates";
import { UnreadUploadsLine, useUnreadUploads } from "@/components/unread-uploads";
import { basesByPlan,planOf,rowNamesOwners,sharedBasis,type BasisLine } from "@/lib/policies/schedule-repeats";

/** Benefits of one policy shown before "N more benefits" (Live tester 28 Nov: 33,330px at 390px). */
const SHOWN_FIRST=12;

/** Benefits: what the household's documents say each policy pays.
 *
 * V1.1: this page shows what the documents establish, each with its source
 * (collapsed), and says plainly when an amount could not be established.
 * Households are never asked to confirm a table heading, fix a row or re-read
 * a document -- that review lives in the operator area
 * (/operator/benefits). The one question asked here is the one only the
 * document's owner can answer: an amount the document itself does not make
 * readable. */
type Benefit={
  id:string;policyId:string;productName:string|null;benefitName:string;
  /** Added after a name cut at its stored length: ")" or "…" (lib/policies/cut-name). */
  nameSuffix?:string;
  formulaKind:"none"|"sum_insured"|"fixed"|"expense_cap"|"daily";formulaValue:number|null;
  currency:string|null;factKey:string|null;offsetDays:number|null;maximumDays:number|null;
  pays:string;sourcePage:number|null;quote:string;conditions:string[];
  /** What the insurer's letter says is left of this sum after a paid claim, in its own words: said beside the amount. */
  paidClaim?:string|null;
  fallsNote?:string|null;
  /** A later endorsement set this sum anew (lib/policies/replaced-sum.ts). */
  replacedNote?:string|null;
  startsLater?:string|null;
  /** The words its line prints beside the amount, quoted. */
  printedBeside?:string|null;
  /** The amount prints no currency and is said in the household's own (Account settings). */
  currencyFromSettings?:true;
  needsConfirmation:boolean;attention:"confirm"|"unreadable"|"typed_hold"|"typed_source_rule"|null;tableFigure?:string;typedSourceTerm?:boolean;
  /** A row of a table that prints one figure per plan, with the household's plan not known: no figure is used. */
  planColumns?:boolean;
  /** For such a row, the household's own plan column, when its documents settle the plan: that column's printed figure. */
  planFigure?:{plan:string;figureText:string}|null;
  calculatedAgainst:{ownerId?:string;owner:string;plan:string|null;amount:string|null}[];
  /** A benefit that pays the whole sum insured in words: each person's own sum of the cover named the same (whole-sum.ts). */
  wholeSum?:{owner:string;plan:string;amount:string;source:string}[]|null;
  /** An unreadable row: whether the household's own cover on the same document holds a sum for each person shown (no figure). */
  foundSum?:boolean;
  documentName:string;insurer:string|null;owners:string[];documentOwners?:string[];
  /** Two documents print different amounts for this benefit: drawn as one either/or block, never a total. */
  alternatives?:AlternativeAmounts|null;
};
/** owners: the people the condition's document is linked to; none means it is linked to no one yet. */
type Condition={id:string;policyId:string;documentName:string;cover:string|null;kind:string;description:string;effect:string;sourcePage:number|null;quote:string;owners?:string[];reference?:true};
type Member={id:string;display_name:string;relationship:string};

/** What the page can say about an amount: established (with the document's
 * own wording), or honestly not established. */
function paysLine(b:Benefit):{text:string;established:boolean}{
  if(b.attention==="typed_source_rule")return {text:b.sourcePage!=null&&b.quote?b.pays:"Amount not confirmed from the current documents.",established:false};
  if(b.attention==="typed_hold")return {text:b.sourcePage!=null&&b.quote?"Amount not confirmed. Check the policy wording below or ask your insurer.":"Amount not confirmed from the current documents.",established:false};
  if(b.planColumns&&b.planFigure)return {text:`For your ${b.planFigure.plan} plan: ${b.planFigure.figureText}. The document prints a different amount for each plan.`,established:true};
  if(b.planColumns)return {text:"The document prints a different amount for each plan. Your documents don't show which plan is yours, so no amount is used.",established:false};
  if(b.attention==="unreadable"&&b.wholeSum?.length)return {text:"Pays the whole sum insured, as each person's own policy document gives it:",established:true};
  // The stored row holds no amount, but Coverage shows one for this very line.
  if(b.tableFigure)return {text:b.tableFigure,established:true};
  const printed=b.attention==="unreadable"&&b.formulaKind==="none"?printedAmountLine(b.sourcePage,b.quote,b.benefitName,[...b.owners,...(b.documentOwners??[])]):null;
  if(printed)return {text:printed,established:true};
  if(b.attention==="unreadable")return {text:unreadAmountLine(b.sourcePage,b.quote,b.benefitName),established:false};
  if(b.attention==="confirm"||b.needsConfirmation)return {text:"Described in the document. Its amount isn't matched to its page yet, so it isn't used in answers.",established:false};
  if(b.formulaKind==="none")return {text:b.pays||"As stated in the document.",established:true};
  return {text:b.pays,established:true};
}
/** Only an unreadable, simple amount can be answered by the household. */
const CLARIFIABLE=new Set<Benefit["formulaKind"]>(["fixed","expense_cap","daily"]);

// A scope change unmounts this fetch's state, so an unread document count
// from the previous accepted household cannot flash in the new empty view.
function ScheduleEmptyUploads({isOwner,canManageList}:{isOwner:boolean;canManageList:boolean}){
 const unreadUploads=useUnreadUploads(isOwner||!canManageList);
 return isOwner&&unreadUploads?<UnreadUploadsLine count={unreadUploads}/>:!canManageList&&unreadUploads?<UnreadUploadsLine count={unreadUploads} member/>:
  (isOwner||!canManageList)&&unreadUploads===undefined?<>No benefits yet.</>:
  isOwner?<>No benefits yet. Upload a policy schedule or certificate on <Link className="text-link" href="/policies">Documents</Link>.</>:
  !canManageList?<>No benefits yet. The household owner can upload a policy schedule or certificate.</>:<>No benefits yet.</>;
}
export default function BenefitsPage(){
  const isOwner=useIsHouseholdOwner(),canManageList=useCanManageHousehold();
  const [benefits,setBenefits]=useState<Benefit[]>([]);
  // Each document's whole-policy kind, by the rule Home and Coverage use: a savings plan.
  const [docKinds,setDocKinds]=useState<Record<string,{plan:string|null;note:string|null}>>({});
  const [conditions,setConditions]=useState<Condition[]>([]);
  const [family,setFamily]=useState<Member[]>([]);
  const [memberId,setMemberId]=useState("");
  /** Each person's policy dates, as Home shows them: whether a listed policy has ended or has yet to start (term-note.ts). */
  const [dates,setDates]=useState<Record<string,PolicyDate[]>>({});
  const [search,setSearch]=useState("");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const latestLoad=useRef(0),selectedMember=useRef(""),loadAbort=useRef<AbortController|null>(null);
  const [stillReading,setStillReading]=useState(false);
  /** How many read documents the household has: an empty page with documents on file never asks for an upload. */
  const [readyDocs,setReadyDocs]=useState<number|null>(null);
  /** Policy documents with cover on file that give no row on this page: named, so no policy is left out silently. */
  const [namesToCheck,setNamesToCheck]=useState<Record<string,string>>({});
  const [notListed,setNotListed]=useState<{id:string;name:string}[]>([]);
  // Uploads that finished without being read, for the owner's empty page (components/unread-uploads.tsx).
  // Empty upload status is mounted per successful scope generation below.
  /** Unread documents that did not get read after a while of waiting: shown
   * with a "Try again" that reads them now, instead of "still being read"
   * forever. */
  const [readStalled,setReadStalled]=useState(false);
  const [readingDocs,setReadingDocs]=useState<ReadingDocument[]>([]);
  const stuck=stuckDocuments(readingDocs);
  const [retrying,setRetrying]=useState(false);
  // What the last Try again did, said under the same message so a person can tell it ran (round 19).
  const [retried,setRetried]=useState<RetryOutcome>(null);
  const [status,setStatus]=useState("");
  // One person's view of a policy that also covers others: say whom else, and this person's own sum on it.
  const selectedPerson=memberId?(()=>{const m=family.find(f=>f.id===memberId);return m?{id:m.id,name:m.display_name}:null;})():null;
  const shared=(rows:Benefit[])=>sharedPolicyNote(rows[0]?.owners??[],selectedPerson,rows.map(r=>r.calculatedAgainst));

  const clearSchedule=()=>{
    setBenefits([]);setNotListed([]);setNamesToCheck({});setConditions([]);setDocKinds({});setDates({});
    setReadyDocs(null);setReadingDocs([]);setStillReading(false);setReadStalled(false);setRetried(null);setStatus("");
  };
  async function load(member=selectedMember.current){
    const generation=++latestLoad.current;
    loadAbort.current?.abort();
    const controller=new AbortController();loadAbort.current=controller;
    // Stop displaying the old selected person's data immediately. Keep the
    // authorized picker roster during an in-flight switch for easy reversal.
    clearSchedule();setLoading(true);setError(false);setRetrying(false);
    try{
      const query=member?`?familyMemberId=${encodeURIComponent(member)}`:"";
      const options={cache:"no-store" as const,signal:controller.signal};
      const [response,familyResponse]=await Promise.all([fetch(`/api/benefits${query}`,options),fetch("/api/family",options)]);
      const [payload,roster]=await Promise.all([response.json().catch(()=>({})),familyResponse.json().catch(()=>({}))]);
      if(generation!==latestLoad.current||controller.signal.aborted)return null;
      if(!response.ok||!familyResponse.ok||payload.error||!Array.isArray(payload.benefits)||!Array.isArray(roster.family)||
         member&&!roster.family.some((p:Member)=>p.id===member))throw new Error("load");
      setFamily(roster.family);
      setBenefits(payload.benefits);setNotListed(Array.isArray(payload.notListed)?payload.notListed:[]);setNamesToCheck(payload.namesToCheck??{});setConditions(payload.conditions??[]);setDocKinds(payload.documentKinds??{});setError(false);
      void checkUnread(generation,controller.signal);
      return generation;
    }catch{
      if(generation!==latestLoad.current||controller.signal.aborted)return null;
      // A current 401/403/409/network failure never leaves old benefit,
      // source, condition, roster, document/date or status data visible.
      clearSchedule();setFamily([]);setError(true);setRetrying(false);return null;
    }finally{if(generation===latestLoad.current&&!controller.signal.aborted)setLoading(false);}
  }
  useEffect(()=>{
    void load("");
    return ()=>{latestLoad.current++;loadAbort.current?.abort();};
  },[]); // eslint-disable-line react-hooks/exhaustive-deps
  const anyBenefit=benefits.length>0;
  // One person at a time, after the list: it never holds the benefits back, and a failed answer only leaves the line out.
  useEffect(()=>{
    if(!anyBenefit||!family.length||error||loading)return;
    const generation=latestLoad.current,stop=new AbortController();
    void (async()=>{
      // Shown once everyone's dates are in: a shared policy never shows one person's answer while another's is on its way.
      const all:Record<string,PolicyDate[]>={};
      for(const m of family){
        const payload=await fetch(`/api/policies/dates?member=${encodeURIComponent(m.id)}`,{cache:"no-store",signal:stop.signal}).then(r=>r.ok?r.json():null).catch(()=>null);
        if(stop.signal.aborted||generation!==latestLoad.current)return;
        if(!Array.isArray(payload?.policies))return;
        all[m.id]=payload.policies;
      }
      if(!stop.signal.aborted&&generation===latestLoad.current)setDates(all);
    })();
    return ()=>stop.abort();
  },[anyBenefit,family,error,loading]);
  // Only whether anything is still being read -- never which reader or how many.
  async function checkUnread(generation=latestLoad.current,signal=loadAbort.current?.signal):Promise<boolean|null>{
    try{
      const response=await fetch("/api/benefits/index?all=1",{cache:"no-store",signal});
      const p=await response.json().catch(()=>({}));
      if(generation!==latestLoad.current||signal?.aborted)return null;
      if(!response.ok){
        if([401,403,409].includes(response.status)){clearSchedule();setFamily([]);setError(true);setRetrying(false);loadAbort.current?.abort();latestLoad.current++;setLoading(false);}
        return null;
      }
      setReadyDocs(Array.isArray(p.all)?p.all.length:0);
      const unread=Array.isArray(p.unread)&&p.unread.length>0;
      // Once nothing is unread, an earlier Try again's note is over: never shown again for a later stall (Critic LOW on #902).
      setStillReading(unread);setReadingDocs(Array.isArray(p.documents)?p.documents:[]);if(!unread){setReadStalled(false);setRetried(null);}
      return unread;
    }catch{if(generation===latestLoad.current&&!signal?.aborted){setStillReading(false);setReadingDocs([]);}return null;}
  }
  // While something is unread, check again every few seconds; after about a
  // minute with no change, stop waiting and offer "Try again".
  useEffect(()=>{
    if(!stillReading||readStalled||retrying||error||loading)return;
    let checks=0;
    const generation=latestLoad.current;
    const id=setInterval(()=>{void checkUnread(generation).then(unread=>{if(generation!==latestLoad.current||unread==null)return;if(!unread){clearInterval(id);void load();}else if(++checks>=10){clearInterval(id);setReadStalled(true);}});},6000);
    return ()=>clearInterval(id);
  },[stillReading,readStalled,retrying,error,loading]); // eslint-disable-line react-hooks/exhaustive-deps
  // Reading again is the household owner's (DC: one owner; members view and ask only), as on Documents: a member is told
  // who can, with no button; until the role is known neither shows.
  const retryStep=(it:string)=>isOwner?<button type="button" className="button secondary compact" onClick={()=>void retryReading()}>Try again</button>
    :!canManageList?<small className="retry-owner" data-testid="retry-owner-only">The household owner can try reading {it} again.</small>:null;
  async function retryReading(){
    const retryGeneration=latestLoad.current;
    setRetrying(true);setReadStalled(false);setRetried(null);
    let started=false;
    try{
      // One document per request; stop when nothing is left or a read makes no progress.
      let last=Infinity;
      for(let i=0;i<20&&retryGeneration===latestLoad.current;i++){
        const response=await fetch("/api/benefits/index",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
        const p=await response.json().catch(()=>({}));
        if(response.ok)started=true;
        if(!response.ok||p.done||typeof p.remaining!=="number"||p.remaining>=last)break;
        last=p.remaining;
      }
    }catch{/* reported below by what is still unread */}
    if(retryGeneration!==latestLoad.current)return;
    const unread=await checkUnread(retryGeneration);
    if(retryGeneration!==latestLoad.current)return;
    const generation=await load();
    if(generation!=null&&generation===latestLoad.current){setRetried(retryOutcome(started,unread===true));setReadStalled(unread===true);setRetrying(false);}
  }

  const visible=useMemo(()=>{
    const needle=search.trim().toLowerCase();
    return benefits.filter(b=>!needle||[b.benefitName,b.productName??"",b.documentName,b.insurer??""].join(" ").toLowerCase().includes(needle));
  },[benefits,search]);
  const groups=useMemo(()=>{
    const map=new Map<string,Benefit[]>();
    // One group per plan of one insurer, and one per document with no plan name: two documents can share a name ("Insurer policy wording").
    for(const benefit of visible){const key=benefitGroupKey(benefit);map.set(key,[...(map.get(key)??[]),benefit]);}
    return [...map.entries()];
  },[visible]);

  // Nothing listed for anyone and nothing typed: the person picker, the search and "See by person" can only lead to the same
  // empty card (TE2 round 88 #3). Kept once a person is chosen or a search typed, so the household can go back.
  const nothingListed=!loading&&!error&&!benefits.length&&!memberId&&!search.trim();
  return <div className="page schedule-page">
    <header className="page-header compact"><div>
      <h1><span className="title-icon"><Icon name="benefits"/></span>What your policies pay</h1>
      <p className="lead">Each benefit as printed, with its page and conditions.{nothingListed?null:<> <Link className="text-link" href="/ledger">See by person →</Link></>}</p>
    </div></header>

    {error&&<div className="alert error" role="alert"><strong>Your benefits couldn&rsquo;t be loaded.</strong><span> Your documents are safe. Refresh the page in a moment.</span></div>}
    {stillReading&&(stuck.length&&!retrying
      ?<div className="unread-documents stalled" role="status"><div><strong>{stuckTitle(stuck,"this page")}</strong><StuckDocuments stuck={stuck}/><span>{stuck.length===1?"Its":"Their"} benefits are missing below. You can still ask about {stuck.length===1?"it":"them"} in Ask DearPolicy.</span>{retried?<small className="retry-result" data-testid="retry-result">{retryOutcomeText(retried,stuck.length)}</small>:null}</div>{retryStep(stuck.length===1?"it":"them")}</div>
      :readStalled&&!retrying
      ?<div className="unread-documents stalled" role="status"><div><strong>Some documents couldn&rsquo;t be read for this page yet.</strong><span>Their benefits are missing below. You can still ask about them in Ask DearPolicy.</span>{retried?<small className="retry-result" data-testid="retry-result">{retryOutcomeText(retried,0)}</small>:null}</div>{retryStep("them")}</div>
      :<div className="unread-documents" role="status"><div><strong>{retrying?"Reading your documents again…":"Some of your documents are still being read."}</strong><span>Their benefits will appear here when they are ready.</span></div></div>)}

    {!nothingListed&&<section className="schedule-controls">
      <div className="field"><label htmlFor="schedule-person">Person</label>
        <select id="schedule-person" value={memberId} onChange={e=>{selectedMember.current=e.target.value;setMemberId(e.target.value);void load(e.target.value);}}>
          <option value="">Everyone in the household</option>
          {family.map(m=><option value={m.id} key={m.id}>{m.display_name}</option>)}
        </select></div>
      <div className="field"><label htmlFor="schedule-search">Find a benefit</label>
        <input id="schedule-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="For example, fracture or hospital cash" /></div>
    </section>}

    {status&&<div className="schedule-status" role="status">{status}</div>}

    {(()=>{const jump=loading?[]:scheduleJumpEntries(groups.map(([product,rows])=>({insurer:shownInsurer(rows[0].insurer)??null,heading:groupHeading(groups,product)})),search.trim()!=="");
      return jump.length?<details className="schedule-jump" data-testid="schedule-jump"><summary>Jump to a policy ({jump.length})</summary>
        <ul>{jump.map(j=><li key={j.id}><a className="text-link" href={`#${j.id}`}>{j.insurer?`${j.insurer}: `:""}{j.heading}</a></li>)}</ul></details>:null;})()}

    {!loading&&benefits.length>0&&!search.trim()&&notListed.length>0&&<p className="schedule-not-listed" data-testid="schedule-not-listed">
      Not listed here: {namesInWords(notListed.map(d=>d.name))}. {notListed.length===1?"Its":"Their"} cover is on <Link className="text-link" href="/ledger">Coverage</Link>, and you can ask about {notListed.length===1?"it":"them"} in Ask DearPolicy.</p>}

    {!loading&&visible.some(b=>b.currencyFromSettings)&&<p className="schedule-not-listed" data-testid="schedule-currency-note">{SOME_AMOUNTS_USE_SETTINGS}</p>}

    {loading?<div className="empty-card" role="status">Loading your benefits…</div>
      :error&&!benefits.length?null
      :!benefits.length?<div className="empty-card">{stillReading?((readStalled||stuck.length)&&!retrying?"No benefits to show yet.":"Your documents are still being read. You can already ask a question in Ask DearPolicy."):(readyDocs??0)>0?<>No benefit details have been listed from your documents yet. <Link className="text-link" href="/coverage">Coverage</Link> shows the cover found in them, and you can ask about any policy in Ask DearPolicy.</>:readyDocs==null?<>No benefits yet.</>:<ScheduleEmptyUploads key={latestLoad.current} isOwner={isOwner} canManageList={canManageList}/>}</div>
      :!visible.length?<div className="empty-card">No benefit matches that search. Try another word.</div>
      :groups.map(([product,rows],groupIndex)=>
        <section className="section schedule-group" key={product} id={scheduleGroupId(groupIndex)}>
          <div className="section-heading"><div><div className="eyebrow">{shownInsurer(rows[0].insurer)??"POLICY"}</div><h2>{groupHeading(groups,product)}</h2></div>
            <small>{rows.every(r=>r.attention==="typed_hold"&&!r.quote)?"Amount not confirmed":shared(rows)?`${selectedPerson!.name} · shared policy`:(rows[0].documentOwners??rows[0].owners).length?(rows[0].documentOwners??rows[0].owners).join(" · "):canManageList?<Link className="text-link" href="/">Whose policy is this? →</Link>:"Not linked to anyone yet"}</small></div>
          {[...new Set(rows.filter(r=>r.attention!=="typed_hold"||!!r.quote).map(r=>namesToCheck[r.policyId]).filter(Boolean))].map(note=><p key={note} data-testid="schedule-name-to-check">{note}</p>)}
          {(()=>{const note=shared(rows);return note?<p className="muted" data-testid="shared-policy">{sharedPolicyText(note,selectedPerson!.name)}</p>:null;})()}
          {(()=>{const note=groupTermNote(rows.filter(r=>r.attention!=="typed_hold"||!!r.quote).map(r=>r.policyId),memberId?[dates[memberId]??[]]:family.map(m=>dates[m.id]??[]));return note?<p className="muted" data-testid="group-term">{note}</p>:null;})()}
          {(()=>{const k=[...new Set(rows.filter(r=>r.attention!=="typed_hold"||!!r.quote).map(r=>r.policyId))].map(id=>docKinds[id]).filter(Boolean);
            // Said only when every document of the group with a kind agrees, as on Home and Coverage.
            const plan=k.length&&k.every(x=>x.plan&&x.plan===k[0].plan)?k[0]:null;
            return <>
              {plan?.note?<p className="muted" data-testid="group-plan">{plan.note}</p>:null}</>;})()}
          {(()=>{
            // The sum a percentage row is worked out on, per person. When every such row of the policy shows the same lines,
            // they are said once above the rows (schedule-repeats.ts), not under each row.
            const basisOf=(b:Benefit):BasisLine[]=>{const l=paysLine(b);return l.established&&!hasAlternatives(b.alternatives)&&b.formulaKind==="sum_insured"?(b.calculatedAgainst??[]).filter(c=>c.amount).map(c=>({owner:c.owner,amount:c.amount as string,plan:c.plan})):[];};
            // Every row that is a share of the sum insured counts, also one that shows no sum: it must not sit under one.
            const basis=sharedBasis(rows.map(b=>b.formulaKind==="sum_insured"?basisOf(b):null));
            // Or, when the rows use more than one sum (one per printed plan) or some share row shows none, each plan's sum is said once and a row worked out on it names its plan.
            const plans=basis?null:basesByPlan(rows.map(b=>b.formulaKind==="sum_insured"?basisOf(b):null));
            const item=(benefit:Benefit)=>{const line=paysLine(benefit);
            // A readable but unsupported rule is neither an unread page nor
            // a confirmed amount. Never route it through old display or edit
            // branches. Only a currently authorized verbatim source is kept.
            if(benefit.attention==="typed_hold"||benefit.attention==="typed_source_rule")return <li key={benefit.id} className="benefit-item" data-testid="benefit-item" data-benefit-id={benefit.id} data-established="no">
              <div className="benefit-head"><strong>{benefit.benefitName}</strong></div>
              {benefit.attention==="typed_source_rule"&&benefit.sourcePage!=null&&benefit.quote?<><p className="pays-cell" data-testid="schedule-symbolic-rule">{line.text}</p><small className="muted">Printed rule, not a payment estimate.</small></>:<p className="muted-cell" data-testid="schedule-typed-hold">{line.text}</p>}
              {benefit.sourcePage!=null&&benefit.quote&&<details className="source-details" data-testid="schedule-typed-source">
                <summary>Policy wording · page {benefit.sourcePage}</summary>
                <p className="muted">{benefit.attention==="typed_source_rule"?"This is the policy’s printed rule, not a payment estimate.":"This wording is not a confirmed amount."}</p><blockquote>{benefit.quote}</blockquote>
                <Link className="text-link" href={"/policies#doc-"+benefit.policyId}>Open policy document</Link>
              </details>}
            </li>;
            return <li key={benefit.id} className="benefit-item" data-testid="benefit-item" data-established={line.established?"yes":"no"}>
              <div className="benefit-head"><strong>{benefit.benefitName}{benefit.nameSuffix}</strong>{!shared(rows)&&rowNamesOwners(benefit.owners,rows[0].documentOwners??rows[0].owners)&&<small>{benefit.owners.join(", ")}</small>}</div>
              {line.established&&hasAlternatives(benefit.alternatives)?<AlternativeAmountsBlock alternatives={benefit.alternatives} rowId={benefit.id}/>:<>
                <p className={line.established?"pays-cell":"muted-cell"}>{line.text}</p>
                {benefit.paidClaim&&<small className="pays-basis" data-testid="schedule-paid-claim">{benefit.paidClaim}</small>}
                {benefit.fallsNote&&<small className="pays-basis" data-testid="schedule-falls">{benefit.fallsNote}</small>}
                {benefit.replacedNote&&<small className="pays-basis" data-testid="schedule-replaced">{benefit.replacedNote}</small>}
                {line.established&&benefit.printedBeside&&<small className="pays-basis" data-testid="schedule-printed-beside">{benefit.printedBeside}</small>}
                {benefit.startsLater&&<small className="pays-basis" data-testid="schedule-starts-later">{benefit.startsLater}</small>}
                {pointsToScheduleSum(benefit,line.text)&&<small className="pays-basis" data-testid="schedule-sum-pointer">{SCHEDULE_SUM_POINTER} <Link className="text-link" href="/ledger">See Coverage →</Link></small>}
                {!basis&&!plans&&basisOf(benefit).map((c,i)=><small key={i} className="pays-basis">{c.owner}: {c.amount}{c.plan?` (${c.plan})`:""}</small>)}
                {plans&&planOf(basisOf(benefit))&&<small className="pays-basis" data-testid="schedule-row-plan">Sum insured used: {planOf(basisOf(benefit))}</small>}
                {plans&&line.established&&benefit.formulaKind==="sum_insured"&&!benefit.planColumns&&!benefit.wholeSum?.length&&!planOf(basisOf(benefit))&&<small className="pays-basis" data-testid="schedule-row-no-sum">Not worked out on the sums above.</small>}
                {line.established&&benefit.attention==="unreadable"&&benefit.wholeSum?.map((c,i)=><small key={i} className="pays-basis" data-testid="whole-sum">{c.owner}: {c.amount} ({c.plan}, from {c.source})</small>)}
              </>}
              {benefit.attention==="unreadable"&&CLARIFIABLE.has(benefit.formulaKind)&&<UnreadableAmount benefit={benefit} onSaved={async(message)=>{setStatus(message);await load();}} />}
              <details className="source-details">
                <summary>Source{benefit.sourcePage?` · page ${benefit.sourcePage}`:""} · {benefit.documentName}</summary>
                {benefit.quote?<blockquote>{benefit.quote}</blockquote>:<p className="muted">No quote from the document was saved for this benefit.</p>}
                {benefit.conditions.some(c=>c!==benefit.paidClaim)&&<ul>{benefit.conditions.filter(c=>c!==benefit.paidClaim).map((c,i)=><li key={i}>{c}</li>)}</ul>}
              </details>
            </li>;};
            // A row with no amount used and nothing the household can answer (a plan not known, a page not matched, a clause in words) sits
            // behind one control: it stays on the page, whole, but does not bury the figures above it (Live tester 28 Nov: 57,664px).
            const held=(b:Benefit)=>b.attention!=="typed_hold"&&b.attention!=="typed_source_rule"&&!paysLine(b).established&&!(b.attention==="unreadable"&&CLARIFIABLE.has(b.formulaKind));
            const {open,folded}=splitHeld(rows,held);
            // A long policy shows its first benefits and keeps the rest, whole and in order, behind one control that opens while searching; a row that asks the household a question is never in it.
            const {first,rest}=splitAfter(open,SHOWN_FIRST,b=>b.attention==="typed_hold"||b.attention==="typed_source_rule"||b.attention==="unreadable"&&CLARIFIABLE.has(b.formulaKind));
            return <>
              {basis&&<p className="muted" data-testid="schedule-basis">Where a benefit here is a share of the sum insured, the sum insured is: {basis.map(c=>`${c.owner}: ${c.amount}${c.plan?` (${c.plan})`:""}`).join("; ")}.</p>}
              {plans&&<p className="muted" data-testid="schedule-plan-bases">Where a benefit here says &ldquo;Sum insured used&rdquo;, it is worked out on:{plans.map(p=><span key={p.plan} className="pays-basis">{p.plan} · {p.lines.map(c=>`${c.owner}: ${c.amount}`).join("; ")}</span>)}</p>}
              {first.length>0&&<ul className="benefit-list">{first.map(item)}</ul>}
              {rest.length>0&&<details className="schedule-more" data-testid="schedule-more" open={search.trim()!==""}><summary>{rest.length===1?"1 more benefit":`${rest.length} more benefits`}</summary><ul className="benefit-list">{rest.map(item)}</ul></details>}
              {folded.length>0&&<details className="schedule-held" data-testid="schedule-held" open={search.trim()!==""}><summary>{folded.length===1?"1 benefit":`${folded.length} benefits`} with no amount we can use yet</summary><ul className="benefit-list">{folded.map(item)}</ul></details>}
            </>;
          })()}
        </section>)}

    {!!conditions.length&&<details className="section schedule-group source-details" data-testid="benefit-conditions">
      <summary>Exclusions, waiting periods and limits in these documents</summary>
      <p className="muted">These can reduce or rule out a payment. Whether one applies to a particular event is the insurer&rsquo;s decision.</p>
      <ul className="benefit-list">{conditions.map(condition=><li key={condition.id} className="benefit-item">
        <div className="benefit-head"><strong>{condition.description}</strong><small>{condition.cover?.trim()&&!isCodeName(condition.cover)?condition.cover:condition.documentName}{condition.owners?.length?<> · {condition.owners.join(" · ")}</>:condition.owners&&!condition.reference?<> · {canManageList?<Link className="text-link" href="/">Whose policy is this?</Link>:"not linked to anyone yet"}</>:null}</small></div>
        <details className="source-details"><summary>Source{condition.sourcePage?` · page ${condition.sourcePage}`:""}</summary><blockquote>{condition.quote}</blockquote></details>
      </li>)}</ul>
    </details>}
  </div>;
}

/** The one clarification a household can be asked here: the document shows
 * this benefit but its amount is unreadable, and the person holding the
 * paper copy can read it. Saved as the household's own statement. */
function UnreadableAmount({benefit,onSaved}:{benefit:Benefit;onSaved:(message:string)=>Promise<void>}){
  // Typing in an amount changes the household's benefits: the owner's (components/household-role).
  const canManage=useCanManageHousehold();
  const [open,setOpen]=useState(false);
  const [amount,setAmount]=useState("");
  const [currency,setCurrency]=useState(benefit.currency??"");
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  async function save(){
    const value=Number(amount.replace(/,/g,""));
    if(!amount.trim()||!Number.isFinite(value)||value<=0){setError("Enter the amount as printed, for example 5,000.");return;}
    if(!currency){setError("Choose the currency printed next to the amount.");return;}
    setSaving(true);setError("");
    try{
      const response=await fetch("/api/benefits",{method:"PATCH",headers:{"content-type":"application/json"},
        body:JSON.stringify({id:benefit.id,formula:{kind:benefit.formulaKind,value,currency,factKey:benefit.factKey,offsetDays:benefit.offsetDays,maximumDays:benefit.maximumDays}})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||payload.error)throw new Error(payload.error);
      setOpen(false);await onSaved(`Saved the amount for “${benefit.benefitName}”.`);
    }catch(e){setError(customerError(e,"That amount couldn't be saved. Try again."));}
    finally{setSaving(false);}
  }
  if(!canManage)return null;
  if(!open)return <button type="button" className="link-button" onClick={()=>setOpen(true)}>I can read the amount on my copy</button>;
  return <div className="clarify-amount">
    <div className="schedule-amount-row">
      <CurrencyPicker value={currency} onChange={setCurrency} />
      <input aria-label="Amount as printed" inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Amount as printed" />
      <button type="button" className="button primary compact" disabled={saving} onClick={()=>void save()}>{saving?"Saving…":"Save"}</button>
      <button type="button" className="button secondary compact" disabled={saving} onClick={()=>setOpen(false)}>Cancel</button>
    </div>
    {error&&<small role="alert" className="row-error">{error}</small>}
  </div>;
}

