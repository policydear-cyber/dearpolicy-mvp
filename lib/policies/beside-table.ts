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
const WE_PAY=/\b(?:we|insurer|company|policy|plan|rider|benefit)\s+(?:(?:will|shall|may|also|further|additionally)\s+){0,3}(?:pays?|reimburses?|covers?)\b|\b(?:will|shall)\s+(?:also\s+)?be\s+(?:paid|reimbursed)\b|\byou\s+(?:(?:will|shall|can|may|also)\s+){0,2}(?:receive|get|claim)\b/i;
const IS_PAID=/\b(?:is|are)\s+(?:also\s+)?(?:payable|paid|reimbursed|covered)\b/i;
/** "Emergency dental treatment: up to S$500": a limit is never the price of a cover. */
const UP_TO=new RegExp(String.raw`\p{L}{3}[^.;]*\b(?:up\s+to|maximum\s+of|not\s+exceeding)\s+${MONEY}`,"iu");
/** What the household pays or bears, and the ceiling over the whole table. */
const CHARGED=/\b(?:premiums?|instal?ments?|GST|tax|levy|fees?\s+(?:is|are|of)|excess|deductible|co-?pay\w*|co-?insurance|discount|surcharge|loan|interest|you\s+(?:must|will|shall|have\s+to|need\s+to)\s+(?:pay|bear))\b/i;
const CEILING=/^\W*(?:the\s+)?(?:total|aggregate|overall|combined|(?:policy[-\s]year|annual|yearly|lifetime)\s+(?:limit|maximum))\b|\b(?:all|total|aggregate|combined)\s+(?:the\s+)?(?:benefits|claims|amounts?)\b/i;
const REFUSED=/\bnot\s+(?:be\s+)?(?:pay|paid|payable|cover|covered|reimburse\w*)\b|\bno\s+(?:benefit|payment)\b/i;

function saysWhatIsPaid(sentence:string){
  if(!SUM.test(sentence)&&!SHARE.test(sentence))return false;
  if(REFUSED.test(sentence)||CEILING.test(sentence))return false;
  if(WE_PAY.test(sentence))return true;
  if(CHARGED.test(sentence))return false;
  return SUM.test(sentence)&&(IS_PAID.test(sentence)||UP_TO.test(sentence));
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
  return runs.flatMap(run=>run.split(/(?<=[.;!?])\s+(?=[\p{Lu}(])/u)).filter(s=>s.length>=12&&saysWhatIsPaid(s)&&!quotedOnlyInExamples(pageText,s));
}

const words=(s:string)=>new Set((s.normalize("NFKC").toLowerCase().match(/\p{L}{3,}/gu)??[]).filter(w=>!["benefit","benefits","the","and","for","per","cover","coverage","plan"].includes(w)));
const nameOf=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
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
  return !(mine.length&&rows.some(row=>[...words(row.label)].some(w=>named.has(w))&&mine.every(s=>sums(row.line).includes(s))));
}
