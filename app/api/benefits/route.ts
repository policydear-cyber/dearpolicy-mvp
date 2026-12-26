import { NextResponse } from "next/server";
import { paidPartWords } from "@/lib/documents/paid-part";
import { replacedSums,replacedSumWords } from "@/lib/policies/replaced-sum";
import { besideWords, startsLater, startsLaterWords, tableConditions,eachPersons,personsAmounts,tableFigures,type TableFigure } from "@/lib/policies/row-wait";
import { fallingRowWords, saysStartingSum } from "@/lib/documents/falling-sum";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { isUuid,query } from "@/lib/db/client";
import { nameWithoutPlanCell } from "@/lib/insurance/scale-limit";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { requireHouseholdContext, requireHouseholdOwnerContext, routeErrorResponse } from "@/lib/auth/request-context";
import { isWarmPing } from "@/lib/http/warm-ping";
import { limitOpenEndpoint } from "@/lib/http/open-endpoint-limit";
import { coverageForBenefit,describeBenefitFormula,describeScheduleTerm,isScheduleTerm,ensureBenefitSchema,isRulelessCoverLine,looksLikeCoverageLine,namesNoBenefit,repairStoredRules,reviewedBenefitFormula,type CatalogBenefit } from "@/lib/policies/benefit-catalog";

import { documentName,loadPolicyInventory } from "@/lib/policies/inventory";
import { ensureConditionSchema } from "@/lib/policies/condition-catalog";
import { inNumberedOrder } from "@/lib/policies/benefit-order";
import { conditionEffect,describeCondition,type CoverCondition,type CoverConditionKind,type ExcludedCause } from "@/lib/insurance/cover-conditions";
import { formatMoney } from "@/lib/format/currency";
import { settingsCurrencyFor,type BareAmount } from "@/lib/policies/benefit-settings-currency";
import { cutNameSuffix } from "@/lib/policies/cut-name";
import { wholeSumAgainst } from "@/lib/policies/whole-sum";
import { sumKindsOf } from "@/lib/policies/no-amount-pointer";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { oncePerPerson } from "@/lib/policies/benefit-people";
import { NOT_TOLD_NOTE,sharedRowOwners } from "@/lib/policies/shared-row-owners";
import { amountAlternatives } from "@/lib/policies/amount-alternatives";
import { PLAN_COLUMNS_NOTE,conditionsWithPlan,planCellRun,planColumnFigure,type PlanColumnReading } from "@/lib/insurance/scale-limit";
import { maskShownText,sentName } from "@/lib/chat/identity-numbers";
import { documentKinds,type DocumentKind } from "@/lib/coverage/table-figures";
import { PERSONAL_AUTHORITY_ROLES,REFERENCE_ROLES } from "@/lib/documents/intelligence";
import { mayBeNotTaken,notTakenOnPage } from "@/lib/benefit-table/row-status";
import { TAKEN_OFF_SQL,takenOffFor,takenOffSentences,type TakenOff } from "@/lib/benefit-table/taken-off";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import { trustedPolicyStatePredicate } from "@/lib/policies/trusted";
import { nameToCheckNotes } from "@/lib/policies/name-to-check-notes";
import { notListedDocuments } from "@/lib/policies/benefits-not-listed";
import { recorded } from "@/lib/inputs/record";

export const runtime="nodejs";

async function warmPing(){
  const headers={"Cache-Control":"private, no-store"};
  try{await Promise.all([query("SELECT 1"),import("@/lib/benefit-table/app")]);return new NextResponse(null,{status:204,headers});}
  catch{return new NextResponse(null,{status:503,headers});}
}
export const ROUTE_AUTH = "household-member" as const;

/** The benefit schedule: every payout rule DearPolicy has read out of the
 * household's documents, in plain English, with the page it came from.
 *
 * This is the screen that makes imperfect extraction acceptable. A rule that
 * was misread is visible before a claim happens, and correcting it once makes
 * that household permanently right — the correction is stored, not re-derived,
 * so re-reading the document can never quietly undo it. */
type Row={
  id:string;policy_id:string;product_name:string|null;benefit_name:string;traits:string[];
  formula_kind:string;formula_value:string|null;currency:string|null;fact_key:string|null;
  offset_days:number|null;maximum_days:number|null;source_page:number|null;quote:string;
  conditions:unknown;requirements:unknown;needs_review:boolean;reviewed_at:string|null;basis_inferred:boolean;
  original_filename:string;insurer:string|null;document_role:string|null;document_product:string|null;document_policy_number:string|null;
  owner_names:string[]|null;tier:string|null;row_kind:string|null;
};

type ConditionRow={id:string;policy_id:string;product_name:string|null;condition_kind:string;
        cause:string|null;condition_names:string[];days:number|null;amount:string|null;amount_basis:string|null;
        scope:string|null;carve_out:string|null;source_page:number|null;quote:string;needs_review:boolean;
        original_filename:string;insurer:string|null;document_role:string|null;document_product:string|null;document_policy_number:string|null;
        owner_names:string[]|null};
// owner_names: the people the condition's document is linked to, so a condition is never shown for the household with
// no policy beside it (a wording linked to nobody reads as if it bound everyone).
const CONDITIONS_SQL=`SELECT c.id,c.policy_id,c.product_name,c.condition_kind,c.cause,c.condition_names,c.days,c.amount::text,
                c.amount_basis,c.scope,c.carve_out,c.source_page,c.quote,c.needs_review,p.original_filename,
                p.insurer,p.document_role,p.product_name AS document_product,p.policy_number AS document_policy_number,
                (SELECT array_agg(DISTINCT f.display_name ORDER BY f.display_name)
                   FROM policy_members pm JOIN family_members f ON f.id=pm.family_member_id AND f.account_id=pm.account_id AND ${activePredicate("f")}
                  WHERE pm.policy_id=c.policy_id AND pm.account_id=c.account_id) AS owner_names
           FROM policy_cover_conditions c
           JOIN policies p ON p.id=c.policy_id AND p.account_id=c.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")}
          WHERE c.account_id=$1
            AND ($2::uuid IS NULL OR EXISTS (
                  SELECT 1 FROM policy_members pm
                   WHERE pm.policy_id=c.policy_id AND pm.account_id=c.account_id AND pm.family_member_id=$2::uuid))
          ORDER BY c.product_name NULLS FIRST,c.condition_kind,c.source_page`;
export async function GET(request:NextRequest){
  // The keep-awake ping (lib/http/warm-ping.ts), allowed signed out: load what a real load needs (the database pool,
  // the benefit table's modules) and answer with no body. Nothing about any household is read or returned. Like
  // /api/health it is open signed out and does real work, so the same per-IP brake comes first (an empty 429).
  if(isWarmPing(request))return limitOpenEndpoint(request,"warm")??warmPing();
  try{
    const url=new URL(request.url);
    const member=url.searchParams.get("familyMemberId");
    if(member&&!isUuid(member))return NextResponse.json({benefits:[],summary:{total:0,needsYou:0,unreadable:0,usable:0,documents:0,unclaimed:0}});
    // How long each part took, sent as Server-Timing so a slow load on the live site can be told apart (sign-in, the
    // stored rows, the documents' cover, the benefit table, conditions). Durations only, nothing about the household.
    const started=performance.now(),timings:string[]=[];let mark=started;
    const lap=(name:string)=>{const now=performance.now();timings.push(`${name};dur=${(now-mark).toFixed(0)}`);mark=now;};
    const ctx=await requireHouseholdContext(request),accountId=ctx.householdId;
    lap("auth");
    // The household's benefit table, built at most once per request and started now, so its page checks run while the
    // stored rows below are fetched. Both uses below share it; without the table nothing is built.
    const tableTimer=performance.now();let tableMs:number|null=null;
    const tableOnce=import("@/lib/benefit-table/app").then(async({ benefitTableLive,appDb })=>{
      if(!(await benefitTableLive(accountId)))return null;
      const { tableFor }=await import("@/lib/benefit-table/service");
      return tableFor(appDb,accountId);
    }).finally(()=>{tableMs=performance.now()-tableTimer;});
    tableOnce.catch(()=>undefined);
    await ensureBenefitSchema();
    // The household's contracts and the documents' conditions do not depend on the benefit rows, so they are fetched
    // while the rows are (Benefits load, 31 Oct: on a cold start rows, inventory and conditions ran one after another).
    // Each keeps its own failure handling below: a failed contract list leaves amounts unjoined, failed conditions none.
    const inventoryOnce=query<{id:string;display_name:string;preferred_name:string|null;relationship:string}>(
      `SELECT id,display_name,preferred_name,relationship FROM family_members WHERE account_id=$1 AND ${activePredicate()}`,[accountId])
      .then(people=>loadPolicyInventory(accountId,people.rows).catch(()=>null));
    inventoryOnce.catch(()=>undefined);
    const conditionRowsOnce=ensureConditionSchema().then(()=>query<ConditionRow>(CONDITIONS_SQL,[accountId,member||null]));
    conditionRowsOnce.catch(()=>undefined);
    const rows=await query<Row>(
      `SELECT b.id,b.policy_id,b.product_name,b.benefit_name,b.traits,b.formula_kind,b.formula_value::text,
              b.currency,b.fact_key,b.offset_days,b.maximum_days,b.source_page,b.quote,
              b.conditions,b.requirements,b.needs_review,b.reviewed_at::text,b.basis_inferred,
              p.original_filename,p.insurer,p.document_role,p.product_name AS document_product,p.policy_number AS document_policy_number,
              owners.names AS owner_names,x.tier,x.row_kind
         FROM policy_benefits b
         JOIN policies p ON p.id=b.policy_id AND p.account_id=b.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")}
         LEFT JOIN LATERAL (
              SELECT array_agg(f.display_name ORDER BY f.display_name) AS names
                FROM policy_members pm
                JOIN family_members f ON f.id=pm.family_member_id AND f.account_id=pm.account_id AND ${activePredicate("f")}
               WHERE pm.policy_id=b.policy_id AND pm.account_id=b.account_id
         ) owners ON true
         -- The optional columns, read from the row once each (tier, row kind and duplicate are absent on older schemas):
         -- read inside the duplicate check, the row was turned into JSON once per document of the household (Benefits load).
         CROSS JOIN LATERAL (SELECT j->>'tier' AS tier,j->>'row_kind' AS row_kind,j->>'duplicate_of_policy_id' AS duplicate_of FROM (SELECT to_jsonb(b) AS j) bj) x
        WHERE b.account_id=$1
          -- The same policy uploaded twice: one set of rows (see markDuplicates),
          -- as long as the kept document is still here.
          AND NOT EXISTS (SELECT 1 FROM policies k WHERE k.account_id=b.account_id AND k.id=x.duplicate_of::uuid
                AND k.superseded_at IS NULL AND ${activePredicate("k")})
          AND ($2::uuid IS NULL OR EXISTS (
                SELECT 1 FROM policy_members pm
                 WHERE pm.policy_id=b.policy_id AND pm.account_id=b.account_id AND pm.family_member_id=$2::uuid))
        ORDER BY b.needs_review DESC,coalesce(b.product_name,p.original_filename),b.benefit_name,b.source_page,x.tier`,
      [accountId,member||null]);
    // A table's numbered rows in number order, not text order ("2." before "10.").
    rows.rows=inNumberedOrder(rows.rows);
    lap("rows");
    /** What, if anything, this row needs from the person reading the screen.
     *
     * "Needs review" was an internal flag doing duty as a label, and it lumped
     * together three unrelated things: a rule DearPolicy read from a table
     * heading and will not use until someone says it is right, a rule missing
     * one fact before it can be calculated, and a row whose amount could not be
     * read at all. Only the first two are anyone's job; the third is DearPolicy
     * admitting a limit, and calling that "waiting to be checked" put work on
     * the person that they could not do. */
    const attentionFor=(input:{needsConfirmation:boolean;formulaKind:string;maximumDays:number|null;factKey:string|null})=>{
      if(input.needsConfirmation)return "confirm" as const;
      // A daily rate whose own row never said how many days it pays for.
      if(input.formulaKind==="daily"&&input.maximumDays==null)return "confirm" as const;
      if(input.formulaKind==="none")return "unreadable" as const;
      return null;
    };
    // Which sum insured each rule would be calculated against — the join that
    // decides whether a "% of Sum Insured" row ever becomes money. Shown, so a
    // wrong or missing join is a thing a person can see and fix.
    const inventory=await inventoryOnce;
    lap("inventory");
    const contractsByDocument=new Map<string,typeof inventory extends null?never:NonNullable<typeof inventory>["contracts"]>();
    for(const contract of inventory?.contracts??[])
      for(const doc of [...contract.documents,...contract.references])contractsByDocument.set(doc.id,[...(contractsByDocument.get(doc.id)??[]),contract]);
    // The screen must show the same rules the answers use, or correcting one
    // here fixes nothing there. Both of the transforms the answer path applies
    // at load run here too: a certificate's cover line is not a benefit, and a
    // scale stated as percentages is resolved against the limit the
    // household's own documents imply.
    const asCatalog=(row:Row):CatalogBenefit=>{
      const value=row.formula_value==null?null:Number(row.formula_value);
      return {id:row.id,policyId:row.policy_id,productName:row.product_name??row.document_product,
        benefitName:row.benefit_name,traits:(Array.isArray(row.traits)?row.traits:[]) as CatalogBenefit["traits"],
        formulaKind:row.formula_kind as CatalogBenefit["formulaKind"],
        formulaValue:Number.isFinite(value as number)?value:null,
        currency:row.currency,factKey:row.fact_key,offsetDays:row.offset_days,maximumDays:row.maximum_days,
        sourcePage:row.source_page,quote:row.quote,
        conditions:Array.isArray(row.conditions)?row.conditions.map(String):[],
        requirements:(Array.isArray(row.requirements)?row.requirements:[]) as CatalogBenefit["requirements"],
        needsReview:row.needs_review,basisInferred:row.basis_inferred,
        needsConfirmation:row.basis_inferred&&!row.reviewed_at,reviewedAt:row.reviewed_at,rowKind:row.row_kind??null};
    };
    const usableRows=rows.rows.filter(row=>!looksLikeCoverageLine(row.benefit_name)&&!namesNoBenefit(row.benefit_name,row.quote)
      &&!isRulelessCoverLine({benefitName:row.benefit_name,quote:row.quote,formulaKind:row.formula_kind,formulaValue:row.formula_value}));
    const resolved=new Map(repairStoredRules(usableRows.map(asCatalog)).map(entry=>[entry.id,entry]));
    // Either/or amounts: the same row worked out two ways for one person (a share of a fixed limit in one table, a share
    // of the sum insured in another). Sent as one group on every member row, never as one picked figure, and only when
    // every person the row is shown for gets the same options.
    // A document is named as Documents names it ("FWD endorsement"), never by a made-up file name ("output_2026….pdf").
    const nameOf=(row:Row)=>documentName({product_name:row.document_product,original_filename:row.original_filename,insurer:row.insurer,document_role:row.document_role,policy_number:row.document_policy_number});
    const documentNames=new Map(usableRows.map(row=>[row.policy_id,nameOf(row)]));
    const groupsByContract=(inventory?.contracts??[]).map(contract=>{
      const docs=new Set([...contract.documents,...contract.references].map(d=>d.id));
      return {docs,groups:amountAlternatives(contract,[...resolved.values()].filter(b=>docs.has(b.policyId)),id=>documentNames.get(id)??"Your document")};
    });
    const alternativesFor=(row:Row)=>{
      const found=groupsByContract.filter(c=>c.docs.has(row.policy_id)).map(c=>c.groups.get(row.id)??null);
      if(!found.length||found.some(g=>!g))return null;
      return new Set(found.map(g=>JSON.stringify(g!.options))).size===1?found[0]:null;
    };
    // A plan-table row whose plan the household's benefit table already settled from its documents (the Coverage page's
    // "Plan Business"): that column's checked figure, said with its plan. Read from stored readings only; nothing is read.
    // Each person's own readings, and who holds each document: a row's figure is taken only when every person who holds
    // its document (or the one person asked about) has the same plan column for it (Critic R370 M1).
    const planReadings=new Map<string,PlanColumnReading[]>();
    const holders=new Map<string,string[]>();
    const pageTexts=new Map<string,string>(),rowPages=new Map<string,string>();
    if(usableRows.some(row=>resolved.get(row.id)?.conditions.includes(PLAN_COLUMNS_NOTE))){
      try{
        const built=await tableOnce;
        if(built){
          const { figureText }=await import("@/lib/benefit-table/assemble");
          const { table }=built;
          for(const person of table.people)planReadings.set(person.id,person.rows.map(r=>
            ({documentId:r.source.documentId,page:r.source.page,excerpt:r.source.excerpt,column:r.column,qualifier:r.qualifier,figure:r.figure,figureText:figureText(r.figure),benefit:r.benefit})));
          const held=await query<{policy_id:string;family_member_id:string}>(
            `SELECT pm.policy_id,pm.family_member_id FROM policy_members pm
               JOIN family_members f ON f.id=pm.family_member_id AND f.account_id=pm.account_id AND ${activePredicate("f")}
              WHERE pm.account_id=$1`,[accountId]);
          for(const h of held.rows)holders.set(h.policy_id,[...(holders.get(h.policy_id)??[]),h.family_member_id]);
          // The pages of the plan rows, for their plan header (planHeaderIndex): a figure is taken only from its plan's place.
          const wanted=usableRows.filter(row=>row.source_page!=null&&resolved.get(row.id)?.conditions.includes(PLAN_COLUMNS_NOTE));
          const pages=await query<{policy_id:string;page_number:number;text:string|null}>(
            `SELECT pp.policy_id,pp.page_number,pp.text FROM policy_pages pp
               JOIN policies p ON p.id=pp.policy_id AND p.account_id=pp.account_id AND ${activePredicate("p")}
              WHERE pp.account_id=$1 AND pp.policy_id=ANY($2::uuid[]) AND pp.page_number=ANY($3::int[])`,
            [accountId,[...new Set(wanted.map(row=>row.policy_id))],[...new Set(wanted.map(row=>row.source_page as number))]]);
          for(const pg of pages.rows)pageTexts.set(pg.policy_id+":"+pg.page_number,pg.text??"");
        }
      }catch(error){console.warn("Benefit table unavailable for Benefits:",error instanceof Error?error.message:error);}
    }
    const tableRowsAll=(await tableOnce.catch(()=>null))?.table.people.flatMap(p=>p.rows)??[];
    // "Hospital cash: Arlo Renner S$150 a day, Mabel Renner S$100 a day" is one stored row: an amount Coverage gives a person from that line
    // and no stored row has is shown as a row of its own.
    // A stored row with no amount shows the one Coverage has for that very printed row.
    const fromTable=new Map<string,TableFigure>();
    for(const row of [...usableRows]){
      const stub=resolved.get(row.id)!;
      if(stub.formulaValue==null){
        if(stub.formulaKind!=="none"||row.reviewed_at||isScheduleTerm(row.row_kind))continue;
        for(const [i,figure] of tableFigures({documentId:row.policy_id,benefit:row.benefit_name,page:row.source_page,quote:row.quote},tableRowsAll).entries()){
          const id=i?`${row.id}-${i+1}`:row.id;
          fromTable.set(id,figure);
          if(i){resolved.set(id,{...stub,id});usableRows.push({...row,id});}
        }
        continue;
      }
      const at={documentId:row.policy_id,benefit:row.benefit_name,amount:null,page:row.source_page,quote:row.quote},held=()=>usableRows.filter(x=>x.policy_id===row.policy_id&&x.benefit_name===row.benefit_name&&x.quote===row.quote).map(x=>resolved.get(x.id)!.formulaValue);
      for(const value of personsAmounts(at,tableRowsAll))if(!held().includes(value)){const id=`${row.id}-${held().length+1}`;resolved.set(id,{...stub,id,formulaValue:value});usableRows.push({...row,id});}
    }
    // The documents and pages whose lines print words beside an amount: read to tell which line is a row's own (lib/policies/row-wait.ts).
    const worded=new Set(tableRowsAll.filter(r=>r.besideAmount).map(r=>r.source.documentId+":"+r.source.page));
    // The pages of a schedule's rows that may end in "(not taken up)": the heading above and the line below decide (row-status.ts).
    const optional=usableRows.filter(row=>row.source_page!=null&&(worded.has(row.policy_id+":"+row.source_page)||PERSONAL_AUTHORITY_ROLES.has(row.document_role??"")&&mayBeNotTaken(row.quote)));
    if(optional.length)try{
      const pages=await query<{policy_id:string;page_number:number;text:string|null}>(
        `SELECT pp.policy_id,pp.page_number,pp.text FROM policy_pages pp
           JOIN policies p ON p.id=pp.policy_id AND p.account_id=pp.account_id AND ${activePredicate("p")}
          WHERE pp.account_id=$1 AND pp.policy_id=ANY($2::uuid[]) AND pp.page_number=ANY($3::int[])`,
        [accountId,[...new Set(optional.map(row=>row.policy_id))],[...new Set(optional.map(row=>row.source_page as number))]]);
      for(const pg of pages.rows)rowPages.set(pg.policy_id+":"+pg.page_number,pg.text??"");
    }catch(error){console.warn("Pages unavailable for Benefits:",error instanceof Error?error.message:error);}
    // "An early stage payment is taken off the major stage amount.": said on both benefits (lib/benefit-table/taken-off.ts).
    const ties=new Map<string,{names:string[];said:TakenOff[]}>();
    if(usableRows.length)try{
      const pages=await query<{policy_id:string;text:string|null}>(
        `SELECT pp.policy_id,pp.text FROM policy_pages pp
           JOIN policies p ON p.id=pp.policy_id AND p.account_id=pp.account_id AND ${activePredicate("p")}
          WHERE pp.account_id=$1 AND pp.policy_id=ANY($2::uuid[]) AND pp.text ~* $3 ORDER BY pp.policy_id,pp.page_number`,
        [accountId,[...new Set(usableRows.map(row=>row.policy_id))],TAKEN_OFF_SQL]);
      for(const id of new Set(pages.rows.map(pg=>pg.policy_id)))ties.set(id,{names:[...new Set(usableRows.filter(row=>row.policy_id===id).map(row=>row.benefit_name))],said:takenOffSentences(pages.rows.filter(pg=>pg.policy_id===id).map(pg=>({text:pg.text??""})),{product:usableRows.find(row=>row.policy_id===id)?.product_name,people:usableRows.flatMap(row=>row.owner_names??[]),benefits:usableRows.filter(row=>row.policy_id===id).map(row=>row.benefit_name)})});
    }catch(error){console.warn("Pages unavailable for Benefits:",error instanceof Error?error.message:error);}
    const tiesOf=(row:Row,said:string[])=>{const t=ties.get(row.policy_id);return t?takenOffFor(row.benefit_name,t.names,t.said,{line:row.quote}).filter(x=>!said.some(c=>c.toLowerCase().includes(x.replace(/[.]$/,"").toLowerCase()))):[];};
    // Whether no other stored row of the same page prints the same run of plan cells (planColumnFigure), alone or beside
    // another run (Critic R389 L1). Every row of the document counts, kept or not, so a hidden neighbour still blocks.
    const runIsUnique=(row:Row)=>{
      const run=planCellRun(row.quote);
      return run!=null&&rows.rows.filter(r=>r.policy_id===row.policy_id&&r.source_page===row.source_page&&String(r.quote??"").replace(/\s+/g," ").includes(run)).length===1;
    };
    // A row of a document two or more people hold as their own (a joint schedule, a shared certificate) is shown only for
    // the person it says it is for, or whose own sum it is; otherwise for no one (DC, 10 Nov; lib/policies/shared-row-owners).
    const whoseOf=new Map(usableRows.map(row=>{const stub=resolved.get(row.id)!;
      // "up to S$150,000 a year for each insured person", or an amount beside each name: Coverage has checked the whole document says so (each-person-line.ts).
      const each=fromTable.get(row.id)?.people??eachPersons({documentId:row.policy_id,benefit:row.benefit_name,amount:stub.formulaValue,page:row.source_page,quote:row.quote},tableRowsAll);
      if(each.size)return [row.id,each] as const;
      // An amount taken from Coverage is held to the same rule as a stored one.
      const given=fromTable.get(row.id);
      return [row.id,sharedRowOwners({policyId:row.policy_id,tier:row.tier,formulaKind:given?"fixed":stub.formulaKind,formulaValue:given?.amount??stub.formulaValue,currency:given?.currency??stub.currency,quote:row.quote},contractsByDocument.get(row.policy_id)??[])] as const;}));
    const ownerNames=new Map((inventory?.contracts??[]).map(c=>[c.ownerId,c.ownerName]));
    // A sum a claim has paid part of (lib/documents/paid-part): the row stands as printed, with what the insurer's letter says
    // is left beside it, and no share is worked out against it (TE2 round 162 #1). Optional: without the table, nothing is said.
    const partPaid=(await tableOnce.catch(()=>null))?.table.people.flatMap(p=>p.covers.filter(c=>c.paidPart&&c.notionalSum!=null).map(c=>({personId:p.id,documentId:c.source.documentId,kind:normalizeCoverageCategory(c.cover),sum:c.notionalSum!,part:c.paidPart!})))??[];
    // A sum the document says is only the start of a cover that falls over time: the row stands as printed and says so, and no share is worked out against it.
    const falls=(await tableOnce.catch(()=>null))?.table.people.flatMap(p=>p.covers.filter(c=>c.fallingWords&&c.notionalSum!=null).map(c=>({personId:p.id,documentId:c.source.documentId,kind:normalizeCoverageCategory(c.cover),sum:c.notionalSum!,words:c.fallingWords!})))??[];
    const fallsRow=(row:Row,value:number|null)=>{const x=saysStartingSum(row.quote)?falls.find(f=>f.documentId===row.policy_id&&value!=null&&Math.abs(f.sum-value)<0.005&&normalizeCoverageCategory(row.benefit_name)===f.kind):null;return x?fallingRowWords(x.words):null;};
    // A sum a later endorsement set anew says so, and no share is worked out against it.
    const replaced=replacedSums((await tableOnce.catch(()=>null))?.table.people??[],member);
    // A benefit the document says starts later than the policy says so beside its amount (lib/policies/row-wait).
    const waits=(row:Row,conditions:string[],value:number|null)=>startsLaterWords(startsLater([...conditions,...tableConditions({documentId:row.policy_id,benefit:row.benefit_name,amount:value,page:row.source_page,quote:row.quote},tableRowsAll)]));
    const partPaidRow=(row:Row,value:number|null)=>partPaid.find(x=>x.documentId===row.policy_id&&value!=null&&Math.abs(x.sum-value)<0.005&&normalizeCoverageCategory(row.benefit_name)===x.kind)??null;
    // An amount printed with no currency, said in the household's own as Coverage and Premiums say it. Shown only: the
    // stored rule still has none. A failed read leaves "currency not stated".
    const bareAmounts=new Map<string,BareAmount>(usableRows.map(row=>{const stub=resolved.get(row.id)!;return [row.id,{policyId:row.policy_id,page:row.source_page,value:stub.formulaValue,quote:row.quote,currency:stub.currency,kind:isScheduleTerm(row.row_kind)?"term":stub.formulaKind}];}));
    const settingsCurrency=await settingsCurrencyFor(accountId,[...bareAmounts.values()]).catch(()=>()=>null);
    const benefits=usableRows.filter(row=>{const whose=whoseOf.get(row.id);return !(member&&whose&&!whose.has(member));}).map(row=>{
      const stub=resolved.get(row.id)!;
      const whose=whoseOf.get(row.id)??null;
      const formula={
        formulaKind:stub.formulaKind,formulaValue:stub.formulaValue,
        currency:stub.currency,factKey:stub.factKey,offsetDays:stub.offsetDays,maximumDays:stub.maximumDays,
      };
      const needsConfirmation=stub.needsConfirmation===true;
      // A schedule term ("As charged", a deductible, a policy-year limit) is
      // read exactly as printed: nothing is unreadable and nothing to confirm.
      const term=isScheduleTerm(row.row_kind);
      // A row of a plan table with one figure per plan: nothing is unreadable, the plan is simply not known (scale-limit.ts).
      const planColumns=stub.conditions.includes(PLAN_COLUMNS_NOTE);
      const planFigure=planColumns?(()=>{
        const people=member?[member]:holders.get(row.policy_id)??[];
        const picks=people.map(id=>planColumnFigure({policyId:row.policy_id,sourcePage:row.source_page,quote:row.quote,benefitName:row.benefit_name},planReadings.get(id)??[],
          {runIsUnique:runIsUnique(row),pageText:pageTexts.get(row.policy_id+":"+row.source_page)??null}));
        return picks.length&&picks.every(p=>p&&JSON.stringify(p)===JSON.stringify(picks[0]))?picks[0]:null;
      })():null;
      const fromSettings=settingsCurrency(bareAmounts.get(row.id)!),saidIn=stub.currency??fromSettings?.code??null;
      const attention=term||planColumns?null:attentionFor({needsConfirmation,formulaKind:stub.formulaKind,maximumDays:stub.maximumDays,factKey:stub.factKey});
      // Each person once, and only the person asked for: one person is often linked to a booklet by several documents.
      const calculatedAgainst=oncePerPerson((contractsByDocument.get(row.policy_id)??[]).filter(contract=>!member||contract.ownerId===member).filter(contract=>!whose||whose.has(contract.ownerId)).map(contract=>{
        const coverage=coverageForBenefit(contract,stub);
        return coverage?{ownerId:contract.ownerId,owner:contract.ownerName,plan:coverage.productName??contract.name,amount:coverage.amount!=null&&![...partPaid,...falls,...replaced].some(x=>x.personId===contract.ownerId&&contract.documents.some(d=>d.id===x.documentId)&&x.kind===normalizeCoverageCategory(coverage.category)&&Math.abs(x.sum-coverage.amount!)<0.005)?formatMoney(coverage.amount,coverage.currency):null}
          :{ownerId:contract.ownerId,owner:contract.ownerName,plan:null,amount:null};
      }));
      // A row that pays the whole sum insured in words: each person's own sum of the cover named the same, with its source.
      const wholeSum=attention==="unreadable"&&stub.formulaKind==="none"
        ?wholeSumAgainst((contractsByDocument.get(row.policy_id)??[]).filter(contract=>!member||contract.ownerId===member),{benefitName:row.benefit_name,quote:row.quote})
        :null;
      // A row whose amount could not be read, beside the household's own cover on the same policy (the contract that holds the
      // row's document, its schedule or its booklet): whether every person it is shown for has a sum there that Coverage shows
      // (a confirmed, page-matched line, which is all the inventory holds). Only a yes/no for the Benefits pointer
      // (no-amount-pointer.ts); no figure leaves here with it, so the sum's currency need not be proven against the page as
      // it must be wherever a figure is used (live check 5 Nov: a schedule printing "Death Benefit 5,000.00" with its
      // currency only in a heading got no pointer although Coverage shows S$5,000).
      const foundSum=attention==="unreadable"?(()=>{
        const shown=(contractsByDocument.get(row.policy_id)??[]).filter(contract=>!member||contract.ownerId===member);
        const people=[...new Set(shown.map(c=>c.ownerId))];
        // Only a cover of the kind the row pays: a hospital-cash sum on the same policy is not the death benefit's (Critic #365).
        const kinds=new Set(sumKindsOf(row.benefit_name));
        return kinds.size>0&&people.length>0&&people.every(id=>shown.filter(c=>c.ownerId===id).some(c=>c.coverages.some(cover=>
          kinds.has(normalizeCoverageCategory(cover.category))&&cover.amount!=null&&cover.amount>0&&!!cover.currency)));
      })():false;
      // An optional cover this person's own schedule prints as not taken: its words, never its amount.
      const notTaken=PERSONAL_AUTHORITY_ROLES.has(row.document_role??"")&&mayBeNotTaken(row.quote)?notTakenOnPage(rowPages.get(row.policy_id+":"+row.source_page),row.quote):null;
      // What its line prints beside the amount, as Coverage shows it: "S$200 per day, double in ICU" is not a plain S$200.
      const beside=notTaken||planColumns||term||row.reviewed_at?{words:null,youPay:false}:besideWords({documentId:row.policy_id,benefit:row.benefit_name,amount:stub.formulaValue,page:row.source_page,quote:row.quote},tableRowsAll,rowPages.get(row.policy_id+":"+row.source_page));
      // What the household pays: the document's own "you pay …", or the money alone, whatever kind of rule the row is stored as.
      const paysItself=beside.youPay&&stub.formulaValue!=null?(/^you\s+(?:will\s+|must\s+)?pay\b/i.test(beside.words??"")?beside.words!.charAt(0).toUpperCase()+beside.words!.slice(1):`You pay ${saidIn?formatMoney(stub.formulaValue,saidIn):`${stub.formulaValue.toLocaleString("en-US")} (currency not stated in the policy wording)`}`):null;
      const tableFigure=notTaken?undefined:fromTable.get(row.id);
      const ties=tiesOf(row,[...stub.conditions,...(tableFigure?.beside??[])]),later=waits(row,stub.conditions,stub.formulaValue),said=[...(tableFigure?.beside??[]),paysItself&&beside.words&&paysItself.toLowerCase()===beside.words.toLowerCase()?null:beside.words,...ties].filter((x):x is string=>!!x&&!later?.includes(x));
      return {
        id:row.id,policyId:row.policy_id,
        productName:row.product_name??row.document_product,
        wholeSum,foundSum,
        // For a "% of Sum Insured" rule: whose sum insured, from which plan.
        calculatedAgainst:notTaken?[]:calculatedAgainst,
        // Without a plan cell run into the name only beside this household's own plan figure (Critic R394 M2).
        benefitName:nameWithoutPlanCell(row.benefit_name,row.quote,{householdFigure:planFigure!=null}),
        traits:Array.isArray(row.traits)?row.traits:[],
        ...formula,
        // The whole point of the screen: the rule as a sentence, not a schema.
        pays:notTaken?notTaken.charAt(0).toUpperCase()+notTaken.slice(1):term?describeScheduleTerm(row.row_kind!,stub.formulaValue,saidIn,`${row.benefit_name} ${row.quote??""}`):paysItself??describeBenefitFormula({...formula,currency:saidIn,quote:stub.quote,benefitName:stub.benefitName,reviewedAt:stub.reviewedAt}),
        ...(attention==="unreadable"&&tableFigure?{tableFigure:tableFigure.text,...(tableFigure.fromSettings?{currencyFromSettings:true as const}:{})}:{}),
        printedBeside:startsLaterWords(said),
        ...(fromSettings&&!fromSettings.stated?{currencyFromSettings:true as const}:{}),
        // The column of a multi-column table: the plan tier or person class.
        tier:row.tier,rowKind:row.row_kind??"benefit",
        sourcePage:row.source_page,quote:row.quote,
        // What the page adds after a name cut at its stored length: ")" or "…" (lib/policies/cut-name).
        nameSuffix:cutNameSuffix(row.benefit_name,row.quote),
        // A plan the household's documents settle: the "which plan is yours is not shown" note no longer applies.
        conditions:conditionsWithPlan(stub.conditions,planFigure).concat(whose&&!whose.size?[NOT_TOLD_NOTE]:[]).concat([partPaidRow(row,stub.formulaValue)].flatMap(x=>x?[paidPartWords(x.part)]:[])).concat(ties),paidClaim:[partPaidRow(row,stub.formulaValue)].flatMap(x=>x?[paidPartWords(x.part)]:[])[0]??null,fallsNote:fallsRow(row,stub.formulaValue),replacedNote:replacedSumWords(replaced,{policyId:row.policy_id,benefit:row.benefit_name,value:stub.formulaKind==="fixed"?stub.formulaValue:null}),startsLater:later,planColumns,planFigure,
        requirements:stub.requirements,
        needsReview:row.needs_review,reviewedAt:row.reviewed_at,
        // Read from a heading above the row rather than from the row itself, and
        // not yet confirmed. DearPolicy shows it but will not calculate from it.
        needsConfirmation,attention,
        documentName:documentNames.get(row.policy_id)??nameOf(row),insurer:row.insurer,documentRole:row.document_role,
        // A booklet nobody has claimed yet has no owner. Saying so is more
        // useful than printing an empty cell.
        owners:whose?[...whose].map(id=>ownerNames.get(id)??"").filter(Boolean).sort():row.owner_names??[],
        // Everyone who holds the document, for its heading; `owners` is whose this row is.
        documentOwners:row.owner_names??[],
        ...(whose&&!whose.size?{ownerNotTold:true}:{}),
        alternatives:alternativesFor(row),
      };
    });
    // A policy document with cover on file that gives no row here is named, so a whole policy is never left out of
    // this page without a word (lib/policies/benefits-not-listed.ts). Its own person's view only, as the rows are.
    // A policy in the name of somebody not in Family says so under its heading, for whoever it counts for (TE2 round 187). Optional.
    const toCheck=await nameToCheckNotes(accountId).catch(()=>new Map<string,Map<string,string>>());
    const namesToCheck=Object.fromEntries([...toCheck].filter(([id])=>!member||id===member).flatMap(([,notes])=>[...notes]));
    let notListed:{id:string;name:string}[]=[];
    try{
      const candidates=await query<{id:string;product_name:string|null;original_filename:string;insurer:string|null;document_role:string|null;policy_number:string|null}>(
        `SELECT p.id::text,p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number FROM policies p
          WHERE p.account_id=$1 AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} AND p.processing_status='ready' AND p.superseded_at IS NULL
            -- A document not read for this page yet is in the "still being read" or "couldn't be read" box instead (TE2 LOW).
            AND p.benefits_indexed_at IS NOT NULL
            AND NOT (coalesce(p.document_role,'')=ANY($2::text[]))
            AND EXISTS (SELECT 1 FROM policy_coverages pc WHERE pc.policy_id=p.id AND pc.account_id=p.account_id AND pc.confirmed=true AND pc.evidence_verified=true
                  AND ($3::uuid IS NULL OR pc.family_member_id=$3::uuid))
          ORDER BY p.created_at`,[accountId,[...REFERENCE_ROLES,...NO_COVER_READING_ROLES],member||null]);
      const listedIds=new Set(benefits.map(b=>b.policyId));
      notListed=notListedDocuments(
        candidates.rows.map(d=>({id:d.id,policyNumber:d.policy_number,name:documentNames.get(d.id)??documentName({product_name:d.product_name,original_filename:d.original_filename,insurer:d.insurer,document_role:d.document_role,policy_number:d.policy_number})})),
        rows.rows.filter(r=>listedIds.has(r.policy_id)).map(r=>({id:r.policy_id,policyNumber:r.document_policy_number})));
    }catch{/* Nothing named: the page reads as before. */}
    // The other half of every document: what these covers do NOT pay. Shown on
    // the same screen and for the same reason -- a condition read wrongly takes
    // money off an answer, so it has to be visible before a claim happens.
    let conditions:{id:string;policyId:string;documentName:string;cover:string|null;kind:string;
      description:string;effect:string;sourcePage:number|null;quote:string;needsReview:boolean;owners:string[];reference?:true}[]=[];
    try{
      const conditionRows=await conditionRowsOnce;
      conditions=conditionRows.rows.map(row=>{
        const condition:CoverCondition={
          id:row.id,policyId:row.policy_id,productName:row.product_name,
          kind:row.condition_kind as CoverConditionKind,cause:row.cause as ExcludedCause|null,
          appliesToEvents:[],conditionNames:Array.isArray(row.condition_names)?row.condition_names:[],
          days:row.days,amount:row.amount==null?null:Number(row.amount),
          amountBasis:row.amount_basis as CoverCondition["amountBasis"],scope:row.scope as CoverCondition["scope"],
          carveOut:row.carve_out,sourcePage:row.source_page,quote:row.quote,needsReview:row.needs_review};
        return {id:row.id,policyId:row.policy_id,documentName:documentName({product_name:row.document_product,original_filename:row.original_filename,insurer:row.insurer,document_role:row.document_role,policy_number:row.document_policy_number}),cover:row.product_name,
          kind:row.condition_kind,description:describeCondition(condition),effect:conditionEffect(condition),
          sourcePage:row.source_page,quote:row.quote,needsReview:row.needs_review,
          owners:Array.isArray(row.owner_names)?row.owner_names.filter(Boolean):[],
          // A wording, product summary or blank form is nobody's own policy: no owner is asked for (TE2 r55 #3).
          ...(row.document_role&&REFERENCE_ROLES.has(row.document_role)?{reference:true as const}:{})};
      });
    }catch{/* A document whose conditions have not been read yet simply has none to show. */}
    // ID numbers in quotes are masked as chat masks them; ids are left as stored.
    // Each document's whole-policy kind by the rule Home and Coverage use (a savings plan), so Benefits
    // says the same. Optional: without the benefit table, nothing is said.
    let documentKindsById:Record<string,DocumentKind>={};
    try{
      const built=await tableOnce;
      if(built)documentKindsById=documentKinds(built.table.people);
    }catch{/* No table: no kind is said. */}
    lap("rest");
    if(tableMs!=null)timings.push(`table;dur=${(tableMs as number).toFixed(0)}`);
    timings.push(`total;dur=${(performance.now()-started).toFixed(0)}`);
    return NextResponse.json(maskShownText({
      benefits,
      notListed,namesToCheck,
      conditions,
      documentKinds:documentKindsById,
      summary:{
        conditions:conditions.length,
        conditionsThatChangeAmounts:conditions.filter(c=>c.effect==="changes the amount").length,
        total:benefits.length,
        // The only number that is a to-do for the person reading the screen.
        needsYou:benefits.filter(b=>b.attention==="confirm").length,
        unreadable:benefits.filter(b=>b.attention==="unreadable").length,
        usable:benefits.filter(b=>b.attention==null).length,
        documents:new Set(benefits.map(b=>b.policyId)).size,
        unclaimed:benefits.filter(b=>!b.owners.length&&!("ownerNotTold" in b)).length,
      },
    }),{headers:{"Server-Timing":timings.join(", ")}});
  }catch(error){
    const authResponse=routeErrorResponse(error);
    if(authResponse.status===500)return NextResponse.json({error:"Could not load the benefit schedule"},{status:500});
    return authResponse;
  }
}

const Patch=z.object({
  id:z.string().uuid(),
  benefitName:z.string().min(1).max(200).optional(),
  formula:z.object({
    kind:z.enum(["none","sum_insured","fixed","expense_cap","daily"]),
    value:z.number().finite().nullable(),
    currency:z.string().max(16).nullable(),
    factKey:z.string().max(64).nullable(),
    offsetDays:z.number().int().nullable(),
    maximumDays:z.number().int().nullable(),
  }).optional(),
  needsReview:z.boolean().optional(),
});

export const PATCH = recorded("correction", "benefit", async (request:NextRequest) => {
  try{
    const body=Patch.parse(await request.json().catch(()=>({})));
    const ctx=await requireHouseholdOwnerContext(request),accountId=ctx.householdId;
    await ensureBenefitSchema();
    const existing=await query<{id:string;benefit_name:string;quote:string|null}>("SELECT id,benefit_name,quote FROM policy_benefits WHERE id=$1 AND account_id=$2",[body.id,accountId]);
    if(!existing.rows[0])return NextResponse.json({error:"That benefit is not in your schedule."},{status:404});
    // The GET shows names masked (maskShownText), and the Schedule pages send the name they were shown back with an
    // amount: that masked copy of the stored name is no new name, so the stored name is kept (TE pr181 F1).
    body.benefitName=sentName(body.benefitName,existing.rows[0].benefit_name);
    // The GET may also show the name without a plan cell the reader ran into it (nameWithoutPlanCell): sent back, that
    // shown name is no new name either, so the stored name the rules and links key on is kept (TE pr204 Z8, Critic R394 M1).
    const stored=existing.rows[0].benefit_name,shownName=nameWithoutPlanCell(stored,existing.rows[0].quote,{householdFigure:true});
    const even=(t:string)=>t.replace(/\s+/g," ").trim();
    if(body.benefitName!=null&&shownName!==stored&&(even(body.benefitName)===even(shownName)||sentName(body.benefitName,shownName)===undefined))body.benefitName=undefined;
    if(body.formula){
      const checked=reviewedBenefitFormula(body.formula);
      if(!checked.ok)return NextResponse.json({error:checked.error},{status:400});
      const f=checked.formula;
      await query(
        `UPDATE policy_benefits
            SET benefit_name=coalesce($3,benefit_name),formula_kind=$4,formula_value=$5,currency=$6,
                fact_key=$7,offset_days=$8,maximum_days=$9,needs_review=$10,reviewed_at=now(),updated_at=now()
          WHERE id=$1 AND account_id=$2`,
        [body.id,accountId,body.benefitName??null,f.formulaKind,f.formulaValue,f.currency,
         f.factKey,f.offsetDays,f.maximumDays,body.needsReview??false]);
    }else if(body.benefitName!=null||body.needsReview!=null){
      await query(
        `UPDATE policy_benefits
            SET benefit_name=coalesce($3,benefit_name),needs_review=coalesce($4,needs_review),
                reviewed_at=CASE WHEN $4 IS FALSE THEN now() ELSE reviewed_at END,updated_at=now()
          WHERE id=$1 AND account_id=$2`,
        [body.id,accountId,body.benefitName??null,body.needsReview??null]);
    }else{
      return NextResponse.json({error:"Nothing to change."},{status:400});
    }
    return NextResponse.json({ok:true});
  }catch(error){
    if(error instanceof z.ZodError)return NextResponse.json({error:"That correction could not be read."},{status:400});
    const authResponse=routeErrorResponse(error);
    if(authResponse.status===500)return NextResponse.json({error:"Could not save the correction"},{status:500});
    return authResponse;
  }
});

const Remove=z.object({id:z.string().uuid()});
/** A row that is not a benefit at all — a heading the parser mistook for one.
 * Only the catalogue is affected: the document, its pages and any confirmed
 * cover are untouched, and re-indexing the document rebuilds the row. */
export const DELETE = recorded("correction", "benefit", async (request:NextRequest) => {
  try{
    const body=Remove.parse(await request.json().catch(()=>({})));
    const ctx=await requireHouseholdOwnerContext(request);
    await ensureBenefitSchema();
    const result=await query("DELETE FROM policy_benefits WHERE id=$1 AND account_id=$2",[body.id,ctx.householdId]);
    if(!result.rowCount)return NextResponse.json({error:"That benefit is not in your schedule."},{status:404});
    return NextResponse.json({ok:true});
  }catch(error){
    if(error instanceof z.ZodError)return NextResponse.json({error:"That request could not be read."},{status:400});
    const authResponse=routeErrorResponse(error);
    if(authResponse.status===500)return NextResponse.json({error:"Could not remove the benefit"},{status:500});
    return authResponse;
  }
});
