"use client";
import { planNotCover } from "@/lib/coverage/plan-not-cover";
import { normalizeCoverageCategory } from "@/lib/insurance";
import Link from "next/link";
import { Suspense,useEffect,useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatMoney, statedCurrencyCode } from "@/lib/format/currency";
import { lineFigure } from "@/lib/coverage/line-period";
import { documentName } from "@/lib/policies/document-name";
import { sharedPolicyText,type SharedPolicyNote } from "@/lib/policies/shared-policy";
import { coverSummary,type CoverSummary,type SummaryCover } from "@/lib/coverage/cover-summary";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { useCanManageHousehold } from "@/components/household-role";
import { useGuidedEntryMode } from "@/components/guided-entry-mode";
import { stepBesideLink } from "@/lib/policies/member-step";

type Confirmed={id:string;endedText?:string;nameToCheck?:string;amount:string|null;period?:string|null;currency:string|null;coverage_product_name:string|null;notes:string|null;source_page:number|null;evidence_text:string|null;evidence_verified:boolean;policy_id:string;insurer:string|null;product_name:string|null;policy_number:string|null;document_role:string|null;document_authority_label:string|null;effective_date:string|null;original_filename:string};
type Derived={id:string;amount:string|null;currency:string|null;display_amount:string|null;product_name:string|null;insurer:string|null;policy_number:string|null;ownership_source_page:number|null;ownership_evidence_text:string|null;ownership_name:string;reference_name:string;reference_role:string|null;reference_notes:string|null};
type Reference={id:string;product_name:string|null;notes:string|null;source_page:number|null;policy_id:string;insurer:string|null;document_product:string|null;document_role:string|null;original_filename:string;document_name:string};
/** A row of the person's benefit table (lib/benefit-table) for this category, with the figure its document prints. */
type TableRow={endedText?:string;nameToCheck?:string;benefit:string;product:string;cover:string;plan:string|null;figure:string;note:string|null;detail:string|null;document:string;page:number;excerpt:string;shared?:SharedPolicyNote|null};
type Payload={member:{id:string;name:string};category:string;confirmed:Confirmed[];derived:Derived[];reference:Reference[];table?:TableRow[];kind?:{current:string[];note:string|null}|null;notFullyRead?:string|null;verdict?:"covered"|"on_file"|"not_found";coverageResponsePartial?:true;error?:string};
// A malformed sibling is partial even when it is not literally null.
function validConfirmedRow(x:Confirmed|null):x is Confirmed{
 const text=(v:unknown)=>v==null||typeof v==="string";
 const page=x?.source_page;
 if(!x||typeof x.id!=="string"||!x.id||typeof x.policy_id!=="string"||!x.policy_id||
  typeof x.evidence_verified!=="boolean"||typeof x.original_filename!=="string"||!([x.coverage_product_name,x.product_name,x.insurer,x.policy_number,x.notes,x.document_role,
    x.document_authority_label,x.effective_date,x.original_filename,x.endedText,x.nameToCheck,x.evidence_text].every(text))||
  (page!=null&&(!Number.isSafeInteger(page)||page<=0))||
  (x.evidence_verified&&(typeof page!=="number"||typeof x.evidence_text!=="string"||!x.evidence_text.trim())))return false;
 const period=x.period??null;
 if(period!==null&&!["day","week","month","year"].includes(period))return false;
 return x.amount===null?text(x.currency)&&period===null:
  typeof x.amount==="string"&&/^\d+(?:\.\d+)?$/.test(x.amount)&&Number.isFinite(Number(x.amount))&&text(x.currency);
}
// Validate the supplemental rendered rows before admitting the detail payload.
function validCoverageExtras(d:Payload):boolean{
 const text=(v:unknown)=>v==null||typeof v==="string";
 const word=(v:unknown)=>typeof v==="string"&&!!v.trim();
 const page=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
 const moneyText=(v:unknown)=>v===null||typeof v==="string"&&/^\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v));
 const strings=(v:unknown)=>Array.isArray(v)&&v.every(word);
 return (d.table==null||Array.isArray(d.table)&&d.table.every(x=>!!x&&[x.benefit,x.product,x.cover,x.figure,x.document,x.excerpt].every(word)&&page(x.page)&&
  [x.plan,x.note,x.detail,x.endedText,x.nameToCheck].every(text)&&
  (x.shared==null||strings(x.shared.others)&&text(x.shared.ownSum))))&&
  Array.isArray(d.reference)&&d.reference.every(x=>!!x&&word(x.id)&&word(x.policy_id)&&word(x.document_name)&&typeof x.original_filename==="string"&&
   [x.product_name,x.notes,x.insurer,x.document_product,x.document_role].every(text)&&(x.source_page==null||page(x.source_page)))&&
  Array.isArray(d.derived)&&d.derived.every(x=>!!x&&word(x.id)&&moneyText(x.amount)&&word(x.ownership_name)&&word(x.reference_name)&&
   [x.currency,x.display_amount,x.product_name,x.insurer,x.policy_number,x.ownership_evidence_text,x.reference_role,x.reference_notes].every(text)&&
   (x.ownership_source_page==null||page(x.ownership_source_page)))&&
  (d.kind==null||strings(d.kind.current)&&text(d.kind.note))&&text(d.notFullyRead)&&
  (d.verdict!=="covered"||d.confirmed.length>0||d.derived.length>0||!!d.table?.length||!!d.kind?.current.length);
}
// The sibling dashboard may establish the exact person while a malformed
// supplemental summary cannot establish any aggregate or date.
function validSummaryCover(c:SummaryCover):boolean{
 const text=(v:unknown)=>v==null||typeof v==="string";
 const amount=(v:unknown)=>v==null||typeof v==="number"&&Number.isFinite(v)&&v>=0;
 const flag=(v:unknown)=>v==null||typeof v==="boolean";
 const strings=(v:unknown)=>v==null||Array.isArray(v)&&v.every(x=>typeof x==="string");
 return ["covered","on_file","not_covered"].includes(c.status)&&amount(c.amount)&&amount(c.partialAmount)&&
  [c.displayAmount,c.currency,c.startsText,c.endedText,c.partialDisplay].every(text)&&!(c.startsText&&c.endedText)&&
  (c.count==null||Number.isSafeInteger(c.count)&&c.count>=0)&&strings(c.policyNames)&&strings(c.sources)&&[c.reviewRequired,c.partial].every(flag)&&
  (c.parts==null||Array.isArray(c.parts)&&c.parts.every(p=>!!p&&typeof p.name==="string"&&amount(p.amount)&&
   [p.currency,p.period,p.startsText,p.endedText].every(text)&&!(p.startsText&&p.endedText)&&[p.accelerates,p.conditional,p.noFigure,p.otherTile].every(flag)));
}
/** A partial result may retain only the server's complete verified
 * source-bearing rows for this accepted scope. The rest of the payload
 * is unknown; do not spread it through JSX or infer a verdict/total. */
function partialConfirmed(d:Payload):Payload|null{
 const optionalText=(v:unknown):v is string|null|undefined=>v==null||typeof v==="string";
 if(d.verdict!=="covered"||!d.member||typeof d.member.id!=="string"||!d.member.id||
    typeof d.member.name!=="string"||!d.member.name.trim())return null;
 const rows:Confirmed[]=[];
 for(const x of d.confirmed){
   if(!x||x.evidence_verified!==true||typeof x.id!=="string"||!x.id||typeof x.policy_id!=="string"||!x.policy_id||
      typeof x.source_page!=="number"||!Number.isSafeInteger(x.source_page)||x.source_page<=0||
      typeof x.evidence_text!=="string"||!x.evidence_text.trim()||
      ![x.coverage_product_name,x.product_name,x.insurer,x.policy_number,x.notes,x.document_role,x.document_authority_label,
        x.effective_date,x.original_filename,x.endedText,x.nameToCheck].every(optionalText)||
      !(x.coverage_product_name?.trim()||x.product_name?.trim()||x.original_filename?.trim()))continue;
   const period=x.period??null;
   if(period!==null&&!["day","week","month","year"].includes(period))continue;
   if(x.amount!==null){
     if(typeof x.amount!=="string"||!/^\d+(?:\.\d+)?$/.test(x.amount)||!Number.isFinite(Number(x.amount))||
        typeof x.currency!=="string"||!/^\w{3}$/.test(x.currency)||statedCurrencyCode(x.currency)!==x.currency)continue;
     const figure=lineFigure(d.category,Number(x.amount),x.evidence_text);
     if(figure.amount===null||figure.period!==period)continue;
   }else if(!optionalText(x.currency)||period!==null)continue;
   rows.push({id:x.id,policy_id:x.policy_id,evidence_verified:true,source_page:x.source_page,evidence_text:x.evidence_text,
     // A partial response cannot independently establish a figure, even when its types are valid.
     amount:null,currency:null,period:null,coverage_product_name:x.coverage_product_name??null,
     product_name:x.product_name??null,insurer:x.insurer??null,policy_number:x.policy_number??null,notes:null,
     document_role:null,document_authority_label:null,effective_date:null,
     original_filename:x.original_filename??"",endedText:x.endedText??undefined});
 }
 const unique=rows.filter(x=>d.confirmed.filter(y=>y?.id===x.id).length===1);
 if(!unique.length)return null;
 return {member:{id:d.member.id,name:d.member.name},category:d.category,verdict:"covered",coverageResponsePartial:true,
   confirmed:unique,derived:[],reference:[],table:[],kind:null,notFullyRead:null};
}

/** An amount with the currency the document states -- never an assumed one. */
function money(value:string|null,currency:string|null){if(value==null)return null;return currency?formatMoney(value,currency):`${Number(value).toLocaleString()} (currency not stated)`;}
function role(v:string|null){const t=(v??"document").replaceAll("_"," ");return t.charAt(0).toUpperCase()+t.slice(1);}
type DetailState={scope:string;data:Payload|null;summary:CoverSummary|null;dates:"waiting"|"in"|"failed";dashboardSettled:boolean};
function CoverageContent(){
 const guidedMode=useGuidedEntryMode();const params=useSearchParams();
 const members=params.getAll("member"),categories=params.getAll("category");
 const invalidParams=members.length>1||categories.length>1||members.length===1&&!members[0].trim()||categories.length===1&&!categories[0].trim();
 const member=invalidParams?"":members[0]??"",requestedCategory=invalidParams?"":categories[0]??"",category=requestedCategory?normalizeCoverageCategory(requestedCategory):"";
 const scope=JSON.stringify([member,category]),[loaded,setLoaded]=useState<DetailState|null>(null);
 // React may render new query params before passive effect cleanup. Only
 // an accepted payload tagged with this exact member AND category is visible.
 const current=loaded?.scope===scope?loaded:null;
 const data=current?.data&&(current.data.error||current.dashboardSettled&&current.data.member?.id===member&&current.data.category===category)?current.data:null;
 const summary=data&&!data.error&&!data.coverageResponsePartial&&current?.dashboardSettled?current.summary:null,dates=current?.dates??"waiting";
 const waitingForAuthority=!!current&&!current.dashboardSettled;
 const canManage=useCanManageHousehold();
 // Missing query parameters are an overview request, not a coverage gap.
 useEffect(()=>{if(!invalidParams&&(!member||!category))window.location.replace("/ledger");},[member,category,invalidParams]);
 useEffect(()=>{
  if(!member||!category)return;
  const initial:DetailState={scope,data:null,summary:null,dates:"waiting",dashboardSettled:false};
  setLoaded(initial);
  let live=true,denied=false;
  const controller=new AbortController();
  const change=(f:(value:DetailState)=>DetailState)=>{
   if(!live||denied)return;
   setLoaded(prev=>prev?.scope===scope?f(prev):prev);
  };
  const unavailable=()=>{
   if(!live||denied)return;
   denied=true;controller.abort();clearTimeout(late);
   setLoaded({scope,data:{error:"unavailable"} as Payload,summary:null,dates:"failed",dashboardSettled:true});
  };
  // A transient dashboard/date lookup failure may leave the freshly
  // checked detail visible, but it cannot claim its dates or a total.
  const datesFailed=()=>change(prev=>({...prev,summary:null,dates:"failed",dashboardSettled:true}));
  const late=setTimeout(()=>change(prev=>prev.dates==="waiting"?{...prev,dates:"failed"}:prev),30_000);
  const dashboard=async()=>{
   try{
    let response:Response;
    try{response=await fetch(`/api/dashboard?familyMemberId=${encodeURIComponent(member)}&poll=1`,{signal:controller.signal});}
    catch{if(live&&!denied)datesFailed();return;}
    if(!live||denied)return;
    if(!response.ok){if(response.status>=500)datesFailed();else unavailable();return;}
    const d=await response.json() as {activeMember?:{id:string}|null;coverages?:(SummaryCover&{category:string})[];error?:string}|null;
    if(!live||denied)return;
    if(!d||d.error||d.activeMember?.id!==member||!Array.isArray(d.coverages)||d.coverages.some(c=>!c||typeof c.category!=="string")){unavailable();return;}
    const c=d.coverages.find(x=>x.category===category);
    if(c&&!validSummaryCover(c)){datesFailed();return;}
    const nextSummary=c?coverSummary(c):null;
    change(prev=>({...prev,summary:nextSummary,dates:"in",dashboardSettled:true}));
   }catch{if(live&&!denied)unavailable();}
   finally{clearTimeout(late);}
  };
  const detail=async()=>{
   try{
    const response=await fetch(`/api/coverage?familyMemberId=${encodeURIComponent(member)}&category=${encodeURIComponent(category)}`,{signal:controller.signal});
    if(!live||denied)return;
    if(!response.ok){unavailable();return;}
    const d=await response.json() as Payload|null;
    if(!live||denied)return;
    if(!d||d.error||d.member?.id!==member||typeof d.member.name!=="string"||!d.member.name.trim()||d.category!==category||
       !["covered","on_file","not_found"].includes(d.verdict??"")){unavailable();return;}
    if(!Array.isArray(d.confirmed)){unavailable();return;}
    if(!validCoverageExtras(d)||d.confirmed.some(x=>!validConfirmedRow(x))||new Set(d.confirmed.map(x=>x.id)).size!==d.confirmed.length){
     const partial=partialConfirmed(d);
     if(!partial){unavailable();return;}
     change(prev=>({...prev,data:partial,summary:null}));
    }else change(prev=>({...prev,data:d}));
   }catch{if(live&&!denied)unavailable();}
  };
  // A scope/auth denial on either authoritative read clears both. Even a
  // transport that ignores abort cannot restore an earlier or denied scope.
  void dashboard();void detail();
  return()=>{live=false;controller.abort();clearTimeout(late);};
 },[member,category,scope]);
 if(invalidParams)return <div className="page cover-detail-page"><p role="alert">The requested person or cover could not be confirmed.</p><Link href="/ledger">Open Coverage</Link></div>;
 if(!member||!category)return <div className="page"><p className="lead">Opening your coverage…</p></div>;// No verdict before the answer is in: while loading, or when it failed, the page shows neither "Covered" nor
 // "Not found" (Live tester, 31 Oct: "Not found in your documents" flashed before "Covered").
 const ready=Boolean(data&&!data.error&&current?.dashboardSettled&&data.member?.id===member&&data.category===category);// The verdict Home's tile gives too (lib/coverage/cover-verdict.ts).
 const covered=ready&&data!.verdict==="covered",onFile=ready&&data!.verdict==="on_file";return <div className="page cover-detail-page"><header className="page-header compact"><div><h1>{category||"Coverage"}</h1><p className="lead">{!data?waitingForAuthority&&dates==="failed"?"DearPolicy couldn’t check its dates yet. Refresh the page to try again.":"Loading…":!ready?"This cover could not be loaded.":data.coverageResponsePartial?`Showing confirmed coverage details for ${data.member.name}. Other details are unavailable. Dates and totals are not confirmed here.`:covered&&summary?.starts?`Cover for ${data.member?.name??"this family member"} starts ${summary.starts}, from the documents below.`:covered&&summary?.ended?`Cover for ${data.member?.name??"this family member"} ended ${summary.ended}, from the documents below.`:covered&&dates==="waiting"?"Loading…":covered&&dates==="failed"?`On file for ${data.member?.name??"this family member"}, but DearPolicy couldn\u2019t check its dates. Refresh the page to try again.`:covered?`Cover found in ${data.member?.name??"this family member"}’s documents.`:onFile?`A document on file mentions this cover, but none shows yet that it is ${data.member?.name??"this family member"}\u2019s.`:`Not found in the personal policies uploaded for ${data.member?.name??"this family member"}.`}</p></div><div className="hero-actions"><Link href={`/?familyMemberId=${member}`} className="button secondary">← Home</Link><Link href={`/ledger?member=${encodeURIComponent(member)}`} className="text-link">All of {data?.member?.name??"their"}{data?.member?.name?"\u2019s":""} cover →</Link></div></header>{data?.error&&<div className="alert error">DearPolicy couldn&rsquo;t load this cover just now. Your documents are safe. Please refresh the page in a moment.</div>}
 {ready && data?<>
 {covered&&summary?.lines.length?<section className="section evidence-section" data-testid="cover-summary"><div className="section-heading"><div><h2 className={summary.total?"cover-summary-total":undefined}>{summary.total?summary.total:summary.lines.length>1?"Benefits by policy":"Benefit on file"}</h2></div></div>{summary.total?<p className="cover-summary-from">Paid by {summary.lines.map(l=>l.name).join(", ")}.{summary.lines.some(l=>l.notes.length)?` ${summary.lines.flatMap(l=>l.notes).join("; ").replace(/^./,ch=>ch.toUpperCase())}.`:""}</p>:<ul className="cover-summary-list">{summary.lines.map((l,i)=><li key={`${l.name}:${i}`}><span className="cover-summary-name">{l.name}</span><strong className="cover-summary-amount">{l.amount??"No amount shown here"}</strong>{l.notes.length?<small>{l.notes.join("; ")}</small>:null}</li>)}</ul>}{summary.why?<p className="muted">{summary.why}</p>:null}</section>:null}
 <section className="section evidence-section"><div className="section-heading"><div><h2>{data.coverageResponsePartial?"Confirmed details on file":covered&&planNotCover(category)?"On file":covered&&summary?.starts?`Starts ${summary.starts}`:covered&&summary?.ended?`Ended ${summary.ended}`:covered&&dates==="waiting"?"Checking its dates…":covered&&dates==="failed"?"On file":covered?"Covered":onFile?"Not confirmed as yours":"Not found in your documents"}</h2></div></div>{data?.kind?.note&&covered?<p>{data.kind.note}</p>:null}{data?.confirmed?.length?<div className="evidence-list">{data.confirmed.map(x=><div className={`evidence-card ${x.evidence_verified?"verified":"unverified"}`} key={x.id}><div className="evidence-card-head"><div><strong>{x.coverage_product_name??documentName(x)}</strong><span>{shownInsurer(x.insurer)??"Insurer"}{x.policy_number?` · ${x.policy_number}`:""}</span></div><span className={`evidence-badge ${x.evidence_verified?"verified":"review"}`}>{data.coverageResponsePartial?"Source on file · amount not confirmed":x.evidence_verified?"Confirmed in your own document":"Figure not yet confirmed"}</span></div>{x.amount!=null&&<div className="evidence-amount">{money(x.amount,x.currency)}{x.period?` a ${x.period}`:""}</div>}<div className="evidence-meta"><span>{x.document_authority_label??role(x.document_role)}</span>{x.source_page&&<span>Page {x.source_page}</span>}{x.effective_date&&<span>Effective {x.effective_date}</span>}</div>{x.evidence_text&&<details className="source-details" open={!x.evidence_verified}><summary>Source{x.source_page?` · page ${x.source_page}`:""}</summary><blockquote>“{x.evidence_text}”</blockquote></details>}{x.notes&&<p>{x.notes}</p>}{x.endedText&&<p data-testid="trip-ended-row">This trip ended on {x.endedText}.</p>}{x.nameToCheck&&<p data-testid="name-to-check">{x.nameToCheck}</p>}</div>)}</div>:data?.derived?.length?<div className="evidence-list">{data.derived.map(x=><div className="evidence-card verified" key={x.id}><div className="evidence-card-head"><div><strong>{x.product_name??category}</strong><span>{shownInsurer(x.insurer)??"Insurer"}{x.policy_number?` · ${x.policy_number}`:""}</span></div><span className="evidence-badge verified">Benefit</span></div>{x.amount!=null&&<div className="evidence-amount">{money(x.amount,x.currency)}</div>}{x.display_amount&&<div className="evidence-amount">{x.display_amount}</div>}<p>Your plan is confirmed by <b>{x.ownership_name}</b>; this benefit is described in <b>{x.reference_name}</b>.</p>{x.ownership_evidence_text&&<details className="source-details"><summary>Source{x.ownership_source_page?` · page ${x.ownership_source_page}`:""}</summary><blockquote>“{x.ownership_evidence_text}”</blockquote></details>}<div className="evidence-meta">{x.ownership_source_page&&<span>Shows it&rsquo;s yours · page {x.ownership_source_page}</span>}<span>Product info · {role(x.reference_role)}</span></div></div>)}</div>:data?.table?.length?<div className="empty-card">Your benefit table shows this cover, with the amounts your documents print, below.</div>:covered?<div className="empty-card">{`Your documents show ${data!.kind!.current.join(", ")}. Its amounts are on Coverage.`}</div>:<div className="empty-card">None of the personal policies you uploaded show this cover. That is not the same as having no cover: a policy you have not uploaded may include it.{data?.notFullyRead?<> {stepBesideLink(data.notFullyRead,canManage)} <Link href="/policies">Open Documents</Link></>:null}</div>}</section>
 {data?.table?.length?<section className="section evidence-section"><div className="section-heading"><div><h2>Benefit amounts in your documents</h2></div></div><div className="evidence-list">{data.table.map((x,i)=><div className="evidence-card verified" key={`${x.document}:${x.page}:${i}`}><div className="evidence-card-head"><div><strong>{x.benefit}</strong><span>{x.product}{x.plan?` · ${x.plan}`:""}</span></div><span className="evidence-badge verified">Benefit table</span></div><div className="evidence-amount">{x.figure}</div>{x.detail&&<p>{x.detail}</p>}{x.note&&<p>{x.note}</p>}{x.endedText&&<p data-testid="trip-ended-row">This trip ended on {x.endedText}.</p>}{x.nameToCheck&&<p data-testid="name-to-check">{x.nameToCheck}</p>}{x.shared&&x.shared.ownSum!==x.figure&&<p className="muted" data-testid="shared-policy">{sharedPolicyText(x.shared,data.member.name,"this figure")}</p>}<details className="source-details"><summary>Source · {x.document} · page {x.page}</summary><blockquote>“{x.excerpt}”</blockquote></details></div>)}</div></section>:null}
 {!data.coverageResponsePartial&&<section className="section evidence-section"><div className="section-heading"><div><h2>Supporting documents</h2></div></div><div className="evidence-list">{data?.reference?.length?data.reference.map(x=><div className="evidence-card reference" key={x.id}><div className="evidence-card-head"><div><strong>{x.product_name??x.document_name}</strong><span>{shownInsurer(x.insurer)??"Insurer"} · {role(x.document_role)}</span></div><span className="evidence-badge reference">Product info</span></div>{x.notes&&<p>{x.notes}</p>}{x.source_page&&<div className="evidence-meta"><span>Page {x.source_page}</span></div>}</div>):<div className="empty-card">No separate product info was needed for this.</div>}</div></section>}
 <section className="section">{guidedMode==="unavailable"?<p className="muted">Guided policy checks aren’t available right now. <Link className="text-link" href="/policies">Open Documents</Link>.</p>:<Link href={`/chat?member=${encodeURIComponent(member)}`} className="incident-card"><span className="incident-mark">✦</span><span><strong>{guidedMode==="guided"?"Check a listed policy fact":"Ask DearPolicy about this cover"}</strong><small>{guidedMode==="guided"?"Choose a topic. Check the printed amount or wording and its source page. Claim estimates aren’t available in this beta.":"For a claim question, DearPolicy will use the personal cover above first and then apply the relevant claim wording."}</small></span><b>→</b></Link>}</section>
 </>:data?null:<section className="section"><div className="empty-card" role="status">{waitingForAuthority&&dates==="failed"?"Waiting for the coverage details to be confirmed.":"Loading this cover…"}</div></section>}</div>}
export default function CoveragePage(){return <Suspense fallback={<div className="page">Loading where this comes from…</div>}><CoverageContent/></Suspense>}

