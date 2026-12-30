/**
 * Bounded typed monetary source proof for a unique whole two-cell row.
 * It proves the printed rule, never household ownership or a payout.
 * This private candidate deliberately does not change generic evidence matching.
 */
import { printedNumber } from "@/lib/format/printed-number";
import { normalizeCurrencyCode } from "@/lib/format/currency";
import { locatePassage } from "@/lib/documents/evidence";

type TypedMoney={value:number;currency:string};
type TypedSpan={start:number;end:number;quote:string};
export type TypedRule={
 kind:"fixed"|"sum_insured"|"daily"|"expense_cap"|"co_insurance_cap";
 value:number;currency:string|null;basisRole:"none"|"inline_money"|"sum_insured"|"own_share";
 basisInferred:boolean;requiresConfirmation?:boolean;
 unit:"day"|"event"|null;condition:string|null;
 operands?:{base:TypedMoney;share:number};
 heading?:string;headingSource?:TypedSpan;
};
export type TypedProof={status:"hold";why:string}|{status:"proved";label:string;rule:TypedRule;source:TypedSpan};
export function proveTypedRule(source:string,quote:string):TypedProof{
 const key=(s:unknown)=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
 const fail=(why:string):TypedProof=>({status:"hold",why});
 const lines=source.split(/\r?\n/);
 const matches=lines.map((x,i)=>key(x)===key(quote)?i:-1).filter(i=>i>=0);
 if(matches.length!==1)return fail("incomplete or nonunique whole row");
 const row=lines[matches[0]],i=matches[0],cells=row.split("\t").map(s=>s.trim());
 if(cells.length!==2||!cells[0]||!cells[1])return fail("unsupported row geometry");
 // Resolve the exact unique whole row, not a prior longer substring.
 const local=locatePassage(row,quote);
 if(!local)return fail("no source span");
 let offset=0;for(let k=0;k<i;k++)offset=source.indexOf("\n",offset)+1;
 const span={start:offset+local.start,end:offset+local.end};
 if(key(source.slice(span.start,span.end))!==key(row))return fail("incomplete source span");
 const [label,cell]=cells;
 const moneyShape="((?:S\\$|SG\\$|US\\$|RM|SGD|USD|MYR|GBP|EUR|IDR|Rp\\.?|£|€))\\s*([0-9][0-9,.]*)";
 const moneyRegex=new RegExp("^"+moneyShape+"$","i");
 const readMoney=(t:string):TypedMoney|null=>{
  const m=moneyRegex.exec(t.trim());if(!m)return null;
  const currency=normalizeCurrencyCode(m[1],"");
  // Currency explicitly belongs to this token; never infer from elsewhere.
  if(!currency)return null;
  // A lone dotted three-digit group in a comma-grouping market is ambiguous.
  if(/^\d{1,3}\.\d{3}$/.test(m[2])&&!["EUR","IDR"].includes(currency))return null;
  const amount=printedNumber(m[2],currency);
  if(amount==null||!Number.isFinite(amount)||amount<=0)return null;
  return {value:amount,currency};
 };
 const pctShape="(\\d{1,3}(?:\\.\\d{1,2})?)\\s*(?:%|per\\s*cent)";
 const shareRegex=new RegExp("^"+pctShape+"$","i");
 const fraction=(t:string):number|null=>{const m=shareRegex.exec(t.trim());if(!m)return null;const p=Number(m[1]);return p>0&&p<=100?p/100:null;};
 const co=/^co[- ]?insurance$/i.test(label);
 // Entire formula, not a number located inside a longer statement.
 const inline=new RegExp("^("+pctShape+")\\s+of\\s+(?:the\\s+)?("+moneyShape+")$","i");
 const inlineRule=(t:string):TypedRule|null=>{const m=inline.exec(t.trim());if(!m)return null;const share=fraction(m[1]),base=readMoney(m[3]);if(share==null||!base)return null;
  const cents=Math.round(base.value*100),bp=Math.round(share*10000),product=cents*bp;if(!Number.isSafeInteger(cents)||!Number.isSafeInteger(product)||product%10000!==0)return null;
  return {kind:"fixed",value:product/1000000,currency:base.currency,basisRole:"inline_money",basisInferred:false,unit:null,condition:null,operands:{base,share}};};
 const sumRule=new RegExp("^("+pctShape+")\\s+of\\s+(?:the\\s+)?sum\\s+(?:insured|assured)$","i");
 const fixedAt=(t:string):TypedRule|null=>{const m=readMoney(t);return m?{kind:"fixed",...m,basisRole:"none",basisInferred:false,unit:null,condition:null}:null;};
 let headingIndex=-1;
 for(let k=i-1;k>=0;k--){if(lines[k].trim()){headingIndex=k;break;}}
 const headingText=headingIndex<0?"":lines[headingIndex].trim();
 const next=lines.slice(i+1).find(l=>l.trim())?.trim()??"";
 // Prototype intentionally small: only explicit known independent rows or
 // benign headings/footer may flank a formula; unknown layout holds.
 const sibling=(l:string)=>{const c=l.split("\t").map(x=>x.trim());return c.length===2&&key(c[0])!==key(label)&&/^(?:fracture of (?:the )?(?:arm|leg|wrist|elbow|rib|ribs|hip|skull|spine|ankle|hand|foot)|loss of (?:the )?(?:speech|sight|hearing|arm|leg|hand|foot|limb|eye)|death|accidental death|permanent total disability|permanent partial disability)$/i.test(c[0])&&!!readMoney(c[1]);};
 const footer=/^Page\s+\d+(?:\s+of\s+\d+)?$/i;
 const plainHeading=/^(?:Schedule of Benefits|Benefits Schedule|Table of Benefits)$/i;
 const exactSumHeading=/^(?:Schedule of Indemnities\s*)?\(?(?:%|percent(?:age)?)\s+of\s+(?:the\s+)?sum\s+(?:insured|assured)\)?$/i;
 const byHeading=fraction(cell);
 let rule:TypedRule|null=null;
 if(byHeading!=null){
  if(!exactSumHeading.test(headingText))return fail("missing or conflicting nearest basis");
  let hOffset=0;for(let k=0;k<headingIndex;k++)hOffset=source.indexOf("\n",hOffset)+1;
  const hSpan=locatePassage(lines[headingIndex],headingText);if(!hSpan)return fail("no heading span");
  rule={kind:"sum_insured",value:byHeading,currency:null,basisRole:"sum_insured",basisInferred:true,requiresConfirmation:true,unit:null,condition:null,heading:headingText,headingSource:{start:hOffset+hSpan.start,end:hOffset+hSpan.end,quote:headingText}};
 }else{
  if(headingText&&!plainHeading.test(headingText)&&!footer.test(headingText)&&!sibling(headingText))return fail("unresolved preceding row or heading");
  const explicitSum=sumRule.exec(cell);
  if(explicitSum){
   const f=fraction(explicitSum[1]);
   if(f!=null)rule={kind:"sum_insured",value:f,currency:null,basisRole:"sum_insured",basisInferred:false,unit:null,condition:null};
  }
  if(!rule&&!co){
   // A single complete conditional suffix is preserved, never discarded.
   const qualifier=cell.match(/^(.*?),\s*(until age \d{1,3}|after \d{1,3} days)$/i);
   const body=qualifier?qualifier[1]:cell;
   rule=inlineRule(body);
   if(!rule){const e=body.match(/^(.+?)\s*\((.+)\)$/);if(e){const printed=readMoney(e[1]),computed=inlineRule(e[2]);if(printed&&computed&&printed.value===computed.value&&printed.currency===computed.currency)rule=computed;}}
   if(!rule)rule=fixedAt(body);
   if(rule&&qualifier)rule={...rule,condition:qualifier[2]};
   if(!rule){const daily=body.match(/^(.+?)\s+per\s+day$/i),d=daily&&readMoney(daily[1]);if(d)rule={kind:"daily",...d,basisRole:"none",basisInferred:false,unit:"day",condition:qualifier?.[2]??null};}
   if(!rule){const cap=body.match(/^up to\s+(.+?)\s+per\s+event$/i),d=cap&&readMoney(cap[1]);if(d)rule={kind:"expense_cap",...d,basisRole:"none",basisInferred:false,unit:"event",condition:qualifier?.[2]??null};}
  }
  if(!rule&&co){const m=cell.match(new RegExp("^("+pctShape+")\\s+up to\\s+(.+)$","i"));if(m){const share=fraction(m[1]),money=readMoney(m[3]);if(share!=null&&money)rule={kind:"co_insurance_cap",...money,basisRole:"own_share",basisInferred:false,unit:null,condition:m[1]};}}
 }
 if(!rule)return fail("unsupported typed expression");
 if(next&&!footer.test(next)&&!sibling(next))return fail("unresolved following qualifier");
 // Never treat a co-insurance labelled source as insurer fixed benefit.
 if(co&&rule.kind!=="co_insurance_cap")return fail("payer role not fixed benefit");
 return {status:"proved",label,rule,source:{start:span.start,end:span.end,quote:row}};
}

/** First integration boundary: machine-read native table facts with an explicit
 * supported currency or percentage. Other geometry/markets/consumers remain
 * outside this gate, not evidence of successful typed verification. */
export type StoredTypedBenefit={
 name:string;quote:string|null;kind:string;value:number|null;currency:string|null;
 basisInferred:boolean;rowKind:string|null;tier:string|null;reviewed:boolean;
 conditions:unknown;offsetDays:number|null;maximumDays:number|null;
};
export type TypedAnnotationGate={verified:boolean;why:string;span?:TypedSpan};
const normal=(s:unknown)=>String(s??"").trim().replace(/\s+/g," ").toLowerCase();
export function typedBenefitAnnotationGate(source:string,row:StoredTypedBenefit):TypedAnnotationGate|null{
 if(row.reviewed||row.kind!=="fixed"||!row.quote)return null;
 const located=locatePassage(source,row.quote);
 if(!located)return null;
 const from=source.lastIndexOf("\n",located.start-1)+1,after=source.indexOf("\n",located.end);
 const line=source.slice(from,after<0?source.length:after);
 if(!line.includes("\t"))return null;
 const hasCurrency=/(?:S\$|SG\$|US\$|RM\s*\d|\b(?:SGD|USD|MYR|GBP|EUR|IDR)\b|Rp\.?\s*\d|£|€)/i.test(line);
 const percent=/\d\s*(?:%|per\s*cent\b)/i.test(line);
 const competing=(line.match(/\d[\d,.]*/g)??[]).length>1||/\b(?:up\s+to|maximum|minimum|cap|ceiling|per\s+(?:day|week|month|year|event|claim|visit)|daily|weekly|monthly|yearly|co[- ]?insurance|deductible|age|duration|range)\b/i.test(line);
 if(!percent&&!(hasCurrency&&competing))return null;
 const fail=(why:string):TypedAnnotationGate=>({verified:false,why});
 const proof=proveTypedRule(source,row.quote);
 if(proof.status==="hold")return fail(proof.why);
 if(row.rowKind&&row.rowKind!=="benefit")return fail("not a machine-read benefit row");
 if(row.tier)return fail("typed proof does not establish a plan tier");
 // A fixed insurer benefit needs a positively recognised benefit subject,
 // not simply a label that happens to contain a calculable expression.
 // Unfamiliar labels (including payer contributions or premiums) retain
 // their source but cannot acquire this additional fixed-role proof.
 const fixedBenefitSubject=/^(?:loss of (?:the )?(?:speech|sight|hearing|arm|leg|hand|foot|limb|eye)|fracture of (?:the )?(?:arm|leg|wrist|elbow|rib|ribs|hip|skull|spine|ankle|hand|foot)|death|accidental death|permanent total disability|permanent partial disability|critical illness|terminal illness)$/i;
 if(!fixedBenefitSubject.test(proof.label.trim()))return fail("fixed benefit subject is not independently established");
 const rule=proof.rule;
 if(normal(proof.label)!==normal(row.name)||rule.kind!==row.kind||rule.value!==row.value||rule.currency!==row.currency||rule.basisInferred!==row.basisInferred)return fail("stored rule disagrees with complete printed role");
 if(row.offsetDays!=null||row.maximumDays!=null)return fail("stored duration belongs to a different rule");
 // Every stored condition must be bound to this exact whole-row proof. A
 // conflicting or unsupported extra qualifier cannot ride on one match.
 const expectedConditions=rule.condition?[normal(rule.condition)]:[];
 if(!Array.isArray(row.conditions)||row.conditions.length!==expectedConditions.length||
    row.conditions.some((c,i)=>typeof c!=="string"||normal(c)!==expectedConditions[i]))return fail("stored qualifiers do not exactly match the complete printed rule");
 // Never upgrade the old verifier. The caller must also require its exact
 // source span, affirmative existing evidence, and current persisted source.
 return {verified:true,why:"complete typed role agrees",span:proof.source};
}
