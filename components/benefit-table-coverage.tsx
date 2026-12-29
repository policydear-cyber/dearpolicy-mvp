"use client";

import { sameNameInFamily } from "@/lib/family/same-name";
import { stillReadingLine } from "@/lib/benefit-table/person-reading";
import {askless,groupRiders,ridersLabel} from "@/lib/benefit-table/rider-groups";
import { Icon } from "@/components/icons";
import Link from "next/link";
import { useState } from "react";
import { useCanManageHousehold } from "@/components/household-role";
import { TellUs, useFixedReports } from "@/components/tell-us";
import { useLockedUploads } from "@/components/unread-uploads";
import { firstYearNote, plainFigure, premiumFigure } from "@/lib/benefit-table/first-year-note";
import { isChargeRow, isPremiumRow, premiumLineFigure, premiumOnCard } from "@/lib/benefit-table/premium-row";
import { premiumHowOften, sharedPolicyPremiums } from "@/lib/benefit-table/policy-premium";
import { earlierScheduleLine } from "@/lib/benefit-table/earlier-schedule";
import { benefitNames, bySection, hidesNoSumLine, keyBenefits, money, noSumText, shortFigure, splitRowDetail, type SummaryRow } from "@/lib/benefit-table/headline";
import { rowsForCover } from "@/lib/benefit-table/cover-rows";
import { withoutDocuments } from "@/lib/coverage/ended-cover";
import { waitingNote } from "@/lib/benefit-table/waiting-note";
import { sharedCoverText } from "@/lib/benefit-table/shared-cover";
import { repeatedCards } from "@/lib/benefit-table/repeat-card";
import { paymentOnlyRow } from "@/lib/benefit-table/payment-row";
import { isNotTaken, notInForceNote } from "@/lib/benefit-table/row-status";
import { headLimit, incomePeriod, restatesSum, sumConditions, sumLimitPeriod, sumUpTo } from "@/lib/benefit-table/restated-sum";
import { untitledPartTitle } from "@/lib/benefit-table/unplaced-title";
import { coverSheet } from "@/components/cover-kinds";
import { paidOnWords } from "@/lib/benefit-table/paid-on";
import { isoDateWords } from "@/lib/format/detail-date";
import { riderNamesNumber } from "@/lib/benefit-table/rider-number";
import { namedList } from "@/lib/documents/bare-name";
import { sumQualifier } from "@/lib/benefit-table/line-qualifier";
import { SOME_AMOUNTS_USE_SETTINGS } from "@/lib/documents/household-currency-options";

/** Coverage from the benefit table (lib/benefit-table), as a summary to read, with nothing to confirm: for each person,
 * one card per cover with its sum insured, premium and a few key benefits, and every other benefit in a collapsed list
 * grouped by section. Each amount links to the page it is printed on. Shown only when DEARPOLICY_BENEFIT_TABLE is on. */
type Source={documentId:string;document:string;page:number;excerpt:string};
type Cover={personId:string;coverKey:string;notInForce?:string|null;product:string;cover:string;plan:string|null;riderOf:string|null;policyNumber:string|null;
  sumInsured:number|null;inThousands?:true;notionalSum?:number|null;fallingWords?:string|null;agedWords?:string|null;ageStep?:{age:number;percent:number}|null;paidPart?:{words:string;cut?:true;other?:true;remaining:number;currency:string|null;on:string}|null;premium:number|null;premiumFrequency:string|null;startDate:string|null;endDate:string|null;currency:string|null;
  /** Its document prints that its premiums have ended. */
  premiumsEnded?:true;
  /** Its document stops short of its own page count (lib/policies/pages-on-file.ts). */
  pagesOnFile?:string;
  /** The benefits its document prints without saying whose they are. */
  alsoPrinted?:string;
  /** What the household pays of a claim itself, quoted (lib/benefit-table/pay-part.ts). */
  payPart?:string;
  /** What the insurer's bonus statement says this pays on death, quoted (lib/policies/bonus-statement.ts). */
  bonusStatement?:string;
  /** The printed last day of a trip that is over (ISO). Absent for any other cover. */
  tripEnded?:string;
  /** Who outside the family it pays, in the document's words (lib/policies/paid-to-other.ts). */
  paidTo?:string;
  /** The day this person's cover starts, where the plan has started and the cover has not. */
  startsOn?:string;
  /** A loan against this policy, in the insurer's words (lib/policies/policy-loan.ts). */
  policyLoan?:string;
  /** What is left of this year's limit after a claim, in the insurer's words (lib/policies/limit-left.ts). */
  limitLeft?:string;
  /** An excess, limit or cover that changes from a printed day, in the insurer's words (lib/policies/terms-letter.ts). */
  termsLetter?:string;
  /** Its document names somebody not in Family (lib/policies/name-to-check-notes.ts). */
  nameToCheck?:string;
  source:Source;premiumSource?:Source|null;
  /** Earlier schedules of this very policy (same number, an earlier start): named here, never counted (assemble.ts coversOf). */
  earlierSchedules?:{documentId:string;document:string;page:number;from:string|null;to:string|null;sumInsured?:number|null;currency?:string|null;amended?:boolean}[];
  /** Set by the server when the premium's page also prints a different first-policy-year premium (check.ts); the figure only when that page prints it once. */
  premiumNote?:string|null;firstYearPremium?:number|null;
  /** The currency the premium's own line or page settles; unset, the premium has the cover's currency (check.ts). */
  premiumCurrency?:string|null;
  /** The currency is the household's own setting, applied when shown (lib/benefit-table/household-currency.ts). */
  fromSettings?:boolean;};
type Row=SummaryRow&Partial<Pick<import("@/lib/benefit-table/assemble").TableRow,"personId"|"person"|"linkWhy"|"coverSource"|"baseSource"|"column"|"cover"|"plan">>&{coverKey:string;source:Source;product?:string|null;coverLine?:boolean;fromSettings?:boolean};
type Person={id:string;name:string;covers:Cover[];rows:Row[];
  /** The person's schedule lines (what Home's tiles count), from GET /api/benefit-table. Optional: an older server sends none. */
  scheduleLines?:{policyId:string;category:string}[];
  /** The names of this person's documents still being read (GET /api/benefit-table). Optional: an older server sends none. */
  reading?:string[];
  /** Documents of theirs whose policy Home no longer counts (GET /api/benefit-table). Optional: an older server sends none. */
  ended?:string[];
  /** Documents whose cover the insurer ended for them alone: the policy goes on for the others. */
  endedForThem?:string[];
  /** The policies those covers were on, for the one line that says why they aren't listed (inForceOnly). */
  endedNames?:string[];endedForThemNames?:string[]};
type Other={person:string;product:string;cover:string;plan:string|null;source:Source};
/** A document's card on Documents. */
const docHref=(source:Source|null|undefined)=>source?.documentId?`/policies#doc-${encodeURIComponent(source.documentId)}`:"/policies";
export type BenefitTableData={enabled:true;people:Person[];documents:{id:string;name:string;state:"read"|"read_in_part"|"waiting"|"stalled"|"held"|"table_unread"|"no_table"|"not_readable";hold?:string|null;unreadPages?:number[];terms?:true;noCover?:true}[];
  unmatchedCovers:(Other&{notFamily?:boolean})[];illustrationCovers:Other[];
  /** A cover printed for a name several people in the family share, not yet placed under one of them. Optional: an older server sends none. */
  ambiguousCovers?:{cover:Other;documentId:string;candidates:{id:string;name:string}[];sameName?:boolean}[];
  unlinkedSections:{section:{key:string;document:string;section:string|null;column:string|null};source:Source|null}[];
  /** Figures the figure guards could not settle (lib/benefit-table/guards.ts). Sent only with the guards switched on. */
  figureChecks?:FigureCheck[]};
type FigureCheck={status:"confirm"|"checking";field:string;claimKey:string;page:number;line:string;candidates:number[];note:string;documentId:string;document:string};

const coverName=(c:{product:string;cover:string;plan:string|null;riderOf?:string|null})=>
  [c.product,c.plan&&!c.product.toLowerCase().includes(c.plan.toLowerCase())?`Plan ${c.plan}`:null].filter(Boolean).join(" · ");
// Dates as the rest of the site writes them ("1 January 2027", never "2027-01-01"); anything not an ISO date as printed.
const day=(d:string)=>isoDateWords(d)??d;
// A rider printed "of policy no. X" already names its number: "policy X" again says nothing (TE2 round 36 #7).
const coverLine=(c:Cover)=>[c.cover!==c.product?c.cover:null,c.riderOf?`rider of ${c.riderOf}`:null,c.policyNumber&&!riderNamesNumber(c.riderOf,c.policyNumber)?`policy ${c.policyNumber}`:null,
  c.startDate&&c.endDate?`${day(c.startDate)} to ${day(c.endDate)}`:c.startDate?`from ${day(c.startDate)}`:c.endDate?`to ${day(c.endDate)}`:null].filter(Boolean).join(" · ");
/** A rider's own name for the group control: the cover line, since the card title is the product it belongs to (every rider of one plan shares it). */
const riderName=(c:{product:string;cover:string;plan:string|null;riderOf?:string|null})=>c.cover&&c.cover!==c.product?c.cover:coverName(c);
const plural=(n:number,one:string,many=one+"s")=>`${n} ${n===1?one:many}`;

/** The page a figure is printed on, opened in the stored document (the Documents page's Preview). */
function PageLink({source,review=false}:{source:Source;review?:boolean}){
  return <a className="pg" style={review?{minWidth:44,minHeight:44,justifyContent:"center",textDecoration:"underline",textUnderlineOffset:"0.2em"}:undefined}
    href={`/api/policies/${source.documentId}/file#page=${source.page}`} target="_blank" rel="noopener noreferrer"
    title={`Open page ${source.page} of ${source.document}`} aria-label={`Page ${source.page} of ${source.document}`}>p.&nbsp;{source.page}</a>;
}

// A7 keeps the wording of a rejected certificate separate from every linked cover.
const certificateReason="This certificate's cover could not be verified. Its wording is shown for review.";
function certificateWording(p:Person,data:BenefitTableData){
  const groups=new Map<string,Row[]>();
  if(!p.covers.some(c=>c.personId===p.id)||data.people.some(other=>other!==p&&
    (other.id===p.id||sameNameInFamily(p.name,[other.name]))))return [];
  for(const r of p.rows){
    if(r.coverKey!==""||r.cover!==""||r.product!==""||r.plan!==null||r.column!==null||
      r.figure.kind!=="none"||r.figure.why!==certificateReason||r.linkWhy!==certificateReason||
      r.coverSource||r.baseSource!==null||r.base!==null||r.notInForce||r.coverEnded||
      !p.id||!p.name||r.personId!==p.id||r.person!==p.name)continue;
    const s=r.source;
    if(!s||!s.documentId||!/^[a-zA-Z0-9_-]+$/.test(s.documentId)||!s.document?.trim()||
      !Number.isSafeInteger(s.page)||s.page<1||!s.excerpt?.trim()||!r.benefit?.trim())continue;
    if(p.rows.some(x=>x.source.documentId===s.documentId&&(x.personId!==p.id||x.person!==p.name||x.coverKey!=="")))continue;
    const docs=data.documents.filter(d=>d.id===s.documentId);
    if(docs.length!==1||docs[0].state!=="read"||docs[0].noCover||
      docs[0].hold!=null||(docs[0].unreadPages!==undefined&&
        (!Array.isArray(docs[0].unreadPages)||docs[0].unreadPages.length!==0))||
      data.people.some(other=>other.covers.some(c=>c.source.documentId===s.documentId)||
        (other.id!==p.id&&other.rows.some(x=>x.source.documentId===s.documentId))))continue;
    const rows=groups.get(s.documentId)??[];
    rows.push(r);
    groups.set(s.documentId,rows);
  }
  return [...groups.values()];
}

function CertificateWording({rows}:{rows:Row[]}){
  return <details data-testid="certificate-wording" style={{marginBlock:"var(--sp-3)",padding:"var(--sp-3)",border:"1px solid var(--line)",borderRadius:12,overflowWrap:"anywhere"}}>
    <summary style={{cursor:"pointer",minHeight:44,fontWeight:650}}>Unverified certificate wording · {plural(rows.length,"line")}</summary>
    <p style={{marginTop:"var(--sp-2)"}}><strong>{rows[0].source.document}</strong></p>
    <p>We couldn’t verify cover on this certificate. These lines aren’t counted as benefits. Open the page to check the terms.</p>
    <ul style={{paddingInlineStart:"1.25em"}}>{rows.map((r,i)=>{
      // Only repeat a complete, uncomplicated printed share. Never use another card's sum or echo a raw amount.
      const share=r.figure.kind==="none"&&r.figure.share;
      const label=/^[\p{L}][\p{L} &’-]{0,95}$/u.test(r.benefit)&&(r.source.excerpt===r.benefit||r.source.excerpt.startsWith(r.benefit+" "))?r.benefit:"Certificate wording";
      const printed=label===r.benefit&&r.pays==="percent"&&share&&!share.held&&!share.capMissing&&!share.capWords&&share.percent===r.percent&&
        share.percent>0&&share.of==="the Sum Insured"&&!r.conditions?.length&&
        r.source.excerpt===label+" "+share.percent+"% of the Sum Insured";
      return <li key={i} style={{marginBlock:"var(--sp-2)"}}>
        <div style={{display:"flex",alignItems:"center",gap:"var(--sp-2)",flexWrap:"wrap"}}>
          <span style={{flex:"1 1 8em",minWidth:0}}>{printed?<q>{r.source.excerpt}</q>:label}</span>
          <PageLink review source={r.source}/>
        </div>
      </li>;
    })}</ul>
  </details>;
}

/** A benefit's name with its detail line, and what it pays: the cells of a key-benefit row or of a table row. */
function benefitParts(row:Row,name:(r:Row)=>string){
  const f=shortFigure(row),split=splitRowDetail(row),detail=[paidOnWords(row),split.line,f.note].filter(Boolean).join(" · ");
  return {name:<>{name(row)}{detail?<small>{detail}</small>:null}{split.long.length?<details className="cov-long" data-testid="table-long-conditions"><summary>{plural(split.long.length,"longer condition")}</summary>{split.long.map((c,i)=><p key={i}>{c}</p>)}</details>:null}</>,pays:f.text};
}


/** reading: some document of the household is still being read, so benefits may yet arrive. With nothing being read, a
 * cover with no benefit rows is never said to be "still being read": its schedule was read, and what it pays is in a
 * document not uploaded yet (or its benefits could not be read). */
/** listedWith: no row is this cover's own or this very benefit, but another cover of the same product lists its rows
 * (lib/benefit-table/cover-rows.ts): the card points there, never asks for a wording that is already on file. */
/** shared: the cover is on a document that also covers others in the household (lib/benefit-table/shared-cover.ts). */
/** From this many benefits on the page, Coverage points to the Benefits page, which can find one by name. */
export const FIND_LINK_FROM=20;
const NO_BENEFITS_YET="No benefits are listed for it yet. If you have its policy wording or benefit summary, upload it on the Documents page and DearPolicy adds what it pays.";
/** The same line for a confirmed member, who cannot upload (components/household-role): says who can. */
const NO_BENEFITS_YET_MEMBER="No benefits are listed for it yet. If the household owner uploads its policy wording or benefit summary, DearPolicy adds what it pays.";
/** Said once for each person, not on every cover card: some figures here carry the currency set for the household. */
const CURRENCY_NOTE_ONCE=SOME_AMOUNTS_USE_SETTINGS;
function CoverCard({cover,rows:allRows,reading,listedWith,shared,sameAs,person,policyPremium}:{cover:Cover;rows:Row[];reading:boolean;listedWith?:Cover|null;shared?:string|null;sameAs?:string|null;person:string;policyPremium?:{kind:"whole"|"again";count:number}}){
  const noBenefitsYet=useCanManageHousehold()?NO_BENEFITS_YET:NO_BENEFITS_YET_MEMBER;
  // A premium whose line and page state no currency claims none, never a bare "$" (Critic R374 L1).
  const premiumCode=cover.premiumCurrency===undefined?cover.currency:cover.premiumCurrency;
  // One policy premium line attached to several covers is said once, for all of them (round 41 #3, lib/benefit-table/policy-premium.ts).
  const premium=!cover.premiumsEnded&&cover.premium!=null&&policyPremium?.kind!=="again"?`${premiumFigure(cover.premium,premiumCode)}${cover.premiumFrequency?` ${premiumHowOften(cover.premiumFrequency)}`:""}${policyPremium?.kind==="whole"?`, for ${policyPremium.count===2?"both":"all "+policyPremium.count} covers`:""}`:null;
  // A row that is the premium charged is not one of the cover's benefits: it shows as a quiet line on the card (or not
  // again where the card's own premium line already says it), and the benefits are the other rows (round 18,
  // lib/benefit-table/premium-row.ts).
  // Nor is a fee, a charge or a part of the premium: those are listed apart, as what the policy charges.
  const fees=allRows.filter(r=>!isPremiumRow(r)&&isChargeRow(r));
  const rows=allRows.filter(r=>!isPremiumRow(r)&&!isChargeRow(r));
  const charged=allRows.filter(r=>isPremiumRow(r)&&!premiumOnCard(r,cover,premiumCode));
  const key=keyBenefits(rows).map(i=>rows[i]),name=benefitNames(rows);
  // A cover's only row that restates the card's own sum insured (same figure, page and document, a name of the cover's
  // and the person's own words) is not shown a second time under it (lib/benefit-table/restated-sum.ts).
  const restated=restatesSum(cover,rows,person);
  // Its conditions are never dropped with it: they show straight under the card's figure, every word (round 15).
  const sumIf=restated?sumConditions(rows[0]):null;
  // A folded row that printed the figure as a limit: the card says "Up to" (TE2 round 40 #4).
  // On a card of several rows, a sum read from the very line a limit row prints says "Up to ... a year" too (TE2 on #999).
  const limitHead=restated?null:headLimit(cover,rows);
  const upTo=sumUpTo(cover,rows,person)||!!limitHead;
  // ...and the period that limit printed ("a year"), so the card says the whole limit once (TE2 round 43 #2).
  const upToPeriod=sumLimitPeriod(cover,rows,person)??limitHead?.period??null;
  // And the unit it printed after the figure ("per disability"): what the limit is for (lib/benefit-table/per-unit.ts).
  const perUnit=restated?rows[0].perUnit:undefined;
  // An income ("Annuity income: S$850.00 per month for life") is never said as one sum: the period its own line prints
  // beside the figure goes with it (TE2 round 163 #1). A cover paid as one sum has none.
  const sumUnit=perUnit??(upToPeriod?null:incomePeriod(cover,rows));
  const list=<>
      {restated?null:<ul className="cov-key" data-testid="table-key">{key.map((r,i)=>{const b=benefitParts(r,name);
        return <li key={i} data-testid="table-row"><div className="b">{b.name}</div><span className="v">{b.pays}</span><PageLink source={r.source}/></li>;})}</ul>}
      {waitingNote(cover,rows)?<p className="muted cov-reading" data-testid="table-waiting">{waitingNote(cover,rows)} <Link className="text-link" href="/chat">Ask a question</Link></p>:null}
      {!restated&&rows.length>key.length?<details className="cov-all"><summary>All {plural(rows.length,"benefit")}</summary>
        <table className="cov-table"><tbody>{bySection(rows).map(g=>[
          <tr className="sec" key={"s"+g.section}><th colSpan={3} scope="colgroup">{g.section}</th></tr>,
          ...g.rows.map((r,i)=>{const b=benefitParts(r,name);
            return <tr key={g.section+i}><td className="b">{b.name}</td><td className="v">{b.pays}</td><td className="p"><PageLink source={r.source}/></td></tr>;})])}
        </tbody></table></details>:null}
  </>;
  // Drawn as a policy sheet in its kind's colour, as on Home (navy is hospital everywhere). Decoration only, never a status.
  // A cover its schedule marks as not in force ("Manual Lapse") is not a sheet in the wallet: a plain dashed page, never a
  // kind colour and never the grey of a cover whose kind is unknown (Live tester, 14 Dec). Its status stays in words.
  const sheet=coverSheet(cover.product,cover.cover);
  return <article className="cov-cover" data-testid="table-cover" data-card={cover.notInForce?"lapsed":sheet.card}>
    <header className="cov-cover-head">
      <span className="cov-cover-icon"><Icon name={sheet.icon}/></span>
      <div className="cov-cover-name"><strong>{coverName(cover)}</strong>{coverLine(cover)?<small>{coverLine(cover)}</small>:null}</div>
      <div className="cov-si">
        {/* "Sum insured not printed" says nothing beside rows that print their own amounts (a hospital plan's limits, a
            rider's cap): left out there (TE2 round 36 #4). "Not checked" and a waiver rider's line are always kept. */}
        {isNotTaken(cover.notInForce)?<b data-testid="table-not-taken">{cover.notInForce!.charAt(0).toUpperCase()+cover.notInForce!.slice(1)}</b>:<>{cover.sumInsured!=null?<b data-testid={upTo?"table-sum-up-to":undefined}>{upTo?"Up to ":""}{money(cover.sumInsured,cover.currency)}{upToPeriod?" "+upToPeriod:""}{sumUnit?" "+sumUnit:""}</b>:noSumText(cover)==="Sum insured not printed"&&hidesNoSumLine(rows)?null:<b>{noSumText(cover)}</b>}</>}
        <small>{premium?<>Premium {premium} </>:cover.premiumsEnded&&cover.premium!=null?<>Premiums have ended, as printed </>:null}<PageLink source={premium&&cover.premiumSource?cover.premiumSource:cover.source}/></small>
        {/* With the row that restated it left out, the sum keeps its own page link where the one above goes to the premium's page (Critic #885). */}
        {restated&&premium&&cover.premiumSource&&(cover.premiumSource.documentId!==cover.source.documentId||cover.premiumSource.page!==cover.source.page)?<small data-testid="table-sum-page">Sum insured <PageLink source={cover.source}/></small>:null}
      </div>
    </header>
    {sumIf&&(sumIf.line||sumIf.long.length)?<div className="cov-reading" data-testid="table-sum-conditions">{sumIf.line?<p>{sumIf.line}</p>:null}{sumIf.long.length?<details className="cov-long" data-testid="table-long-conditions"><summary>{plural(sumIf.long.length,"longer condition")}</summary>{sumIf.long.map((c,i)=><p key={i}>{c}</p>)}</details>:null}</div>:null}
    {charged.map((r,i)=>{const d=splitRowDetail(r),f=shortFigure(r);return <div className="muted cov-reading" data-testid="table-premium-row" key={"pr"+i}><p>{r.benefit}: {premiumLineFigure(r,f.text)} <PageLink source={r.source}/></p>{[d.line,f.note].filter(Boolean).length?<small>{[d.line,f.note].filter(Boolean).join(" · ")}</small>:null}{d.long.length?<details className="cov-long" data-testid="table-long-conditions"><summary>{plural(d.long.length,"longer condition")}</summary>{d.long.map((c,j)=><p key={j}>{c}</p>)}</details>:null}</div>;})}
    {!restated&&sumQualifier(cover,rows)?<p className="cov-reading" data-testid="table-sum-beside">{sumQualifier(cover,rows)}</p>:null}
    {cover.tripEnded?<p className="cov-reading" data-testid="table-trip-ended">This trip ended on {day(cover.tripEnded)}.</p>:null}
    {cover.startsOn?<p className="cov-reading" data-testid="table-starts-on">This cover starts on {cover.startsOn}.</p>:null}
    {cover.nameToCheck?<p className="cov-reading" data-testid="table-name-to-check">{cover.nameToCheck}</p>:null}
    {fees.length?<details className="cov-all" data-testid="table-charges"><summary>What this policy charges ({fees.length})</summary>
      <table className="cov-table"><tbody>{fees.map((r,i)=>{const b=benefitParts(r,x=>x.benefit);return <tr key={i}><td className="b">{b.name}</td><td className="v">{b.pays}</td><td className="p"><PageLink source={r.source}/></td></tr>;})}</tbody></table></details>:null}
    {cover.paidTo?<p className="cov-reading" data-testid="table-paid-to">{cover.paidTo}</p>:null}
    {cover.termsLetter?.split("\n").map(note=><p className="cov-reading" data-testid="table-terms-letter" key={note}>{note}</p>)}
    {cover.limitLeft?<p className="cov-reading" data-testid="table-limit-left">{cover.limitLeft}</p>:null}
    {cover.policyLoan?<p className="cov-reading" data-testid="table-policy-loan">{cover.policyLoan}</p>:null}
    {cover.bonusStatement?<p className="muted cov-reading" data-testid="table-bonus-statement">{cover.bonusStatement}</p>:null}
    {firstYearNote(cover)?<p className="muted cov-reading" data-testid="table-first-year">{firstYearNote(cover)}</p>:null}
    {/* A claim has paid part of the sum: the letter in its own words, since what is around the balance may limit it. */}
    {cover.paidPart&&cover.notionalSum!=null?<p className="cov-reading" data-testid="table-paid-part">The insurer&rsquo;s letter of {cover.paidPart.on} says: &ldquo;{cover.paidPart.words}&rdquo;{cover.paidPart.cut?<> Read the whole letter on the <Link className="text-link" href="/policies">Documents page</Link>.</>:null}</p>:null}
    {/* A renewal: the earlier schedule of this policy is on file, replaced by this one, and not counted (round 27). */}
    {cover.earlierSchedules?.length?<p className="muted cov-reading" data-testid="table-earlier-schedule">{earlierScheduleLine(cover.earlierSchedules,day,money)}{" "}{cover.earlierSchedules.map((e,i)=><PageLink key={i} source={{documentId:e.documentId,document:e.document,page:e.page,excerpt:""}}/>)}</p>:null}
    {cover.payPart?<p className="cov-reading" data-testid="table-pay-part">{cover.payPart}</p>:null}
    {cover.alsoPrinted?<p className="cov-reading" data-testid="table-also-printed">{cover.alsoPrinted}</p>:null}
    {/* A status the schedule prints on this cover's own row ("Manual Lapse"): said in the schedule's words, never hidden. */}
    {cover.pagesOnFile?<p className="cov-reading" data-testid="table-pages-on-file">{cover.pagesOnFile}</p>:null}
    {cover.notInForce?<p className="muted cov-reading" data-testid="table-not-in-force">{notInForceNote(cover.notInForce)} Your insurer can confirm.</p>:null}
    {shared?<p className="muted cov-reading" data-testid="table-shared">{shared}</p>:null}
    {!rows.length?<p className="muted cov-reading">{listedWith?`What it pays is set out with ${coverName(listedWith)}${listedWith.cover!==listedWith.product?` (${listedWith.cover})`:""}, in the same policy wording.`:reading?"Its benefits are still being read.":noBenefitsYet}</p>:<>
      {/* Only its schedule's own cover line is on file: shown as printed, with the same ask for its wording. */}
      {rows.every(r=>r.coverLine)&&!listedWith?<p className="muted cov-reading" data-testid="table-cover-line">As printed on the schedule. {reading?"Its benefits are still being read.":noBenefitsYet}</p>:null}
      {sameAs&&!restated?<details className="cov-repeat" data-testid="table-repeat"><summary>Same {plural(rows.length,"benefit")} as in {sameAs}&rsquo;s card above. Open to see {rows.length===1?"it":"them"} here.</summary>{list}</details>:list}
    </>}
  </article>;
}

const FIELD_NAME:Record<string,string>={value:"Amount",cap:"Most it pays",sum_insured:"Sum insured",premium:"Premium"};
/** One figure the readers did not agree on: the printed line and page, the figures they read, and the household's answer.
 * What the household gives is final (DC, 6 Nov 2026). */
function FigureToConfirm({check,done}:{check:FigureCheck;done:()=>void}){
  const [typed,setTyped]=useState(""),[state,setState]=useState<"idle"|"sending"|"error">("idle"),[error,setError]=useState<string|null>(null);
  const send=async(value:number)=>{
    setState("sending");setError(null);
    const r=await fetch("/api/benefit-table/figure",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({documentId:check.documentId,claimKey:check.claimKey,value})}).catch(()=>null);
    if(r?.ok){done();return;}
    const body=await r?.json().catch(()=>null) as {error?:string}|null;
    setState("error");setError(body?.error??"That didn’t save. Please try again.");
  };
  const n=Number(typed.replace(/[^\d.]/g,""));
  return <li data-testid="figure-check">
    <span><strong>{FIELD_NAME[check.field]??"Figure"}</strong> in {check.document}: &ldquo;{check.line}&rdquo; <PageLink source={{documentId:check.documentId,document:check.document,page:check.page,excerpt:check.line}}/></span>
    <div className="schedule-controls">
      {check.candidates.map(c=><button key={c} type="button" className="button secondary compact" disabled={state==="sending"} onClick={()=>void send(c)}>It&rsquo;s {plainFigure(c)}</button>)}
      <input id={`fig-${check.claimKey}`} aria-label="Type the figure the page prints" inputMode="decimal" placeholder="Or type it" value={typed} onChange={e=>setTyped(e.target.value)} size={10}/>
      <button type="button" className="mini-button" disabled={!(n>0)||state==="sending"} onClick={()=>void send(n)}>Save</button>
    </div>
    {error?<p className="alert error" role="alert">{error}</p>:null}
  </li>;
}
/** The figures five readers could not agree on, document by document: shown to check, never used until the household
 * answers. Figures still being checked are counted, with nothing to do. */
function FigureChecks({checks,reload}:{checks:FigureCheck[];reload?:()=>Promise<void>}){
  const [hidden,setHidden]=useState<string[]>([]);
  // Saying what the page prints is the household owner's answer (components/household-role); a member sees what waits.
  const canManage=useCanManageHousehold();
  const ask=checks.filter(c=>c.status==="confirm"&&!hidden.includes(c.documentId+c.claimKey)),checking=checks.filter(c=>c.status==="checking");
  if(!ask.length&&!checking.length)return null;
  return <section className="cov-person" data-testid="figure-checks">
    {ask.length?<><div className="cov-person-head"><h2>{ask.length===1?"One figure needs your check":`${ask.length} figures need your check`}</h2></div>
      <p className="muted">Five separate readings didn&rsquo;t agree on {ask.length===1?"this figure":"these figures"}, often because the print is unclear. {ask.length===1?"It isn’t":"They aren’t"} used anywhere until {canManage?"you say":"the household owner says"} what the page prints. What {canManage?"you choose":"they choose"} is kept.</p>
      {canManage&&<ul className="cov-also">{ask.map(c=><FigureToConfirm key={c.documentId+c.claimKey} check={c} done={()=>{setHidden(h=>[...h,c.documentId+c.claimKey]);void reload?.();}}/>)}</ul>}</>:null}
    {checking.length?<p className="muted" role="status" data-testid="figure-checking">{checking.length===1?"One figure is":`${checking.length} figures are`} still being checked, so {checking.length===1?"it isn’t":"they aren’t"} used yet.</p>:null}
  </section>;
}

/** A person in the family with no cover on this page: listed with their name, never silently left out. Asked to upload
 * only when nothing they may already have uploaded is on its way here: no document of the household is still being read,
 * stalled, on hold or not yet read into this table, and Home counts no schedule line of theirs (Critic #359 M1, the same
 * rule as the page's empty state). */
/** The person's covers without those of policies that are no longer in force (surrendered, cancelled, lapsed, not renewed)
 * or whose cover the insurer ended for them alone, as Home and the cover pages leave them out, with the names left out. */
export function inForceOnly(person:Person):Person{
  const over=new Set(person.ended??[]),own=new Set(person.endedForThem??[]);
  if(!over.size&&!own.size)return person;
  const kept=withoutDocuments(person,new Set([...over,...own])),still=new Set(kept.covers.map(c=>c.coverKey)),keptNames=new Set(kept.covers.map(coverName));
  const names=(gone:Set<string>)=>{const left=person.covers.filter(c=>gone.has(c.source.documentId)&&!still.has(c.coverKey)),base=left.filter(c=>!c.riderOf);
    // Two policies of one name, one of them over: the one left out is told apart by its number (Critic on #1466).
    return [...new Set((base.length?base:left).map(c=>coverName(c)+(keptNames.has(coverName(c))&&c.policyNumber?` (policy ${c.policyNumber})`:"")))];};
  return {...kept,endedNames:names(over),endedForThemNames:names(own)};
}
const leftOut=(names:string[])=>namedList(names)??plural(names.length,"policy","policies");
function EndedLines({person}:{person:Person}){
  return <>{person.endedNames?.length?<p className="muted cov-reading" data-testid="table-person-ended">No longer in force, so not listed: {leftOut(person.endedNames)}.</p>:null}
    {person.endedForThemNames?.length?<p className="muted cov-reading" data-testid="table-person-ended-own">Cover for {person.name} has ended, so not listed: {leftOut(person.endedForThemNames)}.</p>:null}</>;
}
const anyEnded=(p:Person)=>!!(p.endedNames?.length||p.endedForThemNames?.length);

function NoCoverShown({person,pending,fixed}:{person:Person;pending:boolean;fixed:boolean}){
  const askUpload=!pending&&!person.scheduleLines?.length;
  // Uploading is the household owner's (components/household-role): a confirmed member is told who can, never to do it.
  const canManage=useCanManageHousehold();
  // Their own document still being read: said by name, and no "Tell us" while nothing can be wrong yet (TE2 round 22).
  const reading=stillReadingLine(person.name,person.reading??[]);
  if(reading)return <section className="cov-person" id={`person-${person.id}`} data-testid="table-person">
    <div className="cov-person-head"><h2>{person.name}</h2></div>
    <p className="muted cov-reading" data-testid="table-person-reading">{reading}</p>
    <EndedLines person={person}/>
  </section>;
  if(anyEnded(person))return <section className="cov-person" id={`person-${person.id}`} data-testid="table-person">
    <div className="cov-person-head"><h2>{person.name}</h2></div>
    <EndedLines person={person}/>
    <TellUs about={{personId:person.id}} name={person.name} fixed={fixed}/>
  </section>;
  return <section className="cov-person" id={`person-${person.id}`} data-testid="table-person">
    <div className="cov-person-head"><h2>{person.name}</h2></div>
    <p className="muted cov-reading" data-testid="table-person-none">No cover found for {person.name} yet.{askUpload?canManage?<> Upload {person.name}’s schedule or certificate on <Link className="text-link" href="/policies">Documents</Link>.</>:<span data-testid="table-person-none-member"> The household owner can upload {person.name}’s schedule or certificate.</span>:null}</p>
    {/* Nothing uploaded that could be wrong yet: the step is to upload, not to report (TE2 round 30 #7). */}
    {!askUpload&&<TellUs about={{personId:person.id}} name={person.name} fixed={fixed}/>}
  </section>;
}

/** The unplaced parts less those whose first line (their page link's excerpt) is a row or cover the page shows: the same words,
 * page and document. A part with no excerpt is always kept. */
export function withoutShownParts<U extends {section:{section?:string|null;column?:string|null};source:Source|null}>(parts:U[],people:{covers:{source:Source;product?:string;cover?:string}[];rows:{source:Source;benefit?:string}[]}[]):U[]{
  const norm=(t:string)=>t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const shown=people.flatMap(p=>[...p.covers.map(c=>({source:c.source,label:`${c.product??""} ${c.cover??""}`})),...p.rows.map(r=>({source:r.source,label:r.benefit??""}))]).filter(x=>x.source&&norm(x.source.excerpt??"").length>=15);
  // The same line: equal words, or the same line cut at another length: the shorter's words start the longer's, ending on a
  // word, with at most two words more. A longer line that says more ("…benefit extension for children under 5") is another
  // part and is kept (Critic #985).
  const cutOf=(short:string,long:string)=>long.startsWith(short+" ")&&long.slice(short.length+1).split(" ").length<=2;
  const same=(a:string,b:string)=>a===b||(a.length>=15&&b.length>=15&&(cutOf(a,b)||cutOf(b,a)));
  // One line of a table holds several parts: a part that is a column of it ("Death benefit (Guaranteed)") or that has its own
  // heading is the shown row only when that row is named by the heading's words; another column or heading of the same line
  // is still a part not shown (Live tester #985: an illustration's guaranteed death benefit was dropped beside a premium row).
  // A heading's filler words ("Section 2 -", "Benefit", "Part", "Cover") and numbers don't name anything: a heading that
  // adds only them is still the row's own (TE2 #993).
  const FILLER=new Set(["section","part","benefit","benefits","cover","covers","the","and","for","of"]);
  const words=(t:string)=>norm(t).split(" ").filter(w=>w.length>=3&&!/^\d+$/.test(w)&&!FILLER.has(w));
  const named=(heading:string,label:string)=>{const h=words(heading),l=new Set(words(label));return h.length>0&&h.every(w=>l.has(w));};
  return parts.filter(u=>{const t=u.source?norm(u.source.excerpt??""):"";if(t.length<15||u.section.column)return true;
    return !shown.some(x=>x.source.documentId===u.source!.documentId&&x.source.page===u.source!.page&&same(t,norm(x.source.excerpt))&&(!u.section.section||named(u.section.section,x.label)));});
}

/** "page 23", "pages 4 and 23", "pages 4, 9 and 23". */
const pagesWord=(pages:number[])=>pages.length===1?`page ${pages[0]}`:`pages ${pages.slice(0,-1).join(", ")} and ${pages[pages.length-1]}`;
/** The parts not in the summary, one group per document with a count, and a part whose heading is printed again (once a year, once
 * per band) shown once with how many times: a long raw list gives no way to tell whether a real benefit is missing (Live tester, 26 Nov). */
export function unplacedByDocument(parts:{section:{key:string;section?:string|null;column?:string|null;document:string};source:Source|null}[]){
  const groups=new Map<string,{id:string;document:string;count:number;parts:{key:string;title:string;norm:string;times:number;others:{title:string;times:number;sources:Source[]}[];sources:Source[]}[]}>();
  // One group per document: by its id when the part has a page link. A part with no link joins the group of the same name when
  // there is exactly one, else its own group by name. Parts with a link go first so the ids are known.
  const ordered=[...parts.filter(u=>u.source),...parts.filter(u=>!u.source)];
  for(const u of ordered){
    const document=u.section.document||"Your document";
    const named=[...groups.values()].filter(g=>g.document===document&&!g.id.startsWith("name:"));
    const id=u.source?.documentId??(named.length===1?named[0].id:`name:${document}`);
    const g=groups.get(id)??{id,document,count:0,parts:[]};
    groups.set(id,g);
    g.count++;
    // A part with no heading is named by its own first words, never by a figure (lib/benefit-table/unplaced-title.ts).
    const title=`${u.section.section??untitledPartTitle(u.source?.excerpt)}${u.section.column?` (${u.section.column})`:""}`;
    // Headings that differ only in their numbers (a claim year, an income band) are one line: the first is shown with how many
    // more are alike, each still named under it. A different heading, or the same digits in a different place, stays its own line.
    const norm=title.replace(/\d[\d,.]*/g,"#");
    const main=g.parts.find(x=>x.title===title);
    const host=main??(/\d/.test(title)?g.parts.find(x=>x.norm===norm):undefined);
    const target=host??{key:u.section.key,title,norm,times:0,others:[],sources:[] as Source[]};
    if(!host)g.parts.push(target);
    // The folded headings stay named: each keeps its own count and page links, shown under the line.
    const own=(main||!host)?target:(target.others.find(x=>x.title===title)??(target.others.push({title,times:0,sources:[]}),target.others[target.others.length-1]));
    own.times++;
    // Every page the heading is printed on stays reachable.
    if(u.source&&!own.sources.some(x=>x.documentId===u.source!.documentId&&x.page===u.source!.page))own.sources.push(u.source);
  }
  return [...groups.values()];
}

export function BenefitTableCoverage({data:sent,reload}:{data:BenefitTableData;reload?:()=>Promise<void>}){
  // Policies no longer in force leave the page here, once, so nothing below counts or names them as cover.
  const data={...sent,people:sent.people.map(inForceOnly)};
  const canUpload=useCanManageHousehold();
  const fixedReports=useFixedReports(),fixedPeople=canUpload?fixedReports.people:[];
  // "waiting" is only a document DearPolicy is reading now; it needs nothing from the household. A document the table
  // never reads, or whose table reading was not stored, is "no_table": said not to be shown here, which claims nothing
  // about what it holds (it may well have benefits), never as unread or sent to Read again. The chat reads every ready
  // document's pages (lib/simple-chat/library.ts), so it can still be asked about.
  // A PDF waiting for its password is said to need it (as Documents and Ask say), never called unreadable.
  const lockedIds=useLockedUploads(data.documents.some(d=>d.state==="not_readable"));
  const locked=data.documents.filter(d=>d.state==="not_readable"&&lockedIds.has(d.id));
  const waiting=data.documents.filter(d=>d.state==="waiting"),unreadable=data.documents.filter(d=>d.state==="not_readable"),
    cantRead=unreadable.filter(d=>!lockedIds.has(d.id)),
    // A paper that holds no cover (a receipt, a renewal statement, a letter) is not said to be missing from this page (TE2 r52 #4).
    noTable=data.documents.filter(d=>d.state==="no_table"&&!d.noCover),
    // In intake, but no job is reading it: the Documents page calls it stalled and offers Try again. Never "still being read".
    stalled=data.documents.filter(d=>d.state==="stalled"),
    // On hold for its malware scan with no scan running: the Documents page shows the hold and offers no Try again (the
    // reprocess route refuses until the scan is clean), so neither does this page. Never "still being read".
    held=data.documents.filter(d=>d.state==="held"),
    // The household's own schedule or certificate whose benefits were not read in: Read again on the Documents page reads
    // it into this page.
    tableUnread=data.documents.filter(d=>d.state==="table_unread"),
    // Read, but with pages DearPolicy could not read after several tries: the rest is shown, and those pages are named.
    readInPart=data.documents.filter(d=>d.state==="read_in_part");
  const people=data.people.filter(p=>p.covers.length||anyEnded(p));
  // Once anyone has cover here, everyone in the family is listed, so a person with none (a child with only a premium
  // record, say) is said to have none shown instead of silently missing from the page.
  // A row that is only what the policy costs ("Total Premium Payable") is not something it pays: left off this page.
  const listed=people.length?data.people.map(p=>({...p,wording:certificateWording(p,data),rows:p.rows.filter(r=>r.coverKey!==""&&r.linkWhy!==certificateReason&&!paymentOnlyRow(r.benefit))})):[];
  // The page-number hint and the amounts footer only when something with a page or an amount is on the page (round 30).
  // A part whose first line is a benefit row or cover this page already shows (the same words on the same page of the same
  // document) is not said to be missing from the summary: it is shown above (TE2 #985).
  // A cover listed under "Also in your documents" (a name not chosen yet, an illustration) is shown there: its own line is
  // not listed again as a part not in this summary (TE2 #1007 LOW).
  // Nor a part of a document whose policy is over and whose covers have all left the page. Never one that ended for one
  // person alone: its parts may be another's.
  const shownDocuments=new Set(data.people.flatMap(p=>p.covers.map(c=>c.source.documentId))),overDocuments=new Set(data.people.flatMap(p=>p.ended??[]).filter(id=>!shownDocuments.has(id)));
  const unlinked=withoutShownParts(data.unlinkedSections.filter(u=>!u.source||!overDocuments.has(u.source.documentId)),[...listed,{covers:[...data.unmatchedCovers,...data.illustrationCovers,...(data.ambiguousCovers??[]).map(a=>a.cover)],rows:[]}]);
  const anyShown=listed.length>0||data.unmatchedCovers.length>0||data.illustrationCovers.length>0||unlinked.length>0||!!data.ambiguousCovers?.length||!!data.figureChecks?.length;
  // Unplaced parts carry their own page-link note inside their closed list, so they alone never show the page-number hint
  // (TE2 round 33 #4: a wording-only household read "Tap a page number" with no page number in sight).
  const pageLinkShown=anyShown&&(listed.length>0||data.unmatchedCovers.length>0||data.illustrationCovers.length>0||!!data.ambiguousCovers?.length||!!data.figureChecks?.length);
  return <div className="page cov">
    <header className="page-header"><div>
      <h1><span className="title-icon"><Icon name="ledger"/></span>Who is covered for what</h1>
      {pageLinkShown?<p className="lead">Tap a page number to see where it&rsquo;s printed.</p>:null}
    </div></header>
    {waiting.length?<div className="unread-documents" role="status"><div><strong>{waiting.length===1?"One document is":`${waiting.length} documents are`} still being read.</strong>
      <span>{waiting.map(d=>d.name).join(", ")}. {waiting.length===1?"Its benefits show":"Their benefits show"} here when DearPolicy has finished.</span></div></div>:null}
    {stalled.length?<div className="unread-documents stalled" role="status"><div><strong>{stalled.length===1?"One document hasn’t":`${stalled.length} documents haven’t`} finished reading.</strong>
      <span>{stalled.map(d=>d.name).join(", ")}. You can try again on the <Link className="text-link" href="/policies">Documents page</Link>.</span></div></div>:null}
    {held.length?<div className="unread-documents" role="status" data-testid="table-held"><div><strong>{held.length===1?"One document is on hold and hasn’t":`${held.length} documents are on hold and haven’t`} been read yet.</strong>
      <span>{held.map(d=>d.hold?`${d.name} (${d.hold})`:d.name).join(", ")}. The <Link className="text-link" href="/policies">Documents page</Link> shows {held.length===1?"its":"their"} status.</span></div></div>:null}
    {tableUnread.length?<div className="unread-documents stalled" role="status" data-testid="table-unread"><div><strong>{tableUnread.length===1?"One document’s benefits couldn’t":`${tableUnread.length} documents’ benefits couldn’t`} be read for Coverage yet.</strong>
      <span>{tableUnread.map(d=>d.name).join(", ")}. You can use Read again on the <Link className="text-link" href="/policies">Documents page</Link>.</span></div></div>:null}
    {readInPart.length?<div className="unread-documents partial" role="status" data-testid="table-read-in-part"><div><strong>{readInPart.length===1?"One document was":`${readInPart.length} documents were`} read only in part.</strong>
      <span>{readInPart.map(d=>`${d.name} (${pagesWord(d.unreadPages??[])} not read)`).join(", ")}. Benefits on {readInPart.length===1&&(readInPart[0].unreadPages??[]).length===1?"that page aren’t":"those pages aren’t"} shown here. You can use Read again on the <Link className="text-link" href="/policies">Documents page</Link>.</span></div></div>:null}
    {cantRead.length?<div className="unread-documents stalled" role="status" data-testid="table-not-readable"><div><strong>{cantRead.length===1?"One document":"Some documents"} could not be read.</strong><span>{namedList(cantRead.map(d=>d.name))?`${namedList(cantRead.map(d=>d.name))}. `:""}{canUpload?<><Link className="text-link" href="/policies">Documents</Link> shows what to do.</>:<>The household owner can see what to do on <Link className="text-link" href="/policies">Documents</Link>.</>}</span></div></div>:null}
    {locked.length?<div className="unread-documents stalled" role="status" data-testid="table-locked"><div><strong>{locked.length===1?"One PDF needs its password":`${locked.length} PDFs need their passwords`} before {locked.length===1?"it":"they"} can be read.</strong>
      <span>{namedList(locked.map(d=>d.name))?`${namedList(locked.map(d=>d.name))}. `:""}{canUpload?"You":"The household owner"} can enter {locked.length===1?"it":"them"} on the <Link className="text-link" href="/policies">Documents page</Link>.</span></div></div>:null}
    {data.figureChecks?.length?<FigureChecks checks={data.figureChecks} reload={reload}/>:null}
    {noTable.length?<p className="muted" data-testid="table-not-shown">{noTable.map(d=>d.name).join(", ")} {noTable.length===1?"isn’t shown on this page. You can still ask about it in chat.":"aren’t shown on this page. You can still ask about them in chat."}</p>:null}
    {/* "Upload one" only when nothing that could hold cover is on file: a household whose schedule is uploaded but not yet
        in this table is never told to upload a schedule. */}
    {!people.length?<div className="empty-card">{data.documents.some(d=>["waiting","stalled","held","table_unread"].includes(d.state))?"No covers are shown from your documents yet."
      // Uploads made, none read (named, with their step, in the notices above): never "No covers yet. Upload…" as if nothing
      // was uploaded (new-household score round 3, 15 Dec), and no second pointer to Documents (TE2 round 33 #2).
      :unreadable.length?<span className="unread-uploads-line" data-testid="table-empty-unread">No covers are shown yet.</span>
      // Documents read, none naming anyone's cover (a policy wording or benefit summary on its own): never "Upload a … policy
      // wording" as if none were on file (new-household score round 28: a wording-only household was told to upload one).
      // It never says the documents print no amounts: a wording's benefits not placed under anyone are listed below
      // (table-unplaced), so the line says only that no one is named (Critic #926).
      :data.documents.length&&data.documents.every(d=>d.terms&&(d.state==="read"||d.state==="read_in_part"))&&!data.unmatchedCovers.length&&!data.illustrationCovers.length&&!data.ambiguousCovers?.length?<span data-testid="table-empty-terms-only">No covers yet. {canUpload?"Your":"The household’s"} {data.documents.length===1?"document doesn’t":"documents don’t"} name who is covered. {canUpload?<>Upload the schedule or certificate on the <Link className="text-link" href="/policies">Documents page</Link>.</>:"The household owner can upload the schedule or certificate."}</span>
      :canUpload?<>No covers yet. Upload a policy schedule or certificate on the <Link className="text-link" href="/policies">Documents page</Link>.</>:<span data-testid="table-empty-member">No covers yet. The household owner can upload a policy schedule or certificate.</span>}</div>:null}
    {/* A long page has no search of its own: the Benefits page finds a benefit by name (Live tester 12 Dec: 577 benefits, nothing to find one with). */}
    {listed.reduce((n,p)=>n+p.rows.length,0)>=FIND_LINK_FROM?<p className="muted" data-testid="table-find-benefit">Looking for one benefit? <Link className="text-link" href="/schedule">The Benefits page can search by name</Link>.</p>:null}
    {listed.length>1?<nav className="cov-people" aria-label="People">{listed.map(p=><a key={p.id} href={`#person-${p.id}`} onFocus={e=>e.currentTarget.scrollIntoView({inline:"nearest",block:"nearest"})}><span className="cov-people-name">{p.name}</span> <span>{p.covers.length?plural(p.covers.length,"cover"):"No cover"}</span></a>)}</nav>:null}
    {(()=>{const repeats=repeatedCards(listed,(p,c)=>rowsForCover(c as Cover,(listed.find(x=>x.id===p.id) as Person).covers,(listed.find(x=>x.id===p.id) as Person).rows).rows);return listed.map(person=>!person.covers.length?<NoCoverShown key={person.id} person={person} pending={data.documents.some(d=>["waiting","stalled","held","table_unread"].includes(d.state))} fixed={fixedPeople.includes(person.id)}/>:<section className="cov-person" id={`person-${person.id}`} key={person.id} data-testid="table-person">
      <div className="cov-person-head"><h2>{person.name}</h2><span>{plural(person.covers.length,"cover")} · {plural(person.rows.filter(r=>!isPremiumRow(r)&&!isChargeRow(r)).length,"benefit")}</span></div>
      {person.covers.some(c=>c.fromSettings||rowsForCover(c,person.covers,person.rows).rows.some(r=>r.fromSettings))?<p className="muted cov-reading" data-testid="table-currency-note">{CURRENCY_NOTE_ONCE}</p>:null}
      {(()=>{const policyPremiums=sharedPolicyPremiums(person.covers);const card=(ci:number)=>{const c=person.covers[ci];const shown=rowsForCover(c,person.covers,person.rows);return <CoverCard key={c.coverKey+c.source.documentId+c.source.page} cover={c} rows={shown.rows} listedWith={shown.listedWith} reading={waiting.length>0} shared={sharedCoverText(data.people,person,c,shown.rows)} sameAs={repeats.get(`${person.id}:${ci}`)} policyPremium={policyPremiums.get(ci)} person={person.name}/>;};
        return groupRiders(person.covers,c=>{if(!c.riderOf||c.notInForce)return false;const shown=rowsForCover(c,person.covers,person.rows);return askless(shown.rows,shown.listedWith,!!waitingNote(c,shown.rows)||(c.sumInsured==null&&noSumText(c).includes("not checked")));}).map(seg=>seg.riders?<details className="cov-riders" data-testid="table-riders" key={"riders"+seg.indexes[0]}><summary>{ridersLabel(seg.indexes.map(i=>riderName(person.covers[i])),seg.indexes.length)}</summary>{seg.indexes.map(card)}</details>:card(seg.indexes[0]));})()}
      {person.wording.map(rows=><CertificateWording key={JSON.stringify(rows.map(r=>r.source))} rows={rows}/>)}
      <EndedLines person={person}/>
      <TellUs about={{personId:person.id}} name={person.name} fixed={fixedPeople.includes(person.id)}/>
    </section>);})()}
    {data.unmatchedCovers.length||data.illustrationCovers.length||unlinked.length||data.ambiguousCovers?.length?<section className="cov-person" data-testid="table-also-found">
      <div className="cov-person-head"><h2>Also in your documents</h2></div>
      <ul className="cov-also">
        {(data.ambiguousCovers??[]).map((a,i)=><li key={"a"+i} data-testid="table-same-name"><span><strong>{a.cover.person}</strong>: {coverName(a.cover)}. {a.sameName===false?`This could be any of ${a.candidates.length} people in your family`:`${a.candidates.length} people in your family have this name`}, so it isn&rsquo;t under anyone yet. Choose who this document covers in <Link className="text-link" href="/policies">Documents</Link>.</span><PageLink source={a.cover.source}/></li>)}
        {/* One line for a person and policy whose covers are named the same (TE2 round 176). */}
        {data.unmatchedCovers.filter((c,i,all)=>all.findIndex(x=>x.person.trim()===c.person.trim()&&coverName(x)===coverName(c)&&x.source.documentId===c.source.documentId&&!!x.notFamily===!!c.notFamily)===i).map((c,i)=><li key={"u"+i}><span><strong>{c.person}</strong>: {coverName(c)}. {sameNameInFamily(c.person,data.people.map(p=>p.name))
          // A name already in the family that this document is not counted for (marked "Not in my family", or taken off it):
          // adding them again would make a second person; the way back is on the document's card (TE2 new-household round
          // 24). Worded for both ways, and a member is told the owner does it (Critic, PR 911).
          ?<>On this document, but not counted for anyone in your family. {canUpload?<>If this is {c.person.trim()}, change who it covers on <Link className="text-link" href={docHref(c.source)}>Documents</Link>.</>:<>The household owner can change who it covers on Documents.</>}</>
          // The household said this name is not its family's: the way back is Undo on the document's card.
          :c.notFamily?<>Not in your family.{canUpload?<> <Link className="text-link" href={docHref(c.source)}>Undo on Documents</Link>.</>:null}</>
          // No one has chosen yet: the same open question Documents and Home ask, never "Not in your family" (TE2 round 44 #2).
          :canUpload?<>Not linked to anyone in your family yet. <Link className="text-link" href={docHref(c.source)}>Choose who this is on Documents</Link>.</>:<>Not linked to anyone in your family yet. The household owner can choose who this is.</>}</span><PageLink source={c.source}/></li>)}
        {unlinked.length?<li data-testid="table-unplaced"><details className="cov-unplaced"><summary>{unlinked.length===1?"One part":`${unlinked.length} parts`} of your documents {unlinked.length===1?"isn’t":"aren’t"} in this summary or in the chat.</summary>
          <p className="cov-unplaced-note" data-testid="table-unplaced-note">{unlinked.length===1?"A benefit in it may be missing":"A benefit in them may be missing"} from your answers. Use the page link beside a part to read {unlinked.length===1?"it":"them"} in your own document, or ask your insurer.</p>
          <ul>{unplacedByDocument(unlinked).map(g=><li key={g.id} className="cov-unplaced-doc" data-testid="table-unplaced-doc"><p className="cov-unplaced-doc-head"><strong>{g.document}</strong> <small>{g.count===1?"1 part":`${g.count} parts`}</small></p>
            <ul>{g.parts.map(u=><li key={u.key}><span>{u.title}{u.times>1?<small>{u.times} times</small>:null}</span>{u.sources.length?<span className="cov-unplaced-pages">{u.sources.map(src=><PageLink key={src.documentId+":"+src.page} source={src}/>)}</span>:null}
              {u.others.length?<details className="cov-unplaced-more"><summary>{u.others.length===1?"1 more like this":`${u.others.length} more like this`}</summary><ul>{u.others.map(o=><li key={o.title}><span>{o.title}{o.times>1?<small>{o.times} times</small>:null}</span>{o.sources.length?<span className="cov-unplaced-pages">{o.sources.map(src=><PageLink key={src.documentId+":"+src.page} source={src}/>)}</span>:null}</li>)}</ul></details>:null}</li>)}</ul></li>)}</ul></details></li>:null}
        {data.illustrationCovers.map((c,i)=><li key={"q"+i}><span><strong>{c.person}</strong>: {coverName(c)}. Only in a quotation, which is not proof of cover.</span><PageLink source={c.source}/></li>)}
      </ul>
    </section>:null}
    {anyShown?<p className="cov-foot">Amounts are as your documents print them, or worked out from them. They are not a payment or an insurer&rsquo;s decision.</p>:null}
  </div>;
}
