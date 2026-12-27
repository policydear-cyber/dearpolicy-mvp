/** Private guided beta prototype: no model-generated answer or user free text.
 * A fixed question selects deterministic stored facts. Recheck current source
 * and project only one exact printed item; unknown/ambiguous is not no cover.
 * No automatic rollout. The approved private scanner and historical inventory
 * must be verified independently before admitting real households. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import type { ClaimPerson } from "@/lib/claims/person";
import { bindingFromPage, verifyAnswerFigures } from "./answer-verification";
import { isValidPolicyStatedLimit, POLICY_STATED_LIMIT_LABEL, POLICY_STATED_LIMIT_NOTICE } from "./monetary-boundary";
import { amountPrintedWith, normalPassage, verifyAssertion } from "./assertions";
import { maskIdentityText } from "./identity-numbers";
import { truthy } from "@/lib/launch/guards";
import type { ChatAnswer, PolicyStatedLimit } from "@/types";

export const GUIDED_TOPICS = {
  life_limit: { label: "Life insurance sum assured", question: "What is the life insurance sum assured?" },
  critical_illness_limit: { label: "Critical illness limit", question: "What is the critical illness sum insured?" },
  accident_limit: { label: "Personal accident limit", question: "What is the personal accident sum insured?" },
  cancellation_terms: { label: "Cancellation terms", question: "What do the documents say about cancellation terms?" },
} as const;
export type GuidedTopic = keyof typeof GUIDED_TOPICS;
export type GuidedFact = { kind: "printed_limit" | "printed_clause"; document: string; page: number; excerpt: string; policyId: string; amountText?: string };
export type GuidedResult = { status: "answer" | "uncertain" | "unavailable"; message: string; facts: GuidedFact[] };
type Source = { id: string; file_hash: string; product_name: string | null; insurer: string | null; text: string };
const UNCERTAIN: GuidedResult = { status: "uncertain", message: "I could not confirm one unambiguous printed fact in the available documents. This does not mean there is no cover.", facts: [] };
const UNAVAILABLE: GuidedResult = { status: "unavailable", message: "Document facts are not available until document safety and reading checks are complete.", facts: [] };
const LIMIT_MESSAGE = "This amount is printed in the document version on file. It is not a claim estimate, a guarantee of cover, or advice about the policy.";
const CLAUSE_MESSAGE = "This is wording printed in a document on file, not a recommendation to cancel or keep a policy.";

export async function guidedPerson(accountId: string, memberId: string): Promise<ClaimPerson | null> {
  const { rows } = await query<ClaimPerson>(
    `SELECT f.id::text AS id, f.display_name, f.preferred_name, f.relationship FROM family_members f JOIN accounts a ON a.id=f.account_id
      WHERE f.id=$2 AND f.account_id=$1 AND ${activePredicate("f")} AND ${activePredicate("a")}`, [accountId, memberId]);
  return rows[0] ?? null;
}

/** Conservative fresh-cohort hold; no prototype/deleted/pending source ever
 * participates. A scan-clean string is not proof of approved supplier policy;
 * this never authorizes a scanner or enables uploads. */
async function householdSourceReady(accountId: string): Promise<boolean> {
  if (truthy(process.env.MALWARE_SCANNING_INTENTIONALLY_DISABLED) || truthy(process.env.DP_GATE_DEBUG)) return false;
  const { rows } = await query<{ ok: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM accounts a WHERE a.id=$1 AND ${activePredicate("a")})
      AND NOT EXISTS(SELECT 1 FROM policies p WHERE p.account_id=$1
        AND (p.quarantine_status IS DISTINCT FROM 'scan_clean' OR p.scanned_at IS NULL OR NULLIF(p.scan_provider,'') IS NULL)) AS ok`, [accountId]);
  return rows[0]?.ok === true;
}
async function currentSource(accountId: string, memberId: string, policyId: string, page: number, hash: string | null | undefined): Promise<Source | null> {
  if (!hash || !Number.isSafeInteger(page) || page < 1) return null;
  // The first cohort is intentionally strict: person's own confirmed schedule,
  // not another member's plan, reference wording or unverified OCR/table cell.
  // Missing exclusion schema holds the lookup rather than guessing; no writes.
  const { rows } = await query<Source>(
    `SELECT p.id::text AS id,p.file_hash,p.product_name,p.insurer,pp.text
     FROM policies p JOIN accounts a ON a.id=p.account_id
     JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id
     JOIN family_members f ON f.id=pm.family_member_id AND f.account_id=p.account_id
     JOIN policy_pages pp ON pp.policy_id=p.id AND pp.account_id=p.account_id
     WHERE p.account_id=$1 AND pm.family_member_id=$2 AND p.family_member_id=$2
       AND p.id=$3 AND pp.page_number=$4 AND p.file_hash=$5
       AND ${activePredicate("p")} AND ${activePredicate("a")} AND ${activePredicate("f")}
       AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.quarantine_status='scan_clean'
       AND p.scanned_at IS NOT NULL AND NULLIF(p.scan_provider,'') IS NOT NULL
       AND p.document_role='personal_schedule' AND p.personal_coverage_confirmed=true
       AND pm.source<>'scheme_reference_match' AND to_jsonb(pp)->>'extraction_method'='native'
       AND NOT EXISTS(SELECT 1 FROM policy_members other WHERE other.policy_id=p.id AND other.account_id=p.account_id AND other.family_member_id<>f.id)
       AND NOT EXISTS(SELECT 1 FROM policy_member_exclusions x
         WHERE x.account_id=p.account_id AND x.policy_id=p.id AND x.family_member_id=f.id)
       AND NOT EXISTS(SELECT 1 FROM policies h WHERE h.account_id=p.account_id
         AND (h.quarantine_status IS DISTINCT FROM 'scan_clean' OR h.scanned_at IS NULL OR NULLIF(h.scan_provider,'') IS NULL))`, [accountId,memberId,policyId,page,hash]);
  return rows.length === 1 ? rows[0] : null;
}
function exactExcerpt(source: Source, passage: string): string | null {
  const clean = passage.trim();
  if (!clean || clean.length > 650 || !source.text.includes(clean)) return null;
  return maskIdentityText(clean);
}
function sourceName(source: Source): string {
  const name = [source.product_name,source.insurer].filter(Boolean).join(" · ").trim();
  return name && name.length <= 120 ? maskIdentityText(name) : "Policy document";
}


// Closed beta supports explicit labelled single-value rows only, not inferred
// plan types or broad questions. Generic sum assured is deliberately held.
const LIMIT_LABELS = {
 life_limit: ["death","death benefit","death cover","death limit","death sum assured","death sum insured","life cover","life insurance sum assured","life insurance sum insured","life sum assured","life sum insured"],
 critical_illness_limit: ["critical illness","critical illness benefit","critical illness cover","critical illness limit","critical illness sum assured","critical illness sum insured","ci sum assured","ci sum insured"],
 accident_limit: ["personal accident","personal accident benefit","personal accident cover","personal accident limit","personal accident sum assured","personal accident sum insured","accident benefit","accident cover","accident limit","accident sum assured","accident sum insured","accidental death benefit","accidental death sum assured","accidental death sum insured"],
} as const;
type LimitTopic=Exclude<GuidedTopic,"cancellation_terms">;
const labelKey=(label:string)=>label.normalize("NFKC").toLowerCase().replace(/[-‐‑]/g," ").replace(/[:.;]+$/,"").replace(/\s+/g," ").trim();
export function guidedLimitLabelMatches(topic:LimitTopic,label:string|null|undefined):boolean{
 return (LIMIT_LABELS[topic] as readonly string[]).includes(labelKey(label??""));
}
type NativePage=Source&{page_number:number;page_count:number|null;extraction_method:string|null};
type NativePolicy={id:string;hash:string;pages:NativePage[]};
/** Inventory only (no source text): every current selected-member document,
 * unassigned current document, and same-contract current document must be
 * accounted for. A pending/unconfirmed/amendment/reference row cannot be
 * silently omitted in favor of an older or apparently sole schedule. */
async function relevantInventory(accountId:string,memberId:string):Promise<string[]>{
 const {rows}=await query<{id:string}>(`
 SELECT p.id::text AS id FROM policies p
 WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL
  AND (p.family_member_id=$2 OR p.family_member_id IS NULL
       OR EXISTS(SELECT 1 FROM policy_members pm WHERE pm.account_id=p.account_id AND pm.policy_id=p.id AND pm.family_member_id=$2)
       OR (NULLIF(regexp_replace(upper(coalesce(p.policy_number,'')),'[^A-Z0-9]','','g'),'') IS NOT NULL AND
           EXISTS(SELECT 1 FROM policies o WHERE o.account_id=p.account_id AND ${activePredicate("o")} AND o.superseded_at IS NULL
             AND (o.family_member_id=$2 OR EXISTS(SELECT 1 FROM policy_members om WHERE om.account_id=o.account_id AND om.policy_id=o.id AND om.family_member_id=$2))
             AND regexp_replace(upper(coalesce(o.policy_number,'')),'[^A-Z0-9]','','g')=regexp_replace(upper(coalesce(p.policy_number,'')),'[^A-Z0-9]','','g')))
      )
 ORDER BY p.id`,[accountId,memberId]);
 return rows.map(r=>r.id);
}
async function ownedNativePolicies(accountId:string,memberId:string):Promise<NativePolicy[]|null>{
 const expected=await relevantInventory(accountId,memberId);
 const {rows}=await query<NativePage>(`
 SELECT p.id::text AS id,p.file_hash,p.product_name,p.insurer,p.page_count,pp.page_number,pp.text,
        to_jsonb(pp)->>'extraction_method' AS extraction_method
 FROM policies p JOIN accounts a ON a.id=p.account_id
 JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id
 JOIN family_members f ON f.id=pm.family_member_id AND f.account_id=p.account_id
 LEFT JOIN policy_pages pp ON pp.policy_id=p.id AND pp.account_id=p.account_id
 WHERE p.account_id=$1 AND p.family_member_id=$2 AND pm.family_member_id=$2
  AND ${activePredicate("p")} AND ${activePredicate("a")} AND ${activePredicate("f")}
  AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.quarantine_status='scan_clean'
  AND p.scanned_at IS NOT NULL AND NULLIF(p.scan_provider,'') IS NOT NULL
  AND p.document_role='personal_schedule' AND p.personal_coverage_confirmed=true AND pm.source<>'scheme_reference_match'
  AND NOT EXISTS(SELECT 1 FROM policy_member_exclusions x WHERE x.account_id=p.account_id AND x.policy_id=p.id AND x.family_member_id=f.id)
  AND NOT EXISTS(SELECT 1 FROM policy_members other WHERE other.policy_id=p.id AND other.account_id=p.account_id AND other.family_member_id<>f.id)
 ORDER BY p.id,pp.page_number`,[accountId,memberId]);
 const out=new Map<string,NativePolicy>();
 for(const page of rows){
  if(!page.file_hash||!page.text||page.extraction_method!=="native"||!Number.isSafeInteger(page.page_number)||page.page_number<1||
     page.page_count==null||!Number.isSafeInteger(page.page_count)||page.page_count<1)return null;
  const prior=out.get(page.id);
  if(prior)prior.pages.push(page);else out.set(page.id,{id:page.id,hash:page.file_hash,pages:[page]});
 }
 for(const d of out.values())if(d.pages.length!==d.pages[0].page_count||d.pages.some((p,i)=>p.page_number!==i+1||p.file_hash!==d.hash||p.page_count!==d.pages.length))return null;
 const docs=[...out.values()];
 // Reject any unresolved relevant row even if the eligible query omitted it.
 if(JSON.stringify(docs.map(d=>d.id))!==JSON.stringify(expected)||
    JSON.stringify(await relevantInventory(accountId,memberId))!==JSON.stringify(expected))return null;
 return docs;
}
// A document link isn't proof of insured identity. Require a full explicitly
// printed life-assured/insured-person name, not merely the payer. Refuse more
// than one distinct named insured and all multi-person layouts.
const INSURED_LINE=/^(?:life assured|life insured|insured person|name of (?:life assured|insured person)|insured name)\s*[:\t]\s*(.+)$/i;
const identityKey=(name:string)=>normalPassage(name).replace(/[.]+$/,"").trim();
function ownsPrintedSchedule(doc:NativePolicy,person:ClaimPerson):boolean{
 const names=doc.pages.flatMap(p=>p.text.split(/\r?\n/).flatMap(l=>{const m=INSURED_LINE.exec(l.trim());return m?[identityKey(m[1])]:[];}));
 const expected=identityKey(person.display_name??"");
 const multi=doc.pages.some(p=>p.text.split(/\r?\n/).some(l=>/^\s*(?:insured persons|joint liv(?:es|e)|joint life(?: assured| insured)?|additional insured(?: person)?|dependents?|spouse(?: cover)?|child(?:ren)? cover|insured adult|insured child|(?:insured person|life assured|life insured)\s+\d+)\b(?:\s*[:\t\-–—]|\s*$)/i.test(l)));
 // Another unnumbered insured label (even when formatted differently) is
 // ambiguity; only the explicitly supported selected-name syntax is accepted.
 const unsupportedIdentity=doc.pages.some(p=>p.text.split(/\r?\n/).some(l=>/^\s*(?:insured(?: person)?|life assured|life insured|name of insured)\b\s*[:\t\-–—]/i.test(l)&&!INSURED_LINE.test(l.trim())));
 return !!expected&&!multi&&!unsupportedIdentity&&names.length>0&&names.every(n=>n===expected);
}
type CoverageRow={policy_id:string;source_page:number|null;category:string;amount:string|number|null;currency:string|null;evidence_text:string|null;confirmed:boolean;evidence_verified:boolean|null;passage_verified:boolean|null;conflict_note:string|null};
type PrintedLimit={page:NativePage;line:string;label:string;amount:number;currency:string;money:string};
const MARKERS:Record<string,string>={"S$":"SGD","SGD":"SGD","US$":"USD","USD":"USD","EUR":"EUR","€":"EUR","GBP":"GBP","£":"GBP","JPY":"JPY"};
const MONEY=/^(S\$|SGD|US\$|USD|EUR|€|GBP|£|JPY)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?![\d%A-Za-z]|[.,]\d)/i;
const EXTRA_VALUE=/(?:\$|€|£|¥|\b(?:SGD|USD|MYR|RM|AUD|HKD|EUR|GBP|JPY)\s*\d)|\b(?:or|versus|instead of|to)\s+\d[\d,.]*\b|\d\s*%/i;
const CONTINUATION=/^(?:[(*†‡]|subject to\b|provided (?:that|only)\b|if\b|only if\b|until\b|before\b|after\b|unless\b|except\b|waiting period\b|maximum age\b|age limit\b|payable\b|per\s+|for\s+\d|(?:this|the|such|that)\s+(?:benefit|amount|sum assured|cover|limit|payment)\b[^.]{0,90}\b(?:only|subject to|payable|applies|ends|ceases|provided|excludes|until|unless|if)\b)/i;
const MONEY_SIGNAL=/(?:[$€£¥₹₱]|\b(?:SGD|USD|MYR|RM|AUD|HKD|EUR|GBP|JPY)\s*\d|\b\d{1,3}(?:,\d{3})+\b)/i;
const TOPIC_MODIFIER=/^\s*[(\-–—]|^\s*:\s*[^$€£¥\d]*(?:age|only|before|after|until|exclu|conditional|plan|option|tier)\b/i;
function adjacentQualification(lines:string[],i:number,page:NativePage,doc:NativePolicy):boolean{
 const previous=lines.slice(0,i).reverse().find(l=>l.trim())?.trim()??"";
 const next=lines.slice(i+1).find(l=>l.trim())?.trim()??"";
 return CONTINUATION.test(previous)||CONTINUATION.test(next)||(!previous&&page.page_number>1)||(!next&&page.page_number<doc.pages.length);
}
function selectedRows(doc:NativePolicy,topic:LimitTopic):{found:PrintedLimit[];uncertain:boolean}{
 const labels=[...LIMIT_LABELS[topic]].sort((a,b)=>b.length-a.length);
 const found:PrintedLimit[]=[];
 for(const page of doc.pages){
  const lines=page.text.split(/\r?\n/);
  for(let i=0;i<lines.length;i++){
   const line=lines[i].trim();
   // Detect a possible selected-topic row even if its format is unsupported.
   // A second age/tier/hyphen row must not disappear and create a singleton.
   const label=labels.find(value=>line.slice(0,value.length).toLowerCase()===value&&/^(?:$|[\s:(\-–—])/i.test(line.slice(value.length)));
   if(!label){
    const normalized=labelKey(line);
    if(MONEY_SIGNAL.test(line)&&labels.some(value=>(" "+normalized+" ").includes(" "+value+" ")))return {found,uncertain:true};
    continue;
   }
   const tail=line.slice(label.length);
   if(!/^(?:\s*:|\t|\s+(?:S\$|SGD|US\$|USD|EUR|€|GBP|£|JPY|\$|RM|MYR|\d))/i.test(tail)){
    if(MONEY_SIGNAL.test(tail)||TOPIC_MODIFIER.test(tail)||/\b(?:age|only|before|after|until|exclu\w*|conditional|plan|option|tier)\b/i.test(tail))return {found,uncertain:true};
    continue;
   }
   const rawLabel=line.slice(0,label.length),rest=line.slice(label.length).replace(/^\s*:\s*|^\s+/,"");
   const m=MONEY.exec(rest);
   if(!m)return {found,uncertain:true};
   const suffix=rest.slice(m[0].length);
   if(line.length>650||/[|]/.test(line)||/\t/.test(suffix)||EXTRA_VALUE.test(suffix)||/\d{1,3}(?:,\d{3})+|\d{4,}|\d+\.\d{2}/.test(suffix)||adjacentQualification(lines,i,page,doc))return {found,uncertain:true};
   if(suffix.trim()&&!/^[\s,.;:()\-–—]*(?:until\b|up to\b|subject to\b|provided\b|if\b|only\b|per\b|for\b|before\b|after\b|unless\b|except\b|at age\b|to age\b)/i.test(suffix)&&!/^[\s.,;)]*$/.test(suffix))return {found,uncertain:true};
   const amount=Number(m[2].replace(/,/g,"")+(m[3]?"."+m[3]:""));
   const currency=MARKERS[m[1].toUpperCase()]??MARKERS[m[1]];
   if(!Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(Math.round(amount*100))||!currency||amountPrintedWith(amount,currency,line)!=="match")return {found,uncertain:true};
   found.push({page,line,label:rawLabel,amount,currency,money:m[0]});
  }
 }
 return {found,uncertain:false};
}
export function hasCancellationProcedure(line:string):boolean{
 if(/\b(?:trip|flight|journey|booking|travel)\b/i.test(line)||/[|\t$€£¥]/.test(line))return false;
 return /^(?:cancell?ation(?: of (?:this|the) policy)?\s+(?:requires|is subject to)\s+(?:\d+\s+days?\s+|prior\s+)?(?:written notice|notice in writing)(?:\s+to\s+(?:the\s+)?insurer)?|(?:to|in order to) cancel (?:this|the|your) policy,?\s+(?:you|the policyholder)\s+must\s+(?:write to (?:the )?insurer|give (?:prior )?written notice(?:\s+to\s+(?:the\s+)?insurer)?)|(?:this|the) policy may be cancelled by\s+(?:giving|providing)\s+(?:prior )?written notice(?:\s+to\s+(?:the\s+)?insurer)?)\s*\.?$/i.test(line);
}
function assertionOK(row:PrintedLimit,accountId:string,person:ClaimPerson):boolean{
 return verifyAssertion({kind:"policy_fact",subjectId:person.id,policyId:row.page.id,documentHash:row.page.file_hash,page:row.page.page_number,passage:row.line,text:row.line,amount:row.amount,currency:row.currency,passageVerified:true,conditions:[]},
 {accountId,people:[person],documents:{[row.page.id]:{id:row.page.id,accountId,lifecycleState:"active",supersededAt:null,quarantineStatus:"scan_clean",fileHash:row.page.file_hash,subjectIds:[person.id]}},pageText:(id,page)=>id===row.page.id&&page===row.page.page_number?row.page.text:null})===null;
}
async function scopedCoverages(accountId:string,memberId:string,docs:NativePolicy[]):Promise<CoverageRow[]>{
 const {rows}=await query<CoverageRow>(`SELECT policy_id::text,source_page,category,amount,currency,evidence_text,confirmed,evidence_verified,passage_verified,conflict_note FROM policy_coverages WHERE account_id=$1 AND family_member_id=$2 AND policy_id::text=ANY($3::text[]) ORDER BY id`,[accountId,memberId,docs.map(d=>d.id)]);
 return rows;
}
/** Last read rechecks the *whole* relevant inventory, all page text/hashes,
 * stored fact set and active person. We do not treat a selected page's unchanged
 * hash as proof that no concurrent related document or page was added. */
async function finalInventoryStillSame(accountId:string,person:ClaimPerson,docs:NativePolicy[],coverages?:CoverageRow[]):Promise<boolean>{
 if(!await householdSourceReady(accountId))return false;
 const currentPerson=await guidedPerson(accountId,person.id);
 if(!currentPerson||identityKey(currentPerson.display_name??"")!==identityKey(person.display_name??""))return false;
 if(coverages&&JSON.stringify(await scopedCoverages(accountId,person.id,docs))!==JSON.stringify(coverages))return false;
 const latest=await ownedNativePolicies(accountId,person.id);
 if(!latest||JSON.stringify(latest)!==JSON.stringify(docs)||latest.some(d=>!ownsPrintedSchedule(d,currentPerson)))return false;
 if(coverages&&JSON.stringify(await scopedCoverages(accountId,person.id,latest))!==JSON.stringify(coverages))return false;
 return true;
}

/** Direct source projection only. No model, free question or broad text fallback. */
export async function lookupGuidedFact(accountId:string,person:ClaimPerson,topic:GuidedTopic):Promise<GuidedResult>{
 if(!await householdSourceReady(accountId))return UNAVAILABLE;
 const docs=await ownedNativePolicies(accountId,person.id);
 if(!docs?.length||docs.some(d=>!ownsPrintedSchedule(d,person)))return UNCERTAIN;
 if(topic==="cancellation_terms"){
  const clauses:{page:NativePage;line:string}[]=[];
  for(const d of docs)for(const page of d.pages){
   const lines=page.text.split(/\r?\n/);
   for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    if(!hasCancellationProcedure(line)){
     if(/\bcancell?ation\b|\bcancel\b/i.test(line)&&!/\b(?:trip|flight|journey|booking|travel)\b/i.test(line))return UNCERTAIN;
     continue;
    }
    if(line.length>650||adjacentQualification(lines,i,page,d))return UNCERTAIN;
    clauses.push({page,line});
   }
  }
  if(clauses.length!==1)return UNCERTAIN;
  const {page,line}=clauses[0],source=await currentSource(accountId,person.id,page.id,page.page_number,page.file_hash);
  const excerpt=source&&source.text===page.text&&exactExcerpt(source,line);
  if(!source||!excerpt||!await finalInventoryStillSame(accountId,person,docs))return UNCERTAIN;
  return {status:"answer",message:CLAUSE_MESSAGE,facts:[{kind:"printed_clause",document:sourceName(source),page:page.page_number,excerpt,policyId:source.id}]};
 }
 const printed=docs.map(d=>selectedRows(d,topic));
 if(printed.some(x=>x.uncertain))return UNCERTAIN;
 const matches=printed.flatMap(x=>x.found);
 if(matches.length!==1)return UNCERTAIN;
 const row=matches[0];
 const coverages=await scopedCoverages(accountId,person.id,docs);
 const possible=coverages.filter(c=>guidedLimitLabelMatches(topic,c.category));
 if(possible.length!==1)return UNCERTAIN;
 const cov=possible[0];
 if(!cov.confirmed||cov.evidence_verified!==true||cov.passage_verified!==true||cov.conflict_note||cov.policy_id!==row.page.id||cov.source_page!==row.page.page_number||
    Number(cov.amount)!==row.amount||cov.currency!==row.currency||!cov.evidence_text||normalPassage(cov.evidence_text)!==normalPassage(row.line)||!assertionOK(row,accountId,person))return UNCERTAIN;
 const binding=bindingFromPage({policyId:row.page.id,subjectId:person.id,documentHash:row.page.file_hash,page:row.page.page_number,pageText:row.page.text,sentence:row.line,value:row.amount,currency:row.currency,benefit:row.label});
 if(!binding||binding.column||normalPassage(binding.passage)!==normalPassage(row.line)||!guidedLimitLabelMatches(topic,binding.benefit))return UNCERTAIN;
 const citation={chunkId:"guided:"+row.page.id+":"+row.page.page_number,policyId:row.page.id,policyName:sourceName(row.page),pageStart:row.page.page_number,pageEnd:row.page.page_number,excerpt:row.line};
 const limit:PolicyStatedLimit={kind:"policy_stated_limit",label:POLICY_STATED_LIMIT_LABEL,notice:POLICY_STATED_LIMIT_NOTICE,benefitTitle:row.label,ownerName:person.display_name??null,amount:row.amount,currency:row.currency,amountText:row.money,quote:row.line,citation,binding};
 if(!isValidPolicyStatedLimit(limit))return UNCERTAIN;
 const gated:ChatAnswer={mode:"answer",summary:"",details:[],claimItems:[],nextSteps:[],confidence:"strong_match",citations:[citation],disclaimer:"",claimSessionId:null,questions:[],knownFacts:[],missingFacts:[],policyStatedLimits:[limit],verifiedPolicyFactsOnly:true};
 const problems=await verifyAnswerFigures(gated,{accountId,userText:GUIDED_TOPICS[topic].question});
 if(problems.length||gated.policyStatedLimits?.length!==1)return UNCERTAIN;
 const source=await currentSource(accountId,person.id,row.page.id,row.page.page_number,row.page.file_hash);
 const excerpt=source&&source.text===row.page.text&&exactExcerpt(source,row.line);
 if(!source||!excerpt||!normalPassage(source.text).includes(normalPassage(binding.passage))||!await finalInventoryStillSame(accountId,person,docs,coverages))return UNCERTAIN;
 return {status:"answer",message:LIMIT_MESSAGE,facts:[{kind:"printed_limit",document:sourceName(source),page:row.page.page_number,excerpt,amountText:row.money,policyId:source.id}]};
}
