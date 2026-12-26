import { normalText } from "@/lib/chat/facts";
import { quotedOnlyInExamples } from "@/lib/documents/in-example";
import { CURRENCY_MARKER } from "@/lib/documents/layout";

/** Benefits printed in sentences on a page whose table was read. Such a page was never shown to the reader, so "We will
 * also pay a funeral benefit of S$5,000" under the table was lost without a word. It is shown to the reader now, but only
 * when a sentence of its own says what is paid, and only what that sentence says is taken from the reply: rows the table
 * reader refused (premiums, payments made) stay refused. Pure text: no database, no model. */

const MONEY=String.raw`${CURRENCY_MARKER}\s?\d[\d,.]*`;
const SUM=new RegExp(MONEY);
const SHARE=/\d\s?%/;
/** The insurer says that it pays. */
const WE_PAY=/\b(?:we|insurer|company|policy|plan|rider|benefit)(?:['\u2019]ll)?\s+(?:(?:will|shall|may|also|further|additionally)\s+){0,3}(?:pays?|reimburses?|covers?|gives?|doubles?)\b|\bwe(?:['\u2019]ll|\s+will)\b[^.;,]{0,60}\band\s+(?:also\s+)?pay\b|\b(?:insured|insured\s+person|life\s+(?:insured|assured)|member|employee|spouse|child|family|estate|beneficiar(?:y|ies)|nominees?|you)\s+(?:(?:will|shall|also)\s+){0,2}(?:receives?|gets?|(?:is|are|be)\s+entitled\s+to)\b|\b(?:will|shall)\s+(?:also\s+)?be\s+(?:paid|reimbursed)\b|\byou\s+(?:(?:will|shall|can|may|also)\s+){0,2}(?:receive|get|claim)\b/i;
const IS_PAID=/\b(?:is|are)\s+(?:also\s+)?(?:payable|paid|given|reimbursed|covered)\b/i;
/** "Get-well benefit of S$300 after a stay of 5 days." */
const BENEFIT_OF=new RegExp(String.raw`\b(?:benefit|allowance|grant|payout|lump\s+sum)\s+of\s+(?:up\s+to\s+)?${MONEY}`,"iu");
/** "Emergency dental treatment: up to S$500": a limit is never the price of a cover. */
const UP_TO=new RegExp(String.raw`\p{L}{3}[^.;]*\b(?:up\s+to|maximum(?:\s+of)?|limit\s+of|not\s+exceeding)\s+${MONEY}`,"iu");
/** What the household pays or bears, and the ceiling over the whole table. */
const CHARGED=/\b(?:premiums?|instal?ments?|GST|tax|levy|fees?\s+(?:is|are|of)|excess|deductible|co-?pay\w*|co-?insurance|discount|surcharge|loan|interest|you\s+(?:must|will|shall|have\s+to|need\s+to)\s+(?:pay|bear))\b/i;
const CEILING=/^\W*(?:the\s+)?(?:total(?!\s+(?:(?:and|&)\s+)?(?:permanent|disab))|aggregate|overall|combined|(?:policy[-\s]year|annual|yearly|lifetime)\s+(?:limit|maximum))\b|\b(?:all|total|aggregate|combined)\s+(?:the\s+)?(?:benefits|claims|amounts?)\b|\b(?:overall|aggregate|total|annual|yearly|lifetime)\s+(?:limit|maximum|cap)\b|\bthe\s+most\s+(?:that\s+)?(?:we|the\s+(?:policy|plan|insurer|company))\b[^.;]*\b(?:under|in\s+any|for\s+all)\b|\bin\s+total\s+(?:for|under|in|over|during)\b[^.;]*\b(?:policy|year|plan)\b/i;
const REFUSED=/\bnot\s+(?:be\s+)?(?:pay|paid|payable|cover|covered|reimburse\w*)\b|\bno\s+(?:benefit|payment)\b/i;

/** Money that goes the other way, or to someone else, though the sentence says "pay" or "receive": a price, a refund, a bonus, an
 * adviser's commission, tax relief, a MediSave contribution. */
const NOT_COVER=/\b(?:commissions?|advis[eo]rs?|agents?|refund\w*|bonus(?:es)?|dividends?|stamp\s+duty|subscriptions?|contributions?|tax\s+relief|GIRO|charges?\s+(?:of|up\s+to)|cancellation\s+(?:charge|fee)|late\s+payment|you\s+(?:may\s+|can\s+)?pay)\b/i;
/** A shop's thanks, an offer to buy more, an office charge, and what a policy is worth when it is given up. */
const OFFER=/\b(?:vouchers?|gift\s+(?:cards?|vouchers?|certificates?)|free\s+gifts?|cash\s?back|rebates?|refer\s+(?:a|your)\s+friends?|upgrade\s+(?:today|now|to|your)|administration\s+(?:charge|fee)|replacement\s+(?:certificate|policy|card)|surrender\w*|cash\s+value)\b/i;
/** The same words are part of a benefit when the insurer itself pays: "We will pay the administration fee of up to S$100 your
 * airline charges", "S$150 for a replacement passport", "S$50,000 or the cash value, whichever is higher". Not when it is
 * thanks for buying or renewing, or the value paid out when the policy is given up (Critic). */
const INSURER_PAYS=/\b(?:we|insurer|company|policy|plan|rider)(?:['\u2019]ll)?\s+(?:(?:will|shall|may|also|further|additionally)\s+){0,3}(?:pays?|reimburses?|covers?|gives?)\b/i;
const FOR_BUYING=/\b(?:renew\w*|refer|sign(?:ing)?\s+up|buy|purchase|apply)\b|\bupgrade\s+(?:today|now)\b|\b(?:pays?|gives?)\s+(?:you\s+)?(?:the|its|any|a)\s+(?:\p{L}+\s+)?(?:surrender|cash)\s+value\b/iu;
const isOffer=(s:string)=>OFFER.test(s)&&!(INSURER_PAYS.test(s)&&!FOR_BUYING.test(s));
/** "S$500,000 in all for any one event": the most paid for everything together. "S$1,000 in all for dental treatment" and
 * "physiotherapy up to S$2,000 in aggregate per policy year" say what they are for, and are benefits (Critic). */
const IN_ALL=new RegExp(String.raw`(?:^|\b(?:pays?|reimburses?|covers?|payable|paid|is|are|be)\s+(?:you\s+)?)\W*(?:up\s+to|(?:a\s+)?maximum\s+of|(?:no|not)\s+more\s+than|at\s+most)?\s*${MONEY}\s+in\s+(?:all|aggregate)\s+(?:for|under|in|during|per)\s+(?:(?:any|each|every|all|one|single|the|this|your|a)\s+){0,3}(?:policy|plan|events?|accidents?|occurrences?|years?|period|trips?|claims?|persons?|insured)\b(?:(?!\bfor\b)[\p{L}\s])*\W*$`,"iu");
/** A sentence about a person by name is a story or a letter, not the policy's rule. */
const NAMED_PERSON=/\b(?:Mr|Mrs|Ms|Mdm|Madam|Miss)\.?\s+(\p{Lu}[\p{L}'\u2019-]*)/gu;
/** Unless the page prints them as the person it is about: "Life assured: Mr Tan Wei Ming", "Dear Mdm Lee" (Critic). */
const namesTheirs=(page:string,surname:string)=>new RegExp(String.raw`(?:insured(?:\s+person)?|assured|policy\s?holder|policy\s?owner|member|employee|beneficiary|nominee|name|dear)\s*(?:[:\t]|\s)\s*(?:Mr|Mrs|Ms|Mdm|Madam|Miss)\.?\s+${surname}(?!\p{L})`,"iu").test(page);
const namedStory=(s:string,page:string)=>[...s.matchAll(NAMED_PERSON)].some(m=>!namesTheirs(page,m[1]));
/** A sum payable on a calendar day or every month by the page's own words, with no event, is an instalment. */
const FALLS_DUE=/\b(?:payable|paid|due)\s+(?:on|by|before|from)\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+|\p{L}{3,9}\b)/iu;
/** A sentence about one named plan or option: its sum is not another plan's, and the catalogue has no place to say so. */
const ONE_PLAN=/\b(?:plan|option|tier|class|package)\s+(?:[A-H]|[1-9]\d?|one|two|three|four|basic|classic|standard|silver|gold|platinum|premier|deluxe|elite)\b|\b(?:basic|classic|standard|silver|gold|platinum|premier|deluxe|elite)\s+(?:plan|option|tier)\b/i;
/** A price or an excess printed with its own figure ("the excess of S$250", "S$450 premium") says nothing of what is paid. A
 * plan that pays the household's premiums for them does. */
const PRICE=String.raw`(?:premiums?|excess|deductibles?|co-?pay\w*|co-?insurance|fees?)`;
const PRICED=new RegExp(String.raw`(?<!\bpays?\s+(?:\p{L}+\s+){0,2})\b${PRICE}\s*(?:of|is|are|:)?\s*(?:${MONEY}|\d[\d.]*\s?%)|${MONEY}\s+(?:${PRICE})\b`,"giu");

function saysWhatIsPaid(whole:string,page:string){
  if(NOT_COVER.test(whole)||FALLS_DUE.test(whole)||ONE_PLAN.test(whole)||isOffer(whole)||IN_ALL.test(whole)||namedStory(whole,page))return false;
  const sentence=whole.replace(PRICED," ");
  if(!SUM.test(sentence)&&!SHARE.test(sentence))return false;
  if(REFUSED.test(sentence)||CEILING.test(sentence))return false;
  if(WE_PAY.test(sentence))return true;
  if(CHARGED.test(sentence))return false;
  return SUM.test(sentence)&&(IS_PAID.test(sentence)||UP_TO.test(sentence)||BENEFIT_OF.test(sentence));
}

/** The sentences of the page, outside its read table rows, that say what is paid. A sentence may run over lines; a line of
 * several cells is judged cell by cell, so a table's cells are never joined into a sentence. */
export function payoutsBesideTable(pageText:string,rows:{line:string}[]):string[]{
  const flat=(s:string)=>s.replace(/\s+/g," ").trim();
  const read=new Set(rows.map(row=>flat(row.line).toLowerCase()));
  const runs:string[]=[];
  let open=false;
  for(const line of String(pageText??"").split("\n")){
    const cells=line.split("\t").map(flat).filter(Boolean).filter((cell,i,all)=>!(i===0&&all.length>1&&/^\(?[\da-z.]{1,5}[.)]?$/i.test(cell)));
    if(!cells.length||read.has(flat(line).toLowerCase())){open=false;continue;}
    if(cells.length>1){runs.push(...cells);open=false;continue;}
    // The line carries the sentence above on: that one had not ended, and this one does not open an item of its own.
    if(open&&/^[\p{Ll}\d]|^\p{Sc}|^(?:S|US|HK|A|NZ)\$|^(?:RM|SGD|USD)\b/u.test(cells[0])&&!/^\(?\d{1,2}[.)]\s/.test(cells[0]))runs[runs.length-1]+=" "+cells[0];
    else runs.push(cells[0]);
    open=!/[.;:!?]$/.test(cells[0]);
  }
  return runs.flatMap(run=>run.split(/(?<=[.;!?])\s+(?=[\p{Lu}(])/u)).filter(s=>s.length>=12&&saysWhatIsPaid(s,pageText)&&!quotedOnlyInExamples(pageText,s));
}

const words=(s:string)=>new Set((s.normalize("NFKC").toLowerCase().match(/\p{L}{3,}/gu)??[]).filter(w=>!["benefit","benefits","the","and","for","per","cover","coverage","plan"].includes(w)));
/** A word's stem, so that "hospitalisation" is "hospital", and dying is death. */
const stem=(w:string)=>/^(?:die[sd]?|dying|dead|death|deceased)$/.test(w)?"death":w.slice(0,6);
/** Words that say how a benefit is paid, not what for. */
const HOW=new Set(["cash","daily","day","income","allowance","expenses","expense","limit","amount","sum","insured","assured","maximum","each","any","one","due"]);
const nameOf=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const figures=(s:string)=>(s.match(/\d[\d,]*(?:\.\d+)?/g)??[]).map(m=>m.replace(/,/g,"").replace(/\.0*$/,""));
const sums=(s:string)=>(s.match(new RegExp(MONEY,"g"))??[]).map(m=>m.replace(/[^\d.]/g,"").replace(/\.0*$|\.$/,""));

/** What the reader found is one of those sentences, and not the table told again: a row of the same name, or a sum the
 * table prints beside the same words, is the table's own (its plan and its conditions are known there, and are not in the
 * sentence). */
export function foundBesideTable(found:{name:string;quote:string},payouts:string[],rows:{label:string;value:string;line:string}[]):boolean{
  const quote=normalText(found.quote);
  const said=payouts.map(normalText).find(s=>s.includes(quote)||quote.includes(s));
  if(!said||(!SUM.test(found.quote)&&!SHARE.test(found.quote)))return false;
  if(rows.some(row=>nameOf(row.label)===nameOf(found.name)))return false;
  const mine=sums(found.quote),named=words(found.name);
  const spoken=new Set([...words(found.name),...words(found.quote)].map(stem));
  // The same sum under another name: every word of the row that says what it is for is in the sentence.
  const sameThing=(label:string)=>{const what=[...words(label)].filter(w=>!HOW.has(w)).map(stem);return !!what.length&&what.every(w=>spoken.has(w));};
  return !(mine.length&&rows.some(row=>([...words(row.label)].some(w=>named.has(w))||sameThing(row.label))&&mine.every(s=>figures(row.line).includes(s))));
}
