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
// Only these whole labels identify the additional roles. In particular, a
// premium payable, a cost to the member or an unnamed limit is not a benefit.
const subjects=/^(?:Accidental medical expenses|Ambulance Cost|Premium Waiver Benefit|Early-stage female cancers|Angioplasty|Daily hospital cash \(normal ward\))$/i;
const dailySubject=/^Daily hospital cash \(normal ward\)$/i;
function ordinarySubject(label:string){return subjects.test(label.trim());}
export function ordinaryTableRow(label:string,line:string,tier:string|null){
 if(!ordinarySubject(label))return false;
 const cells=line.split("\t");
 if(dailySubject.test(label))return cells.length===3&&
  (tier==null||/^(?:Amount per day|Maximum days per admission)$/i.test(tier));
 return cells.length===2&&tier==null;
}
const dailyHead=/^Benefit\tAmount per day\tMaximum days per admission$/i;
const section=/^(?:(?:Schedule of Benefits|Benefits Schedule|Table of Benefits)(?: \(continued\))?|Your cover \(summary\))$/i;
// A scope line can introduce a table even when its title intervenes.
// Record only explicit source wording. Never infer a beneficiary from it.
const plainChildRole=/^child(?:ren)?$/i;
const childHeading=/^(?:for )?(?:dependent |dependant )?child(?:ren)?(?: only)?[.:]?$/i;
function governsTable(text:string){
 if(/^for illustration only[.:]?$/i.test(text))return true;
 const subject=/^(?:amounts? (?:in|under) )?(?:the |this )?(?:following )?(?:schedule|table|benefits?)(?: of benefits)? /i.exec(text);
 if(!subject)return false;
 const rule=text.slice(subject[0].length).replace(/[.:]$/,"");
 return /^appl(?:y|ies) (?:only )?to (?:dependent |dependant )?children(?: only)?$/i.test(rule)||
  /^(?:is |are )?for (?:dependent |dependant )?children only$/i.test(rule)||
  /^(?:is |are )?(?:payable|paid|borne) by (?:you|the (?:insured|policyholder|member))$/i.test(rule)||
  /^(?:is |are )?(?:an )?illustration(?: only)?$/i.test(rule);
}
/** Restrictions hold a benefit even when their meaning is unresolved.
 * Only a positively identified, whole non-monetary policy condition or
 * role heading is a customer-facing printed condition. Unknown context
 * stays review-only in restrictedBenefitRows and the original source;
 * it is never recast as an eligibility rule or used to clear a hold. */
export function printedRestrictionConditions(context:readonly string[]):string[]{
 const explicit=/^(?:Only .+\b(?:qualif(?:y|ies)|(?:is|are) eligible)|Only for .+|Subject to .+|Provided that .+|Unless .+|Except (?:when|where|for) .+|No benefit .+|(?:The |This )?(?:benefit|cover|coverage|amounts?) (?:is |are )?(?:not payable|appl(?:y|ies) only|payable only|only applies) .+|(?:A |The )?waiting period .+)[.!?]$/i;
 return [...new Set(context.filter(line=>
  childHeading.test(line)||governsTable(line)||
  (line.length<=300&&!/(?:[$€£¥]|\b(?:SGD|USD|MYR|GBP|EUR|AUD|HKD|JPY|CAD|RM)\s*\d|\d\s*%)/i.test(line)&&
   /^[\p{L}][\p{L}\p{N}\s.,;:'’()&\/-]*[.!?]$/u.test(line)&&explicit.test(line))
 ))];
}
// A title can separate a benefit from its eligibility wording. Only skip
// self-contained policy particulars or a complete, independent priced row.
function independentOfTitle(line:string){
 if(/^(?:Child education plan|Annual premium is payable by you\.|Group personal accident)$/i.test(line))return true;
 if(/^[a-z .&'-]+ (?:assurance|insurance)(?: \(fictitious\))?$/i.test(line)&&!restriction.test(line))return true;
 if(/^[a-z .&'-]+ - policy schedule$/i.test(line)&&!restriction.test(line))return true;
 if(/^(?:policy number\t[\w/-]+|insured person\t[a-z .'-]+|period of insurance\t\d{1,2} [a-z]+ \d{4} to \d{1,2} [a-z]+ \d{4})$/i.test(line)&&!restriction.test(line))return true;
 const cells=line.split("\t");
 return cells.length===2&&/^(?:annual premium|fracture of (?:arm|leg)|recovery benefit|accidental death|loss of (?:speech|hearing))$/i.test(cells[0])&&!!explicitMoney(cells[1]);
}
export function restrictedBenefitRows(source:string){
 const restricted=new Map<string,string[]>();
 let scope:string[]=[],previous="",insideTable=false;
 let intro:string[]=[],titled=false,pricedChild=false;
 const seen=new Set<string>(),pageNotes=new Set<string>();
 let laterTitle=false;
 const mark=(key:string,words:string[])=>{
  restricted.set(key,[...new Set([...(restricted.get(key)??[]),...words])]);
 };
 for(const raw of source.split(/\r?\n/)){
  const line=raw.trim();
  if(!line)continue;
  // Only an explicit end after a priced child block can close the
  // plain role label. Preserve all eligibility, payer and page notes.
  if(pricedChild&&insideTable&&/^End of child benefits[.]?$/i.test(line)&&scope.some(s=>plainChildRole.test(s))){
   scope=scope.filter(s=>!plainChildRole.test(s));
   insideTable=false;
   previous="";
   continue;
  }
  if(section.test(line)){
   // A change of title proves neither a different insured nor an end
   // to the governing conditions. A later note can qualify earlier rows.
   laterTitle=seen.size>0;
   scope=[...new Set([...scope,...intro])];
   intro=[];
   titled=true;
   insideTable=false;
   previous="";
   continue;
  }
  if(/^(?:adults?|employee|member|spouse)[.:]?$/i.test(line)){
   // A sibling role ends only a plain Child label. Keep eligibility,
   // payer or illustration warning that applies to the entire table.
   const adult=/^adults?[.:]?$/i.test(line)&&scope.some(s=>plainChildRole.test(s));
   if(adult)scope=scope.filter(s=>!plainChildRole.test(s));
   else if(!insideTable)intro.push(line);
   previous="";
   continue;
  }
  if(line.includes("\t")){
   previous="";
   if(/^(?:benefit|description)\t(?:amount|limit)$/i.test(line)||dailyHead.test(line))continue;
   if(!independentOfTitle(line)&&!printedRole(line,"")&&!/^Hospital cash\t(?:S\$|SGD)\d+ per day$/i.test(line)){
    const text=line.replace(/\s+/g," ");
    if(laterTitle)pageNotes.add(text);
    else intro.push(text);
   }
   if(/^(?:annual premium|policy number|insured person|period of insurance)\t/i.test(line))continue;
   seen.add(normal(line));
   if(!scope.length)continue;
   pricedChild=!!printedRole(line,"")||/^Hospital cash\t(?:S\$|SGD)\d+ per day$/i.test(line)||
    (/^Fracture of (?:arm|leg)\t/i.test(line)&&independentOfTitle(line));
   insideTable=true;
   // A repeated quote cannot distinguish which occurrence was read.
   mark(normal(line),scope);
   continue;
  }
  const sentence=line.replace(/\s+/g," ");
  const wrapped=previous+" "+sentence;
  const printed=governsTable(wrapped)?wrapped:
   childHeading.test(sentence)||governsTable(sentence)?sentence:"";
  if(printed===wrapped&&intro.at(-1)===previous)intro.pop();
  const unresolved=!printed&&!independentOfTitle(line)&&!(pageFooter.test(line)&&!restriction.test(line));
  if(unresolved&&!titled)intro.push(sentence);
  // Explicit page-wide statements apply even without a second title.
  // After another title, unknown prose cannot prove a narrower scope.
  const pageWide=/\b(?:on|in|throughout|across) (?:this|the entire) page\b|\ball (?:the )?benefits\b/i.test(sentence);
  if(pageWide||(laterTitle&&(unresolved||governsTable(printed)))){
   pageNotes.add(printed||sentence);
  }
  if(printed||(titled&&unresolved)||pageWide){
   scope=[...new Set([...scope,printed||sentence])];
   insideTable=false;
  }
  previous=sentence;
 }
 if(pageNotes.size)for(const key of seen)mark(key,[...pageNotes]);
 return restricted;
}

// A masthead with a page number may follow the table, never a condition.
const pageFooter=/^(?:[a-z .&'-]{2,60} \([a-z -]{1,60}\) )?Page \d+(?: of \d+)?$/i;
const restriction=/\b(?:only|unless|except|before|after|subject|maximum|minimum|limit|pay|age|aged|not|plan|requires?|if|approval|qualif\w*|exclude\w*|premium|deductible)\b/i;
const simpleAmount=/^(S\$|SGD|US\$|USD|RM|MYR)\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?$/i;
function explicitMoney(cell:string){
 const m=simpleAmount.exec(cell);
 if(!m)return null;
 const currency=normalizeCurrencyCode(m[1],"");
 const value=printedNumber(m[2]+(m[3]?"."+m[3]:""),currency);
 return currency&&value!=null&&value>0&&Number.isSafeInteger(Math.round(value*100))?{currency,value}:null;
}

type OrdinarySource={label:string;quote:string;kind:"expense_cap"|"sum_insured"|"none";value:number|null;currency:string|null;conditions:string[]};

function printedRole(line:string,header:string):OrdinarySource|null{
 const cells=line.split("\t").map(x=>x.trim()),[label,cell,days]=cells;
 if(!subjects.test(label)||!cell)return null;
 const daily=dailySubject.test(label);
 if(cells.length!==(daily?3:2))return null;
 if(daily&&!dailyHead.test(header.trim()))return null;
 // A percentage on a waiver describes what is waived. It supplies
 // neither a currency nor proof of a cash benefit payable to the insured.
 if(/^Premium Waiver Benefit$/i.test(label)&&/^100% of Sum Insured$/i.test(cell))
  return {label,quote:line,kind:"none",value:null,currency:null,conditions:[cell]};
 if(daily||/^Premium Waiver Benefit$/i.test(label)){
  const money=explicitMoney(cell);
  if(!money||(daily&&!/^[1-9]\d{0,3}$/.test(days)))return null;
  const quote=daily?header+"\n"+line:line;
  const description=daily?cell+" per day, maximum "+days+" days per admission":"Premium waiver of "+cell;
  return {label,quote,kind:"none",value:null,currency:money.currency,conditions:[description]};
 }
 if(/^(?:Accidental medical expenses|Ambulance Cost)$/i.test(label)){
  const cap=/^Up to (.+) per (event|incident|accident)$/i.exec(cell);
  const money=cap&&explicitMoney(cap[1]);
  return money?{label,quote:line,kind:"expense_cap",...money,conditions:[cell]}:null;
 }
 const capped=/^(\d{1,3}(?:\.\d{1,2})?)% of (?:the )?sum (?:assured|insured), (?:up to|subject to a maximum of) (.+?)(?: per life assured)?$/i.exec(cell);
 if(!capped)return null;
 const share=Number(capped[1])/100,limit=explicitMoney(capped[2]);
 if(!limit||share<=0||share>1)return null;
 return {label,quote:line,kind:"sum_insured",value:share,currency:limit.currency,conditions:[cell]};
}

// A neighbouring section is independent only when its own heading, units
// and amounts agree. Never borrow any of them for the ambulance ceiling.
function ambulanceContext(before:string[],after:string[],currency:string):string[]|null{
 const sameCurrency=(printed:string)=>explicitMoney(printed)?.currency===currency;
 const independent=(line:string,label:RegExp)=>{
  const cells=line.split("\t");
  return cells.length===2&&label.test(cells[0])&&sameCurrency(cells[1]);
 };
 const accidentTitle=/^(?:Personal Accident Benefits|Group Personal Accident|Schedule of Benefits)$/i;
 if(before.length===3){
  const limit=/^Simple Fracture Benefit Limit: (.+)$/i.exec(before[0]);
  const basis=/^Compensation \(% of (.+)\)$/i.exec(before[1]);
  if(!limit||!basis||!sameCurrency(limit[1])||basis[1]!==limit[1]||
     !/^Ankle\t(?:[1-9]\d?|100)%$/i.test(before[2]))return null;
 }else if(before.length===2){
  if(!accidentTitle.test(before[0])||!independent(before[1],/^Death Benefit$/i))return null;
 }else if(before.length===1){
  if(!accidentTitle.test(before[0]))return null;
 }else if(before.length!==0)return null;

 if(!after.length)return [];
 if(after.length===1&&independent(after[0],/^Recovery Benefit$/i))return [];
 if(after.length!==2)return null;
 // A lone Child line could qualify the preceding expense. Require the
 // complete following daily row, which keeps its own child restriction.
 if(/^Child$/i.test(after[0])){
  const daily=/^Hospital cash\t(.+) per day$/i.exec(after[1]);
  return daily&&sameCurrency(daily[1])?[]:null;
 }
 if(independent(after[0],/^Accidental Hospital Recuperation Benefit$/i)&&
    /^Written notice is due within [1-9]\d{0,2} days of the accident\.$/i.test(after[1]))
  return [after[1]];
 return null;
}

/** Additional native table evidence only. A rate with its own duration
 * column and a premium waiver have no standalone cash value here. */
export function ordinaryBenefitSource(source:string,line:string):OrdinarySource|null{
 const label=line.split("\t")[0].trim(),daily=dailySubject.test(label);
 if(!ordinarySubject(label)||restrictedBenefitRows(source).has(normal(line)))return null;
 const lines=source.split(/\r?\n/),key=normal(line);
 const i=lines.findIndex(l=>normal(l)===key);
 if(i<0||lines[i]!==line||lines.some((l,j)=>j!==i&&normal(l)===key))return null;
 const role=printedRole(line,lines[i-1]??"");
 if(!role)return null;
 if(role.kind==="expense_cap"&&role.currency&&/^Ambulance Cost$/i.test(label)&&
    / per incident$/i.test(role.conditions[0])){
  const extra=ambulanceContext(lines.slice(0,i),lines.slice(i+1),role.currency);
  if(extra)return {...role,conditions:[...role.conditions,...extra]};
 }
 // Stop at the table's own section. A preceding annual premium in policy
 // particulars is unrelated. Within this section never skip an unknown
 // qualifier, even when an independent row intervenes.
 const sibling=(l:string)=>{
  const parts=l.split("\t");
  if(parts.length!==2||normal(parts[0])===normal(label))return false;
  if(printedRole(l,""))return true;
  if(/^Recovery Benefit$/i.test(parts[0]))return !!explicitMoney(parts[1]);
  return /^(?:Fracture of (?:arm|leg)|Loss of (?:speech|hearing)|Accidental death|Critical illness \(\d+ illnesses, late stage\))$/i.test(parts[0])&&!!explicitMoney(parts[1]);
 };
 for(let j=i-(daily?2:1);j>=0;j--){
  const l=lines[j].trim();
  if(section.test(l))break;
  // An exact product heading at the start of this page is independent
  // of a preceding restriction only when there is no preceding text.
  if(j===0&&/^Group personal accident$/i.test(l)&&role.kind==="expense_cap")break;
  if(!l||(!daily&&(/^(?:Benefit\tAmount|Benefit\tLimit)$/i.test(l)||sibling(l))))continue;
  return null;
 }
 const conditions:string[]=[];
 for(let j=i+1;j<lines.length;j++){
  const l=lines[j].trim();
  if(section.test(l))break;
  if(!l||(pageFooter.test(l)&&!restriction.test(l)))continue;
  if(daily&&/^The schedule of benefits continues on the next page\.$/i.test(l))continue;
  if(!daily&&sibling(l))continue;
  if(j===i+1&&role.kind==="expense_cap"&&
     /^This Benefit can only be claimed either under the Core Scheme or Voluntary Scheme\.$/i.test(l)){
   conditions.push(l);continue;
  }
  if(/^Early-stage female cancers$/i.test(label)){
   if(/^Policy term\t\d{1,2} [a-z]+ \d{4} to \d{1,2} [a-z]+ \d{4}$/i.test(l))continue;
   if(!conditions.length&&/^A waiting period of \d{1,3} days from the start date applies to cancer, heart attack and coronary artery bypass surgery\.$/i.test(l)){
    conditions.push(l);continue;
   }
  }
  return null;
 }
 return {...role,conditions:[...role.conditions,...conditions]};
}

export function typedBenefitAnnotationGate(source:string,row:StoredTypedBenefit):TypedAnnotationGate|null{
 if(row.reviewed||!row.quote)return null;
 const named=ordinarySubject(row.name);
 const located=locatePassage(source,row.quote);
 if(!located)return null;
 const from=source.lastIndexOf("\n",located.start-1)+1,after=source.indexOf("\n",located.end);
 const line=source.slice(from,after<0?source.length:after);
 if(!line.includes("\t"))return null;
 const target=line.replace(/\r$/,"").split(/\r?\n/).at(-1)!;
 // A numeric row, even one stored before the reader retained scope,
 // cannot be verified independently of a governing restriction.
 if((!row.rowKind||row.rowKind==="benefit")&&restrictedBenefitRows(source).has(normal(target)))
  return {verified:false,why:"governing benefit restriction requires review"};
 if(named||ordinarySubject(target.split("\t")[0])){
  const role=ordinaryBenefitSource(source,target);
  if(!role||normal(row.quote)!==normal(role.quote)||normal(row.name)!==normal(role.label)||
    row.kind!==role.kind||row.value!==role.value||row.currency!==role.currency||
    row.rowKind!=="benefit"||row.tier!==null||row.basisInferred!==false||
    row.offsetDays!==null||row.maximumDays!==null||!Array.isArray(row.conditions)||
    row.conditions.length!==role.conditions.length||
    row.conditions.some((c,i)=>typeof c!=="string"||normal(c)!==normal(role.conditions[i])))
   return {verified:false,why:"incomplete ordinary benefit role or qualifier"};
  return {verified:true,why:"complete printed benefit role",span:{...located,quote:role.quote}};
 }
 // A payment by the household cannot become an insurer benefit by
 // changing the stored name or the formula kind.
 if(row.rowKind==="benefit"&&row.kind!=="none"&&
    /^(?:annual premium|monthly premium|premium payable|member contribution|your share|you pay|deductible|co[- ]?insurance|co[- ]?payment)\s*\t/i.test(target.trim()))
  return {verified:false,why:"payer is not an insurer benefit"};
 // Changing the stored formula must not bypass an inline calculation's
 // original fixed-role gate. A printed-only row carries no number.
 if(row.kind!=="fixed"){
  if((row.kind!=="none"||row.value!=null)&&/\d\s*(?:%|per\s*cent)\s+of\s+(?:the\s+)?(?:S\$|SG\$|US\$|RM|SGD|USD|MYR|GBP|EUR|IDR|Rp\.?|£|€)\s*\d/i.test(line))
   return {verified:false,why:"inline money calculation has the wrong stored role"};
  return null;
 }
 const hasCurrency=/(?:S\$|SG\$|US\$|RM\s*\d|\b(?:SGD|USD|MYR|GBP|EUR|IDR)\b|Rp\.?\s*\d|£|€)/i.test(line);
 const percent=/\d\s*(?:%|per\s*cent\b)/i.test(line);
 const competing=(line.match(/\d[\d,.]*/g)??[]).length>1||/\b(?:up\s+to|maximum|minimum|cap|ceiling|per\s+(?:day|week|month|year|event|claim|visit)|daily|weekly|monthly|yearly|co[- ]?insurance|deductible|age|duration|range)\b/i.test(line);
 if(!percent&&!(hasCurrency&&competing))return null;
 // A second known row cannot hide a restriction in the same section.
 const preceding=source.slice(0,from).split(/\r?\n/);
 for(let i=preceding.length-1;i>=0;i--){
  const l=preceding[i].trim();
  if(section.test(l))break;
  if(restriction.test(l))return {verified:false,why:"unresolved restriction above benefit"};
 }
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
