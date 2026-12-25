/** The one currency a page states in words for figures printed without a sign: "All amounts are in Singapore dollars",
 * "Policy currency: USD", or a table's own title ("SCHEDULE OF BENEFITS (amounts in S$)", "Benefits (RM)"). Read by the
 * document row reader (lib/documents/layout.ts), which gave such a schedule no benefit at all: a figure with no currency
 * is not read as an amount. A wrong currency is worse than none, so it is an allow-list, and one other currency, scale or
 * exception anywhere on the page leaves every figure as printed. The chat's own check of the same words is in
 * lib/simple-chat/verify.ts (pageCurrency, saidCurrencyTable). */
const CURRENCIES:{code:string;name:string;sign?:string;marker:string}[]=[
  {code:"SGD",name:String.raw`singapore\s+dollars?`,sign:String.raw`SG?\$`,marker:"S$"},
  {code:"USD",name:String.raw`(?:us|u\.s\.|united\s+states)\s+dollars?`,sign:String.raw`US\$`,marker:"US$"},
  {code:"MYR",name:String.raw`(?:malaysian\s+)?ringgit(?:\s+malaysia)?`,sign:String.raw`RM`,marker:"RM"},
  {code:"HKD",name:String.raw`hong\s+kong\s+dollars?`,sign:String.raw`HK\$`,marker:"HK$"},
  {code:"AUD",name:String.raw`australian\s+dollars?`,sign:String.raw`AU?\$`,marker:"A$"},
  {code:"NZD",name:String.raw`new\s+zealand\s+dollars?`,sign:String.raw`NZ\$`,marker:"NZ$"},
  {code:"CAD",name:String.raw`canadian\s+dollars?`,sign:String.raw`CA?\$`,marker:"C$"},
  {code:"GBP",name:String.raw`(?:british\s+)?pounds?\s+sterling|british\s+pounds?`,sign:"£",marker:"£"},
  {code:"EUR",name:String.raw`euros?`,sign:"€",marker:"€"},
  {code:"INR",name:String.raw`indian\s+rupees?`,sign:String.raw`₹`,marker:"₹"},
  {code:"PHP",name:String.raw`philippine\s+pesos?`,sign:String.raw`₱`,marker:"₱"},
  {code:"THB",name:String.raw`(?:thai\s+)?baht`,sign:String.raw`฿`,marker:"฿"},
  {code:"IDR",name:String.raw`(?:indonesian\s+)?rupiah`,sign:String.raw`Rp`,marker:"Rp"},
  {code:"JPY",name:String.raw`(?:japanese\s+)?yen`,marker:"JPY "},
  {code:"CNY",name:String.raw`renminbi|chinese\s+yuan`,sign:"RMB",marker:"CNY "},
  {code:"CHF",name:String.raw`swiss\s+francs?`,marker:"CHF "},
];
/** Any other currency's code; it counts only where it stands as a unit (see otherCurrency). */
const OTHER_CODES="KRW|TWD|NTD|VND|AED|SAR|QAR|KWD|BHD|OMR|BND|MOP|SEK|NOK|DKK|ZAR|BRL|MXN|RUB|TRY|ILS|LKR|PKR|BDT|MMK|KHR|LAK|KES|NGN|GHS|EGP|PLN|CZK|HUF";
const letters=(sign:string)=>/^[A-Z]/.test(sign)?String.raw`(?<![A-Za-z])${sign}${/\$$/.test(sign)?"":"(?![A-Za-z])"}`:sign;
/** One currency as it is said in words: its name, code or sign, and either of the last two again in brackets. */
const SAID=CURRENCIES.map(({code,name,sign})=>{
  const one=String.raw`(?:\b(?:${name})\b|(?<![A-Za-z])${code}(?![A-Za-z$])${sign?`|${letters(sign)}`:""})`;
  return {code,one:String.raw`${one}(?:\s*\(\s*(?:${code}${sign?`|${sign}`:""})\s*\))?`};
});
const MONEY_NOUN=String.raw`(?:monetary\s+|benefit\s+|money\s+)?(?:amounts?|figures?|limits?|sums?(?:\s+(?:insured|assured))?|benefits?|values?)`;
const LINKS=String.raw`(?:\s+(?:in\s+this\s+(?:schedule|table|document|policy|certificate)|on\s+this\s+page|insured|assured|below|above|here|payable|are|is|shown|stated|expressed|quoted|given|denominated|listed))*`;
/** The words end there, or go on to say only whom or when each amount is for. */
const TAIL=String.raw`(?:(?:,|\s+[-–])?\s+(?:for\s+each|per|each)(?:\s+(?:insured|assured|person|persons|member|life|adult|child|policy|year|accident))+){0,2}\s*[).;]{0,2}\s*(?=$|[A-Z*])`;
const UNSETTLED=/\b(?:unless|otherwise|except|equivalent|elected|converted|conversion|exchange\s+rates?|local\s+currency|foreign\s+currency|other\s+currenc|currency\s+(?:of\s+(?:the|your)\s+(?:country|place)|options?)|currencies)\b/i;
/** A scale anywhere on the page: its plain figures may not be whole amounts. "S$1 million" is a figure, not a scale. */
const SCALED=/\bthousands?\b|['\u2019\u2018`]\s?000\b|\b000s\b|\$\s?000\b|\(\s*(?:000|k|m)\s*\)|\bmillions?\b|\bbillions?\b|\bin\s+k\b|\bx\s?1,?000\b|\bhundreds\b|\bmultiples?\s+of\b|\bin\s+units\s+of\b/i;
const FOREIGN_WORDS=/\b(?:shillings?|dirhams?|riyals?|rials?|dinars?|rand|kron[aeo]r?|zloty|dong|taka|kyat|naira|cedis?|rubles?|roubles?|pataca|ringgit|baht|rupiah|rupees?|pesos?|francs?|renminbi|yuan|yen|euros?|sterling)\b/i;

/** Whether the page prints or names a currency other than the one it states. A code counts where it stands as a unit:
 * beside a figure, after "in", alone in a cell, or in a bracket that does not abbreviate the words before it ("Coronary
 * artery disease (CAD)" names an illness). */
function otherCurrency(text:string,own:string):boolean{
  let rest=text;
  const mine=CURRENCIES.find(({code})=>code===own)!;
  rest=rest.replace(new RegExp(String.raw`\b(?:${mine.name})\b`,"gi")," ").replace(new RegExp(String.raw`(?<![A-Za-z])${own}(?![A-Za-z])${mine.sign?`|${letters(mine.sign)}`:""}`,"g")," ");
  if(FOREIGN_WORDS.test(rest))return true;
  if(CURRENCIES.some(({name})=>new RegExp(String.raw`\b(?:${name})\b`,"i").test(rest)))return true;
  if(/[A-Za-z]{1,3}\$|[€£¥₹₱฿₩₫₺₦₽₴₪]/.test(rest))return true;
  const codes=new RegExp(String.raw`(?<![A-Za-z])(?:${CURRENCIES.map(({code})=>code).join("|")}|${OTHER_CODES}|RMB|RM|Rp|Rs)(?![A-Za-z])\.?`,"g");
  for(const m of rest.matchAll(codes)){
    const before=rest.slice(0,m.index),after=rest.slice(m.index+m[0].length);
    if(/^\s?\d/.test(after)||/\d\s?$/.test(before)||/\b(?:in|limit|amount)\s+$/i.test(before))return true;
    if(/(?:^|[\t\n])\s*$/.test(before)&&/^\s*(?:$|[\t\n])/.test(after))return true;
    if(/\(\s*(?:in\s+)?$/.test(before)&&/^\s*\)/.test(after)){
      const words=before.replace(/\(\s*(?:in\s+)?$/,"").split(/[\t\n]/).pop()!.match(/[A-Za-z]+/g)??[];
      const code=m[0].replace(".","").toUpperCase();
      if(words.slice(-code.length).map(word=>word[0].toUpperCase()).join("")!==code)return true;
    }
  }
  return false;
}

export type SaidLine={text:string;cells:string[]};
/** For a page's lines: the sign to put before a bare figure of the table whose heading row is at `heading`, or null. */
export function saidCurrencyOf(lines:SaidLine[]):(heading:number)=>string|null{
  const flat=(line:SaidLine)=>line.cells.join("\t");
  const text=lines.map(flat).join("\n").normalize("NFKC");
  const unsettled=UNSETTLED.test(text)||SCALED.test(text.replace(/\d[\d,.]*\s*(?:thousand|million|billion)\b/gi," "));
  const none=()=>null;
  if(unsettled)return none;
  const found=(test:(one:string)=>boolean)=>{const codes=SAID.filter(({one})=>test(one)).map(({code})=>code);return codes.length===1?codes[0]:null;};
  const settled=new Map<string,string|null>();
  const sign=(code:string|null)=>{
    if(!code)return null;
    if(!settled.has(code))settled.set(code,otherCurrency(text,code)?null:CURRENCIES.find(currency=>currency.code===code)!.marker);
    return settled.get(code)!;
  };
  const prose=lines.filter(line=>line.cells.length<2).map(line=>line.text.replace(/\s+/g," ").trim()).join("\n");
  // The whole page: "All amounts are in S$" wherever it stands, or a currency field.
  const page=sign(found(one=>new RegExp(String.raw`\ball\s+${MONEY_NOUN}${LINKS}\s+in\s+${one}${TAIL}`,"im").test(prose)
    ||lines.some(line=>line.cells.some((cell,at)=>new RegExp(String.raw`^\s*(?:(?:policy|contract|plan|benefit)\s+)?currency\s*:?\s*${one}\s*$`,"i").test(`${cell} ${/currency\s*:?\s*$/i.test(cell)?line.cells[at+1]??"":""}`)))));
  if(page)return ()=>page;
  // One table: the title line straight above its heading row, by words or by a bracket at its end.
  return heading=>{
    let at=heading-1;
    while(at>=0&&!lines[at].text.trim())at--;
    if(at<0||lines[at].cells.length>1)return null;
    const title=lines[at].text.replace(/\s+/g," ").trim();
    if(/\b(?:premiums?|contributions?|charges|not)\b/i.test(title))return null;
    return sign(found(one=>new RegExp(String.raw`\b${MONEY_NOUN}${LINKS}\s+in\s+${one}${TAIL}$`,"i").test(title)||new RegExp(String.raw`\(\s*(?:in\s+)?${one}\s*\)$`,"i").test(title)));
  };
}
