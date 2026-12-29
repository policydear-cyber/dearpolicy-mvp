import { terminalCoverageScope, ordinaryProof } from "@/lib/coverage/ordinary-proof";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { NextResponse } from "next/server";
import { trustedPolicyStatePredicate } from "@/lib/policies/trusted";
import type { NextRequest } from "next/server";
import { runAfterResponse } from "@/lib/http/background";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { FAMILY_WITH_COUNTS_SQL, openingPerson } from "@/lib/family/opening-person";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { COVERAGE_CATEGORIES,normalizeCoverageCategory,lineCoverageCategory,shownCategory,TREATMENT_KINDS,isPolicyOwnKind,planTileOf,unlistedCoverKinds } from "@/lib/insurance";
import { formatMoney, statedCurrencyCode } from "@/lib/format/currency";
import { PERIODIC_CATEGORIES, lineFigure, linePeriodWords, type LinePeriod } from "@/lib/coverage/line-period";
/** The period each chosen schedule line prints for its figure (lib/coverage/line-period.ts), by line. */
const linePeriods=new WeakMap<object,LinePeriod|null>();
const periodOf=(x:object)=>linePeriods.get(x)??null;
import { NO_COVER_READING_ROLES, noCoverReadingSql } from "@/lib/documents/messy";
import type { TablePremiumCover } from "@/lib/policies/premium-summary";
import { countedPremiums } from "@/lib/policies/counted-premiums";
import { notDismissedClause, notDismissedCondition } from "@/lib/policies/name-dismissals";
import { categoryRows, hospitalPlanDocuments, lineNotInForce, planTileNotInForce, sourcesWithoutLeftOut, tileWithoutLeftOut, confirmedTotalComplete, coverWords, LUMP_SUM_CATEGORIES, lumpSumParts, partName, referenceCover, REFERENCE_DOCUMENT_ROLES, personKinds, tableDisplay, tileRows, travelName, wordingDescribes, type KnownSum, type TilePart } from "@/lib/coverage/table-figures";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { asBenefitLine, asBenefitLines } from "@/lib/coverage/benefit-sum-line";
import { OWNED_BY_MEMBER, householdNotFullyRead, notFullyRead, notFullyReadNote, unownedNotFullyRead } from "@/lib/policies/not-fully-read";
import { readingCacheReady } from "@/lib/policies/read-failures";
import { CHOSEN_KEY } from "@/lib/policies/upload-owner";
import { coverVerdict } from "@/lib/coverage/cover-verdict";
import { heldLines } from "@/lib/coverage/held-line";
import { documentCardTitle, documentName, isMachineFilename, normalizedIdentifier, prettifyFilename } from "@/lib/policies/document-name";
import { onFileDocumentName } from "@/lib/coverage/on-file-note";
import { lineBenefit } from "@/lib/coverage/line-benefit";
import { homeCardShowsAmount, pickCoverByName, readablePolicyName } from "@/lib/coverage/home-card";
import { loadPolicyDates, notRenewedDocumentIds, printedEndMembers } from "@/lib/policies/policy-dates-load";
import { personCoverEnds } from "@/lib/policies/person-cover-end";
import { startPremiumReads } from "@/lib/policies/premium-summary";
import { withoutDocuments } from "@/lib/coverage/ended-cover";
import { unclaimedForHome } from "@/lib/home/unclaimed-here";
import { lapseNoticesFor } from "@/lib/policies/lapse-notice";
import { lapseWarningTitle, lapseWarningsFor } from "@/lib/policies/lapse-warning";
import { letterAsksFor } from "@/lib/policies/letter-asks";
import { numbersOnOtherPapers } from "@/lib/policies/letter-person";
import { payAsksFor } from "@/lib/policies/pay-asks";
import { sharingReads } from "@/lib/db/once-per-request";
import { billAsksFor } from "@/lib/policies/bill-pay-by";
import { exclusionLines } from "@/lib/policies/terms-letter";
import { babyCoverLettersFor } from "@/lib/policies/baby-cover-letter";
import { babyPlanLinesFor, type BabyPlanLine } from "@/lib/policies/baby-plan-lines";
import { CHILD_RELATION } from "@/lib/policies/age-limit-rules";
import { addedLettersFor, type AddedLetter } from "@/lib/policies/added-letter";
import { expectingLettersFor } from "@/lib/policies/expecting-letter";
import { personSaidDied } from "@/lib/family/said-died";
import { namedWaitingFor } from "@/lib/home/named-waiting";
import { familyMembersForAccount } from "@/lib/policies/linking";
import { ONLY_SQL, coveredOnlyNotes, type OnlyDocument } from "@/lib/coverage/covered-only";
import { INCOME_STARTS_SQL, incomeStartsNote, type IncomeDocument } from "@/lib/coverage/income-starts";
import { DATING_ROLES as WAIT_ROLES, WAIT_SQL, waitsOnTile, newPolicyWaitNote, type WaitDocument } from "@/lib/coverage/new-policy-wait";
import { GAP_SENTENCE_SQL, GAP_SPLIT_SQL, REINSTATED_SQL, gapTileNote, gapDocumentsFor, waitTileNote, type GapDocument } from "@/lib/coverage/reinstatement-gap";
import { DEATH_BENEFIT_SQL, FIRST_DEATH_SQL, OTHER_BENEFIT_SQL, SECOND_DEATH_SQL, SENTENCE_SPLIT_SQL, firstDeathDocuments, jointTileNote, type JointDocument } from "@/lib/coverage/joint-cover";
import { COVER_START_SQL } from "@/lib/coverage/cover-starts-later";
import { PERIOD_ROLES, datedStarts, namesWithStarts, partsWithStarts, noteTileDocument, notStartedCategories, resetTileDocuments, tileDocuments, type StartDocument } from "@/lib/coverage/not-started";
import { endedCategories, endedTrips, namesInForce, partsWithEnds, travelPaper, withoutEnded, type EndedTrip } from "@/lib/coverage/trip-ended";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { nameChangeNotes, type NameChangeNote } from "@/lib/family/name-change-load";
import { NOT_INSURANCE_SQL } from "@/lib/documents/not-insurance";
import { partOfPlans } from "@/lib/coverage/part-of-plan";
import { GAP_CATEGORIES } from "@/lib/coverage/gap-categories";
import { paperOnlyKinds } from "@/lib/coverage/paper-only";
import { hospitalAsksFor } from "@/lib/policies/hospital-pay";
/** The document's own naming fields, read beside an on-file line or wording (documentName). */
type OnFileDoc={doc_product:string|null;original_filename:string;doc_insurer:string|null;document_role:string|null;policy_number:string|null;doc_type:string|null};
const ON_FILE_DOC_COLUMNS="p.product_name AS doc_product,p.original_filename,p.insurer AS doc_insurer,p.document_role,p.policy_number,p.policy_type AS doc_type";

export const runtime="nodejs";
export const ROUTE_AUTH = "household-member" as const;
export const maxDuration=60;

/** One answer, many readers of the same pages: each question is put to the database once (lib/db/once-per-request.ts). */
/** The household's benefit table, asked for before the page needs it. */
async function startTable(accountId:string){
  const { benefitTableLive,appDb }=await import("@/lib/benefit-table/app");
  if(await benefitTableLive(accountId))await (await import("@/lib/benefit-table/service")).tableFor(appDb,accountId);
}
export async function GET(request:NextRequest){return sharingReads(()=>dashboard(request));}
async function dashboard(request:NextRequest){
 // Where the time goes, for whoever measures the page: numbers only, in the Server-Timing header, as Premiums does.
 const started=Date.now(),laps:string[]=[];let mark=started;const lap=(name:string)=>{const now=Date.now();laps.push(`${name};dur=${now-mark}`);mark=now;};
 try{
  const ctx=await requireHouseholdContext(request);lap("auth"); const accountId=ctx.householdId; const url=new URL(request.url);
  const members=url.searchParams.getAll("familyMemberId");
  if(members.length>1)
    return NextResponse.json({error:"Specify only one family member."},{status:400,headers:{"Cache-Control":"no-store"}});
  // The person should never have to ask DearPolicy to read a document or
  // check its own work — opening the app is enough. after() runs this once
  // the response has been sent, without holding up the dashboard, but — unlike
  // a bare fire-and-forget promise — it is kept alive by the hosting platform
  // (Vercel's waitUntil under the hood) instead of racing the serverless
  // function being frozen the instant the response goes out.
  // readPendingDocuments dedupes concurrent calls on its own.
  // A quiet re-fetch from Home (poll=1) never starts a read: the upload's own job is reading it, and a second read would
  // be a second paid call for the same document.
  if(url.searchParams.get("poll")!=="1")runAfterResponse(async()=>{
    try{
      const { pendingDocumentCount,readPendingDocuments }=await import("@/lib/ledger/extract");
      const pending=await pendingDocumentCount(accountId);
      if(!pending)return;
      await readPendingDocuments(accountId);
      const { seedLedger }=await import("@/lib/ledger/store");
      await seedLedger(accountId);
    }catch(error){console.warn("Background coverage-ledger read failed:",error instanceof Error?error.message:error);}
  });
  // What the policies' dates need of the whole household, asked together: each is shared with the code below that asks for it
  // (lib/db/once-per-request.ts), and one that fails is asked again there.
  void Promise.allSettled([printedEndMembers(accountId),personCoverEnds(accountId,singaporeDay(new Date())),startTable(accountId)]);
  const familyResult=await query<{id:string;display_name:string;preferred_name:string|null;relationship:string;under_18?:boolean;over_70?:boolean;policy_count:number;cover_count:number;application_count:number}>(FAMILY_WITH_COUNTS_SQL(),[accountId]);lap("family");
  const requested=members[0]??null;
  // With no person asked for, Home opens on the owner, unless the owner has no document on file and someone else does:
  // then on the first person with one, so a household whose papers cover only a spouse or parent does not open on
  // "No policy document … on file yet" (new-household score round 13). Every person stays one tap away.
  const active=requested===null ? openingPerson(familyResult.rows) : familyResult.rows.find(m=>m.id===requested);
  if(!active && (requested!==null || familyResult.rows.length))
    return NextResponse.json({error:"Family member not found"},{status:404,headers:{"Cache-Control":"no-store"}});
  // An empty household is not "everything current": it has nothing on file yet.
  if(!active){
    if(!await createUserSupabaseClient(ctx.userId,terminalCoverageScope(ctx,null)).catch(()=>false))
      return NextResponse.json({error:"Your documents changed. Refresh to check this cover."},{status:409,headers:{"Cache-Control":"no-store"}});
    return NextResponse.json({family:[],activeMember:null,coverages:[],premiums:{monthly:0,annual:0,currency:null,totals:[],items:[],missing:[],complete:false,note:null},
    reminders:[{kind:"family",title:"Add your family and upload a policy",detail:"Nothing is on file yet. Add who is in your family, then upload a policy schedule or certificate so DearPolicy can show what it covers and costs.",href:"/"}],
    unclaimed:[],quality:{needsReview:0,referenceDocs:0,personalDocs:0},empty:true},{headers:{"Cache-Control":"no-store"}});
  }

  const coverageRows=await query<{version:string|null;source_page:number|null;id:string;policy_id:string;category:string;amount:string|null;currency:string|null;coverage_product_name:string|null;policy_key:string;document_product_name:string|null;policy_type:string|null;insurer:string|null;group_policy_number:string|null;document_authority:number;effective_date:string|null;created_at:string;evidence_text:string|null;notes:string|null}>(`SELECT pc.id,p.file_hash AS version,pc.source_page,p.id::text AS policy_id,pc.category,pc.amount::text,pc.currency,pc.evidence_text,pc.notes,pc.product_name AS coverage_product_name,coalesce(p.policy_number,p.id::text) AS policy_key,p.product_name AS document_product_name,p.policy_type,p.insurer,p.group_policy_number,p.document_authority,p.effective_date::text,p.created_at::text FROM policy_coverages pc JOIN policies p ON p.id=pc.policy_id AND p.account_id=pc.account_id AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} WHERE pc.account_id=$1 AND pc.family_member_id=$2 AND pc.confirmed=true AND pc.evidence_verified=true`,[accountId,active.id]);
  type Chosen={policyId:string;policyType:string|null;category:string;amount:number|null;currency:string|null;evidence?:string|null;policyKey:string;productName:string|null;benefit:string|null;insurer:string|null;groupPolicyNumber:string|null;authority:number;effectiveDate:string|null;createdAt:string};
  const byPolicyCategory=new Map<string,Chosen[]>();
  // A line whose own label names a premium, waiver, fund or surrender value or the person's own share of a bill is no
  // tile and no part of a total (a "TPD Premium Waiver" line is stored under TPD); a cover whose figure may be a waived
  // premium or a value keeps its tile with no figure (lib/coverage/benefit-sum-line.ts).
  // A policy the household said it did not renew after its printed end date (Home's Policy dates, DC 19 Nov) is not current
  // cover: its documents give no card here until a renewal receipt or newer schedule is on file, or the household undoes it.
  lap("lines");
  const notRenewed=await notRenewedDocumentIds(accountId,active.id).catch(()=>new Set<string>());
  lap("dates");
  const premiumReads=startPremiumReads(accountId);
  const currentLines=coverageRows.rows.filter(row=>!notRenewed.has(row.policy_id));
  const proof=await createUserSupabaseClient(ctx.userId,client=>ordinaryProof(client,ctx,active.id,currentLines));
  const onFile=new Set<string>();
  coverageRows.rows=asBenefitLines(currentLines,row=>row.evidence_text).flatMap(row=>{
    const category=shownCategory(row.category,row.evidence_text);
    const decision=proof.decisions.get(row.id);
    if(decision&&!decision.current){onFile.add(lineCoverageCategory(category,row.evidence_text));return [];}
    // A named sub-benefit is shown on its own Coverage row, never as a policy total.
    return [{...row,category,amount:decision&&!decision.summary?null:row.amount}];
  });
  for(const row of coverageRows.rows){
    const category=lineCoverageCategory(row.category,row.evidence_text);
    const key=`${row.policy_key}|${category}`; const list=byPolicyCategory.get(key)??[];
    // A figure paid per day, week or month carries its printed period; a periodic cover's figure with none is not shown
    // (lib/coverage/line-period.ts).
    const figure=lineFigure(category,row.amount==null?null:Number(row.amount),row.evidence_text);
    const chosen:Chosen={policyId:row.policy_id,policyType:row.policy_type,category,amount:figure.amount,currency:statedCurrencyCode(row.currency),evidence:row.evidence_text,policyKey:row.policy_key,productName:row.coverage_product_name??row.document_product_name,benefit:lineBenefit(row.notes,row.coverage_product_name),insurer:row.insurer,groupPolicyNumber:row.group_policy_number,authority:Number(row.document_authority),effectiveDate:row.effective_date,createdAt:row.created_at}; linePeriods.set(chosen,figure.period); list.push(chosen);
    byPolicyCategory.set(key,list);
  }
  const selected:Chosen[]=[]; const conflictCategories=new Set<string>();
  for(const [,list] of byPolicyCategory){
    list.sort((a,b)=>b.authority-a.authority+((b.effectiveDate?Date.parse(b.effectiveDate):Date.parse(b.createdAt))-(a.effectiveDate?Date.parse(a.effectiveDate):Date.parse(a.createdAt)))/1e15);
    const top=list[0]; selected.push(top); const sameAuthority=list.filter(x=>x.authority===top.authority); const amounts=new Set(sameAuthority.map(x=>x.amount).filter(x=>x!=null)); if(amounts.size>1)conflictCategories.add(top.category);
  }
  // A currency the document does not state stays unstated (never SGD), and sums are added up only within one stated
  // currency: "120,000" under "All amounts in pounds sterling" is not Singapore dollars, and RM + £ sums give no total.
  // Where they cannot be added, each policy's sum is listed instead.
  // What pays each cover, by policy: each document's own product name where it reads as one, else the cover's name, else
  // the insurer (lib/coverage/home-card.ts readablePolicyName), so Home's card names the policy ("Business Single Trip"),
  // never only a benefit ("Business", "Death Benefit") or a file code. Names only: no figure goes in.
  // `key`: the policy's printed number where it has one, so a policy's certificate and booklet name it once (Critic PR 525).
  const docNames=new Map<string,{product:string|null;insurer:string|null;key:string}>();
  for(const r of coverageRows.rows)docNames.set(r.policy_id,{product:r.document_product_name,insurer:r.insurer,key:r.policy_key});
  const sources=new Map<string,Map<string,string>>();
  const addSource=(category:string,key:string|null,...names:(string|null|undefined)[]):string|null=>{const n=names.map(x=>(x??"").replace(/\s+/g," ").trim()).find(readablePolicyName);if(!n)return null;const m=sources.get(category)??sources.set(category,new Map()).get(category)!;const k=key??n.toLowerCase();if(!m.has(k))m.set(k,n);return k;};
  // The documents behind each tile, so a cover whose every document starts after today says when it starts (lib/coverage/not-started.ts).
  const tileDocs=tileDocuments();
  // The documents behind each name of a tile, so a policy that has not started yet is named with its start (TE2 round 100 #3).
  const sourceDocs=new Map<string,Map<string,Set<string|null>>>();
  const noteSourceDoc=(category:string,key:string|null,documentId:string|null|undefined)=>{if(!key)return;const m=sourceDocs.get(category)??sourceDocs.set(category,new Map()).get(category)!;(m.get(key)??m.set(key,new Set()).get(key)!).add(documentId??null);};
  const docSource=(category:string,documentId:string|null|undefined,...names:(string|null|undefined)[])=>{noteTileDocument(tileDocs,category,documentId);const d=documentId?docNames.get(documentId):undefined;noteSourceDoc(category,addSource(category,d?.key??null,d?.product,...names,d?.insurer),documentId);};
  // A confirmed, checked cover line of a kind Home has no tile for (a maternity plan, a retirement annuity) still gets its
  // card under the kind its document names: hiding a documented benefit is as bad as a wrong amount (TE2 rounds 128 #2 and
  // 129 #1). Only a policy's own kind: a benefit line of a policy that already has a listed tile ("Overseas medical" on a
  // travel plan, "Terminal Illness" beside Death) is part of that tile, never a card of its own (TE2 on #1314). It goes
  // through the same in-force checks below as every listed kind.
  const listedKind=new Set<string>(COVERAGE_CATEGORIES);
  // A policy whose document types it as travel, motor or home cover has that tile, with no figure, when no line of it names
  // the kind itself: its benefits are part of it (TE2 rounds 163 and 164 #2).
  const planTiles=new Set<Chosen>();
  for(const x of [...selected]){const tile=planTileOf(x.policyType);if(tile&&!selected.some(y=>y.policyKey===x.policyKey&&y.category===tile)){const whole:Chosen={...x,category:tile,amount:null,currency:null,evidence:null,benefit:null};planTiles.add(whole);selected.push(whole);}}
  const withListed=new Set(selected.filter(x=>listedKind.has(x.category)).map(x=>x.policyKey));
  // The policy's own kind keeps its card beside a listed tile ("Pregnancy Complications" on a maternity plan that also pays
  // hospital cash; TE2 round 150 #2).
  // Dialysis or cancer treatment that main carded as Outpatient keeps a card of its own: the usual hospital plan has both (Critic on #1545).
  const benefitOnly=new Set(selected.filter(x=>!listedKind.has(x.category)&&withListed.has(x.policyKey)&&!isPolicyOwnKind(x.category,x.policyType)&&!TREATMENT_KINDS.includes(x.category)));
  // A treatment's own kind may be known only from the benefit table (TE2 on #1545); it shows only where something names it.
  const unlistedKinds=[...new Set([...unlistedCoverKinds([...selected.filter(x=>!benefitOnly.has(x)).map(x=>x.category),...onFile]),...TREATMENT_KINDS])];
  for(const x of selected)if(!benefitOnly.has(x))docSource(x.category,x.policyId,x.productName);
  const coverageMap=new Map<string,{total:number|null;currency:string|null;count:number;policyNames:string[];displayAmount:string|null;derived:boolean;fromTable?:boolean;parts?:TilePart[];known?:KnownSum|null;planNote?:string|null}>();
  // The documents behind each part, so a part whose cover starts after today says so and is left out of the total.
  const partDocs=new WeakMap<object,(string|null|undefined)[]>();
  const partFrom=<P extends object>(part:P,docs:(string|null|undefined)[]):P=>{partDocs.set(part,docs);return part;};
  for(const category of new Set(selected.map(x=>x.category))){
    const rows=selected.filter(x=>x.category===category&&!benefitOnly.has(x)),priced=rows.filter(x=>x.amount!=null);
    const currencies=new Set(priced.map(x=>x.currency));
    const addable=priced.length<=1||(currencies.size===1&&!currencies.has(null));
    // Only lump sums are added up (Critic R246). A figure paid per period, or a limit of a cover that is not a lump sum,
    // is shown with its own period and never added into a total: one line shows its figure, several each show their own
    // (cross-page check, 31 Oct: Disability Income "2,400" a month read as a sum).
    const periodic=PERIODIC_CATEGORIES.has(category)||priced.some(x=>periodOf(x));
    if(!LUMP_SUM_CATEGORIES.has(category)&&(periodic||priced.length>1)){
      const one=rows.length===1?rows[0]:null;
      coverageMap.set(category,{total:null,currency:null,count:rows.length,policyNames:[...new Set(rows.map(x=>x.productName).filter((n):n is string=>!!n))],
        displayAmount:one?.amount!=null?[formatMoney(one.amount,one.currency),linePeriodWords(periodOf(one))].filter(Boolean).join(" "):null,derived:false,
        ...(one?{}:{parts:rows.map(x=>partFrom({name:x.productName??"Policy",amount:x.amount,currency:x.currency,period:periodOf(x),...(x.amount==null&&PERIODIC_CATEGORIES.has(category)?{noFigure:true}:{})},[x.policyId]))})});
      continue;
    }
    coverageMap.set(category,{total:priced.length&&addable?priced.reduce((t,x)=>t+x.amount!,0):null,currency:currencies.size===1?[...currencies][0]:null,count:rows.length,
      policyNames:[...new Set(rows.map(x=>x.productName).filter((n):n is string=>!!n))],displayAmount:null,derived:false,
      ...(rows.length>1?{parts:rows.map(x=>partFrom({name:x.productName??"Policy",amount:x.amount,currency:x.currency},[x.policyId]))}:{})});
  }

  // The person's benefit table (the same rows the Family page and the chat use): a category its rows name shows the
  // figure the document prints for it, and a category nothing else confirms is covered by those rows. Nothing here is
  // tied to one scheme, product or insurer. Read from stored readings only: no model call.
  let tableCovers:TablePremiumCover[]|null=null;
  let tableDocuments:{id:string;state:string}[]=[];
  let exclusions:string[]=[];
  try{
    const { benefitTableLive,appDb }=await import("@/lib/benefit-table/app");
    if(await benefitTableLive(accountId)){
      const { tableFor }=await import("@/lib/benefit-table/service");
      const loaded=await tableFor(appDb,accountId);tableDocuments=loaded.documents;lap("table");
      for(const d of loaded.documents)if(!docNames.has(d.id))docNames.set(d.id,{product:d.file?.product_name??null,insurer:d.file?.insurer??null,key:d.file?.policy_number??d.id});
      // A table cover's own document, for naming what pays.
      // One cover only: where two fit equally, none is named (lib/coverage/home-card.ts pickCoverByName).
      const coverDoc=(name:string|null|undefined)=>{const covers=person?.covers??[];const i=pickCoverByName(name??"",covers.map(c=>[c.cover,c.product,c.cover?partName(c.cover):null,c.product?partName(c.product):null]));return i<0?undefined:covers[i];};
      const tablePerson=loaded.table.people.find(p=>p.id===active.id);
      // Covers of a policy the household said it did not renew, and the rows read for those covers alone, are left out.
      const person=tablePerson&&withoutDocuments(tablePerson,notRenewed);
      tableCovers=person?.covers??[];
      // A letter that adds an exclusion, which Coverage quotes: the tile alone says "Covered" (TE2 round 171). Optional.
      if(person)exclusions=await exclusionLines(accountId,person,new Map(loaded.documents.map(d=>[d.id,d.file?.insurer??null])),numbersOnOtherPapers(loaded.table.people,person.id,normalizedIdentifier),id=>{const f=loaded.documents.find(d=>d.id===id)?.file;return f?documentCardTitle(f):null;}).catch(()=>[]);
      // A page about the product (its wording, summary or guide) is never a second policy (lib/coverage/table-figures twinDocument).
      const referenceDocs=new Set(loaded.documents.filter(d=>REFERENCE_DOCUMENT_ROLES.has(d.file?.document_role??"")).map(d=>d.id));
      const held=(person?.covers??[]).filter(c=>!c.notInForce).map(c=>({coverKey:c.coverKey,...(c.holding?{holding:c.holding}:{}),name:c.cover||c.product,documentId:c.source?.documentId??null,sumInsured:c.confirmation?.status==="corrected"?c.confirmation.sumInsured:c.sumInsured,currency:c.currency,notionalSum:c.notionalSum??null,...(c.fallingWords?{falls:true}:{}),policyNumber:c.policyNumber??null,...(c.copyNumbers?{copyNumbers:c.copyNumbers}:{}),...(c.copyDocuments?{copyDocumentIds:c.copyDocuments.map(x=>x.documentId)}:{}),...(referenceCover(c,referenceDocs)?{reference:true}:{}),...(c.riderOf?{words:coverWords(person?.rows??[],c.coverKey)}:{})}));
      // A sum a claim has paid part of (lib/documents/paid-part) is that one cover's: an equal sum of another kind stays.
      const paidPart=new Set((person?.covers??[]).filter(c=>c.paidPart).map(c=>c.coverKey));
      const heldFor=(category:string)=>paidPart.size?held.map(h=>paidPart.has(h.coverKey)&&normalizeCoverageCategory(h.name)!==category?{...h,notionalSum:null}:h):held;
      const kinds=personKinds(person?.covers??[],person?.rows??[]);
      const hospitalPlans=hospitalPlanDocuments(loaded.documents);
      for(const category of [...COVERAGE_CATEGORIES,...unlistedKinds]){
        const rows=tileRows(categoryRows(category,person?.rows??[],person?.name,hospitalPlans));
        const printedLines=selected.filter(x=>x.category===category&&!benefitOnly.has(x)).map(x=>({name:x.productName??"Policy",benefit:x.benefit,amount:x.amount,currency:x.currency,evidence:x.evidence??null,wholePlan:planTiles.has(x),documentIds:coverageRows.rows.filter(r=>r.policy_key===x.policyKey&&(planTiles.has(x)||normalizeCoverageCategory(r.category)===category)).map(r=>r.policy_id)}));
        const lines=printedLines.filter(l=>l.wholePlan?!planTileNotInForce(l.documentIds,person?.rows??[]):!lineNotInForce(category,l.documentIds,person?.rows??[],person?.name,l.amount,l.currency,l.evidence));
        // Every schedule line of this kind is for cover the schedule marks not in force, and no row in force is of this kind:
        // the tile built from those lines above is taken back (TE pr725 F3: the person's only cover of a kind, lapsed, still
        // showed as covered with its sum). A whole-policy kind held by another cover in force is still added below (Critic).
        if(printedLines.length&&!lines.length&&!rows.length){coverageMap.delete(category);sources.delete(category);}
        // Some lines of a kind that is not a lump sum were left out: the tile built from all of them above no longer names those.
        else if(lines.length<printedLines.length&&!LUMP_SUM_CATEGORIES.has(category)){const cur=coverageMap.get(category);if(cur)tileWithoutLeftOut(cur,printedLines,lines,rows.length>0);
          // The card's policy names follow: a left-out line's policy is no longer named, unless a kept line or a row in force is on it.
          const keysOf=(l:{name:string;documentIds:(string|null)[]})=>l.documentIds.length?l.documentIds.map(id=>(id?docNames.get(id)?.key:null)??l.name.toLowerCase()):[l.name.toLowerCase()];
          const rowKeys=rows.map(r=>{const id=(person?.covers??[]).find(c=>!!r.coverKey&&c.coverKey===r.coverKey)?.source?.documentId;return id?docNames.get(id)?.key??null:null;}).filter((k):k is string=>!!k);
          sourcesWithoutLeftOut(sources.get(category),printedLines.filter(l=>!lines.includes(l)).flatMap(keysOf),[...lines.flatMap(keysOf),...rowKeys]);}
        // A lump-sum category gives each policy's sum and adds them up: a schedule line, and any cover only the table knows
        // (a scheme's sum only its summary prints). A policy whose sum is not read is named with no amount, and there is
        // then no total, never a part sum (DC 27 Oct).
        if(LUMP_SUM_CATEGORIES.has(category)&&(rows.length||lines.length)){
          const {parts,total,known}=lumpSumParts(rows,lines,heldFor(category),category); const cur=coverageMap.get(category);
          const entry=cur??{total:null,currency:null,count:0,policyNames:[],displayAmount:null,derived:false,fromTable:true};
          entry.total=total; entry.displayAmount=null; entry.parts=parts; entry.known=known; entry.count=parts.length; entry.currency=total!=null?parts.find(p=>p.amount!=null)?.currency??null:null;
          entry.policyNames=[...new Set(parts.map(p=>p.name))]; coverageMap.set(category,entry);
          // The card names the policies of these parts only (a policy not listed among them is not named either).
          sources.delete(category);resetTileDocuments(tileDocs,category);
          for(const p of parts){const same=lines.filter(l=>l.name===p.name);if(same.length){if(same.length===1)for(const id of same[0].documentIds)docSource(category,id,p.name);else for(const l of same)for(const id of l.documentIds)noteTileDocument(tileDocs,category,id);const own=same.filter(l=>l.amount===p.amount);partFrom(p,(own.length?own:same).flatMap(l=>l.documentIds));continue;}
            // The part's own cover, by the rows of this kind: two plans that both call a part "Hospitalisation" or "Death Benefit"
            // are told apart by it, where the label alone found neither (TE2 round 188 #2: cover starting in January "Covered" today).
            const own=(person?.covers??[]).filter(c=>!c.notInForce&&c.source?.documentId&&rows.some(r=>!!r.coverKey&&r.coverKey===c.coverKey)&&partName(c.cover||c.product||"")===p.name);
            if(own.length){partFrom(p,own.map(c=>c.source?.documentId));for(const c of own)docSource(category,c.source?.documentId,c.product,p.name);continue;}
            const c=coverDoc(p.name);partFrom(p,[c?.source?.documentId]);if(c)docSource(category,c.source?.documentId,c.product,p.name);else noteTileDocument(tileDocs,category,null);}
          continue;
        }
        // A whole-policy kind (travel, savings, investment) is decided by the cover, not by a benefit's name: the same rule
        // for every page (lib/coverage/table-figures personKinds). A held cover with no linked row still counts.
        const kind=kinds.get(category);
        if(kind&&!coverageMap.has(category)){
          for(const label of kind.current){const c=coverDoc(label);if(c)docSource(category,c.source?.documentId,c.product,label);
            // Two covers of one travel policy print the same name: each one's paper stands behind the tile.
            else{const same=category==="Travel"?(person?.covers??[]).filter(x=>!x.notInForce&&!x.riderOf&&travelName(x)):[];if(same.length)for(const x of same)noteTileDocument(tileDocs,category,x.source?.documentId);else noteTileDocument(tileDocs,category,null);}}
          coverageMap.set(category,{total:null,currency:null,count:kind.current.length,policyNames:kind.current.slice(0,2),displayAmount:rows.length?tableDisplay(rows):null,derived:false,fromTable:true,planNote:kind.note});
          continue;
        }
        if(!rows.length)continue;
        const cur=coverageMap.get(category); const display=tableDisplay(rows);
        // Every row's own cover document stands behind the tile, even where a schedule line made it first.
        for(const r of rows)noteTileDocument(tileDocs,category,(person?.covers??[]).find(c=>!!r.coverKey&&c.coverKey===r.coverKey)?.source?.documentId??(r as {source?:{documentId?:string|null}|null}).source?.documentId);
        // A confirmed total that leaves out a cover the table gives (a scheme's sum only its summary prints) is part of the
        // cover: the tile says Covered, never a part sum, and the table's own figure is not shown in its place either.
        if(cur&&cur.total!=null){if(!confirmedTotalComplete(rows,lines,held))cur.total=null;continue;}
        if(!cur)for(const r of rows){const c=(person?.covers??[]).find(c=>!!r.coverKey&&c.coverKey===r.coverKey);docSource(category,c?.source?.documentId,c?.product,r.product);}
        if(!cur)coverageMap.set(category,{total:null,currency:statedCurrencyCode(rows.map(r=>(r.figure as {currency?:string|null}).currency).find(Boolean)??null),count:1,policyNames:[...new Set(rows.map(r=>r.product))].slice(0,2),displayAmount:display,derived:false,fromTable:true});
        else if(cur.total==null&&!cur.displayAmount)cur.displayAmount=display;
      }
    }
  }catch(error){console.warn("Benefit table unavailable for the dashboard:",error instanceof Error?error.message:error);}

  // Documents of this household still being read, so Home can fetch again until their cover shows (DC 27 Oct: a new
  // policy changes the tiles). A document is marked ready before its benefit-table reading is stored, and its cover shows
  // only once the household's sections are linked again after that (relink rewrites every link it chooses), so a recent
  // ready document counts until it has a reading AND a link written since, or the household has no section to link (TE
  // F1): a benefit in the whole reading or in a page read again. Strict JSON paths with errors silenced, so a reading of
  // another shape counts as no section and never fails the page (Critic R257). Never a receipt or a letter, which intake never reads; bounded in time, so a document that never gets one stops.
  const benefitLive=await import("@/lib/benefit-table/app").then(m=>m.benefitTableLive(accountId)).catch(()=>false);
  const readingRows=await query<{count:number}>(`SELECT count(*)::int AS count FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND (
    (p.processing_status IN ('uploaded','queued','extracting','indexing') AND p.updated_at>now()-interval '30 minutes')
    ${benefitLive?`OR (p.processing_status='ready' AND p.processing_completed_at>now()-interval '10 minutes' AND NOT ${noCoverReadingSql("p", "$2")}
      AND NOT EXISTS(SELECT 1 FROM benefit_readings br WHERE br.policy_id=p.id AND br.account_id=p.account_id AND (
        NOT EXISTS(SELECT 1 FROM benefit_readings b2 WHERE b2.account_id=p.account_id AND (jsonb_path_exists(b2.reading,'strict $.document.benefits[0]','{}',true) OR jsonb_path_exists(b2.reading,'strict $.pages[*].json.benefits[0]','{}',true)))
        OR EXISTS(SELECT 1 FROM benefit_links bl WHERE bl.account_id=p.account_id AND bl.updated_at>=br.read_at))))`:""})`,benefitLive?[accountId,[...NO_COVER_READING_ROLES]]:[accountId]);
  const reading=Number(readingRows.rows[0]?.count??0);

  // Reference wording can expand an OWNED product into its included benefits. It never creates ownership on its own,
  // and it never supplies an amount: the wording's figure is shown only where the person's benefit table prints it.
  const refs=await query<{category:string;product_name:string|null;insurer:string|null;group_policy_number:string|null}&OnFileDoc>(`SELECT prc.category,prc.product_name,p.insurer,p.group_policy_number,${ON_FILE_DOC_COLUMNS} FROM policy_reference_coverages prc JOIN policies p ON p.id=prc.policy_id AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id WHERE prc.account_id=$1 AND pm.family_member_id=$2`,[accountId,active.id]);
  // What is on file for a cover but proves nothing yet (lib/coverage/cover-verdict.ts, the rule the Coverage page uses): wording
  // with no plan of the person's that it describes, or a schedule line not yet matched to its page. Its tile asks the person
  // to confirm, with no amount, and it is never counted as their cover.
  const referenceOnly=new Map<string,number>();
  // The documents each on-file tile names, so its "Open it to check" says which one (lib/coverage/on-file-note.ts).
  const onFileDocs=new Map<string,Set<string>>();
  // A travel, home or motor policy is named with its kind on another cover's tile, so travel wording on Hospitalisation
  // reads as travel cover (lib/coverage/on-file-note.ts).
  const noteDoc=(category:string,doc:OnFileDoc)=>onFileDocs.set(category,(onFileDocs.get(category)??new Set()).add(onFileDocumentName({type:doc.doc_type,product:doc.doc_product,
    name:documentName({product_name:doc.doc_product,original_filename:doc.original_filename,insurer:doc.doc_insurer,document_role:doc.document_role,policy_number:doc.policy_number})},category)));
  for(const ref of refs.rows){
    const category=normalizeCoverageCategory(ref.category); if(coverageMap.has(category))continue;
    const owner=selected.find(x=>wordingDescribes(x,{productName:ref.product_name,groupPolicyNumber:ref.group_policy_number,insurer:ref.insurer}))??null; if(!owner){referenceOnly.set(category,(referenceOnly.get(category)??0)+1);noteDoc(category,ref);continue;}
    const policyName=owner.productName??ref.product_name??"Owned policy"; docSource(category,owner.policyId,owner.productName,ref.product_name); coverageMap.set(category,{total:null,currency:owner.currency,count:1,policyNames:[policyName],displayAmount:null,derived:true});
  }

  const unmatchedRows=await query<{category:string;amount:string|null;evidence_text:string|null;policy_id:string;source_page:number|null}&OnFileDoc>(`SELECT pc.category,pc.amount::text,pc.evidence_text,p.id::text AS policy_id,pc.source_page,${ON_FILE_DOC_COLUMNS} FROM policy_coverages pc JOIN policies p ON p.id=pc.policy_id AND p.account_id=pc.account_id AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} WHERE pc.account_id=$1 AND pc.family_member_id=$2 AND NOT (pc.confirmed=true AND pc.evidence_verified=true)`,[accountId,active.id]);
  const unmatchedLines=new Map<string,number>(Array.from(onFile,c=>[c,1]));
  // A file's name names a held cover only when a person chose it and it names nobody else in the household ("Gil CI
  // certificate.pdf" never names Fay's card, TE PR 525).
  const ownWords=new Set(active.display_name.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean));
  const otherWords=new Set(familyResult.rows.filter(m=>m.id!==active.id).flatMap(m=>m.display_name.toLowerCase().split(/[^\p{L}]+/u)).filter(w=>w.length>=3&&!ownWords.has(w)));
  const ownFileName=(f:string)=>{if(isMachineFilename(f))return null;const n=prettifyFilename(f);return n.toLowerCase().split(/[^\p{L}]+/u).some(w=>otherWords.has(w))?null:n;};
  // An unconfirmed line whose own quote and person are printed on its page shows the cover is held, with no amount
  // (lib/coverage/held-line.ts). Any unconfirmed line of a category means its confirmed figures may be only part of the
  // cover, so that category shows no amount at all: a part sum is never shown as the whole (DC 27 Oct, 16 Nov).
  const benefitUnmatched=unmatchedRows.rows.filter(r=>!notRenewed.has(r.policy_id)&&asBenefitLine(r,r.evidence_text));
  const held=await heldLines(query,accountId,active.id,benefitUnmatched);
  const heldCategories=new Map<string,number>();
  benefitUnmatched.forEach((r,i)=>{const c=normalizeCoverageCategory(r.category);unmatchedLines.set(c,(unmatchedLines.get(c)??0)+1);noteDoc(c,r);if(held[i]){heldCategories.set(c,(heldCategories.get(c)??0)+1);noteTileDocument(tileDocs,c,r.policy_id);if(!coverageMap.has(c))noteSourceDoc(c,addSource(c,r.policy_number??r.policy_id,r.doc_product,r.doc_insurer,ownFileName(r.original_filename)),r.policy_id);}});
  const statusOf=(category:string)=>({covered:"covered",on_file:"on_file",not_found:"not_covered"} as const)[coverVerdict({proven:coverageMap.has(category)?1:0,unmatchedLines:unmatchedLines.get(category)??0,referenceOnly:referenceOnly.get(category)??0,held:heldCategories.get(category)??0})];
  const partial=(category:string)=>(unmatchedLines.get(category)??0)>0;
  // A partly confirmed cover's figure is sent only when it is one policy's one confirmed line: row.total can add policies
  // together, or be one of a policy's conflicting amounts (TE PR 542 F1), and neither is ever a cover's figure.
  const oneConfirmed=(category:string,row:{count:number;parts?:unknown[];policyNames:string[]}|undefined)=>partial(category)&&!!row&&homeCardShowsAmount({count:row.count,parts:row.parts??null,policyNames:row.policyNames,reviewRequired:conflictCategories.has(category)});
  // A cover whose every document prints a start after today says when it starts, never "Covered" (TE2 round 67 #2).
  const tileDocIds=[...new Set([...tileDocs.docs.values()].flatMap(s=>[...s]))];
  const today=singaporeDay(new Date());
  // Same read: whether a document pays once on the first death of the people linked to it (lib/coverage/joint-cover.ts).
  // And, for a schedule that started within a year and prints a waiting period, its text (lib/coverage/new-policy-wait.ts).
  const startRows=tileDocIds.length?await query<StartDocument&JointDocument&WaitDocument&OnlyDocument&{policy_type:string|null;product_name:string|null;insurer:string|null;renewal_or_expiry_date:string|null}>(`SELECT p.id::text,p.policy_type,p.product_name,p.insurer,p.renewal_or_expiry_date::text,p.document_role,p.effective_date::text,p.policy_number,
      CASE WHEN p.document_role=ANY($8::text[]) AND p.effective_date>current_date-1130 AND EXISTS(SELECT 1 FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $9)
        THEN (SELECT string_agg(w.text,E'\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id) END wait_text,
      CASE WHEN p.effective_date>current_date-1 AND (p.document_role IS NULL OR p.document_role=ANY($10::text[]))
        THEN (SELECT string_agg(w.text,E'\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id) END period_text,
      CASE WHEN p.document_role=ANY($8::text[]) THEN (SELECT string_agg(w.text,E'\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $11) END only_text,
      CASE WHEN p.document_role=ANY($8::text[]) THEN (SELECT string_agg(w.text,E'\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $12) END start_text,
      CASE WHEN p.document_role=ANY($8::text[]) THEN (SELECT string_agg(w.text,E'\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $13) END income_text,
      EXISTS(SELECT 1 FROM policy_pages pp, regexp_split_to_table(pp.text,$7) l(s) WHERE pp.policy_id=p.id AND pp.account_id=p.account_id AND l.s ~* $3 AND l.s ~* $5 AND l.s !~* $6)
        AND NOT EXISTS(SELECT 1 FROM policy_pages pp WHERE pp.policy_id=p.id AND pp.account_id=p.account_id AND pp.text ~* $4) joint_first_death,
      (SELECT count(*) FROM (SELECT pm.family_member_id m FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id UNION SELECT p.family_member_id) x WHERE x.m IS NOT NULL) people
    FROM policies p WHERE p.account_id=$1 AND p.id=ANY($2::uuid[]) AND ${activePredicate("p")}`,[accountId,tileDocIds,FIRST_DEATH_SQL,SECOND_DEATH_SQL,DEATH_BENEFIT_SQL,OTHER_BENEFIT_SQL,SENTENCE_SPLIT_SQL,WAIT_ROLES,WAIT_SQL,PERIOD_ROLES,ONLY_SQL,COVER_START_SQL,INCOME_STARTS_SQL]):{rows:[] as (StartDocument&JointDocument&WaitDocument&IncomeDocument&OnlyDocument&{policy_type:string|null;product_name:string|null;insurer:string|null;renewal_or_expiry_date:string|null})[]};
  // Kinds found only as a benefit of a car, travel or home policy (lib/coverage/part-of-plan.ts, TE2 round 176 #4).
  const partOf=partOfPlans(tileDocs,new Map(startRows.rows.map(r=>[r.id,r.policy_type])));
  const jointDocs=firstDeathDocuments(startRows.rows);
  // Every document of the same printed numbers, superseded ones too: today's schedule superseded by an early renewal still started.
  const numberKeys=[...new Set(startRows.rows.map(r=>(r.policy_number??"").toLowerCase().replace(/[^a-z0-9]/g,"")).filter(Boolean))];
  // Same read: the sentences a reinstated policy's documents print as not covered between two dates (lib/coverage/reinstatement-gap.ts).
  const siblingRows=numberKeys.length?await query<StartDocument&GapDocument>(`SELECT p.id::text,p.document_role,p.effective_date::text,p.policy_number,
      CASE WHEN coalesce(p.document_role,'') NOT IN ('policy_wording','product_summary','benefit_guide','brochure','policy_illustration','claim_form') AND EXISTS(SELECT 1 FROM policy_pages q WHERE q.policy_id=p.id AND q.account_id=p.account_id AND q.text ~* $3)
        THEN (SELECT array_agg(l.s) FROM policy_pages pp, regexp_split_to_table(pp.text,$5) l(s) WHERE pp.policy_id=p.id AND pp.account_id=p.account_id AND l.s ~* $4) END gap_sentences,
      ARRAY(SELECT pm.family_member_id::text FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.source<>'scheme_reference_match' UNION SELECT p.family_member_id::text WHERE p.family_member_id IS NOT NULL) linked,
      CASE WHEN p.document_role=ANY($6::text[]) THEN (SELECT string_agg(w.text,E'\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $7) END start_text
    FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND regexp_replace(lower(coalesce(p.policy_number,'')),'[^a-z0-9]','','g')=ANY($2::text[])`,[accountId,numberKeys,REINSTATED_SQL,GAP_SENTENCE_SQL,GAP_SPLIT_SQL,WAIT_ROLES,COVER_START_SQL]):{rows:[] as (StartDocument&GapDocument)[]};
  const tileNumbers=(category:string)=>[...(tileDocs.docs.get(category)??[])].map(id=>startRows.rows.find(r=>r.id===id)?.policy_number??null);
  const gapNameOf=(category:string)=>(key:string)=>{const ids=[...(tileDocs.docs.get(category)??[])].filter(id=>(startRows.rows.find(r=>r.id===id)?.policy_number??"").toLowerCase().replace(/[^a-z0-9]/g,"")===key);const names=[...new Set(ids.map(id=>docNames.get(id)?.product?.trim()).filter((n):n is string=>!!n))];return names.length===1?names[0]:null;};
  const starts=datedStarts(startRows.rows,siblingRows.rows,today);
  const notStarted=notStartedCategories(tileDocs,starts,today);
  // Beside cover in force, a part that starts later is named with its start, and the total is what covers now.
  for(const [category,row] of coverageMap)if(row.parts&&!notStarted.has(category)){const now=partsWithStarts(row.parts,row.total,p=>partDocs.get(p),starts,today);if(now.later){row.parts=now.parts;row.total=now.total;row.known=null;}}
  // A trip that is over has no renewal to wait for: its card says when it ended, never "Covered", from the dates Policy
  // dates shows. Read only when a paper of travel cover stands behind a card.
  const trips=startRows.rows.some(travelPaper)?endedTrips((await loadPolicyDates(accountId,active.id).catch(()=>null))?.policies??[],startRows.rows):new Map<string,EndedTrip>();
  const tripEnded=endedCategories(tileDocs,trips);
  if(trips.size)for(const [category,text] of notStartedCategories(withoutEnded(tileDocs,trips),starts,today))notStarted.set(category,text);
  if(trips.size)for(const [category,row] of coverageMap)if(!tripEnded.has(category)){
    const now=row.parts?partsWithEnds(row.parts,row.total,p=>partDocs.get(p),trips):null;if(now?.over){row.parts=now.parts;row.total=now.total;row.known=null;}
    const names=sources.get(category);if(names)sources.set(category,namesInForce(names,sourceDocs.get(category),trips));}
  // What a reinstated policy's papers print as not covered, and a waiting period they start again.
  const gapDocs=gapDocumentsFor(siblingRows.rows,active.id);
  // The documents whose one kind of cover this is: a wait that names no benefit is then about it (TE2 round 185 #1).
  const onlyTile=(category:string)=>new Set([...(tileDocs.docs.get(category)??[])].filter(id=>waitsOnTile([...tileDocs.docs].filter(([,ids])=>[...ids].includes(id)).map(([c])=>c),category)));
  // "Children studying overseas are covered only while travelling to and from home." (TE2 round 189 #2): once, on the policy's first tile.
  const onlyNotes=coveredOnlyNotes([...COVERAGE_CATEGORIES,...unlistedKinds].filter(c=>statusOf(c)==="covered"&&!tripEnded.has(c)).map(category=>({category,documents:[...(tileDocs.docs.get(category)??[])].map(id=>startRows.rows.find(r=>r.id===id)).filter((r):r is NonNullable<typeof r>=>!!r)})),active.relationship??null);
  const reinstatedNote=(category:string)=>[onlyNotes.get(category)??null,gapTileNote(tileNumbers(category),gapDocs,gapNameOf(category)),waitTileNote(category,tileNumbers(category),gapDocs,today,gapNameOf(category)),newPolicyWaitNote(category,[...(tileDocs.docs.get(category)??[])].map(id=>startRows.rows.find(r=>r.id===id)).filter((r):r is NonNullable<typeof r>=>!!r),siblingRows.rows,today,onlyTile(category),CHILD_RELATION.test(active.relationship??"")),incomeStartsNote(category,[...(tileDocs.docs.get(category)??[])].flatMap(id=>startRows.rows.find(r=>r.id===id)??[]),onlyTile(category))].filter(Boolean).join(". ")||null;
  // A main kind with nothing found, though a receipt or welcome letter of the person's own plan of it is on file: no gap (TE2 round 186 #1).
  const paperOnly=await paperOnlyKinds(accountId,{id:active.id,name:active.display_name},GAP_CATEGORIES.filter(c=>statusOf(c)==="not_covered"),notRenewed,today).catch(()=>[]);
  const categories=[...COVERAGE_CATEGORIES,...unlistedKinds.filter(c=>coverageMap.has(c)||onFile.has(c))].map((category)=>{const row=coverageMap.get(category);return{category,status:statusOf(category),...(statusOf(category)==="covered"&&notStarted.has(category)?{startsText:notStarted.get(category)}:{}),...(statusOf(category)==="covered"&&tripEnded.has(category)?{endedText:tripEnded.get(category)}:{}),...(statusOf(category)==="covered"&&partOf.has(category)?{partOf:partOf.get(category)}:{}),...(paperOnly.some(x=>x.category===category)?{paperOnly:paperOnly.filter(x=>x.category===category).map(({papers,title,scheme})=>({papers,title,...(scheme?{scheme}:{})}))}:{}),reviewRequired:conflictCategories.has(category),partial:partial(category),amount:partial(category)?null:row?.total??null,displayAmount:partial(category)?null:row?.displayAmount??null,partialAmount:oneConfirmed(category,row)?row?.total??null:null,partialDisplay:oneConfirmed(category,row)?row?.displayAmount??null:null,currency:row?.currency??null,count:row?.count??0,policyNames:row?.policyNames??[],derived:row?.derived??false,fromTable:row?.fromTable??false,parts:row?.parts??null,known:row?.known??null,planNote:row?.planNote??null,...(statusOf(category)==="covered"&&category==="Death"&&jointTileNote(tileDocs.docs.get(category),jointDocs,(id)=>docNames.get(id)?.product)?{jointNote:jointTileNote(tileDocs.docs.get(category),jointDocs,(id)=>docNames.get(id)?.product)}:{}),...(statusOf(category)==="covered"&&reinstatedNote(category)?{gapNote:reinstatedNote(category)}:{}),sources:statusOf(category)==="covered"?namesWithStarts(sources.get(category),sourceDocs.get(category),starts,today,notStarted.has(category)):[],onFileDocuments:statusOf(category)==="on_file"?[...(onFileDocs.get(category)??[])].sort():[]};});

  lap("covers");
  // The premiums Home counts, from the same computation Payments shows (lib/policies/counted-premiums.ts).
  const premiums=await countedPremiums(accountId,{id:active.id,display_name:active.display_name,preferred_name:active.preferred_name,relationship:active.relationship},tableCovers,premiumReads);
  const premiumItems=premiums.items;lap("premiums");

  // A name printed on a household document that may be this person's and waits for the owner to say who it is (TE2 round
  // 68 #3): their empty page says so, never "nothing on file". Only a count and the document's id leave the server.
  const unmatchedNames=await query<{policy_id:string;detected_name:string}>(`SELECT DISTINCT pd.policy_id::text AS policy_id,pd.detected_name FROM policy_detected_people pd JOIN policies p ON p.id=pd.policy_id AND p.account_id=pd.account_id AND ${activePredicate("p")} WHERE pd.account_id=$1 AND pd.matched_family_member_id IS NULL AND p.personal_coverage_confirmed=true AND p.processing_status='ready'${await notDismissedClause("pd")}`,[accountId]);
  const namedWaiting=unmatchedNames.rows.length?namedWaitingFor(unmatchedNames.rows,await familyMembersForAccount(accountId),active.id):{count:0,documentId:null};
  const unmatched=await query<{count:number}>(`SELECT count(*)::int AS count FROM policy_detected_people pd JOIN policies p ON p.id=pd.policy_id AND ${activePredicate("p")} WHERE pd.account_id=$1 AND pd.matched_family_member_id IS NULL AND p.personal_coverage_confirmed=true${await notDismissedClause("pd")}`,[accountId]);
  const quality=await query<{needs_review:number;reference_docs:number;personal_docs:number}>(`SELECT count(*) FILTER(WHERE p.needs_review)::int AS needs_review,count(*) FILTER(WHERE p.personal_coverage_confirmed=false)::int AS reference_docs,count(*) FILTER(WHERE p.personal_coverage_confirmed=true)::int AS personal_docs FROM policies p JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id WHERE p.account_id=$1 AND ${activePredicate("p")} AND pm.family_member_id=$2`,[accountId,active.id]);
  const q=quality.rows[0]??{needs_review:0,reference_docs:0,personal_docs:0};
  // Documents nobody has claimed are invisible everywhere else: they are not
  // on anyone's portfolio, so nothing about them appears until someone says
  // whose they are. An uploaded document is evidence the household holds it, so
  // the only thing missing is the name — which is one click to supply.
  // upload_choice: who was chosen at upload ("Who is this for?"), offered first on Home (lib/policies/uploaded-for.ts).
  // A document whose every named person the household answered "Not in my family" for (a domestic helper's policy) has
  // nobody in the family to choose, so it is not asked about: choosing a person would count its premium as theirs (TE2 r60 #1).
  const keptName=await notDismissedCondition("pd");
  const unclaimedRows=await query<{id:string;original_filename:string;product_name:string|null;insurer:string|null;document_role:string|null;policy_number:string|null;names:string[];nobody_here:boolean;not_insurance:boolean;upload_choice:string|null}>(
    `SELECT p.id,p.original_filename,p.product_name,p.insurer,p.document_role,p.policy_number,
            ARRAY(SELECT DISTINCT pd.detected_name FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id AND pd.matched_family_member_id IS NULL${keptName?` AND ${keptName}`:""} ORDER BY 1) AS names,${await readingCacheReady()?`p.reading_cache->'${CHOSEN_KEY}'->>'member'`:"NULL"} AS upload_choice,
            ${NOT_INSURANCE_SQL("p")} AS not_insurance,
            ${keptName?`(EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id)
             AND NOT EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id AND ${keptName}))`:"false"} AS nobody_here
       FROM policies p
      WHERE p.account_id=$1 AND p.processing_status='ready' AND ${activePredicate("p")}
        AND NOT EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id)
      ORDER BY p.created_at DESC LIMIT 200`,[accountId]);
  // Twelve shown, counted after the filter, so documents left out never push older ones off the list (Critic, PR 1095).
  const unclaimedShown=unclaimedForHome(unclaimedRows.rows.filter((r)=>!r.nobody_here));
  // What an insurer's letter on file says about a printed name being asked about (lib/family/name-change.ts, TE2 round 177 #1).
  const nameNotes=await nameChangeNotes(accountId,unclaimedShown).catch(()=>new Map<string,NameChangeNote[]>());
  const unclaimed={rows:unclaimedShown.map(({nobody_here:_,policy_number:_n,not_insurance:notInsurance,...r})=>({...r,...(notInsurance?{notInsurance:true}:{}),...(nameNotes.has(r.id)?{nameNotes:nameNotes.get(r.id)!.map(n=>n.line)}:{})}))};
  const reminders:{kind:string;title:string;detail:string;href:string}[]=[];
  if(!premiumItems.length)reminders.push({kind:"payment",title:"Add your latest premium record",detail:"Upload a renewal notice or premium receipt so DearPolicy can track whether the cover is still being paid for.",href:"/records"});
  else{const now=Date.now();const staleMonthly=premiumItems.find((p)=>/month/i.test(p.frequency??"")&&now-new Date(p.payment_date||p.period_start||p.created_at).getTime()>45*86400000);const staleAnnual=premiumItems.find((p)=>/year|annual/i.test(p.frequency??"")&&now-new Date(p.payment_date||p.period_start||p.created_at).getTime()>330*86400000);if(staleMonthly)reminders.push({kind:"payment",title:"Upload this month's premium record",detail:`${staleMonthly.product_name??staleMonthly.insurer??"A monthly policy"} has no recent payment record.`,href:"/records"});else if(staleAnnual)reminders.push({kind:"payment",title:"Upload the latest annual renewal",detail:`${staleAnnual.product_name??staleAnnual.insurer??"An annual policy"} may have a newer premium or renewal notice.`,href:"/records"});}
  if(Number(unmatched.rows[0]?.count??0)>0)reminders.push({kind:"family",title:"Match the people we found",detail:"A personalised document contains named insured people that are not linked to a family profile yet.",href:"/policies"});
  // A failed or partly read document of this person may hold cover the tiles cannot show: say so, never "not found" alone.
  const notRead=await notFullyRead(accountId,active.id,tableDocuments);
  // An insurer's notice that this person's policy lapsed, shown on Home as printed (TE2 round 61 #2).
  const lapseNotices=await lapseNoticesFor(accountId,active.id);
  // An insurer's notice that a premium is unpaid and the policy lapses on a printed date not yet passed (TE2 round 130 #1):
  // the policy is still in force; the date is what the household must act on. Only the date and the policy, never an amount.
  const lapseWarnings=(await lapseWarningsFor(accountId,active.id,today).catch(()=>[])).map(w=>({documentId:w.id,policyNumber:w.policy_number,productName:lapseWarningTitle(w),insurer:w.insurer,lapsesOn:w.lapsesOn,sentence:w.sentence}));
  // An insurer's letter asking for papers by a printed date still ahead, in its own words (TE2 round 158 #1).
  // And what a letter tells a household expecting a baby: when to add the baby, and maternity not started by then (TE2 round 185 #2).
  // Asked together: each reads its own letters.
  const [expecting,asked,toPay,hospital,bills,babies,babyPlans]=await Promise.all([expectingLettersFor(accountId,active.id,today).catch(()=>[]),letterAsksFor(accountId,active.id,today).catch(()=>[]),
    payAsksFor(accountId,{id:active.id,name:active.display_name},today).catch(()=>[]),hospitalAsksFor(accountId,{id:active.id,name:active.display_name},today).catch(()=>[]),
    billAsksFor(accountId,{id:active.id,name:active.display_name},today).catch(()=>[]),babyCoverLettersFor(accountId,active.id,today).catch(()=>[]),babyPlanLinesFor(accountId,active.id,today).catch(()=>[])]);
  const letterAsks=[...expecting,...asked];
  // A payment or an instalment a letter asks for by a day still ahead (TE2 round 180 #1), and the bill itself (TE2 round 193 #2).
  const payAsks=[...toPay.map(a=>a.line),...hospital,...bills];
  // What a letter to a parent says of "your baby", on the baby's own Home (TE2 round 169 #1).
  const babyLetters:(Awaited<ReturnType<typeof babyCoverLettersFor>>[number]|AddedLetter|BabyPlanLine)[]=babies;
  // What the parents' plan prints of a newborn, and a letter to a parent that asks for something for this baby by name (TE2 round 204 #2).
  babyLetters.push(...babyPlans.filter(a=>!babyLetters.some(b=>b.documentId===a.documentId&&b.sentence===a.sentence)));
  // And one that says this person is now covered, while no schedule or certificate of theirs is on file (TE2 round 196 #1).
  if(!Number(active.cover_count))babyLetters.push(...(await addedLettersFor(accountId,active.id).catch(()=>[])).filter(a=>!babyLetters.some(b=>b.documentId===a.documentId)));
  // A letter on file says this person has died: Home lists no gaps for them (TE2 round 158 #4).
  const saidDied=await personSaidDied(accountId,active.id,active.display_name).catch(()=>false);
  // The whole note, with "so cover in them may be missing here" (design review 2: the short form dropped it).
  // Home lists each never-read upload under "Needs your attention" (components/home-attention.tsx), below this note.
  const notReadNote=notFullyReadNote(notRead,active.display_name,false,true);
  // A "Not sure" upload nobody is linked to is no one's, so no person's count holds it. One whose reading failed or
  // stalled is not in "Say whose" (ready documents only) either: name it once for the household so it never vanishes.
  const claimable=new Set(unclaimedRows.rows.map((r)=>String(r.id)));
  const unownedRead=await unownedNotFullyRead(accountId,tableDocuments);
  const unowned=unownedRead.ids.filter((id)=>!claimable.has(id)).length;
  // Of those, PDFs waiting only for their password (never claimable: their reading failed). A person with nothing on file
  // is told one may be theirs, never "No policy document… Upload" alone (TE2 round 76 #5).
  const unownedLocked=Math.min(unownedRead.locked??0,unowned);
  if(unowned>0)reminders.push({kind:"coverage",title:unowned===1?"An upload was not fully read":"Some uploads were not fully read",detail:`${unowned===1?"One document":`${unowned} documents`} you uploaded without choosing a person could not be fully read, so nothing in ${unowned===1?"it":"them"} is used yet. Documents shows what to do.`,href:"/policies"});
  // Documents with details not matched to their page, in the words Documents uses. One already named as not fully read is not named twice.
  const unconfirmed=Number(q.needs_review)>0?(await query<{id:string}>(`SELECT DISTINCT p.id::text AS id FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND ${OWNED_BY_MEMBER("$2",await readingCacheReady())} AND p.needs_review`,[accountId,active.id])).rows.filter((r)=>!notRead.ids.includes(r.id)).length:0;
  if(unconfirmed>0)reminders.push({kind:"coverage",title:unconfirmed===1?"Some details in a document are not confirmed":"Some details in documents are not confirmed",detail:`${unconfirmed===1?"One document has":`${unconfirmed} documents have`} details that could not be matched to the page they came from, so DearPolicy does not use them in answers yet. Documents shows which.`,href:"/policies"});
  if(unclaimed.rows.length)reminders.push({kind:"family",title:`Say whose ${unclaimed.rows.length===1?"document this is":"documents these are"}`,
    detail:`${unclaimed.rows.length} uploaded document${unclaimed.rows.length===1?" is":"s are"} not linked to anyone yet, so nothing in ${unclaimed.rows.length===1?"it":"them"} is being used to answer questions.`,href:"/"});
  if(premiums.note&&premiumItems.length)reminders.push({kind:"payment",title:"Some premiums are missing from the total",detail:premiums.note,href:"/records"});
  if(notReadNote){
    // Only a document whose cover may be missing says so; one read in part (some amounts not checked) shows its cover.
    const cover=Math.min(notRead.coverUnknown,notRead.count),shown=cover>0?(notRead.unknownNames??notRead.names):notRead.names,n=cover>0?cover:notRead.count;
    reminders.push({kind:"coverage",title:cover>0?(n===1?"A document was not fully read":"Some documents were not fully read"):(n===1?"Some amounts in a document are not confirmed":"Some amounts in documents are not confirmed"),detail:`${shown.slice(0,3).join(", ")}${shown.length>3?` and ${shown.length-3} more`:""}: ${cover>0?`cover in ${n===1?"it":"them"} may be missing from these tiles. Documents shows which pages and what to do.${notRead.count>cover?` Some amounts in ${notRead.count-cover===1?"one other document":`${notRead.count-cover} other documents`} couldn’t be confirmed against the page itself.`:""}`:"some amounts couldn’t be confirmed against the page itself, so they are left out of answers. Documents shows which."}`,href:"/policies"});
  }
  if(!selected.length)reminders.push({kind:"coverage",title:"Upload personal proof",detail:"DearPolicy needs at least one certificate or policy schedule before it can say what is covered or not covered.",href:"/policies"});

  // Nothing usable yet: Home's empty state names every upload of the household that could not be read, whoever it was
  // uploaded for (an upload for a person is in no "Not sure" count; Test engineer, PR 820).
  const empty=Number(q.personal_docs)===0&&!premiumItems.length;
  const householdUnread=empty?await householdNotFullyRead(accountId,tableDocuments):null,unreadIds=householdUnread?householdUnread.ids.filter((id)=>!claimable.has(id)):[];
  const uploadsNotRead=householdUnread?unreadIds.length:unowned;
  // Every one of them is a file that can't be read as it is: Home then says "couldn't be read", not "hasn't been read yet".
  const uploadsBroken=unreadIds.length>0&&unreadIds.every((id)=>householdUnread!.brokenIds?.includes(id)===true);

  // ID numbers in document names and notes are masked as chat masks them; ids are left as stored.
  if(!await createUserSupabaseClient(ctx.userId,terminalCoverageScope(ctx,{member:active.id,unchanged:proof.unchanged})).catch(()=>false))
    return NextResponse.json({error:"Your documents changed. Refresh to check this cover."},{status:409,headers:{"Cache-Control":"no-store"}});
  return NextResponse.json(maskShownText({family:familyResult.rows,activeMember:active,coverages:categories,reading,premiums,reminders,notFullyRead:notReadNote,personNotRead:{count:notRead.count,failed:notRead.neverRead??0,locked:notRead.locked??0},uploadsNotRead,uploadsBroken,gapsPending:notRead.coverUnknown>0,lapseNotices,lapseWarnings,letterAsks:[...babyLetters,...letterAsks],...(saidDied?{saidDied}:{}),...(exclusions.length?{exclusions}:{}),...(payAsks.length?{payAsks}:{}),unclaimed:unclaimed.rows,unownedLocked,namedWaiting,empty,quality:{needsReview:Number(q.needs_review),referenceDocs:Number(q.reference_docs),personalDocs:Number(q.personal_docs)}}),{headers:{"Cache-Control":"no-store","Server-Timing":`${laps.join(", ")}, letters;dur=${Date.now()-mark}, total;dur=${Date.now()-started}`}});
 }catch(error){
  const authResponse=routeErrorResponse(error);
  if(authResponse.status===500)return NextResponse.json({error:"Dashboard error"},{status:500});
  return authResponse;
 }
}
