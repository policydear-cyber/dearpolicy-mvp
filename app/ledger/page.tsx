"use client";

import { Icon } from "@/components/icons";
import { useCanManageHousehold, useIsHouseholdOwner } from "@/components/household-role";
import Link from "next/link";
import { useEffect,useMemo,useState } from "react";
import { StuckDocuments,canRetryNow,stuckDocuments,stuckTitle,type ReadingDocument } from "@/components/reading-status";
import { coveragePersonKinds,isToConfirm,kindOfName,listOf,type ScheduleLine } from "@/components/cover-kinds";
import { AlternativeAmountsBlock,hasAlternatives,type AlternativeAmounts } from "@/components/alternative-amounts";
import { BenefitTableCoverage,type BenefitTableData } from "@/components/benefit-table-coverage";
import { send } from "@/components/customer-fetch";
import { shownInsurer } from "@/lib/policies/insurer-name";
import { UnreadUploadsLine, useUnreadUploads } from "@/components/unread-uploads";

/** Coverage: what each plan pays, for each person, as the documents state it.
 *
 * V1.1: read-only for households. Each row shows what the documents
 * establish and where (collapsed), and says so when no figure is stated.
 * Fixing rows, adding rows and re-checking documents moved to the operator
 * area (/operator/coverage): a household never repairs DearPolicy's reading.
 * Documents not yet read into this view are read automatically, without a
 * click. */
type Row={
  id:string;familyMemberId:string;ownerName:string;policyId:string|null;planName:string;insurer:string|null;
  eventType:string;eventLabel:string;detail:string|null;cause:"accident"|"illness"|null;
  paysKind:string;amount:number|null;currency:string;conditions:string[];sourcePage:number|null;quote:string|null;
  origin:"schedule"|"wording"|"person";status:"proposed"|"confirmed"|"rejected";pays:string;hasFigure:boolean;
  /** Two documents print different amounts for this row: drawn as one either/or block, never a total. */
  alternatives?:AlternativeAmounts|null;
};
type Member={id:string;display_name:string;relationship:string};
/** A line a schedule lists for a person that no row below shows (it prints no amount, or no currency): GET /api/ledger. */
type Line=ScheduleLine&{ownerName:string};
type Reading={pending:number;inProgress:boolean;documents?:ReadingDocument[]};
const slug=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-");


/** The server's pays text, read aloud: a capital first letter, and "after the first 1" says what the 1 counts. */
const plainPays=(pays:string)=>pays.replace(/after the first (\d+)\b(?! day)/,(_,n)=>`after the first ${n==="1"?"day":n+" days"}`).replace(/^./,c=>c.toUpperCase());

/** The amount in plain words: a row the documents give no figure for says so, without "on file" or "as stated". */
function amountLine(row:Row){
  if(row.hasFigure)return plainPays(row.pays);
  // A plan type's usual benefit, seeded from a schedule line, is not cover the documents confirm.
  if(isToConfirm(row))return "Plans like this usually include this. Your documents don’t confirm it or print an amount.";
  if(row.paysKind==="stated"||!row.pays)return "Covered. Your documents don’t print an amount for this.";
  return plainPays(row.pays);
}

/** Conditions short enough to read at a glance go on the row; longer clauses stay in the details. */
const SHORT=80;
function glanceConditions(row:Row){
  const lines=[...(row.cause?[row.cause==="accident"?"Only after an accident":"Only for an illness"]:[]),...row.conditions.filter(c=>c.length<=SHORT).slice(0,2)];
  const more=row.conditions.length-row.conditions.filter(c=>c.length<=SHORT).slice(0,2).length;
  return {lines,more};
}

function sourceLabel(row:Row){
  if(row.origin==="person")return "Added by you";
  const page=row.sourcePage?`, page ${row.sourcePage}`:"";
  return row.origin==="schedule"?`Your schedule or certificate${page}`:`Your policy wording${page}`;
}

/** With DEARPOLICY_BENEFIT_TABLE on, Coverage is the benefit table; switched off (the server answers enabled:false),
 * the ledger view below, unchanged. */
/** Coverage with no documents yet: the owner gets the way to upload; an invited member, who cannot upload, is told who can;
 * while the role is still loading, neither (Premiums does the same, app/records/page.tsx). */
function NothingYet({isOwner,isMember}:{isOwner:boolean;isMember:boolean}){
  const unread=useUnreadUploads(isOwner||isMember);
  if(unread)return <UnreadUploadsLine count={unread} member={isMember}/>;
  // Until the unread count is in, only "Nothing here yet.", so an upload ask never shows and then swaps (Test engineer, PR 848).
  if((isOwner||isMember)&&unread===undefined)return <>Nothing here yet.</>;
  if(isOwner)return <>Nothing here yet. Upload a policy schedule or certificate. <Link className="button primary" href="/policies" data-testid="coverage-upload-first">Upload a document</Link></>;
  if(isMember)return <>Nothing here yet. The household owner can upload a policy schedule or certificate.</>;
  return <>Nothing here yet.</>;
}

/** A request that is never answered left "Loading your coverage…" up for good. Longer than the server itself takes: a slow
 * answer that is on its way is waited for (Test engineer 1, PR 1619). */
const LOAD_LIMIT_MS=120_000;
const NotLoaded=()=><div className="alert error" role="alert"><strong>Your coverage could not be loaded.</strong><span> Please refresh the page in a moment.</span></div>;

export default function CoveragePage(){
  // undefined while loading; null (switched off, which the server says) shows the ledger view. That view cannot
  // start a second paid read: with the switch on, the ledger's reads stop on the server (lib/ledger/extract.ts).
  // "lost": no answer, or an error, so which view this household has isn't known, and neither is shown: the ledger's rows
  // may be older than the table's.
  const [table,setTable]=useState<BenefitTableData|null|undefined|"lost">(undefined);
  const loadTable=async()=>{
    try{
      const res=await send("/api/benefit-table",{cache:"no-store",timeoutMs:LOAD_LIMIT_MS});
      const data=await res.json().catch(()=>({}));
      // A later check that fails keeps the view on screen.
      if(res.status>=500){setTable(now=>now===undefined?"lost":now);return;}
      setTable(res.ok&&data.enabled?data as BenefitTableData:null);
    }catch{setTable(null);}
  };
  useEffect(()=>{void loadTable();},[]);
  if(table===undefined)return <div className="page"><p className="muted" role="status">Loading your coverage…</p></div>;
  if(table==="lost")return <div className="page"><header className="page-header compact"><div><h1><span className="title-icon"><Icon name="ledger"/></span>Who is covered for what</h1></div></header><NotLoaded/></div>;
  return table?<BenefitTableCoverage data={table} reload={loadTable}/>:<LedgerCoveragePage/>;
}

function LedgerCoveragePage(){
  const isOwner=useIsHouseholdOwner(),canManage=useCanManageHousehold();
  const [rows,setRows]=useState<Row[]>([]);
  const [lines,setLines]=useState<Line[]>([]);
  const [family,setFamily]=useState<Member[]>([]);
  const [member,setMember]=useState("");
  const [error,setError]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [reading,setReading]=useState<Reading>({pending:0,inProgress:false});
  const [autoRead,setAutoRead]=useState(false);
  /** The read was asked for and finished, but documents are still unread:
   * say so and offer another try, instead of "still being read" forever. */
  const [readStalled,setReadStalled]=useState(false);
  const stuck=stuckDocuments(reading.documents);
  const [retrying,setRetrying]=useState(false);
  /** Kinds of cover each person has on Benefits (by benefit name), so a benefit listed only there is not called missing. */
  const [benefitKinds,setBenefitKinds]=useState<Record<string,string[]>>({});
  useEffect(()=>{
    fetch("/api/benefits",{cache:"no-store"}).then(r=>r.ok?r.json():null).then((d:{benefits?:{benefitName:string;owners?:string[]}[]}|null)=>{
      const by:Record<string,Set<string>>={};
      for(const b of d?.benefits??[])for(const owner of b.owners??[])(by[owner]??=new Set()).add(kindOfName(b.benefitName).id);
      setBenefitKinds(Object.fromEntries(Object.entries(by).map(([k,v])=>[k,[...v]])));
    }).catch(()=>undefined);
  },[]);

  const load=async(who=member):Promise<Reading|null>=>{
    try{
      const res=await send("/api/ledger"+(who?"?familyMemberId="+encodeURIComponent(who):""),{cache:"no-store",timeoutMs:LOAD_LIMIT_MS});
      const data=await res.json().catch(()=>({}));
      if(!res.ok)throw new Error("load");
      const next:Reading=data.reading??{pending:0,inProgress:false};
      setRows((data.rows??[]).filter((r:Row)=>r.status!=="rejected"));setLines(data.scheduleLines??[]);setFamily(data.family??[]);setReading(next);setError(false);
      if(!next.pending)setReadStalled(false);
      return next;
    }catch{setError(true);return null;}
    finally{setLoaded(true);}
  };
  // "?member=<id>" (from a Family card) opens on that person.
  useEffect(()=>{
    let who="";
    try{who=new URLSearchParams(window.location.search).get("member")??"";}catch{/* no filter */}
    if(who)setMember(who);
    void load(who);
  },[]); // eslint-disable-line react-hooks/exhaustive-deps
  const readNow=async()=>{
    try{
      const res=await fetch("/api/ledger",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"read"})});
      const after=await load();
      setReadStalled(!res.ok||!!(after&&after.pending>0&&!after.inProgress));
    }catch{setReadStalled(true);}
  };
  // Documents not yet read into this view are read now, once, silently.
  useEffect(()=>{
    if(!reading.pending||reading.inProgress||autoRead)return;
    setAutoRead(true);
    void readNow();
  },[reading.pending,reading.inProgress]); // eslint-disable-line react-hooks/exhaustive-deps
  const retry=async()=>{setRetrying(true);setReadStalled(false);await readNow();setRetrying(false);};
  useEffect(()=>{
    if(!reading.inProgress)return;
    const id=setInterval(()=>{void load();},4000);
    return ()=>clearInterval(id);
  },[reading.inProgress]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Person, then kind of cover. A person with no rows is listed too, so a gap is never just an absence. */
  const people=useMemo(()=>{
    const names=member?family.filter(m=>m.id===member).map(m=>m.display_name):[...new Set([...family.map(m=>m.display_name),...rows.map(r=>r.ownerName),...lines.map(l=>l.ownerName)])];
    return names.map(name=>{
      const own=rows.filter(r=>r.ownerName===name);
      // An either/or pair is one choice for this person: drawn once, where its first option appears.
      const seen=new Set<string>();
      const shown=own.filter(r=>{const g=hasAlternatives(r.alternatives)?r.alternatives.groupId:null;if(!g)return true;if(seen.has(g))return false;seen.add(g);return true;});
      // A schedule line counts as cover, as on Home and Family, under its kind, even with no amount.
      const ownLines=lines.filter(l=>l.ownerName===name);
      return {name,...coveragePersonKinds(shown,own,ownLines,benefitKinds[name]??[])};
    });
  },[rows,lines,family,member,benefitKinds]);
  const stillReading=reading.pending>0||reading.inProgress;
  /** A document that could not be read will not be read on its own: gaps are then "in the documents read so far". */
  const unreadable=stuck.length||(readStalled?Math.max(1,reading.pending):0);
  const unreadableNote=unreadable?`${unreadable===1?"One document":`${unreadable} documents`} couldn’t be read (see above), and ${unreadable===1?"it":"they"} may cover`:"";

  return <div className="page">
    <header className="page-header"><div>
      <h1><span className="title-icon"><Icon name="ledger"/></span>Who is covered for what</h1>
      <p className="lead">What each person&rsquo;s plans pay, as printed in your documents. Your insurer decides any claim. <Link className="text-link" href="/schedule">See by policy →</Link></p>
    </div></header>
    {error?<NotLoaded/>:null}
    {/* The server names each document whose read failed, why, and when it is tried again; without that, the plain stalled banner. */}
    {stuck.length&&!retrying?<div className="unread-documents stalled" role="status"><div><strong>{stuckTitle(stuck,"this page")}</strong><StuckDocuments stuck={stuck}/><span>Cover from {stuck.length===1?"it":"them"} is missing below. You can still ask about {stuck.length===1?"it":"them"} in Ask DearPolicy.</span></div>{canRetryNow(stuck)?<button type="button" className="button secondary compact" onClick={()=>void retry()}>Try again</button>:null}</div>
      :readStalled&&!retrying?<div className="unread-documents stalled" role="status"><div><strong>{reading.pending===1?"One document":"Some documents"} couldn&rsquo;t be read for this page yet.</strong><span>Cover from {reading.pending===1?"it":"them"} is missing below. You can still ask about {reading.pending===1?"it":"them"} in Ask DearPolicy.</span></div><button type="button" className="button secondary compact" onClick={()=>void retry()}>Try again</button></div>
      :(reading.pending>0||reading.inProgress||retrying)?<div className="unread-documents" role="status"><div><strong>Some of your documents are still being read.</strong><span>This page updates on its own when they are ready.</span></div></div>:null}
    <div className="schedule-controls">
      <div className="field person-filter"><label htmlFor="coverage-person">Person</label>
        <select id="coverage-person" value={member} onChange={e=>{setMember(e.target.value);void load(e.target.value);}}>
          <option value="">Everyone</option>
          {family.map(m=><option key={m.id} value={m.id}>{m.display_name}</option>)}
        </select>
      </div>
    </div>
    {loaded&&!rows.length&&!lines.length&&!error?<div className="empty-card">{(readStalled||stuck.length)&&!retrying?`Nothing to show yet, because those documents couldn’t be read. ${(stuck.length?canRetryNow(stuck):readStalled)?"Try again above, or ask":"You can still ask"} about them in Ask DearPolicy.`:reading.pending>0||reading.inProgress?"Nothing to show yet. Rows appear here once your documents have been read.":<NothingYet isOwner={isOwner} isMember={!canManage}/>}</div>:null}
    {loaded&&(rows.length||lines.length)?people.map(person=><section className="section coverage-person" key={person.name} data-testid="coverage-person">
      <div className="section-heading"><h2>{person.name}</h2></div>
      {/* At a glance: the kinds of cover found, then the main kinds that are not in the documents. */}
      <div className="coverage-glance">
        {person.kinds.length?<ul className="coverage-kinds" aria-label="Covered for">{person.kinds.map(k=><li key={k.id} className={k.toConfirm?"to-confirm":undefined}><a href={`#cover-${slug(person.name)}-${k.id}`}>{k.label}{k.toConfirm?" (to confirm)":""}</a></li>)}</ul>:null}
        {(person.gaps.missing.length||person.gaps.notes.length)&&person.count?<p className="coverage-gaps" data-testid="coverage-gaps">
          {person.gaps.missing.length?<><b>{unreadable?"Not found in the documents read so far":`Not found in your uploaded documents${stillReading?" yet":""}`}:</b> {listOf(person.gaps.missing).replace(/^./,c=>c.toUpperCase())}. {unreadable?`${unreadableNote} ${person.gaps.missing.length===1?"it":"them"}.`:stillReading?"More may appear once all your documents are read.":`A plan you haven’t uploaded may still cover ${person.gaps.missing.length===1?"it":"them"}.`}</>:null}
          {person.gaps.notes.length?<span className="coverage-gap-notes"> {person.gaps.notes.join(" ")}</span>:null}</p>:null}
      </div>
      {person.kinds.map(k=><div className="coverage-kind" key={k.id} id={`cover-${slug(person.name)}-${k.id}`}>
        <h3>{k.label}</h3>
        <ul className="benefit-list">{k.rows.map(row=>{
          const alt=hasAlternatives(row.alternatives)?row.alternatives:null;
          const plans=alt?[...new Set(rows.filter(r=>r.ownerName===person.name&&alt.options.some(o=>o.rowId===r.id)).map(r=>r.planName))]:[row.planName];
          const glance=glanceConditions(row);
          return <li key={row.id} className="benefit-item coverage-row" data-testid="coverage-row">
            {/* What it is, then what it pays, before anything else. */}
            <div className="coverage-top">
              <div className="benefit-head"><strong>{row.eventLabel}</strong>{row.detail?<small>{row.detail}</small>:null}</div>
              {alt?null:<p className={row.hasFigure?"pays-cell":"muted-cell"}>{amountLine(row)}</p>}
            </div>
            {row.hasFigure&&isToConfirm(row)?<p className="coverage-unconfirmed" data-testid="coverage-to-confirm">To confirm: the schedule prints this amount, but its wording hasn&rsquo;t been read to confirm what it pays for.</p>:null}
            {alt?<AlternativeAmountsBlock alternatives={alt} rowId={plans.length>1?"":row.id}/>:null}
            {!alt&&glance.lines.length?<p className="coverage-conditions">{glance.lines.join(" · ")}{glance.more?` · ${glance.more} more condition${glance.more===1?"":"s"} below`:""}</p>:null}
            <p className="coverage-plan">{plans.join(" or ")}{!alt&&shownInsurer(row.insurer)?` · ${shownInsurer(row.insurer)}`:""}</p>
            <details className="source-details"><summary>{row.conditions.length?"Conditions and source":"Source"}</summary>
              <p className="muted">{sourceLabel(row)}</p>
              {row.conditions.length?<ul>{row.conditions.map((c,i)=><li key={i}>{c}</li>)}</ul>:null}
              {row.quote?<blockquote>{row.quote}</blockquote>:<p className="muted">No passage recorded for this row.</p>}
            </details>
          </li>;})}
          {k.lines.map((l,i)=><li key={"line"+i} className="benefit-item coverage-row" data-testid="coverage-schedule-line">
            <div className="coverage-top">
              <div className="benefit-head"><strong>{l.category}</strong></div>
              <p className="muted-cell">Listed on your schedule or certificate. The amount isn&rsquo;t shown here; see {l.sourcePage?`page ${l.sourcePage}`:"the document"}.</p>
            </div>
            <p className="coverage-plan">{l.planName??"Your plan"}{shownInsurer(l.insurer)?` · ${shownInsurer(l.insurer)}`:""}</p>
          </li>)}</ul>
      </div>)}
      {!person.kinds.length?<p className="empty-row">{unreadable?`No cover for ${person.name} was found in the documents read so far. ${unreadableNote} them.`:stillReading?`Nothing for ${person.name} yet. Documents are still being read.`:`No cover for ${person.name} was found in your uploaded documents. A plan you haven’t uploaded may still cover them.`}</p>:null}
    </section>):null}
  </div>;
}
