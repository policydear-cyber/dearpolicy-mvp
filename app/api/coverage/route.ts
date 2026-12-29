import { terminalCoverageScope, ordinaryProof, type Stored } from "@/lib/coverage/ordinary-proof";
import { NextResponse, type NextRequest } from "next/server";
import { trustedPolicyStatePredicate } from "@/lib/policies/trusted";
import { lineFigure } from "@/lib/coverage/line-period";
import { isUuid } from "@/lib/db/client";
import { sharingReads } from "@/lib/db/once-per-request";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { asBenefitLines } from "@/lib/coverage/benefit-sum-line";
import { lineCoverageCategory,normalizeCoverageCategory,shownCategory } from "@/lib/insurance";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { categoryRows, hospitalPlanDocuments, lineNotInForce, personKinds, wordingDescribes, type KindEntry } from "@/lib/coverage/table-figures";
import { rowDetail, shortFigure } from "@/lib/benefit-table/headline";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { nameToCheckNotes } from "@/lib/policies/name-to-check-notes";
import { sameName } from "@/lib/policies/shared-policy";
import { documentCardTitle } from "@/lib/policies/document-name";
import { notFullyRead, notFullyReadNote } from "@/lib/policies/not-fully-read";
import { formatMoney } from "@/lib/format/currency";
import { coverVerdict, provenLine } from "@/lib/coverage/cover-verdict";
import { heldLines } from "@/lib/coverage/held-line";
import { ageStepNote } from "@/lib/documents/age-step";
import { paidPartNote } from "@/lib/documents/paid-part";
import { FALLING_SUM_NOTE, saysStartingSum } from "@/lib/documents/falling-sum";
import { withoutDocuments } from "@/lib/coverage/ended-cover";
import { notRenewedDocumentIds } from "@/lib/policies/policy-dates-load";
import { endedTripsOf } from "@/lib/policies/trips-over";

export const runtime="nodejs";
export const ROUTE_AUTH = "household-member" as const;
/** The person's benefit-table rows for this category, each with the figure and page its document prints: the same rows
 * the Family page and the chat use. Empty where the benefit table is off or names nothing for the category. */
async function tableRows(accountId:string,member:string,category:string,gone:ReadonlySet<string>,seen:{documents:{id:string;state:string}[];kind?:KindEntry|null;lineGone?:(documentId:string,amount:number|null,currency:string|null,evidence?:string|null)=>boolean;falls?:(documentId:string,amount:number,evidence:string|null)=>string|null}={documents:[]}){
  try{
    const { benefitTableLive,appDb }=await import("@/lib/benefit-table/app");
    if(!(await benefitTableLive(accountId)))return [];
    const { tableFor }=await import("@/lib/benefit-table/service");
    const { table,documents }=await tableFor(appDb,accountId);seen.documents=documents;const found=table.people.find(p=>p.id===member),person=found&&withoutDocuments(found,gone);
    // The whole-policy kind (travel, savings, investment) by the rule Home uses, so both pages say the same.
    seen.kind=personKinds(person?.covers??[],person?.rows??[]).get(category)??null;
    // Home's rule for a schedule line of cover its table marks not in force (lineNotInForce), so this page lists the same.
    seen.lineGone=(documentId,amount,currency,evidence)=>lineNotInForce(category,[documentId],person?.rows??[],person?.name,amount,currency,evidence);
    // A cover whose sum falls over time (lib/documents/falling-sum): a stored schedule line of its starting sum is no amount here, as on Home.
    const falling=(person?.covers??[]).filter(c=>c.fallingWords&&c.notionalSum!=null);
    // Or the person has reached the age from which every benefit pays a share of its printed sum (lib/documents/age-step).
    const aged=(person?.covers??[]).filter(c=>c.agedWords&&c.notionalSum!=null);
    // Or a claim has paid part of it, and the insurer's letter says what is left (lib/documents/paid-part): that cover's own kind only.
    const paid=(person?.covers??[]).filter(c=>c.paidPart&&c.notionalSum!=null&&normalizeCoverageCategory(c.cover)===category);
    const on=(covers:typeof falling,documentId:string,amount:number)=>covers.find(c=>c.source.documentId===documentId&&Math.abs(c.notionalSum!-amount)<0.005);
    seen.falls=(documentId,amount,evidence)=>{if(saysStartingSum(evidence)&&on(falling,documentId,amount))return FALLING_SUM_NOTE;const a=on(aged,documentId,amount);if(a)return ageStepNote(a.agedWords!);const p=on(paid,documentId,amount);return p?paidPartNote(p.paidPart!):null;};
    // The source document is named as its Documents card names it, never by a machine-made file name (TE P179 F1).
    const name=(id:string,fallback:string)=>documentCardTitle(documents.find(d=>d.id===id)?.file??{product_name:null,original_filename:fallback});
    // A document that also covers other people in the household (a group certificate, a family plan): who else, and this
    // person's own sum on it, so a figure it prints for someone else is not read as theirs (lib/policies/shared-policy.ts).
    const holders=(documentId:string)=>table.people.filter(p=>p.covers.some(c=>c.source?.documentId===documentId));
    // One sum only when this person's covers on the document carry one sum (after corrections) in one currency: a base plan
    // and a rider on one certificate give no one "own sum" (Critic M1).
    const ownSum=(documentId:string)=>{const sums=new Set((person?.covers??[]).filter(x=>x.source?.documentId===documentId).map(x=>{const sum=x.confirmation?.status==="corrected"?x.confirmation.sumInsured:x.sumInsured;return sum!=null?formatMoney(sum,x.currency):null;}).filter((x):x is string=>!!x));
      return sums.size===1?[...sums][0]:null;};
    // The documents of the cover the row belongs to: a benefit is often read from the plan's wording. Read from a paper of that cover,
    // the row is that paper's own: two trips under one plan's name share a key, and only one of them may be over.
    const coverDocumentsOf=(r:{coverKey?:string|null;source:{documentId:string}})=>{const of=(person?.covers??[]).filter(c=>!!r.coverKey&&c.coverKey===r.coverKey).flatMap(c=>[c.source,...(c.copyDocuments??[])].flatMap(x=>x?.documentId?[x.documentId]:[]));
      return !of.length||of.includes(r.source.documentId)?[r.source.documentId]:[...new Set(of)];};
    return categoryRows(category,person?.rows??[],person?.name,hospitalPlanDocuments(documents)).map(r=>{const f=shortFigure(r);const others=holders(r.source.documentId).filter(p=>p.id!==member).map(p=>person&&sameName(p.name,person.name)?`another household member named ${p.name}`:p.name);
      return{benefit:r.benefit,product:r.product,cover:r.cover,plan:r.plan,figure:f.text,note:f.note,detail:rowDetail(r)||null,document:name(r.source.documentId,r.source.document),page:r.source.page,excerpt:r.source.excerpt,documentId:r.source.documentId,
        coverDocumentIds:coverDocumentsOf(r),
        shared:others.length?{others,ownSum:ownSum(r.source.documentId)}:null};});
  }catch(error){console.warn("Benefit table unavailable for Coverage:",error instanceof Error?error.message:error);return [];}
}
export async function GET(request: NextRequest) { return sharingReads(() => coverage(request)); }
async function coverage(request: NextRequest) {
 try{
  const ctx = await requireHouseholdContext(request);
  const url=new URL(request.url);
  const members=url.searchParams.getAll("familyMemberId");
  if(members.length>1)
    return NextResponse.json({error:"Specify only one family member."},{status:400,headers:{"Cache-Control":"no-store"}});
  const member=members[0];const category=normalizeCoverageCategory(url.searchParams.get("category")??"");if(!member||!category)return NextResponse.json({error:"familyMemberId and category are required"},{status:400});if(!isUuid(member))return NextResponse.json({error:"Family member not found"},{status:404,headers:{"Cache-Control":"no-store"}});
  const accountId = ctx.householdId;
  const seen:{documents:{id:string;state:string}[];kind?:KindEntry|null;lineGone?:(documentId:string,amount:number|null,currency:string|null,evidence?:string|null)=>boolean;falls?:(documentId:string,amount:number,evidence:string|null)=>string|null}={documents:[]};
  // Read before the transaction below: it uses the pool, and a request must never hold one connection while it waits for
  // another (five at once froze the server; TE2, 25 Dec).
  // A policy the household did not renew, or the insurer's own page says was surrendered, cancelled, lapsed or ended, is no
  // current cover here either: Home left it out while this page still said "Covered" with its sum.
  const gone=await notRenewedDocumentIds(accountId,member).catch(()=>new Set<string>());
  const table=await tableRows(accountId,member,category,gone,seen);
  const payload = await createUserSupabaseClient(ctx.userId, async (client) => {
    const memberRow=await client.query<{display_name:string}>(`SELECT display_name FROM family_members WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`,[member,accountId]);if(!memberRow.rows[0])return null;
    const confirmed=await client.query<Stored & {confirmed:boolean;evidence_verified:boolean}>(`SELECT pc.id,p.file_hash AS version,pc.category,pc.amount::text,pc.currency,pc.product_name AS coverage_product_name,pc.notes,pc.source_page,pc.evidence_text,pc.evidence_verified,pc.confirmed,p.id AS policy_id,p.insurer,p.product_name,p.policy_number,p.group_policy_number,p.document_role,p.document_authority_label,p.effective_date::text,p.original_filename FROM policy_coverages pc JOIN policies p ON p.id=pc.policy_id AND p.account_id=pc.account_id AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} WHERE pc.account_id=$1 AND pc.family_member_id=$2 AND (pc.category=$3 OR pc.category='Outpatient') ORDER BY pc.confirmed DESC,pc.evidence_verified DESC,p.document_authority DESC,p.effective_date DESC NULLS LAST,p.created_at DESC`,[accountId,member,category]);
    // A stored Outpatient line is shown under the kind its own words name, as Home does (lib/insurance.ts).
    const relevant=confirmed.rows.filter(r=>lineCoverageCategory(shownCategory(r.category,r.evidence_text),r.evidence_text)===category||(r.category===category&&category!=="Outpatient"));
    const reference=await client.query(`SELECT prc.id,prc.product_name,prc.notes,prc.source_page,p.id AS policy_id,p.insurer,p.product_name AS document_product,p.policy_number,p.group_policy_number,p.document_role,p.original_filename FROM policy_reference_coverages prc JOIN policies p ON p.id=prc.policy_id AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id WHERE prc.account_id=$1 AND pm.family_member_id=$2 AND prc.category=$3 ORDER BY p.document_authority DESC,p.created_at DESC`,[accountId,member,category]);
    const owned=await client.query<Stored & {insurer:string|null;policy_name:string|null;policy_number:string|null;group_policy_number:string|null;document_role:string|null;original_filename:string}>(`SELECT pc.id,p.file_hash AS version,pc.notes,pc.category,pc.amount::text,pc.currency,pc.product_name AS coverage_product_name,pc.source_page,pc.evidence_text,p.id AS policy_id,p.insurer,p.product_name AS policy_name,p.policy_number,p.group_policy_number,p.document_role,p.original_filename FROM policy_coverages pc JOIN policies p ON p.id=pc.policy_id AND p.account_id=pc.account_id AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")} WHERE pc.account_id=$1 AND pc.family_member_id=$2 AND pc.confirmed=true AND pc.evidence_verified=true`,[accountId,member]);
    const current=relevant.filter(r=>!gone.has(r.policy_id));
    owned.rows=owned.rows.filter(r=>!gone.has(r.policy_id));
    const proof=await ordinaryProof(client,ctx,member,[...owned.rows,...current.filter(provenLine)]);
    const allowed=(r:Stored)=>proof.decisions.get(r.id)?.current!==false;
    owned.rows=owned.rows.filter(allowed);
    // A line whose own label names a premium, waiver, fund or surrender value or the person's own share is no benefit sum
    // (lib/coverage/benefit-sum-line.ts): it is not this cover's amount, nor the owner a wording is read for. A cover whose
    // figure may be a waived premium or a value stays, with no figure.
    const benefitLines=<T extends {evidence_text:string|null;amount:string|null;policy_id?:string|null;category?:string|null}>(rows:T[])=>asBenefitLines(rows,r=>r.evidence_text);
    // A line of cover its schedule marks not in force is not listed among what pays, as Home leaves it out (live check 23 Dec).
    const confirmedRows=benefitLines(current).filter(r=>!seen.lineGone?.(r.policy_id,r.amount==null?null:Number(r.amount),r.currency,r.evidence_text)),ownedRows=benefitLines(owned.rows);
    const derived:any[]=[];
    // Home's rule (lib/coverage/cover-verdict.ts): a plan's wording adds its benefit only where no proven line gives the cover.
    if(!confirmedRows.some(r=>allowed(r)&&provenLine(r))&&reference.rows.length){
     for(const ref of reference.rows as any[]){const owner=ownedRows.find(o=>wordingDescribes({productName:o.coverage_product_name??o.policy_name,groupPolicyNumber:o.group_policy_number,insurer:o.insurer},{productName:ref.product_name,groupPolicyNumber:ref.group_policy_number,insurer:ref.insurer}));if(!owner)continue;derived.push({id:`derived:${owner.id}:${ref.id}`,amount:null,currency:owner.currency,display_amount:null,product_name:ref.product_name??owner.coverage_product_name??owner.policy_name,insurer:owner.insurer,policy_number:owner.policy_number,group_policy_number:owner.group_policy_number,ownership_source_page:owner.source_page,ownership_evidence_text:proof.decisions.has(owner.id)?null:owner.evidence_text,ownership_name:documentCardTitle({product_name:owner.policy_name,original_filename:owner.original_filename,insurer:owner.insurer,document_role:owner.document_role,policy_number:owner.policy_number}),reference_name:documentCardTitle({product_name:ref.document_product,original_filename:ref.original_filename,insurer:ref.insurer,document_role:ref.document_role,policy_number:ref.policy_number}),reference_role:ref.document_role,reference_notes:ref.notes});}
    }
    // An unconfirmed line whose quote and person are printed on its page: the cover is held, its figure unconfirmed
    // (lib/coverage/held-line.ts, the rule Home uses).
    const unproven=confirmedRows.filter(r=>!provenLine(r));
    const heldFlags=await heldLines(client.query.bind(client) as never,accountId,member,unproven);
    const heldIds=new Set(unproven.filter((_,i)=>heldFlags[i]).map(r=>r.id));
    const held=heldIds.size;
    const checked=confirmedRows.map(row=>{
      const {version,category:stored,...r}=row;
      void version; void stored;
      const decision=proof.decisions.get(r.id);
      // The UI opens unverified quotes by default. A matched cover alone cannot
      // authorize an excerpt, a sibling column, a stored note or a verified badge.
      if (!provenLine(r) || !decision?.current) {
        const notes=heldIds.has(r.id)
          ? "The document shows this cover, but we couldn’t verify the amount for this person."
          : decision?.note??"We couldn’t verify this line for this person. Check the cited document.";
        return {...r,confirmed:false,evidence_verified:false,amount:null,evidence_text:null,notes};
      }
      const falls=r.amount==null?null:seen.falls?.(r.policy_id,Number(r.amount),r.evidence_text);
      return {...r,amount:decision.show&&!falls?r.amount:null,evidence_text:decision.excerpt===undefined?r.evidence_text:decision.excerpt,
        // A matched quote does not verify free text from the stored notes.
        notes:falls??decision.note};
    });
    return {held,unchanged:proof.unchanged,member:{id:member,name:memberRow.rows[0].display_name},category,confirmed:checked,derived,reference:reference.rows.map((r:any)=>({...r,document_name:documentCardTitle({product_name:r.document_product,original_filename:r.original_filename,insurer:r.insurer,document_role:r.document_role,policy_number:r.policy_number})})),table};
  });
  if(!payload) return NextResponse.json({error:"Family member not found"},{status:404,headers:{"Cache-Control":"no-store"}});
  // A failed or partly read document of this person may hold this cover: "not found" says so (see lib/policies/not-fully-read).
  const notRead=notFullyReadNote(await notFullyRead(accountId,member,seen.documents),payload.member.name);
  // ID numbers in quotes, excerpts and evidence are masked as chat masks them; ids are left as stored.
  // A figure paid per period carries its printed period; a periodic cover's figure with none is not shown (lib/coverage/line-period.ts).
  // A policy in the name of somebody not in Family says so on its own card, as Home and Documents do (TE2 round 187). Optional.
  const toCheck=(await nameToCheckNotes(accountId).catch(()=>new Map<string,Map<string,string>>())).get(member);
  const confirmedShown=(payload.confirmed as {amount:string|null;evidence_text:string|null;policy_id:string;notes?:string|null}[]).map(r=>{const falls=r.amount==null?null:seen.falls?.(r.policy_id,Number(r.amount),r.evidence_text);if(falls)return{...r,amount:null,period:null,notes:[r.notes,falls].filter(Boolean).join(" · ")};const f=lineFigure(category,r.amount==null?null:Number(r.amount),r.evidence_text);return{...r,amount:f.amount==null?null:r.amount,period:f.period};});
  // The same verdict Home's tile gives (lib/coverage/cover-verdict.ts). A line not yet matched to its page, or wording with no
  // plan of the person's that it describes, is "on file, please confirm": listed without its amount, never "Covered".
  const proven=(payload.confirmed as {confirmed?:boolean|null;evidence_verified?:boolean|null}[]).filter(provenLine).length;
  const verdict=coverVerdict({proven:proven+payload.derived.length+payload.table.length+(seen.kind?.current?.length?1:0),
    unmatchedLines:payload.confirmed.length-proven,referenceOnly:payload.derived.length?0:payload.reference.length,held:payload.held});
  // A figure of a trip that is over says so on its own card, by the rule Home's card goes by. Optional.
  const trips=await endedTripsOf(accountId,member,[...confirmedShown.map(r=>r.policy_id),...payload.table.flatMap(r=>[r.documentId,...r.coverDocumentIds])]).catch(()=>new Map<string,{text:string}>());
  const over=(id:string)=>trips.has(id)?{endedText:trips.get(id)!.text}:{};
  const shownRows=confirmedShown.map(r=>({...r,...over(r.policy_id)})).map(r=>provenLine(r as {confirmed?:boolean|null;evidence_verified?:boolean|null})?r:{...r,amount:null,period:null}).map(r=>toCheck?.has(r.policy_id)?{...r,nameToCheck:toCheck.get(r.policy_id)}:r);
  const tableShown=payload.table.map(({documentId,coverDocumentIds,...r})=>({...r,...(coverDocumentIds.every(id=>trips.has(id))?over(coverDocumentIds[0]):{}),...(toCheck?.has(documentId)?{nameToCheck:toCheck.get(documentId)}:{})}));
  const {held:_held,unchanged,...shown}=payload;void _held;
  if(!await createUserSupabaseClient(ctx.userId,terminalCoverageScope(ctx,{member,unchanged})).catch(()=>false))
    return NextResponse.json({error:"Your documents changed. Refresh to check this cover."},{status:409,headers:{"Cache-Control":"no-store"}});
  return NextResponse.json(maskShownText({...shown,confirmed:shownRows,table:tableShown,verdict,kind:seen.kind??null,notFullyRead:notRead}),{headers:{"Cache-Control":"no-store"}});
 }catch(error){return routeErrorResponse(error);}
}
