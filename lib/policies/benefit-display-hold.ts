/**
 * Negative-only decision for the real Benefits schedule. This helper never
 * authenticates a source, validates a payout or returns a numeric amount.
 * Its caller must provide a freshly scoped native page, or no page.
 */
import { locatePassage } from "@/lib/documents/evidence";
import { printedNumber } from "@/lib/format/printed-number";
import { normalizeCurrencyCode } from "@/lib/format/currency";
import { proveTypedRule,typedBenefitAnnotationGate,type StoredTypedBenefit } from "@/lib/documents/typed-monetary-proof";
export type DisplaySource={text:string;start:number|null;end:number|null;passageVerified:boolean|null};
const moneyRisk=/(?:\p{Sc}\s*\d|\b(?:[a-z]{3}|rm|rs|rp|fr|nt)\.?\s*\d|\d[\d,.]*\s*(?:\p{Sc}|\b(?:[a-z]{3}|rm|rs|rp|fr|nt)\b))/iu;
const shareRisk=/(?:\d(?:[\d.,]*\d)?\s*(?:%|per\s*cent|percent(?:age)?)|\b(?:half|quarter|third|two[\s-]+thirds|three[\s-]+quarters|one[\s-]+(?:half|third|quarter))\b|\b\d+\s*[/⁄]\s*\d+\b|\b(?:one|two|three|four|five|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine|ten|hundred))*\s+(?:per\s*cent|percent)|\d\s*(?:x\b|×|times\b))/iu;
const roleRisk=/\b(?:up\s+to|age|aged|until|after|before|within|duration|survival|waiting|maximum|minimum|cap|ceiling|limited|lesser|greater|per\s+(?:day|week|month|year|event|accident|incident|claim|visit)|daily|weekly|monthly|yearly|co[- ]?insurance|deductible|co[- ]?payment|excess|own\s+share|your\s+(?:share|cost|contribution)|you\s+pay|premium|contribution|installment|instalment)\b/iu;
const formulaRisk=/\b(?:of|times|multiplied|divided|calculated|equals?)\b|[×=]/iu;
const numberRuns=(s:string)=>s.match(/\d[\d,.]*(?:['’]\d+)*(?:\.\d+)?/g)??[];
export function concerningBenefitValue(text:string):boolean{
 const cells=text.split(/\t|\s{2,}|:\s+/).map(x=>x.trim());
 const value=cells.length===2?cells[1]:text;
 const nums=numberRuns(value),share=shareRisk.test(value),money=moneyRisk.test(value),role=roleRisk.test(text);
 return (share&&(money||nums.length>=2||formulaRisk.test(value)&&/\d/.test(value)))||
   (money&&(role||nums.length>1||/[×=]|\b(?:multiplied|divided|times|equals?)\b/i.test(value)))||
   (role&&nums.length>1)||(/\d\s*[–—-]\s*\d/.test(value)&&nums.length>1);
}
type HoldDecision={status:"legacy"}|{status:"fixed_original_only";quote:string}|{status:"source_only_term";quote:string}|{status:"held";quote:string|null};
const sourceKey=(v:string)=>v.trim().replace(/\s+/g," ").toLowerCase();
function displayLocation(row:StoredTypedBenefit,source:DisplaySource){
 const quote=row.quote??"",start=source.start,end=source.end;
 // An old affirmative exact offset may select the independent same-valued
 // row, never an arbitrary clipped amount. Bind its own printed label.
 if(source.passageVerified===true&&typeof start==="number"&&typeof end==="number"&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&
    start>=0&&end>start&&end<=source.text.length&&sourceKey(source.text.slice(start,end))===sourceKey(quote)){
   const from=source.text.lastIndexOf("\n",start-1)+1,after=source.text.indexOf("\n",end),line=source.text.slice(from,after<0?source.text.length:after);
   const cells=line.split(/\t|\s{2,}|:\s+/).map(v=>v.trim());
   if(cells.length>=2&&sourceKey(cells[0])===sourceKey(row.name))return {start,end,bound:true};
 }
 const found=locatePassage(source.text,quote);
 return found?{...found,bound:false}:null;
}
/** The caller supplies only a negative local arithmetic verdict from the
 * actual current page/offset. A clipped operand must not be promoted by the
 * first identical occurrence on a benign neighboring row. */
export function benefitsDisplayHoldScoped(row:StoredTypedBenefit,source:DisplaySource|null,sourceArithmeticConcern:boolean):HoldDecision{
 if(row.reviewed)return {status:"legacy"};
 const quote=row.quote??"",rawConcern=concerningBenefitValue(quote);
 if(!rawConcern&&sourceArithmeticConcern)return {status:"held",quote:null};
 // Flat historical text has no row boundaries. Do not conflate a separate
 // role's words elsewhere on the same physical line with this raw quote.
 if(source&&!rawConcern){
   const loc=displayLocation(row,source);
   if(loc){
     // Without a verified own-label offset, a clipped repeated quote that
     // belongs to any concerning structured row is ambiguous, not a value.
     if(!loc.bound&&source.text.split(/\r?\n/).some(line=>line.includes("\t")&&sourceKey(line).includes(sourceKey(quote))&&concerningBenefitValue(line)))return {status:"held",quote:null};
     const from=source.text.lastIndexOf("\n",loc.start-1)+1,after=source.text.indexOf("\n",loc.end);
     const line=source.text.slice(from,after<0?source.text.length:after);
     if(!line.includes("\t")&&sourceKey(line)!==sourceKey(quote))return {status:"legacy"};
   }
 }
 return benefitsDisplayHold(row,source);
}

// A held marker cannot be derived from a raw model property.
export function benefitsDisplayHold(row:StoredTypedBenefit,source:DisplaySource|null):HoldDecision{
 // Preserve the existing explicit human-reviewed path. The broader manual
 // correction authority is a separate acceptance gate; no new write.
 if(row.reviewed)return {status:"legacy"}; // existing human correction authority, not certified here
 const quote=row.quote??"";
 const rawConcern=concerningBenefitValue(quote);
 const hold=(complete:string|null):HoldDecision=>({status:"held",quote:complete});
 if(!source)return rawConcern?hold(null):{status:"legacy"};
 const loc=displayLocation(row,source);
 // A machine quote contradicted by the current page cannot continue as a
 // legacy amount, even when the old quote itself contains no formula.
 if(!loc)return quote.trim()||rawConcern||concerningBenefitValue(source.text)?hold(null):{status:"legacy"};
 const from=source.text.lastIndexOf("\n",loc.start-1)+1,end=source.text.indexOf("\n",loc.end);
 const full=source.text.slice(from,end<0?source.text.length:end);
 if(!rawConcern&&!concerningBenefitValue(full))return {status:"legacy"};
 // A source-only excerpt is viewable only when uniquely bound to this row.
 // Currentness, selected member and file identity are enforced by GET.
 const key=(v:string)=>v.trim().replace(/\s+/g," ").toLowerCase();
 const labelCells=full.split(/\t|\s{2,}|:\s+/).map(v=>v.trim());
 const exact=!!full.trim()&&labelCells.length===2&&key(labelCells[0])===key(row.name)&&source.text.split(/\r?\n/).filter(l=>key(l)===key(full)).length===1&&key(full)===key(quote)?full.trim():null;
 if(!exact)return hold(null);
 const proof=proveTypedRule(source.text,quote);
 const bound=(span:{start:number;end:number})=>source.passageVerified===true&&source.start===span.start&&source.end===span.end;
 const fields=(condition:string|null,basis:boolean,benefit:boolean)=>row.basisInferred===basis&&row.offsetDays==null&&row.maximumDays==null&&!row.tier&&
   (!benefit||row.rowKind==null||row.rowKind==="benefit")&&Array.isArray(row.conditions)&&
   row.conditions.length===(condition?1:0)&&row.conditions.every((x,i)=>typeof x==="string"&&key(x)===key(i===0?condition??"":""));
 const knownSibling=(line:string)=>{const adjacent=line.split("\t").map(x=>x.trim());return adjacent.length===2&&key(adjacent[0])!==key(row.name)&&
   /^(?:fracture of (?:the )?(?:arm|leg|wrist|elbow|rib|ribs|hip|skull|spine|ankle|hand|foot)|loss of (?:the )?(?:speech|sight|hearing|arm|leg|hand|foot|limb|eye)|death|accidental death|permanent total disability|permanent partial disability)$/i.test(adjacent[0])&&
   /^(?:S\$|SG\$|US\$|SGD|USD|MYR|RM|GBP|EUR|IDR|Rp\.?|£|€)\s*[\d][\d,.]*$/i.test(adjacent[1]);};
 const previous=source.text.slice(0,from).split(/\r?\n/).reverse().find(l=>l.trim())?.trim()??"";
 const following=(end<0?"":source.text.slice(end+1)).split(/\r?\n/).find(l=>l.trim())?.trim()??"";
 const footer=/^Page\s+\d+(?:\s+of\s+\d+)?$/i;
 const clearAdjacency=(!previous||/^(?:Schedule of Benefits|Benefits Schedule|Table of Benefits)$/i.test(previous)||footer.test(previous)||knownSibling(previous))&&
   (!following||footer.test(following)||knownSibling(following));
 // A complete single rate or cap in the existing native row may use the
 // existing role-specific verifier, never a generic fixed amount. This
 // narrow grammar also covers the actual "per accident" cap fixture.
 const cells=full.split("\t").map(v=>v.trim());
 if(cells.length===2&&key(cells[0])===key(row.name)){
   const m=/^(?:(up to)\s+)?(S\$|SG\$|US\$|SGD|USD|MYR|RM|GBP|EUR|IDR|Rp\.?|£|€)\s*([\d][\d,.]*)\s+per\s+(day|event|accident|claim|incident|visit)$/i.exec(cells[1]);
   if(m){
     const currency=normalizeCurrencyCode(m[2],"");
     const amount=currency&&!(/^\d{1,3}\.\d{3}$/.test(m[3])&&!["EUR","IDR"].includes(currency))?printedNumber(m[3],currency):null;
     const kind=m[1]&&m[4].toLowerCase()!=="day"?"expense_cap":!m[1]&&m[4].toLowerCase()==="day"?"daily":null;
     if(kind&&row.kind===kind&&amount!=null&&amount>0&&amount===row.value&&currency===row.currency&&fields(null,false,true)&&bound(loc)&&clearAdjacency)return {status:"legacy"};
     return hold(exact);
   }
 }
 if(proof.status!=="proved")return hold(exact);
 const rule=proof.rule;
 // Existing nonfixed/own-share/premium path only: do NOT give a new amount.
 // Stored roles must agree; unknown and incorrectly fixed roles stay held.
 if(rule.kind==="daily"||rule.kind==="expense_cap"||rule.kind==="sum_insured"){
   if(rule.kind===row.kind&&rule.value===row.value&&rule.currency===row.currency&&fields(rule.condition,rule.basisInferred,true)&&bound(proof.source))return {status:"legacy"};
   return hold(exact);
 }
 if(rule.kind==="co_insurance_cap"){
   const amount=/^(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|per\s*cent)$/i.exec(rule.condition??"");
   const share=amount?Number(amount[1])/100:null;
   return row.kind==="none"&&row.rowKind==="co_insurance"&&share!=null&&row.value===share&&(row.currency==null||row.currency===rule.currency)&&fields(null,false,false)&&bound(proof.source)?{status:"legacy"}:hold(exact);
 }
 const simple=rule.basisRole==="none"&&!rule.condition&&numberRuns(cells.at(-1)??"").length===1;
 const payerKind=/^(?:(?:your|policy|annual|standard|basic|compulsory)\s+)?(?:deductible|excess)$/i.test(proof.label)?"deductible":/^(?:(?:your|policy|annual|standard|basic|compulsory)\s+)?co[- ]?payment$/i.test(proof.label)?"co_payment":null;
 // A payer label does not authorize a different payer role or a policy-year cap.
 if(simple&&payerKind&&row.kind==="none"&&row.rowKind===payerKind&&fields(null,false,false)){
   if(row.value==null)return {status:"source_only_term",quote:exact};
   if(rule.value===row.value&&rule.currency===row.currency&&bound(proof.source))return {status:"legacy"};
 }
 // A fixed concern cannot escape via generic first token or repair. V3
 // typed proof, old persisted affirmative and exact source span still required.
 const gate=typedBenefitAnnotationGate(source.text,row);
 if(!gate?.verified||source.passageVerified!==true||gate.span?.start!==source.start||gate.span?.end!==source.end)return hold(exact);
 return {status:"fixed_original_only",quote:exact};
}

/**
 * Independent condition rows can restate a held formula and amount. This
 * is a negative-only source-overlap check, not proof of any condition.
 * The caller supplies the same authoritative current page/row sources used
 * for the benefit hold, and withholds a condition's derived money if its
 * quote cannot be localized away from a held monetary row.
 */
export type HeldSourceSpan={start:number;end:number};
export function heldConditionDisplay(
 pageText:string|null,conditionQuote:string,held:readonly HeldSourceSpan[],
 hasUnlocatedHeldConcern:boolean,hasDerivedNumber:boolean
):"ordinary"|"held"{
 if(!held.length&&!hasUnlocatedHeldConcern)return "ordinary";
 if(!pageText?.trim()||!conditionQuote.trim())return "held";
 const loc=locatePassage(pageText,conditionQuote);
 if(!loc)return "held";
 // Entire quote must be uniquely localized. Duplicate/ambiguous quotes
 // cannot be asserted to be independent of the held source.
 const normalized=(v:string)=>v.trim().replace(/\s+/g," ").toLowerCase();
 const page=normalized(pageText),quote=normalized(conditionQuote);
 const first=page.indexOf(quote);
 if(first<0||page.indexOf(quote,first+1)>=0)return "held";
 if(hasUnlocatedHeldConcern&&(hasDerivedNumber||concerningBenefitValue(conditionQuote)||moneyRisk.test(conditionQuote)||shareRisk.test(conditionQuote)))return "held";
 return held.some(h=>loc.start<h.end&&h.start<loc.end)?"held":"ordinary";
}
