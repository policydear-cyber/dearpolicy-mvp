import { activePredicate } from "@/lib/lifecycle/scopes";
import { trustedPolicyStatePredicate } from "@/lib/policies/trusted";
import type { ScopedDbClient } from "@/lib/db/authz-client";
import { isIsoCurrency, statedCurrencyCode } from "@/lib/format/currency";
import { printedNumber } from "@/lib/format/printed-number";
import { ageStep, ageStepNote } from "@/lib/documents/age-step";
import { lineBenefit } from "./line-benefit";
import { lineFigure } from "./line-period";

type Scope = { userId:string; householdId:string; role?:"owner"|"member" };
export type Stored = {
  id:string; policy_id:string; version:string|null; source_page:number|null; evidence_text:string|null;
  amount:string|null; currency:string|null; notes:string|null; coverage_product_name:string|null; category:string;
};
type Source = Stored & {
  page:string; people:{ name:string; mine:boolean|null }[]; members:number;
};
const clean = (s:string) => s.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase();
const cells = (s:string) => s.trim().split(/\s*\|\s*|\t+| {2,}/).map(clean);
const role = /^(?:insured(?: person| member)?|person insured|life (?:assured|insured)|name of (?:the )?insured(?: person)?|insured name)(?:\s*[:\-]\s*|\s+)/;
const named = /^(?:accident(?:al)? death|accidental death (?:&|and) permanent disablement|(?:permanent )?loss of (?:speech|hearing|sight|speech\/hearing\/sight)(?: in (?:one|both) (?:eyes?|ears?))?|accident(?:al)? medical expenses|(?:bone |hip |wrist |arm |leg )?fractures?(?: cash)?(?: of (?:the )?(?:hip|wrist|arm|leg))?|broken (?:arm|leg)|personal accident)(?: benefit)?$/;
const other = /^(?:death|total permanent disability|early critical illness|critical illness|hospital cash|disability income|hospitalisation|outpatient)(?: benefit)?$/;
const money = /^(S\$|SGD|US\$|USD|HK\$|A\$|RM|£|€|[A-Z]{3})\s*(\d[\d,.]*)(?:\s+(per (?:day|week|month|year)|a (?:day|week|month|year)))?$/i;
// For rows without a stored figure, accept only an explicit affirmative status
// against the same named benefit. A heading, exclusion or generic sum is insufficient.
const included = /^(?:included|covered|in force)\.?$/;
const namedStatus = /^(.+?)(?: (?:protection|cover))?(?: is)?[ :]+((?:included|covered|in force)\.?)$/;
const nonCashLabel = /^(?:long-term care|travel|home|motor)$/;
const qualified = /\b(?:up to|at most|maximum|capped|limit of|excess|deductible|co-pay|per event|each accident|first death|whichever|subject|payable if|conditional|if|minus|less|after|before|from age|lesser|lower|higher|subject to|unless|except|only|not|reduc\w*|aggregate|starting|initial|remaining|shared|combined|per accident|per claim|per person|per policy|age\s*\d|excluded|optional|limited to|of which)\b|[%*†‡]/i;
const metadata = /^(?:policy (?:no\.?|number|date|period|term|type|start date|end date)|effective date|date of (?:birth|issue)|plan(?: name)?|product(?: name)?|certificate (?:no\.?|number)|(?:annual |monthly )?premium|currency|period of (?:insurance|cover)|occupation|gender|sex|insurer|issue date|expiry date|start date|end date|reference|document date|dob|address|nric|id no\.?|benefits?|schedule of benefits)\b/;
function neighbour(h:string) {
  const prefix=h.split(/\s*[:|]?\s*(?=(?:s\$|us\$|sgd|usd|£|€|\d))/)[0].trim();
  return (named.test(prefix)||other.test(prefix)) && /\d/.test(h);
}
// Validate separators before conversion. Cleared sums never supply display amounts.
function positiveMoney(value:string, expected?:string|null, stored?:string) {
  const m=money.exec(value);
  if (!m || !/^(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(m[2])) return false;
  const code=statedCurrencyCode(m[1]);
  if (!code || !isIsoCurrency(code) || (expected && statedCurrencyCode(expected)!==code)) return false;
  const n=printedNumber(m[2],code);
  if (n==null || !Number.isFinite(n) || n<=0) return false;
  if (stored===undefined) return true;
  // Compare the database decimal exactly, including fractional cents that
  // Number() could round away. Reject values that cannot round-trip.
  if (!expected || !/^\d+(?:\.\d+)?$/.test(stored)) return false;
  const decimal=(v:string)=>v.replace(/(\.\d*?)0+$/,"$1").replace(/\.$/,"");
  const printed=decimal(m[2].replace(/,/g,""));
  return printed===decimal(stored) && printed===String(n) && n<=Number.MAX_SAFE_INTEGER;
}

// A second benefit, footer or insured heading cannot end review of a page-wide
// condition. Allow complete known rows, never arbitrary
// continuations after a familiar prefix. Unknown scope stays unverified.
function clearContext(rows:string[],at:number,people:Source["people"],priced?:Stored,step?:string) {
  const known=(n:string)=>!!n && people.some(p=>clean(p.name)===n);
  return rows.every((row,i)=>{
    if (i===at) return true;
    const h=clean(row), cols=cells(row);
    if (step && h===clean(step)) return true;
    if (qualified.test(h)) return false;
    if (priced) {
      // Only complete metadata fields. A label alone cannot excuse a clause.
      if (h==="policy schedule" || (step && i<at && h===clean(priced.coverage_product_name??""))) return true;
      if (/^plan(?: name)?: [a-z0-9-]+$/.test(h)) return true;
      if (/^period of (?:insurance|cover): \d{1,2} [a-z]{3}(?: \d{4})? to \d{1,2} [a-z]{3}(?: \d{4})?$/.test(h)) return true;
      const premium=/^(?:annual |monthly )?premium: (.+)$/.exec(h);
      if (premium) return positiveMoney(premium[1]);
      if (cols.length>1 && (named.test(cols[0])||other.test(cols[0])))
        return cols.slice(1).every(v=>positiveMoney(v));
    }
    if (role.test(h)) return known(h.replace(role,""));
    if (/^(?:benefits?|cover|description)$/.test(cols[0]) && cols.length>1)
      return cols.slice(1).every(c=>known(c.replace(role,"")));
    if (/^(?:page \d+(?: of \d+)?|schedule of benefits|benefits?|policy (?:no\.?|number)[: ]+[a-z0-9-]*\d[a-z0-9-]*)$/.test(h)) return true;
    const status=namedStatus.exec(h)?.[1];
    if (status) return named.test(status)||other.test(status)||nonCashLabel.test(status);
    // Match the whole label, including multi-word benefit names.
    const split=h.search(/[ :]+(?=(?:[a-z]{0,3}\$|[a-z]{3}|£|€)\s*\d)/);
    return split>0 && (named.test(h.slice(0,split))||other.test(h.slice(0,split))) &&
      positiveMoney(h.slice(split).replace(/^[ :]+/,""));
  });
}
const stale = "We couldn’t verify this line for this person on the current page. Check the document before relying on it.";
const uncertain = "Check the amount and its conditions on the cited page.";
type Decision = { current:boolean; show:boolean; note:string|null; summary:boolean; excerpt?:string|null };
const missing:Decision = {current:false,show:false,note:stale,summary:false};
const hold = (note=uncertain):Decision => ({current:true,show:false,note,summary:false});

// Keep the physical row and column. A name elsewhere on a joint page, even the nearest
// name, does not assign a generic sum. Only explicit insured sections or named columns do.
export function decide(line:Stored, source:Source|undefined):Decision {
  if (!source || !line.version?.trim() || !line.source_page || !line.evidence_text?.trim() ||
      !source.page || (["id","policy_id","version","source_page","evidence_text","amount","currency","notes","coverage_product_name","category"] as const)
        .some(k=>source[k]!==line[k])) return missing;
  const names = source.people.filter(p=>p.mine).map(p=>clean(p.name));
  const own = (n:string) => names.includes(n) && n.split(" ").filter(w=>/\p{L}{2}/u.test(w)).length>=2
    && !source.people.some(p=>!p.mine && clean(p.name)===n);
  const rows = source.page.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const hits = rows.flatMap((r,i)=>clean(r)===clean(line.evidence_text!)?[i]:[]);
  if (hits.length!==1 || !(source.members>0)) return missing;
  const at = hits[0], row = rows[at], parts = cells(row);
  let headerRoles=new Set<string>();
  let lastRole=-1, assigned=false, value=clean(row), label="", columns:string[]=[];
  for (const [i,header] of rows.slice(0,at).entries()) {
    const h=clean(header), cols=cells(header);
    if (role.test(h)) {
      // Two successive names above one row do not assign it to the second life.
      assigned=own(h.replace(role,"")) && (lastRole<0 || rows.slice(lastRole+1,i).some(r=>neighbour(clean(r))));
      lastRole=i;
      columns=[];
      continue;
    }
    if (/^(?:benefits?|cover|description)$/.test(cols[0]) && cols.length>1) {
      headerRoles=new Set(cols.slice(1).filter(n=>role.test(n)).map(n=>n.replace(role,"")));
      columns=cols.slice(1).map(n=>n.replace(role,""));
      if (columns.length===1 && /^(?:amount|sum (?:insured|assured)|limit)$/.test(columns[0])) columns=[];
      continue;
    }
    // A further named benefit or ordinary policy metadata need not repeat the insured.
    // Unknown headings, other lives, and wrapped clauses end the previous assignment.
    if (source.people.some(p=>!p.mine && clean(p.name) && h.includes(clean(p.name)))) {
      assigned=false;
      columns=[];
      continue;
    }
    if (neighbour(h)) continue;
    // Do not expand authority for priced rows. For an unpriced row, another
    // named included benefit in the same insured section is a separate line.
    const prior=line.amount==null ? namedStatus.exec(h)?.[1] : null;
    if (prior && (named.test(prior)||other.test(prior)||nonCashLabel.test(prior))) continue;
    if (metadata.test(h) && !qualified.test(h) && !/\b(?:insured|assured|spouse|child|adult|dependent|beneficiary|owner|joint)\b/.test(h)) continue;
    assigned=false;
    columns=[];
  }
  let nonMonetary=false;
  if (columns.length) {
    const mine=columns.flatMap((n,i)=>own(n)?[i]:[]);
    if (mine.length!==1 || new Set(columns).size!==columns.length || parts.length!==columns.length+1 ||
        columns.some(n=>!source.people.some(p=>clean(p.name)===n && (headerRoles.has(n) || rolePrinted(rows.slice(0,at),n))))) return missing;
    label=parts[0]; value=parts[mine[0]+1];
    // A full multi-person quote cannot be returned as this person's evidence.
    nonMonetary=line.amount==null && included.test(value);
    if (!parts.slice(1).every(v=>money.test(v) || (nonMonetary && included.test(v)))) return missing;
  } else {
    if (!assigned) return missing;
    const status=line.amount==null ? namedStatus.exec(value) : null;
    nonMonetary=!!status;
    const matched=status??/^(.+?)[ :]+((?:[a-z]{0,3}\$|[a-z]{2,3}|£|€)\s*\d[\d,.]*(?: .*)?)$/.exec(value);
    if (!matched) return missing;
    label=matched[1].trim(); value=matched[2];
    // A second cell can omit its currency. Never quote a sibling amount or
    // a named neighbour just because the first token matches the stored sum.
    if (parts.length>2 && parts.slice(2).some(cell=>/\d/.test(cell))) return missing;
    if (/\d[\d,.]*\s+\d[\d,.]*/.test(value)) return missing;
    if (/(?:\p{Sc}|\b[a-z]{3})\s*\d/iu.test(value.replace(/^[a-z]{0,3}\p{Sc}|^[a-z]{2,3}/iu,""))) return missing;
  }
  const accident=named.test(label);
  if (!(accident && (line.category==="Personal Accident" || line.category==="Outpatient" && /^accident(?:al)? medical/.test(label))
      || (other.test(label)||nonMonetary&&nonCashLabel.test(label)) && label.replace(/ benefit$/,"")===clean(line.category))) return missing;
  if (line.notes && (source.people.some(p=>!p.mine && clean(p.name) && clean(line.notes!).includes(clean(p.name))) ||
      /\p{Sc}|\d[,.]\d{3}\b/u.test(line.notes) ||
      [...line.notes.matchAll(/\b([a-z]{3})\s*\d/gi)].some(m=>isIsoCurrency(m[1].toUpperCase())))) return missing;
  const benefit=lineBenefit(line.notes,line.coverage_product_name);
  if (benefit && clean(benefit).replace(/ benefit$/,"")!==label.replace(/ benefit$/,"")) return missing;
  const excerpt=columns.length ? row.trim().split(/\s*\|\s*|\t+| {2,}/)[columns.findIndex(own)+1] : line.evidence_text;
  if (line.amount==null && ((line.notes?.trim() && !benefit) || qualified.test(line.notes??"") ||
      !clearContext(rows,at,source.people) ||
      columns.length && !parts.slice(1).every(v=>included.test(v)||positiveMoney(v)))) return missing;
  if (nonMonetary) {
    return {current:true,show:false,summary:false,excerpt,note:columns.length?"The selected insured’s column shows "+label+" as included.":null};
  }
  const withheld=(note?:string)=>({...hold(note),excerpt:columns.length||!money.test(value)?null:excerpt});
  // A current named line can establish cover without a verified amount. Never
  // turn a printed token into a new amount when the stored value was withheld.
  if (line.amount==null) {
    // A cleared amount cannot validate arbitrary trailing text or another cell.
    if (!positiveMoney(value,line.currency)) return missing;
    return withheld();
  }
  if (!positiveMoney(value,line.currency,line.amount) ||
      columns.length && !parts.slice(1).every(v=>positiveMoney(v)) ||
      qualified.test(line.notes??"")) return missing;
  const step=ageStep(source.page);
  if (!clearContext(rows,at,source.people,line,step?.words)) return missing;
  if (step) return withheld(ageStepNote(step.words));
  if (qualified.test(row) || lineFigure(line.category,Number(line.amount),line.evidence_text).amount==null)
    return withheld();
  for (const next of rows.slice(at+1)) {
    const h=clean(next);
    if (role.test(h) || /^(?:annual |monthly )?premium\b|^page \d/.test(h)) break;
    if (neighbour(h)) break;
    // A continuation may qualify this figure even if it contains no number.
    if (!metadata.test(h) || qualified.test(h)) return withheld();
  }
  return {current:true,show:true,excerpt,note:columns.length?("The amount is from the "+label+" row in this person’s column."):null,summary:!accident||label==="personal accident"};
}
function rolePrinted(rows:string[],name:string) {
  return rows.some(r=>role.test(clean(r)) && clean(r).replace(role,"")===name);
}

// Read only through the request actor. Never attach the page, names or hash to a response.
// A second identical read immediately before serialization also detects a changed row,
// page, assignment, release state or file even when its numeric token stayed the same.
export async function ordinaryProof(client:ScopedDbClient, actor:Scope, member:string, lines:Stored[]) {
  // Confirmation flags alone cannot keep a stale line covered. Check every
  // claimed line, even if it never carried an amount or its currency is unfamiliar.
  const ids=[...new Set(lines.map(r=>r.id))].sort();
  const read=async(db:ScopedDbClient)=>ids.length?(await db.query<Source>(`
    SELECT pc.id,pc.policy_id,pc.category,pc.amount::text,pc.currency,pc.product_name AS coverage_product_name,
      pc.notes,pc.evidence_text,pc.source_page,p.file_hash AS version,pp.text AS page,
      (SELECT count(*)::int FROM policy_members m WHERE m.policy_id=p.id AND m.account_id=p.account_id) AS members,
      coalesce((SELECT json_agg(json_build_object('name',d.detected_name,'mine',d.matched_family_member_id=$2)
        ORDER BY d.detected_name,d.matched_family_member_id) FROM policy_detected_people d
        WHERE d.policy_id=p.id AND d.account_id=p.account_id AND d.detected_name IS NOT NULL),'[]') AS people
    FROM policy_coverages pc JOIN policies p ON p.id=pc.policy_id AND p.account_id=pc.account_id
    JOIN family_members f ON f.account_id=pc.account_id AND f.id=pc.family_member_id
    JOIN policy_pages pp ON pp.account_id=p.account_id AND pp.policy_id=p.id AND pp.page_number=pc.source_page
    WHERE pc.account_id=$1 AND pc.family_member_id=$2 AND pc.id=ANY($3::uuid[])
      AND current_setting('request.jwt.claim.sub',true)=$4::text
      AND EXISTS (SELECT 1 FROM household_members hm WHERE hm.household_id=p.account_id AND hm.user_id=$4::uuid AND hm.role=$5::text)
      AND EXISTS (SELECT 1 FROM policy_members m WHERE m.account_id=p.account_id AND m.policy_id=p.id AND m.family_member_id=f.id AND m.source<>'scheme_reference_match')
      AND ${activePredicate("f")} AND ${activePredicate("p")} AND ${trustedPolicyStatePredicate("p")}
      AND pc.authority='personal_document' AND p.processing_status='ready' AND p.personal_coverage_confirmed AND p.document_role IN ('personal_schedule','certificate')
      AND pc.confirmed AND pc.evidence_verified AND coalesce(to_jsonb(pp)->>'extraction_method','') IN ('','native','ocr','part_checked')
    ORDER BY pc.id`,[actor.householdId,member,ids,actor.userId,actor.role??null])).rows:[];
  const sources=await read(client);
  const byId=new Map<string,Source|undefined>();
  for (const source of sources) byId.set(source.id,byId.has(source.id)?undefined:source);
  const decisions=new Map<string,Decision>();
  for(const r of lines){
    const next=decide(r,byId.get(r.id));
    decisions.set(r.id,decisions.get(r.id)?.current===false?missing:next);
  }
  return { decisions, unchanged:async(db:ScopedDbClient)=>JSON.stringify(sources)===JSON.stringify(await read(db)) };
}

// An empty proof snapshot is not an authorization decision. Run this last,
// in the same user transaction as the source reread. Only the initial empty
// Dashboard (no person requested or available) has no selection.
export function terminalCoverageScope(actor:Scope, selected:{
  member:string;
  unchanged:(db:ScopedDbClient)=>Promise<boolean>;
}|null) {
  return async (db:ScopedDbClient) => {
    const {userId,householdId,role}=actor;
    if ((role!=="owner" && role!=="member") || !userId || !householdId ||
        (selected!==null && !selected.member)) return false;
    const unchanged=selected===null || await selected.unchanged(db);
    const member=selected===null ? null : selected.member;
    const {rows}=await db.query<{actor_id:string;account_id:string;role:string;member_id:string|null}>(`
      SELECT hm.user_id AS actor_id,a.id AS account_id,hm.role,f.id AS member_id
      FROM accounts a
      JOIN household_members hm ON hm.household_id=a.id AND hm.user_id=$1::uuid
      LEFT JOIN family_members f ON f.account_id=a.id AND f.id=$4::uuid AND ${activePredicate("f")}
      WHERE a.id=$2::uuid AND ${activePredicate("a")}
        AND current_setting('request.jwt.claim.sub',true)=$1::uuid::text
        AND hm.role::text=$3::text AND hm.role IN ('owner','member')
        AND ($4::uuid IS NULL OR f.id IS NOT NULL)`,[userId,householdId,role,member]);
    return unchanged && rows.length===1 && rows[0].actor_id===userId &&
      rows[0].account_id===householdId && rows[0].role===role && rows[0].member_id===member;
  };
}
