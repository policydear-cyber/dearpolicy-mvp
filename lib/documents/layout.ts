/** Recovering the shape of a page, not just its words.
 *
 * Insurance documents are overwhelmingly benefit TABLES: a name, what it pays,
 * a limit. Joining PDF.js text items with spaces destroys that — a two-column
 * page interleaves into nonsense and "Simple fracture … 25% of S$5,000"
 * dissolves into prose that no extractor can tie back together.
 *
 * PDF.js already gives every item an x/y position. Keeping it costs nothing and
 * turns the same page into lines and cells, which is what a benefit schedule
 * actually is. Nothing here uses a model: it is geometry. */
export type TextItem = { text:string; x:number; y:number; w:number;
  /** The height of its letters, where the file gives it. */
  h?:number };
export type PageLine = { cells:string[]; text:string; y:number;
  /** Where each cell starts and ends on the page (geometry-built lines only). */
  xs?:number[]; xe?:number[];
  /** The cells of a table row placed in their columns, empty ones kept, so a
   * value always sits under its own column heading. */
  rawCells?:string[];
  /** A line that groups rows inside a table (markSections); the table goes on past it. */
  section?:boolean };
export type PageLayout = { text:string; lines:PageLine[] };

/** A column break is a vertical strip of the page with no text in it at all. */
export function columnBands(items:TextItem[],pageWidth:number,minimumGutter=26){
  const width=Number.isFinite(pageWidth)&&pageWidth>0?pageWidth:612;
  const bins=new Array(Math.max(1,Math.ceil(width/4))).fill(0);
  for(const item of items){
    const from=Math.max(0,Math.floor(item.x/4)),to=Math.min(bins.length-1,Math.floor((item.x+item.w)/4));
    for(let bin=from;bin<=to;bin++)bins[bin]++;
  }
  const gutters:number[]=[];let run=0;
  for(let bin=0;bin<bins.length;bin++){
    if(bins[bin]===0){run++;continue;}
    // Ignore the page margins: only a gap with text on BOTH sides is a column.
    if(run*4>=minimumGutter&&bin-run>6&&bin<bins.length-6)gutters.push((bin-run/2)*4);
    run=0;
  }
  const edges=[0,...gutters,width];
  return edges.slice(0,-1).map((left,index)=>({left,right:edges[index+1]}));
}
/** Items sharing a baseline form a line; a wide horizontal gap starts a new cell. */
export function lineFrom(items:TextItem[],cellGap=10):PageLine{
  const ordered=[...items].sort((a,b)=>a.x-b.x);
  const cells:string[]=[],xs:number[]=[],xe:number[]=[];let current="",cursor:number|null=null,start=0;
  for(const item of ordered){
    const piece=item.text.trim();
    if(!piece){cursor=item.x+item.w;continue;}
    // Two figures printed side by side with no gap ("50,000.00" "50,000.00") are two cells, never one glued number
    // "50,000.0050,000.00": a complete decimal amount followed by another digit starts a new cell (a household's new
    // documents, 24 Oct: Prudential schedules).
    const glued=cursor!==null&&/(?:\d\.\d{2}|\d,\d{3})$/.test(current)&&/^[\d(]/.test(piece);
    if(cursor!==null&&(item.x-cursor>cellGap||glued)){if(current.trim()){cells.push(current.trim());xs.push(start);xe.push(cursor);}current="";}
    else if(cursor!==null&&item.x-cursor>1.2&&current)current+=" ";
    if(!current)start=item.x;
    current+=piece;cursor=item.x+item.w;
  }
  if(current.trim()){cells.push(current.trim());xs.push(start);xe.push(cursor??start);}
  return {cells,text:cells.join("\t"),y:ordered[0]?.y??0,xs,xe};
}

/** Tables whose cells wrap onto several printed lines.
 *
 * A schedule cell like "Surgical benefits (including day surgery)" wraps to
 * "Surgical benefits (including day" / "surgery)", and the wrapped half of
 * every cell in that row sits on the next printed line. Read line by line
 * the row falls apart into fragments and each value lands in the wrong
 * column. Here a table is recognised by its column starts (a line of three
 * or more cells, and the lines beneath whose every cell starts under one of
 * those columns and stays inside it); lines of one table row are joined back
 * by their spacing (the lines of one row are closer together than two rows);
 * and every row is emitted with its cells in their columns, empty cells kept
 * as empty tab-separated slots. Pure geometry. */
const COLUMN_TOLERANCE=4;
function columnOf(x:number,cols:number[]){
  let best=-1,distance=Infinity;
  cols.forEach((col,index)=>{const d=Math.abs(col-x);if(d<distance){distance=d;best=index;}});
  return distance<=COLUMN_TOLERANCE?best:-1;
}
function fitsColumns(line:PageLine,cols:number[]){
  if(!line.xs||!line.xe||!line.cells.length)return false;
  const used=new Set<number>();
  for(let i=0;i<line.cells.length;i++){
    const col=columnOf(line.xs[i],cols);
    if(col<0||used.has(col))return false;
    used.add(col);
    // A cell running past the start of the next column is prose, not a cell.
    if(col+1<cols.length&&line.xe[i]>cols[col+1]+1)return false;
  }
  return true;
}
function joinWrapped(a:string,b:string){
  if(!a)return b;if(!b)return a;
  // "Sectio" + "n": a word the column was too narrow for.
  if(/[A-Za-z]$/.test(a)&&/^[a-z]{1,3}$/.test(b))return a+b;
  return a+" "+b;
}
function slotted(cells:string[]):PageLine{
  const rawCells=cells.map(c=>c.trim());
  const kept=rawCells.filter(Boolean);
  return {cells:kept,rawCells,text:rawCells.join("\t").replace(/\t+$/,""),y:0};
}
/** A cell that stops mid-phrase: the line under it finishes it. */
const UNFINISHED_END=/(?:\b(?:for|of|in|any|per|to|and|or|the|a|an|at|by|with|up to|each|every)|,)\s*$/i;
export function assembleTables(lines:PageLine[]):PageLine[]{
  const out:PageLine[]=[];
  let i=0;
  while(i<lines.length){
    const head=lines[i];
    if(!head.xs||head.cells.length<3){out.push(head);i++;continue;}
    const cols=head.xs.slice();
    const block=[head];let j=i+1;
    while(j<lines.length&&fitsColumns(lines[j],cols)){block.push(lines[j]);j++;}
    if(block.length<2){out.push(head);i++;continue;}
    const gaps=block.slice(1).map((line,k)=>block[k].y-line.y).filter(gap=>gap>0);
    const smallest=gaps.length?Math.min(...gaps):0,largest=gaps.length?Math.max(...gaps):0;
    // Joining needs two kinds of spacing: within a row and between rows.
    const wraps=smallest>0&&largest>smallest*1.25;
    let current:string[]|null=null,currentY=0,lastY=0;
    const flush=()=>{if(current){const line=slotted(current);line.y=currentY;out.push(line);}current=null;};
    for(const line of block){
      const cells=new Array(cols.length).fill("");
      line.cells.forEach((cell,index)=>{const col=columnOf(line.xs![index],cols);cells[col]=joinWrapped(cells[col],cell);});
      // A wrapped line carries on a row: it fills only some of the columns, or the row so far does. A line that fills
      // every column under a row that already does is the next row, however close it sits: two tables set one under
      // the other have the same two spacings (between rows, between tables) as a table of wrapped rows, and each
      // table was read as one row ("Benefit Death Total and permanent disability | Plan A S$100,000 S$100,000").
      // Unless every cell after the first plainly runs on from the one above: it starts with a connecting word, a
      // lower-case word or an opening bracket ("up to 30 days", "per policy year", "(Class B1 ward)"), or the cell above
      // it stops unfinished ("S$100 a day for", "S$500 in any", a trailing comma). Then the whole row wrapped, and its
      // limit stays with its amount (Critic 2 on #1396).
      // A line that names a row and brings an amount of its own, under a row that fills every column, is the next row
      // too, with a cell left empty or not ("TPD | S$100,000 | ").
      const full=(row:string[])=>row.every(cell=>cell);
      const runsOn=(row:string[],above:string[])=>row.slice(1).every((cell,k)=>!cell||CONNECTOR_START.test(cell)||/^[\p{Ll}(\[]/u.test(cell.trim())||UNFINISHED_END.test(above[k+1]??""));
      // A line that fills every column is the next row when the row above does too, or when the row above already has
      // an amount and this line brings one for every plan ("Dental | | S$900" then "Optical | S$100 | S$300": joined,
      // Optical's S$100 stood under a name starting with Dental). A line that leaves a plan empty is the next row only
      // when its first cell starts a name of its own: not lower-case, and not under a name that stops unfinished
      // ("Accidental death, or" over "disablement | S$5,000 funeral") (Critic 2, second pass).
      const amount=(cell:string)=>!!cell&&isValueCell(cell);
      const ownName=!!cells[0]&&!/^\p{Ll}/u.test(cells[0].trim())&&!UNFINISHED_END.test(current?.[0]??"");
      // Blocks set side by side, each label printed above its value ("Insured name | Insured name | Insured name" over
      // "Aaron Lim | Bella Koh | Chandra Raj"): the line above says the same thing in every column, so the line under
      // it holds its values and stays in its cells (Test engineer on #1396).
      const labelsAbove=!!current&&current.length>=2&&current.every(cell=>cell&&cell.trim().toLowerCase()===current![0].trim().toLowerCase());
      // Two lines that fill the same columns, the lower with a name of its own and a figure in every other cell, are two
      // rows, whether or not they fill the block: a table set close under a wider grid of details is narrower than it,
      // and all its lines were read as one row ("Benefit Dental Surgery | Plan A S$500 S$60,000"; Test engineer 2).
      const figure=(cell:string)=>amount(cell)||/^(?:\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?$/.test(cell.trim())||WORDED_VALUE.test(cell.trim());
      const sameShape=!!current&&ownName&&cells.filter(Boolean).length>=2&&cells.every((cell,col)=>!!cell===!!current![col])&&cells.slice(1).every(cell=>!cell||figure(cell))&&cells.slice(1).some(cell=>/\d/.test(cell));
      // Only under a line that is complete: a heading, or a row whose every value is whole. "Accidental death | Not
      // exceeding", "| SGD", "| S$100,000 /" or "| S$300 per day, maximum" goes on in the line under it (Critic 2).
      const whole=(cell:string)=>figure(cell)&&!/(?:[\/\-\u2013\u2014:,;+&(]|\b(?:x|or|and|to|of|max(?:imum)?|min(?:imum)?|up|plus|per|a|the|for|in))\s*$/i.test(cell);
      const headingLine=(row:string[])=>(LABEL_HEADING.test(row[0].trim())||TIME_HEADING.test(row[0].trim())||PAYMENT_DATE_HEADING.test(row[0].trim()))
        &&row.slice(1).every(cell=>!cell||(!/\d{2}/.test(cell)&&!/[:,]\s*$/.test(cell)));
      const closed=sameShape&&(headingLine(current!)||current!.slice(1).every(cell=>!cell||whole(cell)));
      const nextRow=!!current&&!!cells[0]&&!labelsAbove&&!runsOn(cells,current)&&(closed||(full(cells)
        ?full(current)||(current.slice(1).some(amount)&&cells.slice(1).every(amount))
        :full(current)&&ownName&&cells.slice(1).some(amount)));
      if(current&&wraps&&lastY-line.y<=smallest*1.15&&!nextRow){
        cells.forEach((cell,col)=>{if(cell)current![col]=joinWrapped(current![col],cell);});
      }else{flush();current=cells;currentY=line.y;}
      lastY=line.y;
    }
    flush();
    i=j;
  }
  return out;
}
/** A label/amount table with nothing spanning the page ("Fracture of arm" …
 * "S$1,000") has an empty vertical strip between its columns, exactly like a
 * two-column page. Read as two columns, every label was separated from its
 * amount and the whole schedule was lost. Two neighbouring bands are one
 * table when the right band is mostly amount cells that sit on the same
 * baselines as lines in the left band. */
function mergeTableBands(bands:{left:number;right:number}[],items:TextItem[]){
  const out=[...bands];
  const baselines=(band:{left:number;right:number})=>{
    const rows=new Map<number,TextItem[]>();
    for(const item of items){
      const middle=item.x+item.w/2;
      if(middle<band.left||middle>=band.right)continue;
      const key=Math.round(item.y/4)*4;
      rows.set(key,[...(rows.get(key)??[]),item]);
    }
    return rows;
  };
  // The label column may not be the band immediately to the left: a stray
  // item (a centred page number) can open a narrow band in between. The
  // amounts band joins the nearest band to its left whose lines it sits on,
  // taking in anything between them.
  for(let i=1;i<out.length;){
    const right=baselines(out[i]);
    // A note number beside a figure ("150 (1)") leaves it a figure (raised-marks.ts).
    const rightLines=[...right.entries()].map(([y,row])=>({y,text:withoutNote(lineFrom(row).cells.join(" "))}));
    const valueLines=rightLines.filter(line=>isValueCell(line.text));
    // A short table ("Death benefit  US$350,000" / "Terminal illness benefit
    // Advance of the death benefit") has too few amounts to go by: it is
    // still a table when every right-hand cell is short and sits beside a
    // label. Two columns of prose have long lines.
    const shortCells=rightLines.length>0&&rightLines.every(line=>line.text.length<=32);
    let merged=false;
    // A "label :" / value form ("Policy Number:" beside "63639755", "Basic Plan:" beside "PruFlexiCash Protection Plus (7th
    // Series)"): its values can be long names, but each sits on the baseline of a label that ends with a colon
    // (a household's new documents, 24 Oct: Prudential schedules read with every label first, then every value).
    for(let j=i-1;j>=0&&!merged;j--){
      const left=baselines(out[j]);
      const labels=[...left.entries()].map(([y,row])=>({y,text:lineFrom(row).cells.join(" ")}));
      const colon=labels.filter(line=>/:\s*$/.test(line.text));
      const besideColon=(line:{y:number})=>[line.y,line.y-4,line.y+4].some(y=>colon.some(c=>c.y===y));
      if(colon.length>=3&&colon.length/labels.length>=0.6&&rightLines.length>=2&&rightLines.filter(besideColon).length/rightLines.length>=0.8){
        out.splice(j,i-j+1,{left:out[j].left,right:out[i].right});i=j+1;merged=true;
      }
      break;
    }
    if(merged)continue;
    if((valueLines.length>=1||shortCells&&rightLines.length>=2)&&(valueLines.length>=2&&valueLines.length/rightLines.length>=0.6||shortCells)){
      for(let j=i-1;j>=0;j--){
        const left=baselines(out[j]);
        const beside=(line:{y:number})=>left.has(line.y)||left.has(line.y-4)||left.has(line.y+4);
        // Only the amounts need a label beside them; a stray page number in
        // the same band does not. A short-cell table needs every cell beside one.
        // Lines above or below the whole label column (a page number in the
        // footer) are not cells of the table.
        const ys=[...left.keys()],top=Math.max(...ys)+4,bottom=Math.min(...ys)-4;
        const within=rightLines.filter(line=>line.y<=top&&line.y>=bottom);
        // Round 10: a further column of a table whose first columns are already
        // read as one ("Maximum" / "30 days per admission" / "-") prints no
        // amounts, but every one of its short cells sits beside a row of that
        // table (a line of two or more cells). Read apart, those cells landed at
        // the bottom of the page, cut off from their rows.
        const tableRowBeside=(line:{y:number})=>[line.y,line.y-4,line.y+4].some(y=>{const row=left.get(y);return !!row&&lineFrom(row).cells.length>=2;});
        const aligned=valueLines.length>=2&&valueLines.length/rightLines.length>=0.6
          ?valueLines.filter(beside).length/valueLines.length>=0.8
          :within.length>0&&within.some(line=>isValueCell(line.text))&&within.every(beside)
            ||(shortCells&&within.length>=2&&within.length===rightLines.length&&within.every(tableRowBeside))
            // ...or a column of bare figures and dashes ("Qty" 6, 1, -; "Amount (S$)" 4,830.00), each
            // beside a label: an itemised bill or statement whose amounts print no currency of their own.
            ||(shortCells&&within.length>=3&&within.length===rightLines.length&&within.every(beside)
              &&within.filter(line=>/^(?:[\d][\d,]*(?:\.\d+)?%?|[-–—])$/.test(line.text.trim())).length>=Math.max(2,Math.ceil((within.length-1)*0.75)))
            // ...or a schedule's value columns of bare figures ("100,000.00 100,000.00" under "Sum Assured" / "Premium"),
            // each line beside a label: read apart, every label came before every value (a household's new documents, 24 Oct).
            ||(within.length>=2&&within.length===rightLines.length&&within.every(beside)
              &&within.filter(line=>/^(?:(?:[\d][\d,]*\.\d{2}|\d{1,3}(?:,\d{3})+|[-–—])(?:\s+|$))+$/.test(line.text.trim())).length>=Math.max(2,Math.ceil(within.length*0.75)));
        if(aligned){out.splice(j,i-j+1,{left:out[j].left,right:out[i].right});i=j+1;merged=true;break;}
      }
    }
    if(!merged)i++;
  }
  return out;
}
export function renderPageLayout(items:TextItem[],pageWidth:number):PageLayout{
  const usable=withoutRaisedMarks(withoutSpacedLetters(items.filter(item=>item.text.trim().length>0)));
  if(!usable.length)return {text:"",lines:[]};
  const lines:PageLine[]=[];
  // Read each column top to bottom before moving right, the way a person does.
  for(const band of mergeTableBands(columnBands(usable,pageWidth),usable)){
    const inBand=usable.filter(item=>{
      const middle=item.x+item.w/2;
      return middle>=band.left&&middle<band.right;
    });
    if(!inBand.length)continue;
    const byBaseline=new Map<number,TextItem[]>();
    for(const item of inBand){
      const key=Math.round(item.y/4)*4;
      if(!byBaseline.has(key))byBaseline.set(key,[]);
      byBaseline.get(key)!.push(item);
    }
    const bandLines:PageLine[]=[];
    for(const row of levelRows([...byBaseline.entries()].sort((a,b)=>b[0]-a[0]).map(([,row])=>row))){
      const line=lineFrom(row);
      if(line.cells.length)bandLines.push(line);
    }
    lines.push(...assembleTables(cardsAsRows(bandLines)));
  }
  // Tabs and newlines survive into storage, so table rows can be recovered
  // later by splitting. Quote matching normalises whitespace, so every existing
  // exact-quote check keeps working against this text.
  return {text:lines.map(line=>line.text).join("\n"),lines};
}
import { MORE_CURRENCY_CODES, MORE_CURRENCY_SIGNS } from "@/lib/format/currency";
import { WORDED_SHARE_CELL } from "@/lib/policies/word-fractions";
import { SAID_APPLIES, SAID_COST_HEAD, SAID_NOT_MONEY_COLUMN, SAID_PLAN_COLUMN, saidHead, saidLabelPrices, saidMoneyHead } from "@/lib/documents/priced-label";
import { cardsAsRows } from "@/lib/documents/card-grid";
import { saidCurrencyOf } from "@/lib/documents/said-currency";
import { levelRows, withoutNote, withoutRaisedMarks, withoutSpacedLetters } from "@/lib/documents/raised-marks";
/** A printed currency marker in front of an amount: a dollar sign with its
 * country prefix (S$, US$, HK$, A$ …), an ISO code (SGD, USD, EUR …), RM, € or
 * £. Only "S$"-style cells used to count, so a travel schedule printing
 * "US$250,000" or "USD 500,000" lost those rows without a trace. */
export const CURRENCY_MARKER=String.raw`(?:(?:US|S|SG|A|AU|HK|NZ|C|CA)?\$|(?<![A-Za-z])(?:SGD|USD|EUR|GBP|AUD|HKD|MYR|NZD|CAD|JPY|CNY|CHF|IDR|INR|PHP|THB|RM|(?:Rp|Rs)\.?|${MORE_CURRENCY_CODES})(?![A-Za-z])|${MORE_CURRENCY_SIGNS}|€|£|¥|₹|₱|฿)`;
const AMOUNT=new RegExp(String.raw`(?:${CURRENCY_MARKER}\s?[\d,]+(?:\.\d{1,2})?|\d{1,3}(?:\.\d+)?\s?%)`);
const VALUE_START=new RegExp(String.raw`^(?:${CURRENCY_MARKER}\s?\d|\d)`);
/** Limits are rarely bare figures. "Up to S$500 per incident" and "25% of the
 * Sum Insured" are both value cells; a paragraph that happens to mention a
 * dollar figure is not. Length is what separates a cell from prose. */
/** "150 per day": a rate whose currency the document does not print. */
const BARE_RATE=/^\d[\d,]*(?:\.\d{1,2})?\s*(?:per|\/|a)\s*(?:day|night|week|month|year)\b/i;
export function isValueCell(cell:string){
  if(cell.length<=80&&BARE_RATE.test(cell))return true;
  // "One twelfth of Sum Insured": a share printed in words is the row's amount, on a closed list of fractions.
  if(WORDED_SHARE_CELL.test(cell.replace(/\s+/g," ").trim()))return true;
  if(!AMOUNT.test(cell)||cell.length>80)return false;
  // "As charged, up to RM 30,000": a reimbursement with its cap is an amount cell (stored as as-charged, never a formula).
  return VALUE_START.test(cell)||/^(?:up to|max(?:imum)?|not exceed(?:ing)?|limited to|per|from|as charged)\b/i.test(cell);
}
export type BenefitRow={label:string;value:string;line:string;
  /** Where this row sits in the page's lines, so a heading above it (for
   * example "Compensation (% of S$5,000)") can be applied to it and not to a
   * different table further down the same page. */
  index:number;
  /** In a table with several value columns, the heading of the column this
   * value is in: the plan tier, ward class or person class it applies to
   * ("Plan A", "Private hospital", "Child"). Null for a single-value row. */
  tier?:string|null;
  /** True when the row came from a column-aware table read. */
  fromTable?:boolean};
/** A benefit-schedule row: a label cell, then a cell that starts with money or
 * a percentage. Deterministic, and wrong far less often than prose matching. */
/** A sub-row of a numbered benefit: "(b) Whole eye" under "2. Permanent Total
 * Loss of". On the page the parent is obvious to the eye; in a flat list of
 * rows it is lost, and "(b) Whole eye" is not something a person can check. */
const SUB_ROW=/^\(?([a-z])\)\s+/i;
function parentStem(label:string){
  // "2. Permanent Total Loss of (a) Sight in at least one eye" -> the part
  // before the first marker, kept only when it is a numbered heading.
  if(!/^\d+[.)]/.test(label))return null;
  const marker=label.search(/\(?[a-z]\)\s/i);
  if(marker<1)return null;
  const stem=label.slice(0,marker).replace(/\s+/g," ").trim();
  return stem.length>=6&&stem.length<=90?stem:null;
}
/** A label that names nothing: "35-39", "34 and below", "45". These are the
 * left column of a PREMIUM rate table, not a benefit schedule, and the shapes
 * are close enough that a parser reading one as the other would put
 * "35-39 pays S$30.00" in front of the user as if it were cover. */
const NOT_A_BENEFIT_LABEL=[
  /^\d{1,3}\s*(?:[-–—]|to)\s*\d{1,3}$/,
  /^(?:ages?d?\s*)?\d{1,3}\s*(?:years?(?:\s*old)?\s*)?(?:and|or)?\s*(?:below|above|under|over|younger|older)$/i,
  /^\d{1,3}(?:\s*years?(?:\s*old)?)?$/i,
];
/** "Standard MediShield Life premium  $637.00" is money the household PAYS.
 * Read as cover it would appear on the schedule as a benefit worth S$637. A
 * waiver or a refund of premium, on the other hand, really is a benefit. */
const PREMIUM_LABEL=/\bpremiums?\b/i,PREMIUM_BENEFIT=/\b(?:waiv\w+|refund\w*|return of premium|benefit)\b/i;
/** Money the person bears before the insurer pays: never a benefit. */
const COST_SHARING=/\b(?:deductible|co-?insurance|co-?payment|excess|pro-?ration)\b/i;
function namesABenefit(label:string){
  if(PREMIUM_LABEL.test(label)&&!PREMIUM_BENEFIT.test(label))return false;
  if(PAYMENT_LABEL.test(label))return false;
  if(COST_SHARING.test(label))return false;
  // A bare year is a real label — a payout that steps up each year is printed
  // exactly that way — so only the age-band shapes are excluded.
  return !NOT_A_BENEFIT_LABEL.some(pattern=>pattern.test(label.trim()));
}
/** A benefit name that runs onto the next line. "4. Loss of arm (at shoulder,
 * between shoulder and elbow,  100%" continues "at elbow, between elbow and
 * wrist)" — and a label cut off mid-phrase is not something a person can check
 * against their policy. Only a line with no amount of its own, that clearly
 * continues the one above, is pulled in. */
const UNFINISHED=/[,&]$|\b(?:and|or|of|to|the|in|for|with|upon|between|from|at|due|untuk|dan|atau|bagi|dari|daripada|kepada|dengan|pada|akibat)$/i;
/** A row whose cells wrapped onto the next line, quoted cell by cell: the name, then the amount, each in the document's
 * own words. Quoting the two printed lines as they run ("up to maximum Coronary Artery of S$25,000") would put the
 * name in the middle of the amount. */
function wrappedLine(label:string,value:string){return label+"\t"+value.trim();}
/** An amount cell that stops on the words leading into its cap or its second half: "up to maximum", "subject to a
 * maximum", "up to", "or". The rest of the amount is on the next line. */
const VALUE_UNFINISHED=/\b(?:of|to|up\s+to|maximum|max\.?|limit\s+of|limited\s+to|not\s+exceeding|subject\s+to|sehingga(?:\s+maksimum)?|maksimum|hingga)$/i;
/** The rest of an amount on its own: a bare sum ("£10,000", "RM20,000") or words that cannot start an amount ("of S$25,000"). */
const AMOUNT_REST=/^(?:[a-z]|(?:[A-Z]{1,3}\s?)?[$£€¥₹]?\s?\d[\d,.]*(?:\s?(?:k|m|million|thousand))?$|(?:S\$|RM|HK\$|US\$|A\$|Rp|Rs\.?|£|€|¥|₹)\s?\d[\d,.]*$)/u;
/** A line printed as a row of its own: a name in the left cell and an amount in the right one. */
function labelAmountRow(line:PageLine|undefined){
  if(!line||line.cells.length!==2)return false;
  const left=line.cells[0]?.trim()??"",right=line.cells[1]?.trim()??"";
  return !!left&&!AMOUNT.test(left)&&AMOUNT.test(right);
}
/** A cap opener in the name's column: at the end of the cell ("Ears, up to"), or at its start with a number after it
 * ("Maximum 30 days per year"). A name such as "Maximum lifetime limit" is a row of its own. */
const CAP_LEFT_END=/(?:^|[\s,;:])(?:up to|max(?:imum)?(?: of)?|limited to|not exceed(?:ing)?|capped at|subject to(?: a)?(?: maximum| limit)?(?: of)?)$/i;
const CAP_LEFT_START=/^(?:up to|max(?:imum)?|limited to|not exceed(?:ing)?|capped at)(?:\s+of)?\s+\d/i;
function withContinuation(label:string,lines:PageLine[],index:number,value=""){
  let text=label,valueSuffix="",valueLine:string|null=null,consumed:number|null=null;
  for(let next=index+1;next<lines.length&&next<=index+2;next++){
    const line=lines[next];
    // The amount stops mid-phrase and the line below prints the rest of it in the amount's column, even when that rest
    // reads as an amount on its own ("Hearing Loss in | 15% of the Sum Insured, up to" / "One Ear | £10,000").
    // Only when the line below cannot be a row of its own (TE pr234 D1): the name above stops mid-phrase or the left
    // cell runs on in lower case, and the right cell is only the rest of the amount, never a new amount ("S$200 per day").
    const left=line.cells[0]?.trim()??"",right=line.cells[1]?.trim()??"";
    const dangling=next===index+1&&VALUE_UNFINISHED.test(value.trim())&&line.cells.length===2&&AMOUNT.test(right)&&!AMOUNT.test(left)
      &&!/^(?:\(?[a-z0-9]{1,3}[.)]|\d)/i.test(left)&&(UNFINISHED.test(text)||/^[a-z]/.test(left))&&AMOUNT_REST.test(right)
      // A bare sum ("S$20,000") reads as a row of its own when another name | amount row follows it ("Both Ears |
      // S$20,000" / "One Ear | S$10,000" is a list under the name above, not the rest of its amount): left unjoined.
      // Only words that cannot start an amount ("of S$25,000") finish the amount above whatever follows (Critic H1).
      &&(/^[a-z]/.test(right)||!labelAmountRow(lines[next+1]));
    // A cap printed on the line below in the name's column belongs to the row above, never a benefit of its own with the
    // cap as its amount (TE #342: "Hearing loss in both | 50% of the Sum Insured" / "Ears, up to | RM 100,000";
    // "Hospital cash | RM 100 per day" / "Maximum 30 days per year | RM 3,000"): a left cell that ends in a cap opener,
    // or starts with one followed by a number, finishes the row above, its words before the opener finishing the name.
    if(next===index+1&&line.cells.length===2&&AMOUNT.test(right)&&!AMOUNT.test(left)){
      const ends=left.match(CAP_LEFT_END),starts=CAP_LEFT_START.test(left);
      if(ends||starts){
        const head=starts?"":left.slice(0,ends!.index).replace(/[,;:\s]+$/,"");
        if(head)text=text+" "+head;
        valueLine=line.text;consumed=next;valueSuffix=" "+(starts?left:ends![0].trim())+" "+right;
        break;
      }
    }
    // "15% of Sum Insured or" / "up to S$50,000, whichever is lesser": an amount that stops on "or" or "and" goes on in
    // the line below when that line is only the rest of it, one cell in lower case with an amount ("up to …", "or …").
    // Left apart, the row was stored as half a rule ("15% of Sum Insured or") and shown as not readable.
    const restOfChoice=next===index+1&&/\b(?:or|and)$/i.test(value.trim())&&line.cells.length===1&&/^[a-z]/.test(left)
      &&AMOUNT.test(left)&&left.length<=70;
    if(restOfChoice){valueLine=line.text;consumed=next;valueSuffix=" "+left.replace(/\s+/g," ");break;}
    if(line.cells.some(isValueCell)&&!dangling)break;
    const piece=line.cells.join(" ").replace(/\s+/g," ").trim();
    // "th" printed on a line of its own is the raised end of an ordinal in the row below ("from the 11<sup>th</sup> day"),
    // never part of a name: a name ending in it no longer matches its own quoted row.
    if(/^\p{L}{1,2}$/u.test(piece))break;
    if(!piece||piece.length>70||/^\d+[.)]/.test(piece))break;
    // "15% of Sum Insured or" / "up to S$50,000, whichever is lesser": the
    // second line finishes the AMOUNT, not the name. Reading it as part of the
    // name would leave a half-stated rule looking complete.
    // The line is printed with the rest of the row, so it is quoted with it: half a rule quoted is a wrong rule.
    // In a two-column row both cells wrap ("Angioplasty … for | … up to maximum" / "Coronary Artery | of S$25,000"):
    // the left cell finishes the name and the right one the amount, never one run into the other.
    if(AMOUNT.test(piece)||/whichever/i.test(piece)){
      valueLine=line.text;consumed=next;
      const cells=line.cells.map(cell=>cell.replace(/\s+/g," ").trim()).filter(Boolean);
      if(cells.length===2&&UNFINISHED.test(text)&&!AMOUNT.test(cells[0])&&text.length+cells[0].length+1<=140){text=text+" "+cells[0];valueSuffix=" "+cells[1];}
      else valueSuffix=" "+piece;
      break;
    }
    // Either this line opened mid-phrase, or the next one starts mid-phrase.
    // A short or code-like label is never extended by the line below it: on a
    // two-column page that line belongs to the other column.
    if(!UNFINISHED.test(text)&&text.length<8)break;
    if(!UNFINISHED.test(text)&&!/^[a-z]/.test(piece)&&!/\)$/.test(piece))break;
    // "Terminal age | Seventy (70)" under a finished name is a row of its own (a name and its own cell), never the rest
    // of the name above.
    if(!UNFINISHED.test(text)&&line.cells.length>=2&&/^\p{Lu}/u.test(line.cells[0]))break;
    if(text.length+piece.length+1>140)break;
    text=text+" "+piece;
  }
  return {label:text,valueSuffix,valueLine,consumed};
}
/** Some tables of percentages are not benefit schedules at all. A pro-ration
 * factor says how a bill is scaled before a claim is computed; "Class B1 34%"
 * is not cover and must never appear as cover. */
const NOT_A_BENEFIT_TABLE=/pro-?ration factor|premium rate|schedule of premiums|premium table/i;
const NEW_TABLE=/^table\s+[a-z][:.]/i;
/** A premium table ends only on a positive signal (Coordinator and Critic #347): a line that is a recognised
 * benefit-schedule heading and nothing else -- "Disability Benefit Schedule", "Schedule of Benefits", "Table of
 * Benefits", "Summary of Benefits", "Benefits Table". A cover name ("• Hospital Cover", "• Critical Illness Benefit",
 * "▪ Basic Benefits") is not one: premium tables are grouped under cover names. The heading must name a schedule,
 * table or summary of benefits, carry no figure and no premium, rate, charge, cost, rider or guarantee word. And the
 * first row under it must not be an age or band row ("Age 30 to 39", "Under 26", "26 to 30"), which is a premium
 * row whatever the heading says. Anything else stays in the premium table and fails closed. */
const BULLET=/^[\u2022\u25aa\u25cf\u25e6\u2023\u2043]\s*/u;
const SCHEDULE_HEADING=/^(?:[a-z&'’\/-]+\s+){0,4}(?:benefits?\s+(?:schedule|table|summary)|(?:schedule|table|summary)\s+of\s+benefits)$/i;
const BAND_ROW=/^(?:(?:age|ages|aged|anb|alb|age next birthday|band|class|tier)\b|under\s+\d|below\s+\d|up to age\b|\d{1,3}\s*(?:to|-|–|and)\s*\d{1,3}\b|\d{1,3}\s*(?:and|or)\s+(?:above|over|below|under)\b)/i;
function startsBenefitSchedule(line:PageLine){
  const cells=line.cells.map(cell=>cell.replace(BULLET,"").trim()).filter(Boolean);
  if(cells.length!==1)return false;
  const heading=cells[0].replace(/[:.]$/,"").replace(/\s+/g," ").trim();
  if(!heading||heading.length>60||/\d/.test(heading))return false;
  if(/\b(?:premiums?|rates?|charges?|costs?|prices?|fees?|loadings?|discounts?|riders?|guaranteed|payable by|you pay)\b/i.test(heading))return false;
  return SCHEDULE_HEADING.test(heading);
}
/** The first line after `from` that carries a value: an age or band row means the premium table goes on. */
function firstValueRowIsBand(lines:PageLine[],from:number){
  for(let i=from+1;i<lines.length;i++){
    const line=lines[i];
    if(line.cells.length<2||!line.cells.some(isValueCell))continue;
    return BAND_ROW.test(line.cells[0].replace(BULLET,"").trim());
  }
  return false;
}
/** A band in a burns table -- "Equals to or greater than 10% but less than 15%".
 * The percentage in the row is a percentage of the BODY; the percentage beside
 * it is the payout. Read on its own the row means nothing, which is why the
 * label above it has to be carried down. */
const BURN_BAND=/\bequals? to or greater than\b/i;
/** "Third Degree Burns", "Second Degree Burns": a heading with no amount that
 * changes what every band under it pays. Deliberately narrow -- a page is full
 * of lines with no amount ("Area", "Compensation", "(% of Sum Insured)"), and
 * only this one decides a payout. */
const BURN_SECTION=/^(?:first|second|third|1st|2nd|3rd)[\s-]+degree\s+burns?$/i;
// ---------------------------------------------------------------------------
// Column-aware tables
// ---------------------------------------------------------------------------
/** A column that numbers rows ("Section", "Item", "No."), never a label. */
const ROW_NUMBER_HEADING=/^(?:section|item|no\.?|s\/?n|#|clause|ref\.?)$/i;
/** A column of footnote references, never a value. */
const NOTES_HEADING=/^(?:notes?|remarks?|footnotes?)$/i;
/** Cells a benefit table prints instead of an amount. */
export const WORDED_VALUE=/^(?:as\s+charged|not\s+covered|not\s+applicable|unlimited|covered\s+in\s+full|no\s+cap|nil|n\/?a|included|extended)(?![\p{L}\p{N}])/iu;
function valueLike(cell:string){return isValueCell(cell)||WORDED_VALUE.test(cell.trim())||/^(?:up to|you pay|co-?payment|reimbursed|per scale)\b/i.test(cell.trim())||AMOUNT.test(cell);}
/** Payments the household makes, printed in schedules and notices. Never a
 * benefit, in a table or out of one. */
const PAYMENT_LABEL=/\b(?:medisave|cash\s+payable|payable\s+(?:in|by|from|with)\s+(?:cash|medisave|cpf|giro|card)|amount\s+(?:due|payable)|total\s+(?:cash\s+)?(?:payable|due)|payment\s+(?:due|mode|date)|giro|premium\s+payable|(?:policy|premium)\s+loans?(?!\s+(?:cover|protection|benefit|waiver)))\b|^\s*less\s*:/i;
const REPLACED_COLUMN=/^(?:before|old|previous|original|existing|current|from)(?:\s+(?:amount|value|sum assured|cover|premium))?$/i;
const AMENDED_COLUMN=/^(?:after|new|revised|amended|altered|updated|to)(?:\s+(?:amount|value|sum assured|cover|premium))?$/i;
const COST_SHARING_LABEL=/\b(?:deductibles?|co-?insurance|co-?pay(?:ment)?(?:\s+cap)?|pro-?ration(?: factor)?)\b/i;
const TWO_COLUMN_LABEL=/^(?:benefits?|items?|features?|description|cover(?:age)?|particulars|benefit\s*\(.*\))$/i;
const TWO_COLUMN_VALUE=/^(?:limits?|amounts?|benefits?|sum (?:insured|assured)|values?|details?|coverage|maximum(?: limit)?|limit of liability|what we pay)$/i;
/** Headings of a column of benefit NAMES. A person's name, a plan, a tier or a value heading never is one. */
const LABEL_HEADING=/^(?:(?:type\s+of\s+)?benefits?(?:\s+(?:type|name|description|details))?|(?:schedule|table|summary)\s+of\s+benefits|items?|features?|descriptions?|cover(?:age)?(?:\s+type)?|type\s+of\s+cover(?:age)?|particulars|benefit\s*\(.*\))$/i;
/** A second table printed straight under the first, with no line between them ("Benefit | Plan A | Plan B" and its
 * rows, then "Insured person | Cover | Sum insured" and its rows). Read as rows of the first table, each person's sum
 * insured took a plan name that is printed nowhere near it. The line at `at` heads a new table when it reads as a
 * heading (three or more cells, no value) and either repeats the first heading's label cell, or a column changes kind
 * under it (amounts above and words below, or the reverse) and it is worded as a heading. A dash, an empty cell and a row of words
 * alone ("Ward type | Private | Class A") change nothing, so the table goes on. */
/** Headings a second table opens with. A column of benefit names is headed so by itself: no row is called "Benefit". */
const NEXT_TABLE_NAMES=/^(?:(?:type\s+of\s+)?benefits?(?:\s+(?:type|name|description|details))?|items?|descriptions?|particulars)$/i;
/** A column of people, or riders: a heading only beside a heading of amounts, since "Member | Employee only | Employee
 * and family" is a row. */
const NEXT_TABLE_PEOPLE=/^(?:riders?|(?:names?\s+of\s+)?(?:insured|covered)(?:\s+(?:persons?|members?|lives|life))?|(?:life|lives)\s+(?:assured|insured)|names?|members?|persons?\s+(?:insured|covered))$/i;
/** A column of amounts. "Premium" alone is a plan or ward name as often as a heading (Standard, Premium, Premier). */
const NEXT_TABLE_VALUE=/^(?:(?:annual|overall|maximum|yearly|lifetime)\s+)?(?:limits?|amounts?|sums?\s+(?:insured|assured)|maximum(?:\s+limit)?|limit\s+of\s+liability|what\s+we\s+pay)(?:\s+\([^)]{1,20}\))?$|^(?:annual|yearly|monthly|total)\s+premiums?(?:\s+\([^)]{1,20}\))?$|^premiums?\s+\([^)]{1,20}\)$/i;
/** Column headings a second table is headed with, whatever its first column holds ("Coverage | Limit | Deductible",
 * "Due date | Amount | Method", "Section | Sum insured | Excess"). Every cell after the first must be one, and one of
 * them a heading of amounts, so a row of plan or ward words ("Benefit level | Standard | Premium") never passes. Bare
 * "Premium", "Maximum" and "Value" are left out: each is a plan's name as often as a heading. */
const NEXT_TABLE_AMOUNTS=/^(?:(?:annual|overall|yearly|lifetime|policy|per\s+claim)\s+)?(?:limits?|sub-?limits?|amounts?|sums?\s+(?:insured|assured)|limit\s+of\s+liability|what\s+we\s+pay|deductibles?|excess(?:es)?|co-?payments?|co-?insurance)(?:\s+\([^)]{1,20}\))?$|^(?:annual|yearly|monthly|total)\s+premiums?(?:\s+\([^)]{1,20}\))?$|^premiums?\s+(?:paid|payable|due|\([^)]{1,20}\))$|^amounts?\s+(?:paid|payable|due)$|^(?:surrender|cash|account|policy|fund|market)\s+values?$|^balance$/i;
/** First cells that head a column and are never a benefit's own name. */
const NEXT_TABLE_FIRST=/^(?:sections?|policy\s+years?|years?|funds?(?:\s+names?)?|no\.?|#)$/i;
const NEXT_TABLE_BARE=/^(?:values?|premiums?|maximum|due|total)$/i;
const NEXT_TABLE_OTHER=/^(?:plans?|cover(?:age)?|(?:payment\s+)?(?:method|mode|frequency)|status|relationship|date\s+of\s+birth|(?:(?:due|payment|start|end|expiry|effective)\s+)?dates?|policy\s+(?:number|no\.?)|period|remarks?|notes?|units?|unit\s+price)$/i;
/** "Premium | Monthly | Annual": a premium table's own heading. Its rows are what the household pays, never a plan's benefit. */
const PREMIUM_HEADING=/^(?:premiums?|contributions?)(?:\s+\([^)]{1,20}\))?$/i;
const PERIOD_HEADING=/^(?:monthly|quarterly|half-?yearly|semi-?annual(?:ly)?|annual(?:ly)?|yearly|per\s+(?:month|quarter|year))$/i;
/** Two cells that head a list of their own: dates, receipts, funds or years beside a heading of amounts ("Due date |
 * Amount paid", "Policy year | Surrender value"), or a schedule's own two ("Benefit | Sum assured") under a wider table. */
const NEXT_LIST_FIRST=/^(?:(?:(?:due|payment|paid|transaction|invoice|billing|receipt|deduction|instalment|posting|statement|policy|claim|premium)\s+)?(?:dates?|months?|periods?|years?|no\.?|numbers?)|(?:date|month)\s+(?:of\s+)?(?:payment|paid|due|receipt)|instal?lments?|receipts?|invoices?|payments?|funds?(?:\s+names?)?|end\s+of\s+(?:policy\s+)?year)$/i;
const NEXT_LIST_AMOUNTS=/^(?:(?:total|net|gross|instalment|premium|payment|surrender|cash|fund|account|guaranteed|maturity)\s+)*(?:amounts?|premiums?|payments?|values?|balance|sum)(?:\s+(?:paid|due|payable|deducted|received|billed|charged|collected|outstanding))?(?:\s+\([^)]{1,20}\))?$/i;
function headsNextTable(lines:PageLine[],head:number,at:number,header:string[]){
  const cellsOf=(index:number)=>lines[index].rawCells??lines[index].cells;
  const candidate=cellsOf(at);
  // In a two-column schedule, a row that repeats the heading's own first cell and prints no value is the heading of the
  // next two-column list ("Benefit | Sum assured" rows, then "Benefit | Monthly premium" rows; Test engineer on #1411:
  // read as one table, "Death | £18.40" stood as a benefit beside "Death | £150,000").
  const plain=(cell:string)=>cell.replace(/\s+/g," ").trim().toLowerCase();
  if(header.filter(Boolean).length===2&&candidate.length===2&&candidate.every(Boolean)&&!candidate.some(cell=>valueLike(cell))&&plain(candidate[0])===plain(header[0])&&plain(candidate[1])!==plain(header[1]))return true;
  const pair=candidate.filter(Boolean).map(cell=>cell.replace(/\s+/g," ").trim());
  if(pair.length===2&&!candidate.some(cell=>/\d/.test(cell)||valueLike(cell))&&at+1<lines.length&&cellsOf(at+1).slice(1).some(cell=>/\d/.test(cell))
    &&((NEXT_LIST_FIRST.test(pair[0])&&NEXT_LIST_AMOUNTS.test(pair[1]))||(header.filter(Boolean).length>2&&TWO_COLUMN_LABEL.test(pair[0])&&TWO_COLUMN_VALUE.test(pair[1])
      // Under "Benefit | Plan A | Plan B" it heads a list of its own when its rows fill two cells, not one for each plan.
      &&(!TWO_COLUMN_LABEL.test(plain(header.find(Boolean)??""))||cellsOf(at+1).filter(cell=>cell.trim()).length===2))))return true;
  if(!candidate.some(cell=>/\d/.test(cell)||valueLike(cell))&&at+1<lines.length&&cellsOf(at+1).some(cell=>/\d/.test(cell))&&movedMoney(candidate))return true;
  if(candidate.filter(Boolean).length<3||candidate.some(cell=>cell&&valueLike(cell)))return false;
  const below:string[][]=[];
  for(let k=at+1;k<lines.length;k++){
    const cells=cellsOf(k);
    if(cells.length<2||cells.length>candidate.length||cells.filter(Boolean).length<2)break;
    if(!cells.some(cell=>cell&&valueLike(cell)))break;
    below.push(cells);
  }
  if(!below.length)return false;
  const same=(a:string,b:string)=>a.replace(/\s+/g," ").trim().toLowerCase()===b.replace(/\s+/g," ").trim().toLowerCase();
  const labelCol=header.findIndex(Boolean);
  if(labelCol>=0&&candidate[labelCol]&&same(candidate[labelCol],header[labelCol]))return true;
  // A column changing kind is not enough by itself: "Ward type | Private | Class A" over "Dental | Not available | S$500"
  // looks the same and is one table (Critic 2 on #1380). The row must also be worded as a heading: its first cell heads a
  // column of benefit names, or a column of people beside a column headed as amounts (Critic 2, second pass).
  const clean=(cell:string)=>cell.replace(/\s+/g," ").trim();
  const first=clean(candidate.find(Boolean)??"");
  // People or riders beside a column headed as amounts ("Rider | Annual limit | Annual premium") is a heading whatever
  // the columns hold: amounts under amounts would otherwise pass as more rows of the first table.
  // Not when every other cell says the same thing across the table's own columns ("Rider | Sum insured | Sum insured"
  // under Plan A and Plan B): that is a sub-heading inside the plan table, and its rows keep their plans (Test engineer
  // on #1380: both riders' amounts came out under "Sum insured", with nothing to tell them apart).
  const others=candidate.slice(1).map(clean).filter(Boolean);
  const subHeading=candidate.length===header.length&&others.length>=2&&others.every(cell=>cell.toLowerCase()===others[0].toLowerCase());
  if(NEXT_TABLE_PEOPLE.test(first)&&!subHeading&&candidate.slice(1).some(cell=>NEXT_TABLE_VALUE.test(clean(cell))))return true;
  const above=Array.from({length:at-head-1},(_,k)=>cellsOf(head+1+k));
  const kind=(rows:string[][],col:number)=>{
    const filled=rows.map(cells=>(cells[col]??"").trim()).filter(cell=>cell&&!/^[-\u2013\u2014]$/.test(cell));
    const valued=filled.filter(valueLike).length;
    if(!filled.length)return null;
    return valued*2>filled.length?"amounts":valued===0?"words":null;
  };
  const kindChanges=()=>{
    for(let col=1;col<Math.max(header.length,candidate.length);col++){
      const before=kind(above,col),after=kind(below,col);
      if(before&&after&&before!==after)return true;
    }
    return false;
  };
  // Without a column changing kind, only where the first cell is a heading word too: "Death benefit | Sum assured |
  // Account value" and "Valuables | Sub-limit | Excess" are rows of the table they sit in, printing what is paid in
  // words (Critic 2 on #1388: the rows under them took "Sum assured" and "Sub-limit" for their plans).
  const headsFirst=NEXT_TABLE_NAMES.test(first)||NEXT_TABLE_PEOPLE.test(first)||NEXT_TABLE_OTHER.test(first)||NEXT_TABLE_FIRST.test(first);
  if(!subHeading&&others.length>=2&&others.every(cell=>NEXT_TABLE_AMOUNTS.test(cell)||NEXT_TABLE_OTHER.test(cell))&&others.some(cell=>NEXT_TABLE_AMOUNTS.test(cell))&&(headsFirst||kindChanges()))return true;
  // The bare words are headings only where a column also changes kind under them ("Fund | Units | Value": amounts
  // above, a count of units below), since "Tier | Premium | Maximum" over more amounts is a row of plan names.
  if(!subHeading&&others.length>=2&&others.every(cell=>NEXT_TABLE_AMOUNTS.test(cell)||NEXT_TABLE_OTHER.test(cell)||NEXT_TABLE_BARE.test(cell))&&kindChanges())return true;
  // Not one period repeated across the plans ("Premium | Monthly | Monthly"): that row says how each plan is paid for
  // (Test engineer on #1388: "Hospital cash per day" under it came out as S$100 Monthly, S$200 Monthly).
  if(PREMIUM_HEADING.test(first)&&!subHeading&&others.length>=2&&others.every(cell=>PERIOD_HEADING.test(cell)))return true;
  if(!NEXT_TABLE_NAMES.test(first))return false;
  return kindChanges();
}
/** The name of a detail a schedule prints in a grid above its table ("Policy No | A123 | Plan | Gold"). */
const DETAIL_NAME=/^(?:(?:the|your)\s+)?(?:(?:policy|certificate|contract|cover|plan|product|member(?:ship)?|proposal|application|client|customer|group|scheme|agent|adviser|premium|payment|basic|main|master)\s+)?(?:(?:no|nos|num|number|id|ref|reference|name|type|status|currency|date|term|holder|owner|frequency|mode|method|period|year|plan|product|occupation|gender|sex|age|nationality|address|email|phone|telephone|mobile|smoker(?:\s+status)?|smoking\s+status|commencement|inception|effective|issue|expiry|maturity|renewal|start|end|birth|policyholder|policyowner|insured|assured)|(?:life|lives|person|persons|name\s+of|date\s+of|period\s+of|issue|expiry|maturity|renewal|start|end|effective|commencement|inception)\s+(?:the\s+)?(?:life\s+)?(?:insured|assured|covered|birth|issue|commencement|expiry|maturity|insurance|policyholder|date))\.?\s*:?$/i;
/** Whether a line is a row of such details and not the heading of the table under it: names and their values in turn, and
 * the table's own heading row ("Benefit | Plan A | Plan B") follows before any amount. Taken for the heading, it gave
 * every amount a "plan" called by the policy number, and the real plan's name was lost. */
function detailRow(lines:PageLine[],at:number,head:string[]):boolean{
  const cells=head.map(cell=>cell.replace(/\s+/g," ").trim());
  if(cells.length<4||cells.length%2||!cells.every((cell,col)=>!!cell&&DETAIL_NAME.test(cell)===(col%2===0)))return false;
  // The same name twice is two people or two plans side by side ("Name | Mei | Name | Jon"), which head the table.
  const names=cells.filter((_,col)=>col%2===0).map(cell=>cell.toLowerCase().replace(/[\s:]+$/,""));
  if(new Set(names).size<names.length)return false;
  for(let next=at+1;next<Math.min(lines.length,at+9);next++){
    const row=(lines[next].rawCells??lines[next].cells).map(cell=>cell.replace(/\s+/g," ").trim());
    if(row.length>1&&LABEL_HEADING.test(row[0])&&row.slice(1).some(Boolean)&&!row.slice(1).some(cell=>cell&&valueLike(cell)))return true;
    if(row.some(cell=>BARE_AMOUNT_LABEL.test(cell)&&!/^[\d,.]+$/.test(cell)))return false;
  }
  return false;
}
/** A line of one cell between a table's rows that groups them ("Section A", "Outpatient benefits"): the table goes on
 * under its own heading. The table used to end there, so the rows under it lost their plans, and every plan's amount but
 * the first. A closed list for the whole line: "Section X", then only kinds of care or cover and the words that join
 * them. A bracket, a currency, a unit, a name or any other word may head another table ("Overseas medical expenses
 * (US$)", "Hospital benefit (days)", "Section E - What you pay", "Medical cover for Jon Okafor"), so the table ends
 * there (Critic 2 on this change). */
const SECTION_PREFIX=/^(?:section|part|category|group|module|division)\s+(?:\d{1,2}|[A-Z]|[IVX]{1,4})(?:\s*[-\u2013\u2014:.])?(?:\s+|$)/i;
const SECTION_WORDS=new Set(("benefit benefits cover covers coverage expense expenses treatment treatments service services care protection hospital hospitalisation hospitalization medical surgical surgery "
  +"outpatient inpatient out-patient in-patient day-patient daycare dental optical vision maternity accident accidents accidental personal illness illnesses sickness critical disability disablement death life health travel baggage luggage "
  +"trip delay cancellation inconvenience assistance emergency evacuation repatriation liability legal home contents building motor wellness screening preventive rehabilitation specialist consultation consultations diagnostic "
  +"cancer mental physiotherapy pregnancy childbirth newborn transplant organ kidney dialysis "
  +"and or of the to main basic core optional additional supplementary extra major minor general special overseas worldwide local other rider riders family").split(" "));
const CARE_WORDS=/^(?:and|or|of|the|to|main|basic|core|optional|additional|supplementary|extra|major|minor|general|special|overseas|worldwide|local|other|family)$/;
function isSectionLine(text:string){
  // "(continued)", alone or after a title: the table it stands in goes on, so there the title may also name the table.
  const goesOn=/\s*(?:\(\s*cont(?:inued|['\u2019]?d)?\.?\s*\)|\bcont(?:inued\b|['\u2019]?d\b\.?|\.))\s*$/i.exec(text);
  if(goesOn){text=text.slice(0,goesOn.index).replace(/^(?:(?:table|schedule|summary|list)\s+of\s+)(?=(?:benefits|covers?|coverage)$)/i,"").trim();if(!text)return true;}
  const prefix=SECTION_PREFIX.exec(text)?.[0]??"",rest=text.slice(prefix.length).trim();
  if(!rest)return !!prefix;
  const words=rest.toLowerCase().replace(/[,&\/]/g," ").split(/\s+/).filter(Boolean);
  return words.every(word=>SECTION_WORDS.has(word))&&words.some(word=>!CARE_WORDS.test(word));
}
function markSections(lines:PageLine[]):PageLine[]{
  const rawOf=(at:number)=>lines[at]?.rawCells??lines[at]?.cells??[];
  const worth=(cell:string)=>/\d/.test(cell)||valueLike(cell);
  const out=lines.slice();
  for(let i=0;i<lines.length;i++){
    const width=rawOf(i).length;
    if(width<2||rawOf(i).filter(Boolean).length<2||rawOf(i).slice(1).some(worth))continue;
    // As wide as the heading, or wider only by the signs printed apart from their figures.
    const names=rawOf(i).filter(cell=>cell.trim()).length;
    const fits=(row:string[])=>row.length===width||(row.length>width&&row.filter(cell=>cell.trim()&&!CURRENCY_ALONE.test(cell.trim())).length===names);
    let j=i+1;
    const found:number[]=[];
    for(;j<lines.length;j++){
      const cells=rawOf(j);
      if(cells.length>=2){if(cells.slice(1).some(worth))continue;break;}
      const text=lines[j].text.replace(/\s+/g," ").trim(),next=rawOf(j+1);
      if(text.length>60||!isSectionLine(text)||!fits(next)||!next.slice(1).some(worth))break;
      // Two cells a row is any list: there only a line that calls itself a section, or one straight under the heading.
      if(width===2&&j!==i+1&&!SECTION_PREFIX.test(text))break;
      found.push(j);
    }
    for(const at of found)out[at]={...lines[at],section:true};
    i=j-1;
  }
  return out;
}
type TableShape={header:string[];labelCol:number;rowNumberCol:number;valueCols:number[];from:number;to:number};
/** Finds tables: a heading line of three or more cells with no amount in it,
 * followed by rows with the same number of column slots, at least one of
 * which prints a value. */
function findTables(lines:PageLine[]):TableShape[]{
  const tables:TableShape[]=[];
  for(let i=0;i<lines.length;i++){
    const head=lines[i].rawCells??lines[i].cells;
    // Round 7: a two-column schedule says so in its heading ("Benefit | Limit",
    // "Feature | Benefit"); its "As charged", "120 days" and cost-sharing
    // rows are table rows like any other, not prose to skip.
    const twoColumn=head.length===2&&TWO_COLUMN_LABEL.test(head[0]??"")&&TWO_COLUMN_VALUE.test(head[1]??"");
    if(!twoColumn&&(head.length<3||head.filter(Boolean).length<3))continue;
    if(head.slice(1).some(cell=>cell&&valueLike(cell)))continue;
    if(detailRow(lines,i,head))continue;
    // A row of bare figures under a line as wide ("2 | 2,400 | 900" in a table of years) is a row, never a heading.
    const wide=(at:number)=>(lines[at]?.rawCells??lines[at]?.cells??[]).length;
    if(wide(i-1)===head.length&&head.slice(1).filter(Boolean).every(cell=>/^[\d,.\s-]+$/.test(cell))&&head.slice(1).some(cell=>/\d,\d{3}|\.\d/.test(cell)))continue;
    let j=i+1;
    while(j<lines.length){
      if(lines[j].section){j++;continue;}
      const cells=lines[j].rawCells??lines[j].cells;
      if(cells.length<2||cells.length>head.length)break;
      if(cells.filter(Boolean).length<2)break;
      if(j>i+1&&headsNextTable(lines,i,j,head))break;
      j++;
    }
    if(j-i<2)continue;
    const body=lines.slice(i+1,j).filter(line=>!line.section).map(line=>line.rawCells??line.cells);
    // A table prints a value on most (over half) of its rows. Prose laid out in columns
    // beside a small table ("Monthly payouts | Year that new | Fixed monthly
    // payout" over wrapped sentences, then "2026 | $689") is not one: it is
    // left to the line reader, which reads the year/amount rows as printed.
    const valued=body.filter(cells=>cells.slice(1).some(cell=>cell&&valueLike(cell))).length;
    // Rows of short words in every column ("Ward type | Private | Class A", "Area of cover | Asia | Worldwide") are rows
    // of the table, not prose: counted against it, a table that opens with them was thrown out and its next row was
    // taken for the heading, so "Death | S$100,000" was read under a plan called "Private" (Critic 2 on #1380).
    const compact=(cells:string[])=>cells.length===head.length&&cells.every(cell=>cell.trim().length>0&&cell.trim().length<=24&&!/[.;:]$/.test(cell.trim()));
    const worded=body.filter(cells=>!cells.slice(1).some(cell=>cell&&valueLike(cell))&&compact(cells)).length;
    if(!valued||valued*2<=body.length-worded)continue;
    let rowNumberCol=head.findIndex(cell=>ROW_NUMBER_HEADING.test(cell.replace(/\s+/g,"")));
    // A heading such as "Item" over words ("Death sum assured") heads the
    // label column, not a column of row numbers.
    if(rowNumberCol>=0&&!body.every(cells=>!cells[rowNumberCol]||/^\(?\d{1,2}[a-z]?[.)]?$|^\(?[a-z][.)]$/i.test(cells[rowNumberCol]??"")))rowNumberCol=-1;
    if(rowNumberCol<0&&body.every(cells=>!cells[0]||/^\d{1,2}[a-z]?[.)]?$/i.test(cells[0])))rowNumberCol=0;
    const labelCol=rowNumberCol===0?1:0;
    let valueCols=head.map((_,col)=>col).filter(col=>col!==labelCol&&col!==rowNumberCol&&!NOTES_HEADING.test(head[col].trim()));
    // Round 7: an endorsement's "Item | Before | After" table states what the
    // policy says NOW in its "after" column; the "before" column is the
    // replaced figure, not a second plan tier.
    const after=valueCols.find(col=>AMENDED_COLUMN.test(head[col].trim()));
    if(after!=null&&valueCols.some(col=>REPLACED_COLUMN.test(head[col].trim())))valueCols=[after];
    if(!valueCols.length)continue;
    tables.push({header:head,labelCol,rowNumberCol,valueCols,from:i,to:j});
    i=j-1;
  }
  return tables;
}
const CONNECTORS="per|each|for each|up to|max|maximum|subject to|including|excluding|except|limited to|payable|see|note|of|in|on|or|and|plus|with|without|after|before|within";
const CONNECTOR_START=new RegExp(`^\\s*(?:${CONNECTORS})(?=[\\s:.,;]|$)`);
const MARKED_CONNECTOR_START=new RegExp(`^\\s*\\*\\s*(?:${CONNECTORS})(?=[\\s:.,;]|$)`,"i");
export const continuesRowAbove=(cell:string)=>CONNECTOR_START.test(cell)||/^\s*\*\s+[a-z]/.test(cell)||MARKED_CONNECTOR_START.test(cell);
const BARE_AMOUNT_LABEL=new RegExp(String.raw`^${CURRENCY_MARKER}\s?[\d,]+(?:\.\d{1,2})?$`);
function tableRows(lines:PageLine[],table:TableShape):BenefitRow[]{
  const rows:BenefitRow[]=[];
  for(let index=table.from+1;index<table.to;index++){
    if(lines[index].section)continue;
    const cells=lines[index].rawCells??lines[index].cells;
    // The heading printed again after a page break is not a row ("Benefit: Sum assured").
    const plain=(row:string[])=>row.map(cell=>cell.replace(/\(?\bcont(?:inued|'d|d)?\b\.?\)?/i,"").replace(/\s+/g," ").trim().toLowerCase()).join("|");
    if(plain(cells)===plain(table.header))continue;
    let labelCol=table.labelCol;
    const namesColumn=(col:number)=>LABEL_HEADING.test((table.header[col]??"").replace(/\s+/g," ").trim());
    // The row's own name, when the label column does not hold it: its first worded cell after the label cell (or, with
    // the label cell empty, its first worded cell at all), when that comes before any value and its column is headed as
    // benefit names. This covers a sideways table ("Overall limit | Benefit | Own limit": a shared amount or a group
    // name in column 0) without ever moving a name under "Jane Doe | John Roe" or a plan (Critic #410 F6) or naming a
    // row by a condition under "Detail" (TE #410 T5); such a row keeps its label cell, or is skipped when that is empty
    // (TE #410 T4: "\tChiropractic\tS$75" had lost its own S$75).
    let moved=false;
    if(!namesColumn(labelCol)){
      const next=cells.findIndex((cell,col)=>col>labelCol&&col!==table.rowNumberCol&&!!cell.trim());
      const emptyLabel=!(cells[labelCol]??"").trim();
      // A cell that clearly continues the row above ("per visit", "subject to approval", "* per policy year") is never a
      // benefit's name (Critic #410 F7), so such a row is skipped as on main. Only a closed list of connecting words, or a
      // footnote mark then a space or a lower-case word: "eye test", "iPhone repair" and "*Dental" are names (Critic F8).
      if(next>=0&&namesColumn(next)&&!valueLike(cells[next])&&!continuesRowAbove(cells[next])&&(emptyLabel||cells.slice(labelCol+1,next).every((c)=>!c.trim()))){labelCol=next;moved=true;}
    }
    const label=(cells[labelCol]??"").replace(/\s+/g," ").trim();
    if(label.length<2||label.length>160)continue;
    // A benefit is never named by a bare amount ("1 | S$1,200 | S$0" under "Policy year | Premium paid | Surrender value").
    if(BARE_AMOUNT_LABEL.test(label))continue;
    if(PAYMENT_LABEL.test(label)||(PREMIUM_LABEL.test(label)&&!PREMIUM_BENEFIT.test(label)))continue;
    if(NOT_A_BENEFIT_LABEL.some(pattern=>pattern.test(label)))continue;
    for(const col of moved?[table.labelCol,...table.valueCols]:table.valueCols){
      if(MOVED_COLUMN.test((table.header[col]??"").replace(/\s+/g," ").trim()))continue;
      if(col===labelCol)continue;
      const value=(cells[col]??"").replace(/\s+/g," ").trim();
      if(premiumChargedColumn(table.header,col)&&PREMIUM_FIGURE.test(value))continue;
      // The cell the name moved from is kept only as a value it really is (a shared "S$5,000 overall"), never as a
      // group name read as a value.
      if(moved&&col===table.labelCol&&!valueLike(value))continue;
      // Round 10: a dash is how a table prints an empty cell, never a value.
      if(!value||/^[-–—]$/.test(value))continue;
      rows.push({label,value,line:lines[index].text,index,
        tier:table.valueCols.length>1?(table.header[col]??"").replace(/\s+/g," ").trim()||null:null,fromTable:true});
    }
  }
  return rows;
}

/** A table of payments the household makes or has made, known by its own headings: a column of payment dates, or a
 * column of what was paid, how, or under which receipt ("Due date | Amount | Method", "Payment date | Amount paid |
 * Receipt no.", "Year | Premium paid | Cash value"). Its rows are never benefits: "01/01/2027: S$140.00" was read as
 * one, and so was "2027: US$1,200" under "Premium paid". A table of benefits keeps every row, a premium waiver included. */
const PAYMENT_DATE_HEADING=/^(?:due(?:\s+on)?|(?:due|payment|transaction|billing|debit|deduction|collection)\s+dates?|dates?\s+(?:paid|due|of\s+payment|of\s+deduction)|paid\s+on|next\s+(?:payment|premium)\s+(?:date|due))$/i;
// Only words that can only be the household's own payment: "amount payable", "amount due" and "paid by" are what an
// insurer pays as often, and so is "amount paid" ("No. | Item | Amount paid" over "1 | Death | S$100,000", Test engineer;
// Critic 2 on #1402: a numbered schedule headed "No. | Benefit | Amount payable" lost every row).
const PAYMENT_COLUMN_HEADING=/^(?:(?:total\s+)?(?:premiums?|contributions?)\s+(?:paid|due|payable|deducted)(?:\s+to\s+date)?|amounts?\s+deducted|(?:payment|collection)\s+(?:method|mode)|receipt\s+(?:no\.?|number|ref(?:erence)?))(?:\s+\([^)]{1,20}\))?$/i;
/** A heading row that names a benefit anywhere is a table of benefits, whatever else it prints. */
const NAMES_A_BENEFIT=/\b(?:benefits?|cover(?:age|ed)?|sums?\s+(?:assured|insured)|limits?|payouts?|incomes?|coupons?|annuit(?:y|ies)|maturity|bonus(?:es)?|survival)\b/i;
/** The first column counts time, not benefits. A benefit table that also prints each benefit's premium ("Benefit | Sum
 * assured | Premium payable") is a benefit table. */
const TIME_HEADING=/^(?:dates?|(?:end\s+of\s+)?(?:policy\s+)?years?|months?|periods?|instal?ments?(?:\s+no\.?)?|no\.?)$/i;
/** Beside a first column that counts time, a column headed by the premium alone is what the household pays
 * ("Month | Premium", "Year | Annual premium"), and a second column of payment dates is a list of instalments
 * ("Instalment | Due date | Amount"). */
const BARE_PREMIUM_HEADING=/^(?:(?:annual|yearly|monthly|quarterly|half[- ]yearly|modal|regular|total)\s+)?(?:premiums?|contributions?)(?:\s+\([^)]{1,20}\))?$/i;
/** The heading printed over a list of the household's own payments ("Premium payment history", "Record of
 * contributions"). A heading that names a claim or a benefit is the insurer's payments, and is left alone. */
const PAYMENTS_HEADING=/^(?:(?:your\s+)?(?:premiums?|contributions?|deductions?|billing|transactions?)(?:\s+(?:payments?|deductions?))?\s+(?:history|records?|statement|summary|details|schedule)|(?:history|records?|statement|summary|schedule)\s+of\s+(?:premiums?|contributions?|deductions?)(?:\s+(?:paid|payments?|deducted))?|(?:premiums?|contributions?)\s+(?:paid|received|deducted)(?:\s+to\s+date)?)\s*:?$/i;
/** Money that has already moved is never what a policy pays: claims settled, loans, withdrawals, receipts, dated sums
 * ("Claim date | Claim paid", "Loan date | Loan amount", "Date received | Receipt no | Amount"; Test engineer on #1436).
 * Known by the headings alone; a heading row that also prints the cover's own amount ("Benefit | Annual limit | Amount
 * claimed | Balance") stays a benefit table, without the columns of what was claimed. */
const MOVED_COLUMN=/^(?:(?:total\s+)?(?:amounts?|sums?)\s+(?:claimed|reimbursed|settled|withdrawn|borrowed|repaid|received|used|utili[sz]ed)|claims?\s+(?:paid|settled|claimed)(?:\s+to\s+date)?|(?:paid|claimed|used)\s+to\s+date|(?:policy\s+)?loans?\s+(?:amounts?|balances?|outstanding)|outstanding\s+(?:loans?|balances?)(?:\s+balances?)?|claimed|used|utili[sz]ed|repayments?|withdrawals?(?:\s+amounts?)?)(?:\s+\([^)]{1,20}\))?$/i;
const MOVED_FIRST=/^(?:(?:claims?|(?:policy\s+)?loans?|withdrawals?|repayments?|receipts?|refunds?)\s+(?:dates?|no\.?|numbers?|ref(?:erence)?(?:\s+no\.?)?|id)|dates?\s+(?:of\s+(?:the\s+)?(?:claim|loan|withdrawal|repayment|receipt|refund|treatment|visit|admission)|received|claimed|settled|withdrawn|borrowed|repaid)|(?:treatment|visit|admission|settlement|repayment)\s+dates?|(?:policy\s+)?loans?(?:\s+types?)?|types?\s+of\s+loan|withdrawals?|benefits?\s+claimed)$/i;
const MOVED_AMOUNT=/^(?:(?:total|net|gross)\s+)?(?:amounts?|sums?)(?:\s+(?:paid|received))?(?:\s+\([^)]{1,20}\))?$/i;
/** Columns that stand beside moved money and say nothing of a cover: when, which, how it was paid, what it cost. */
const MOVED_DETAIL=/^(?:.*\bdates?|dates?\b.*|due(?:\s+on)?|(?:receipt|claim|loan|cheque|transaction|reference|ref)?\s*(?:no\.?|numbers?|ref(?:erence)?|id)|status|(?:payment\s+)?(?:method|mode)|paid\s+(?:to|by|on)|payee|remarks?|notes?|descriptions?|interest(?:\s+(?:rate|charged|accrued))?|balance|purpose|clinic|hospital|provider|claims?(?:\s+types?)?|treatments?|type)$/i;
/** What a payment will be, not what one was ("Maximum amount paid", "What is paid", "Amount paid per day"). */
const PROMISED=/\b(?:max(?:imum)?|limits?|up\s+to|we\s+(?:will\s+)?pay|(?:is|are|will\s+be)\s+paid|per\s+(?:day|visit|claim|night|week|month|year|event|accident)|payable|entitlement|insured|assured)\b/i;
/** A line that names what the insurer pays out by date ("Cash back schedule", "Lump sums we pay"). */
const NAMES_A_PAYOUT=/\b(?:cash\s*-?\s*backs?|guaranteed\s+(?:cash|payments?)|endowments?|lump\s+sums?|we\s+(?:will\s+)?pay|payments?\s+to\s+you|dividends?|allowances?|pensions?)\b/i;
function movedMoney(header:string[],above:string[]=[]){
  const cells=header.map(cell=>cell.replace(/\s+/g," ").trim()).filter(Boolean),first=cells[0]??"",others=cells.slice(1);
  if(!others.length||header.some(cell=>/\d/.test(cell)||valueLike(cell))||PROMISED.test(first))return false;
  // Every other column must be moved money or a detail of it, one of them money. Any column that may state the cover
  // ("Benefit | Amount | Amount claimed", "Item | Entitlement | Amount used") keeps the table: the moved column alone is
  // left out of its rows (Critic 2 on #1436).
  const moved=(cell:string)=>MOVED_COLUMN.test(cell)&&!PROMISED.test(cell),amount=(cell:string)=>MOVED_AMOUNT.test(cell);
  const firstMoved=MOVED_FIRST.test(first)||(/^claims?(?:\s+types?)?$/i.test(first)&&others.some(cell=>/\bpaid\b/i.test(cell)));
  if(!others.every(cell=>moved(cell)||amount(cell)||MOVED_DETAIL.test(cell))||!others.some(cell=>moved(cell)||amount(cell)))return false;
  // A bare "Amount" beside what was claimed may be the cover's own; "Amount paid" there is what was paid.
  if(firstMoved)return true;
  if(others.some(moved))return !others.some(cell=>amount(cell)&&!/\b(?:paid|received)\b/i.test(cell));
  // "Date | Amount" alone may list payouts to come, which a line above it then says.
  return /^dates?$/i.test(first)&&!above.some(line=>NAMES_A_BENEFIT.test(line)||NAMES_A_PAYOUT.test(line));
}
const linesAbove=(lines:PageLine[],at:number)=>[lines[at-1],lines[at-2]].map(line=>line&&line.cells.length<2?line.text:"");
/** Rows named by a receipt or an invoice are money already paid or billed, whoever paid it. */
const RECEIPT_HEADING=/^(?:official\s+)?(?:receipts?|invoices?)(?:\s+(?:no\.?|numbers?|ref(?:erence)?))?$/i;
function paymentsTable(header:string[],headingAbove=""){
  const cells=header.map(cell=>cell.replace(/\s+/g," ").trim()).filter(Boolean);
  if(cells.some(cell=>NAMES_A_BENEFIT.test(cell)))return false;
  if(PAYMENT_DATE_HEADING.test(cells[0]??"")||RECEIPT_HEADING.test(cells[0]??""))return true;
  if(!TIME_HEADING.test(cells[0]??""))return false;
  if(cells.slice(1).some(cell=>PAYMENT_COLUMN_HEADING.test(cell)||BARE_PREMIUM_HEADING.test(cell)||PAYMENT_DATE_HEADING.test(cell)))return true;
  const above=headingAbove.replace(/\s+/g," ").trim();
  return PAYMENTS_HEADING.test(above)&&!NAMES_A_BENEFIT.test(above)&&!/\bclaims?\b/i.test(above);
}
/** A column of what each benefit or rider costs, known by its own heading ("Annual premium", "Premium payable",
 * "Monthly contribution (incl. GST)", "Premium (S$)"). Its figures are what the household pays, never what the policy
 * pays: "Benefit | Annual premium" over "Death | S$420.00" was stored as a death benefit of S$420. The bare word
 * "Premium" is also a plan's name ("Basic | Premium"), so alone it counts only beside a column that states the cover's
 * own amount ("Coverage | Premium | Sum insured"). A premium the policy waives or pays back is named in the row, not here. */
const PREMIUM_CHARGED_HEADING=/^(?:(?:(?:annual|monthly|yearly|total)\s+)?cost\s+of\s+(?:insurance|cover(?:age)?)|(?:(?:annual|yearly|monthly|quarterly|half[- ]yearly|modal|regular|total|gross|net|instal?ment|renewal)\s+)+(?:premiums?|contributions?)(?:\s+(?:payable|paid|due|amount))?|(?:premiums?|contributions?)\s+(?:payable|paid|due|amount|per\s+(?:month|year|annum|quarter)|(?:each|a)\s+(?:month|year|quarter)))(?:\s+(?:including|excluding|incl\.?|excl\.?|for|with|before|after)\b.{0,40}|\s+\([^)]{1,25}\))?$|^(?:premiums?|contributions?)\s+\((?:incl|excl|with\b|before\b|after\b)[^)]{0,25}\)?$/i;
// "Premium" alone, or with only a bracket a plan column carries too ("Premium (per year)", "Premium (S$)"), is as often
// a plan's name: it is the cost only when every other column of figures states the cover's own amount or a premium, and
// one of them the cover's ("Coverage | Premium (S$) | Sum insured (S$)"). Beside any plainly named column it is a plan
// (Critic 2 on #1411: "Classic (per year) | Premium (per year)" and "Standard | Premium | Annual limit" lost the tier).
const PREMIUM_WORD_ALONE=/^(?:premiums?|contributions?)(?:\s+\([^)]{1,25}\))?$/i;
const STATES_COVER_AMOUNT=/\b(?:sums?\s+(?:assured|insured|covered)|(?:benefit|cover(?:age)?|insured)\s+amounts?|amounts?\s+(?:of\s+cover|insured|assured)|limits?(?:\s+of\s+(?:cover|liability|indemnity))?)\b/i;
const BEARS_ON_CLAIM=/^(?:(?:policy\s+|voluntary\s+|compulsory\s+|standard\s+)?(?:excess|deductible)(?:\s+\([^)]{1,25}\))?)$/i;
/** A line on its own that heads a list of what is charged ("Premium payable", "Premium details", "Your premium"). */
const PREMIUM_LIST_HEADING=/^(?:(?:your\s+)?(?:annual|monthly|yearly|total|instal?ment)\s+(?:premiums?|contributions?)|your\s+(?:premiums?|contributions?)|(?:your\s+)?(?:(?:annual|monthly|yearly|total|instal?ment)\s+)?(?:premiums?|contributions?)\s+(?:payable|due|details|summary|breakdown|information|computation|calculation))\s*:?$/i;
const PREMIUM_TOTAL_LABEL=/^(?:grand\s+)?total(?:\s+(?:annual\s+|monthly\s+|yearly\s+)?(?:premiums?|contributions?|amount|payable)(?:\s+(?:payable|due))?)?\s*:?$|^amount\s+(?:due|payable)\s*:?$/i;
/** The lines of a premium breakdown under a one-line premium heading: two-cell rows that each start with an amount, up
 * to a Total row that the amounts above it add up to. Empty when there is no such total. */
function premiumBreakdown(lines:PageLine[],heading:number):number[]{
  const amount=(cell:string)=>{const m=/\d[\d,]*(?:\.\d+)?/.exec(cell);return m?Number(m[0].replace(/,/g,"")):NaN;};
  const parts:number[]=[];let sum=0;
  for(let at=heading+1;at<lines.length&&parts.length<12;at++){
    const cells=lines[at].cells;
    if(cells.length!==2)return [];
    const value=cells[1].replace(/\s+/g," ").trim();
    if(!PREMIUM_FIGURE.test(value))return [];
    const figure=amount(value);
    if(!Number.isFinite(figure))return [];
    if(PREMIUM_TOTAL_LABEL.test(cells[0].replace(/\s+/g," ").trim()))return parts.length&&Math.abs(sum-figure)<0.005?[...parts,at]:[];
    parts.push(at);sum+=figure;
  }
  return [];
}
const COVER_TERM_HEADING=/^(?:(?:cover(?:age)?|policy|benefit|premium|payment|entry|expiry|maturity|maximum|max\.?|start|end|commencement|effective|issue|renewal|insured)\s+)*(?:age|term|date|period|duration|expiry|maturity|expires|ceases|ends)(?:\s+(?:at|on)(?:\s+age)?)?(?:\s*\((?:years?|yrs?)\))?$/i;
function premiumChargedColumn(header:string[],col:number){
  const clean=(cell:string)=>cell.replace(/\s+/g," ").trim();
  const cell=clean(header[col]??"");
  if(PREMIUM_CHARGED_HEADING.test(cell))return true;
  if(!PREMIUM_WORD_ALONE.test(cell))return false;
  // The first column names the rows; a row-number or notes column says nothing either way.
  const others=header.map(clean).filter((other,at)=>at!==col&&at!==0&&other&&!ROW_NUMBER_HEADING.test(other.replace(/\s+/g,""))&&!NOTES_HEADING.test(other)&&!LABEL_HEADING.test(other));
  // A column of what the household bears on a claim ("Excess", "Deductible") is no plan either: a motor or home schedule
  // prints "Section | Sum insured | Premium | Excess" (Test engineer on #1411).
  // Nor is a column that says how long the cover lasts ("Benefit | Expiry age | Sum assured | Premium").
  return others.some(other=>STATES_COVER_AMOUNT.test(other))&&others.every(other=>STATES_COVER_AMOUNT.test(other)||PREMIUM_CHARGED_HEADING.test(other)||BEARS_ON_CLAIM.test(other)||COVER_TERM_HEADING.test(other));
}
/** Under a premium heading a cell is the premium whenever it starts with an amount, whatever follows it ("S$420.00*",
 * "S$80.00 (incl. GST)", "$12.00 + GST", "35.00"; Critic 2 on #1411). It is the row's benefit only when it does not: a
 * percentage ("105% of total premiums paid") or words ("Refund of all premiums paid", "Waived"). */
const PREMIUM_FIGURE=new RegExp(String.raw`^(?:${CURRENCY_MARKER}\s?)?\d[\d,]*(?:\.\d+)?(?!\s?%|[\d,.])`);
/** A row named by nothing but time ("01/01/2027", "January 2027", "Jan to Mar 2027", "2027", "Year 5", "2 01/04/2027"). */
function namedByTime(label:string){
  const rest=label.toLowerCase().replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|to|until|year|month|quarter|instal?ment|no|q[1-4]|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|\d+(?:st|nd|rd|th)?)\b/g,"");
  return /\d|[a-z]/i.test(label)&&rest.replace(/[\s\/.,\-\u2013#:]/g,"")==="";
}
/** A column whose heading prints its currency ("Sum assured (S$)", "Plan A (US$)", "Limit (in RM)") states that
 * currency for the bare figures under it: "Death | 100,000" under "Benefit | Sum assured (S$)" is S$100,000. Such a
 * table gave no benefit at all, because a figure with no currency of its own is not read as an amount. The printed line
 * is kept as printed; only the value read from it carries the heading's currency. This makes amounts where there were
 * none, so it reads only what is plainly money (Critic 2 on #1413):
 *  - only a heading that ends in the bracketed currency and nothing else: "(S$'000)" scales the figure. A table whose
 *    heading row, or a line just above it, says thousands, millions or units is left unread;
 *  - never a premium or contribution column: what it prints is the household's cost, and "Premium (S$)" alone cannot be
 *    told from a plan;
 *  - a row is priced by its own label, by the same rule the chat's answer check uses (lib/documents/priced-label.ts):
 *    never a count, an age, a time, a rate or a code ("Hospital benefit days | 90", "Entry age | 65", "Plan code | 2041");
 *  - the heading's currency ends with its table: at a row of another width, and at a row with no figure that is not a
 *    worded value ("As charged"), which is the next table's heading ("Rider | Units").
 * A page or a table's title may state the currency instead ("All amounts are in S$", lib/documents/said-currency.ts). Then
 * no column says it is money, so a column is priced only when its heading does ("Sum assured", "Limit", "Plan A"). */
const HEADING_CURRENCY=new RegExp(String.raw`\(\s*(?:in\s+)?(${CURRENCY_MARKER})\s*\)$`);
/** The currency in brackets at the end of a heading, never the heading's own initials: "Group Hospital & Surgical (GHS)" is
 * an employer's hospital cover and no Ghana cedi, "Hong Kong (SAR)" no riyal (Critic). */
const CURRENCY_WORDS=/\b(?:dollars?|dirhams?|riyals?|rials?|rand|shillings?|naira|cedis?|rupees?|taka|won|dong|pesos?|kron\w+|kr\u00f3n\w+|forints?|lei|leu|reais|real|pounds?|sheqels?|shekels?|patacas?|kyats?|riels?)\b/i;
function headingCurrency(cell:string):string|null{
  const m=HEADING_CURRENCY.exec(cell);
  if(!m)return null;
  const before=cell.slice(0,m.index);
  if(!/^[A-Z]{3}$/.test(m[1])||CURRENCY_WORDS.test(before))return m[1];
  const words=before.toUpperCase().match(/[A-Z]+/g)??[],initials=(list:string[])=>list.map(w=>w[0]).join("");
  return initials(words).includes(m[1])||initials(words.filter(w=>!/^(?:AND|OF|THE|FOR)$/.test(w))).includes(m[1])||(m[1]==="SAR"&&/\b(?:hong\s*kong|macau|macao)\s*$/i.test(before))?null:m[1];
}
const BARE_FIGURE=/^(?:\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?$/;
const SCALES_FIGURES=/\b(?:thousands?|millions?|billions?|in\s+units\s+of|multiples\s+of)\b|['\u2019]\s?000|\b000s\b|\(\s*000\s*\)/i;
const COVER_CONDITION=/\s*\(?\b(?:(?:up\s+)?(?:to|until|till|before|after|from|below|under)\s+age\s+\d+|(?:up\s+to|max(?:imum)?(?:\s+of)?|for|within|after|first)\s+(?:the\s+first\s+)?\d+\s+(?:consecutive\s+)?(?:days?|nights?|weeks?|months?|years?|visits?)(?:\s+(?:of|from)\s+(?:the\s+)?(?:accident|injury|diagnosis|admission|discharge))?)\b\)?/gi;
/** A sum paid each time ("Dental per visit | 50"). Below 10 it may be a count, and so may any small figure beside things
 * that are counted ("Meals per day | 12", "Persons per night | 10"): a plural that is not a cost's own name. */
const PAID_EACH=/\bper\s+(?:visit|consultation|day|night)\b/i;
const COUNTED_EACH=/\b(?!(?:fees|expenses|charges|costs|bills|benefits|allowances)\b)(?:[a-z]+[^\Ws]s|people|children|men|women)\s+per\s/i;
const CURRENCY_ALONE=new RegExp(String.raw`^\(?\s*(${CURRENCY_MARKER})\s*\)?$`);
const FIGURE_THEN_CURRENCY=new RegExp(String.raw`^((?:\d{1,3}(?:,\d{3})+|\d{1,9})(?:\.\d{1,2})?)\s?((?!\$)${CURRENCY_MARKER})(?=$|\s|[*,;(])`);
/** Plan names that do not say "plan" ("Classic | Deluxe | Premier"), a closed list. */
const TIER_NAME=/^(?:(?:basic|classic|standard|deluxe|premier|gold|silver|bronze|platinum|diamond|titanium|ruby|sapphire|emerald|pearl|plus|elite|essential|superior|executive|prestige|enhanced|lite|select|supreme|economy|advance|advantage|comprehensive|ultimate|value)(?:\s+plus)?(?:\s+plan)?)$/i;
const pricedColumn=(cell:string)=>SAID_PLAN_COLUMN.test(cell)||TIER_NAME.test(cell)||(saidMoneyHead(cell)&&!SAID_NOT_MONEY_COLUMN.test(cell.replace(SAID_APPLIES," ")));
const PREMIUM_COLUMN=/\b(?:premiums?|contributions?)\b/i;
const isScaled=(lines:PageLine[],heading:number)=>[lines[heading].text,lines[heading-1]?.text??"",lines[heading-2]?.text??""].some(text=>SCALES_FIGURES.test(text.replace(/\d[\d,.]*\s*(?:thousand|million|billion)\b/gi," ")));
/** A figure whole in its cell, with at most how often it is paid after it ("300 per day"). */
const FIGURE_CELL=new RegExp(`${BARE_FIGURE.source.slice(0,-1)}(?:\\s*\\*+|\\s+per\\s[^\\d]*)?$`);
/** Rows that print their currency apart from the figure, put together so each is read as if the two stood side by side:
 *  - a code after the figure in its own cell ("100,000 SGD");
 *  - a column of signs, known by its cells and not by its heading ("Currency", "Unit", none): every filled cell is one.
 *    One headed column prices every money or plan column of its row; columns of signs with no heading, or several, each
 *    belong to the figure beside them, before or after, whichever side fits every one of them, also in rows wider than
 *    a heading that leaves no room for them.
 * A sign put on the wrong figure is a wrong amount (Critic 2 on this change: an age, and a premium shown as the sum
 * assured), so where the sides are not settled, or a sign's figure stands under a heading that is neither money, a plan
 * nor a premium beside one, the table is left as printed. */
function withRowCurrency(lines:PageLine[]):PageLine[]{
  const out=lines.slice();
  const clean=(cell:string|undefined)=>(cell??"").replace(/\s+/g," ").trim();
  const rawOf=(at:number)=>lines[at].rawCells??lines[at].cells;
  const signOf=(cell:string|undefined)=>CURRENCY_ALONE.exec(clean(cell))?.[1]??null;
  const join=(sign:string,figure:string)=>(/[A-Za-z.]$/.test(sign)&&sign!=="RM"?`${sign} `:sign)+figure;
  const put=(at:number,raw:string[])=>{out[at]={...lines[at],cells:raw.filter(cell=>cell.trim()),rawCells:raw};};
  const prices=(label:string,figure:string)=>saidLabelPrices(clean(clean(label).replace(COVER_CONDITION," ")),[figure],2);
  // Which way signs at these places read: +1 before their figures, -1 after, 0 when that is not settled.
  const side=(signs:number[],fits:(at:number)=>boolean)=>{const before=signs.every(at=>fits(at+1)),after=signs.every(at=>at>1&&fits(at-1));return before===after?0:before?1:-1;};
  for(let i=0;i<lines.length;i++){
    const head=rawOf(i).map(clean);
    if(head.length<2||head.slice(1).some(cell=>cell&&(valueLike(cell)||signOf(cell)))||!head.slice(1).some(Boolean))continue;
    const body:number[]=[];
    for(let j=i+1;j<lines.length;j++){
      if(lines[j].section)continue;
      const cells=rawOf(j);
      if(cells.length<2||!cells.slice(1).some(cell=>/\d/.test(cell)||signOf(cell)||WORDED_VALUE.test(clean(cell))))break;
      body.push(j);
    }
    if(!body.length)continue;
    // Rows of one width are read together, so a row with an empty plan keeps the signs' places its neighbours show.
    const named=head.filter(Boolean);
    let heading:string[]|null=null;
    if(!isScaled(lines,i))for(const width of new Set(body.map(at=>rawOf(at).length))){
      if(width<head.length)continue;
      const rows=body.filter(at=>rawOf(at).length===width);
      const signs=Array.from({length:width},(_,col)=>col).filter(col=>{const filled=rows.map(at=>clean(rawOf(at)[col])).filter(Boolean);return col>0&&filled.length>0&&filled.every(cell=>signOf(cell));});
      if(!signs.length)continue;
      const kept=<T,>(raw:T[])=>raw.filter((_,col)=>!signs.includes(col));
      // The headings of the columns that are left: as many as the headings printed, in their order (a page prints "Plan
      // A" over the sign, over the figure or over both), or else the headings in the same places.
      const names=width-signs.length===named.length?named:width===head.length?kept(head):null;
      if(!names)continue;
      const nameAt=(col:number)=>names[col-signs.filter(place=>place<col).length]??"";
      const money=(col:number)=>!PREMIUM_COLUMN.test(nameAt(col))&&pricedColumn(nameAt(col));
      const figures=Array.from({length:width},(_,col)=>col).filter(col=>col>0&&!signs.includes(col));
      const anyMoney=figures.some(money);
      // A premium's sign is put back beside it, so the premium is known for one, only where a sum assured stands with it.
      const takes=(col:number)=>figures.includes(col)&&(money(col)||(anyMoney&&PREMIUM_COLUMN.test(nameAt(col))));
      const headed=signs.length===1&&names!==named&&!!head[signs[0]];
      const way=headed?0:side(signs,takes);
      if(!anyMoney||!(headed||way))continue;
      for(const at of rows){
        const raw=rawOf(at).slice();
        const mark=(sign:string|null,col:number)=>{const figure=clean(raw[col]);if(sign&&FIGURE_CELL.test(figure)&&(PREMIUM_COLUMN.test(nameAt(col))||prices(raw[0],figure)))raw[col]=join(sign,figure);};
        if(headed){for(const col of figures)if(money(col))mark(signOf(raw[signs[0]]),col);}
        else for(const col of signs)mark(signOf(raw[col]),col+way);
        put(at,kept(raw));
      }
      heading??=names;
    }
    if(heading)out[i]={...lines[i],cells:heading.filter(Boolean),rawCells:heading};
    i=body[body.length-1];
  }
  // A code after its figure, in the same cell. Under "Benefit | Premium" every figure is what the household pays: it is
  // not made an amount here. "4 RM" may be four rooms.
  let premiums=false;
  for(let i=0;i<lines.length;i++){
    const raw=(out[i].rawCells??out[i].cells).slice();
    if(raw.length<2)continue;
    if(!raw.some(cell=>/\d/.test(cell)))premiums=raw.length===2&&PREMIUM_COLUMN.test(raw[1]);
    if(premiums)continue;
    let changed=false;
    for(let col=1;col<raw.length;col++){
      const cell=clean(raw[col]),after=FIGURE_THEN_CURRENCY.exec(cell);
      if(!after||(after[2]==="RM"&&/^\d{1,2}$/.test(after[1])))continue;
      raw[col]=join(after[2],after[1])+cell.slice(after[0].length);changed=true;
    }
    if(changed)out[i]={...out[i],cells:raw.filter(cell=>cell.trim()),rawCells:raw};
  }
  return out;
}
/** A number to call is no amount ("Telephone | 62221234": seven digits or more, no thousands comma); a cover for the
 * device keeps its own ("Mobile | 800"). */
const CONTACT_LABEL=/^(?:(?:office|home|emergency|24-?hour|customer\s+service|contact|claims?)\s+)*(?:tele)?(?:phone|fax|facsimile|mobile|contact|whatsapp|hotline)(?:\s+(?:no|number|line))?\.?\s*:?$/i;
/** A small bare figure beside what the household bears may be a percentage ("Co-payment per visit | 10"). */
const COPAY_LABEL=/\bco-?\s?pay(?:ment)?s?\b/i;
/** The whole label is a cover's own name ("Death", "Critical illness benefit"): a closed list, because a list with no
 * heading row says nothing else about what its figures are ("Annual income | 80,000", "Loan | 5,000"). */
const COVER_NAMED=/^(?:(?:basic|additional|accidental|group|early|advanced?|enhanced)\s+)*(?:death|(?:term|whole)\s+life|life\s+(?:cover|insurance|assurance)|terminal\s+illness|critical\s+illness(?:es)?|dread\s+disease|major\s+illness|cancer|total\s*(?:and|&|\/)\s*permanent\s+disab(?:ility|lement)|permanent\s+(?:total\s+)?disab(?:ility|lement)|tpd|personal\s+accident|dismemberment|hospitali[sz]ation|funeral\s+expenses|repatriation|medical\s+(?:evacuation|expenses))(?:\s+(?:benefit|cover|sum\s+(?:insured|assured)))?\s*:?$/i;
/** A title that says the list under it is the cover: every word of it is one of these ("Your cover", "Schedule of
 * benefits", "Policy schedule", "Section 2 Life cover"). A closed list, because a title can call the same rows a price in
 * too many ways ("Price of each cover", "Annual amount for each cover", "Deductions"; TE2 on #1452). */
const COVER_TITLE=/^(?:(?:your|the|this|these|summary|schedule|table|list|of|and|what|is|are|we|you|cover|covers|covered|coverage|benefits?|policy|plan|insurance|assurance|certificate|insured|assured|sums?|basic|main|current|riders?|details|for|at|a\s+glance|life|term|whole|group|personal|accident|health|medical|included|provided|section|part|[a-h]|\d{1,2})\b[\s:&.\u2013-]*)+$/i;
/** The words by which the page states its currency, on a line of their own between a title and its list. */
const CURRENCY_NOTE=/^\W*(?:(?:all|benefit|monetary)\s+)*(?:amounts?|figures?|limits?|sums?|benefits?|values?)\s+(?:(?:and|benefits?|limits?|sums?|insured|assured|amounts?|on|in|this|page|schedule|table|document|policy|the|are|is|shown|stated|expressed|printed|quoted|given|below|above|here|displayed|denominated)\s+)*in\b(?!.*\b(?:(?:19|20)\d\d|years?|months?|january|february|march|april|may|june|july|august|september|october|november|december)\b).{0,40}$|^\W*(?:(?:policy|contract|plan|benefit)\s+)?currency\b/i;
/** Words that make a list one of prices or payments, wherever on the page a line of its own says them. */
const PRICED=/\b(?:premiums?|contributions?|prices?|costs?|charges?|fees?|giro|instal?ments?|deductions?|payable|payments?)\b/i;
/** The first cell of a heading row, whatever its other cell holds ("Benefit | Premium 2026", "Cover | Year 1"). */
const HEADING_FIRST=/^(?:benefits?|covers?|coverage|items?|descriptions?|types?|(?:policy|plan|cover|benefit)\s+(?:types?|names?)|name\s+of\s+(?:cover|benefit|plan)|riders?|plans?|sections?)$/i;
/** A particular of the policy that may stand above its covers with a worded value ("Life assured | Ada Cole"). */
const DETAIL_FIELD=/^(?:(?:name\s+of\s+)?(?:the\s+)?(?:policy\s*(?:holder|owner)|life\s+(?:assured|insured)|insured(?:\s+person)?|assured|insurer|proposer)|(?:policy|plan|product|contract)\s*(?:name|type|status|currency|no\.?|number)?|currency|gender|sex|occupation|smoker(?:\s+status)?|date\s+of\s+(?:birth|issue)|(?:policy\s+)?(?:issue|start|commencement|effective|end|expiry|maturity)\s+date|name)\s*:?$/i;
/** What a particular may say that means the covers under it are not held ("Policy status | Lapsed", "Contract type | Quotation"). */
const NOT_IN_FORCE=/\b(?:not|no|declin\w*|refus\w*|reject\w*|remov\w*|propos\w*|quot(?:e|ation)\w*|illustration|application|pending|lapsed?|cancel\w*|terminat\w*|surrender\w*|expired|ended|ceased|inactive|void|former(?:ly)?|previous(?:ly)?|exclu\w*|withdrawn|postponed|deceased|uninsured|waived|draft|void\w*|matured|suspended|cash\s+values?)\b/i;
/** A policy's status opens a list only when it is one of these: every other word may mean the cover is not held. */
const STATUS_FIELD=/^(?:policy|plan|product|contract)\s*status\s*:?$/i,IN_FORCE=/^(?:in[\s-]?force|active|current|issued|premium[\s-]paying|paid[\s-]up|not\s+lapsed|(?:in\s+)?free[\s-]look(?:\s+period)?)\.?$/i;
/** What the policy is, from a closed list, so that a heading over prices is never taken for it ("Policy type | Cost of cover"). */
const POLICY_KIND=/^(?:policy|plan|product|contract)\s*type\s*:?$/i;
const KIND_NAMED=/^(?:(?:individual|group|personal|family|joint|participating|non-participating|level|decreasing|renewable|regular|limited|integrated|investment-linked|universal|whole|term|life|endowment|accident|health|medical|hospital|hospitalisation|hospitalization|critical|illness|disability|income|travel|motor|home|savings?|annuity|insurance|assurance|policy|plan|cover|protection|and|of|with|riders?)\b[\s,&\/-]*)+$/i;
const INSURED_FIELD=/^(?:(?:the\s+)?name\b.*|(?:the\s+)?(?:policy\s*(?:holder|owner)|life\s+(?:assured|insured)|insured(?:\s+person)?|assured|proposer))\s*:?$/i;
/** A person's name and nothing else: capitalised words and the small words names carry ("Ravi s/o Kumar", "Ana-Maria
 * d'Souza", "Goh Siew Eng @ Lim"), with a title before or an ID in brackets after. */
const isPlainName=(value:string)=>/^(?:\p{Lu}|d['\u2019]\p{Lu})[\p{L}\p{M}'\u2019.-]*(?:,?\s+(?:(?:\p{Lu}|d['\u2019]\p{Lu})[\p{L}\p{M}'\u2019.-]*|@|bin|binte|binti|van|von|der|de|da|del|la|s\/o|d\/o|a\/l|a\/p)){0,8}(?:\s*\([\w*\- ]*\d[\w*\- ]*\))?$/u.test(value.trim().replace(/^(?:mr|mrs|ms|miss|mdm|madam|dr)\b\.?\s+/i,""));
/** One insured, or two of a joint policy ("Ada Cole and Ben Cole", "1. Ada Cole / 2. Ben Cole"), each with an age or not. */
const plainNames=(value:string)=>value.split(/\s+and\s+|\s*[&;]\s*|\s+\/\s+/i).every((one)=>isPlainName(one.replace(/^\s*\(?\d\)?[.)]?\s+/,"").replace(/,?\s+(?:aged?|age:)\s+\d{1,3}$/i,"")));
/** Whether a particular says the covers under it are not held. Only the policy's status and kind and the insured's own
 * line can: "Smoker status | No", "Expiry date | No expiry" and "Occupation | Former teacher" say nothing about it. */
function takesCoverBack(field:string,value:string):boolean{
  const name=field.replace(/\s+/g," ").trim(),said=value.replace(/\s+/g," ").trim();
  if(STATUS_FIELD.test(name))return !IN_FORCE.test(said);
  if(/^(?:policy|plan|product|contract|cover)\s*:?$/i.test(name))return NOT_IN_FORCE.test(said);
  // After the insured's name, any words in brackets or of another kind may take it back ("Ada Cole (claims paid)").
  if(/^(?:the\s+)?(?:life\s+(?:assured|insured)|insured(?:\s+person)?|assured)\s*:?$/i.test(name)&&/\p{Ll}/u.test(said))return !plainNames(said)||NOT_IN_FORCE.test(said);
  return /\b(?:type|name|policy\s*(?:holder|owner)|assured|insured(?:\s+person)?|proposer|(?:policy|plan|contract)\s*(?:no\.?|number))\s*:?$/i.test(name)&&NOT_IN_FORCE.test(said);
}
/** A particular printed in one cell: the insured's name alone ("Life assured: Ada Cole", with a title or an ID), or a
 * number or a date. Any other word after it may take the cover back ("Life assured: Ada Cole (declined)"; TE2). */
function plainParticular(words:string):boolean{
  const [,field,value]=/^([^:]{2,30}):\s*(\S.*)$/.exec(words)??[];
  if(!field||!DETAIL_FIELD.test(field.trim())||takesCoverBack(field,value))return false;
  if(STATUS_FIELD.test(field.trim()))return true;
  if(/\b(?:no\.?|number|date|date\s+of\s+(?:birth|issue))$/i.test(field.trim()))return /^[\w\/.\- ]*\d[\w\/.\- ]*$/.test(value);
  return POLICY_KIND.test(field.trim())&&KIND_NAMED.test(value.trim())||INSURED_FIELD.test(field.trim())&&isPlainName(value);
}
/** "Death | 100,000" in a list printed with no heading row, on a page that states its one currency in words. */
function unheadedAmount(lines:PageLine[],at:number,sign:string|null):PageLine|null{
  const cells=lines[at].rawCells??lines[at].cells;
  if(!sign||cells.length!==2||!COVER_NAMED.test(cells[0].replace(/\s+/g," ").trim())||!/^\s*\d{1,3}(?:,\d{3})+(?:\.\d\d)?\s*$/.test(cells[1]))return null;
  // Up through the list and any note of the currency to the title that opens it, or the top of the page. A row of words
  // over figures is a heading the reader has already declined to take for money ("Benefit | Premium"): not unheaded.
  let opened=false,detailed=false;
  for(let from=at-1;from>=0&&!opened;from--){
    const above=lines[from].rawCells??lines[from].cells,words=lines[from].text.replace(/\s+/g," ").trim();
    if(!words||(above.length<2&&CURRENCY_NOTE.test(words)))continue;
    if(above.length<2){
      // "Sum insured (S$)", and a particular printed in one cell ("Life assured: Ada Cole").
      if(COVER_TITLE.test(words.replace(/\s*\((?:in\s+)?(?:[A-Z]{0,3}\$|[A-Z]{2,3}|[\u00a3\u20ac])\)$/,"")))opened=true;
      else if(plainParticular(words))detailed=true;
      else return null;
      continue;
    }
    if(above.length===2&&takesCoverBack(above[0],above[1]))return null;
    if(above.length===2&&POLICY_KIND.test(above[0].trim())&&KIND_NAMED.test(above[1].trim()))continue;
    if(above.length===2&&(HEADING_FIRST.test(above[0].replace(/\s+/g," ").trim())||PRICED.test(above[1])))return null;
    if(above.length>2||(!/\d/.test(above[1])&&!DETAIL_FIELD.test(above[0].replace(/\s+/g," ").trim())&&!COVER_NAMED.test(above[0].replace(/\s+/g," ").trim())))return null;
  }
  // A page that opens with the rows alone may go on from a list of prices on the page before.
  if(!opened&&!detailed&&!lines.slice(0,at).some(line=>{const c=line.rawCells??line.cells;return c.length===2&&DETAIL_FIELD.test(c[0].replace(/\s+/g," ").trim());}))return null;
  // A price said on a line of its own above ("Annual premiums" over "Your cover"), or in a sentence below, is of these rows
  // too; a short title below ("Premium") heads its own.
  const alone=(line:PageLine)=>(line.rawCells??line.cells).length<2&&PRICED.test(line.text);
  if(lines.slice(0,at).some(alone)||lines.slice(at+1).some(line=>alone(line)&&/\b(?:premiums?|contributions?|giro|instal?ments?|deductions?)\b/i.test(line.text)&&line.text.trim().split(/\s+/).length>3))return null;
  // A total to pay, or a bare total, that is no less than this figure adds prices up: a sum insured is more than its premium.
  const mine=Number(cells[1].replace(/,/g,""));
  if(lines.some(line=>{const c=line.rawCells??line.cells;return c.length===2&&/\btotal\b/i.test(c[0])&&(PRICED.test(c[0])||/^\W*(?:grand\s+)?total(?:\s+(?:amount|due|to\s+pay))*\W*$/i.test(c[0]))&&Number(c[1].replace(/[^\d.]/g,""))>=mine;}))return null;
  // Nor when the sentence under the list says so ("These are the yearly premiums.", "This cover was declined.").
  let end=at+1;while(end<lines.length&&((lines[end].rawCells??lines[end].cells).length>=2||!lines[end].text.trim()))end++;
  if(/^\W*(?:these|this|the\s+(?:above|figures?|amounts?|covers?))\b.*\b(?:premiums?|contributions?|costs?|prices?|charges?|fees|declined|refused|cancelled|ended|lapsed|not\s+(?:in\s+force|included|covered)|no\s+longer)\b/i.test(lines[end]?.text??""))return null;
  const read=[cells[0],sign+cells[1].trim()];
  return {...lines[at],cells:read,rawCells:read};
}
function withColumnCurrency(printed:PageLine[]):PageLine[]{
  const lines=markSections(withRowCurrency(markSections(printed)));
  const out=lines.slice();
  const clean=(cell:string)=>cell.replace(/\s+/g," ").trim();
  const said=saidCurrencyOf(printed);
  for(let i=0;i<lines.length;i++){
    const head=lines[i].rawCells??lines[i].cells;
    if(head.length<2||head.slice(1).some(cell=>cell&&valueLike(cell)))continue;
    const unheaded=unheadedAmount(lines,i,said(i));
    if(unheaded){out[i]=unheaded;continue;}
    const cost=(cell:string)=>PREMIUM_COLUMN.test(cell);
    let marks=head.map((cell,col)=>col&&!cost(cell)?headingCurrency(withoutNote(clean(cell))):null);
    // The signs on a line of their own under the headings ("Benefit | Classic | Deluxe" / " | S$ | S$"): the two lines are
    // one heading, so it is moved down over them.
    const under=lines[i+1]?.rawCells??lines[i+1]?.cells??[];
    if(!marks.some(Boolean)&&under.length===head.length&&under.some(cell=>cell.trim())&&!clean(under[0])&&under.every(cell=>!cell.trim()||CURRENCY_ALONE.test(clean(cell)))){
      marks=head.map((cell,col)=>col&&!cost(cell)?CURRENCY_ALONE.exec(clean(under[col]))?.[1]??null:null);
      if(marks.some(Boolean)){out[i]={...lines[i],cells:[],rawCells:[]};out[i+1]={...lines[i],cells:head.filter(cell=>cell.trim()),rawCells:head};i++;}
    }
    if(!marks.some(Boolean)){
      // The first column's heading may state it for the table ("Benefits (S$) | Classic | Deluxe").
      const sign=(/\b(?:premiums?|contributions?|fees?|charges?)\b/i.test(head[0])?null:headingCurrency(clean(head[0])))??said(i);
      if(sign)marks=head.map((cell,col)=>col&&!cost(cell)&&pricedColumn(clean(cell))?sign:null);
    }
    if(!marks.some(Boolean))continue;
    const scaled=isScaled(lines,i);
    const plans=marks.filter(Boolean).length;
    let j=i+1;
    for(;j<lines.length;j++){
      if(lines[j].section)continue;
      const cells=lines[j].rawCells??lines[j].cells;
      if(cells.length!==head.length)break;
      const values=cells.slice(1).map(clean);
      if(!values.some(cell=>/\d/.test(cell))&&!values.some(cell=>WORDED_VALUE.test(cell)))break;
      if(scaled)continue;
      // A note number beside a heading, a name or a figure ("150 (1)") changes nothing here; it stays in what is read.
      const bare=cells.map(cell=>withoutNote(cell).trim()).filter((cell,col)=>marks[col]&&BARE_FIGURE.test(cell));
      // The label rule as the chat applies it under plan columns (a column that prints its currency is as plain as a
      // plan), and a figure under 100 only beside a label headed by a cost's own name ("Daily cash | 80"): a small bare
      // figure is as often a count or a scale ("Children benefit | 2").
      // A condition on the cover that prints its own number says nothing about what the figure counts ("TPD to age 65",
      // "Hospital cash (max 90 days)"), so the label is judged without it: "Entry age" and "Cover to age" keep theirs.
      // A figure that repeats the condition's number is the condition, not an amount ("Daily cash up to 90 days | 90").
      const conditions=clean(cells[0]).match(COVER_CONDITION)?.flatMap(said=>said.match(/\d+/g)??[]).map(Number)??[];
      if(bare.some(cell=>conditions.includes(Number(cell.replace(/,/g,"")))))continue;
      const label=withoutNote(clean(cells[0])).replace(COVER_CONDITION," ").replace(/\s+/g," ").trim();
      if(!bare.length||!/\p{L}{2}/u.test(label)||(CONTACT_LABEL.test(label)&&bare.some(cell=>/^\s*\d{7,}\s*$/.test(cell)))||!saidLabelPrices(label,bare,Math.max(plans,2)))continue;
      const least=Math.min(...bare.map(cell=>Number(cell.replace(/,/g,""))));
      if(least<100&&!SAID_COST_HEAD.test(saidHead(label))&&!(least>=10&&PAID_EACH.test(label)&&!COUNTED_EACH.test(label)&&!COPAY_LABEL.test(label)))continue;
      const read=cells.map((cell,col)=>marks[col]&&BARE_FIGURE.test(withoutNote(cell).trim())?marks[col]+cell.trim():cell);
      out[j]={...lines[j],cells:read.filter(cell=>cell.trim()),rawCells:read};
    }
    i=j-1;
  }
  return out;
}
export function benefitRows(printed:PageLine[]):BenefitRow[]{
  const lines=withColumnCurrency(printed);
  const rows:BenefitRow[]=[];
  // Tables with a heading row are read by column, so each value keeps the
  // column it was printed under; their lines are not read again below.
  const tables=findTables(lines);
  const inTable=new Set<number>();
  // A table under a pro-ration factor or premium heading is not a benefit
  // schedule, read by column or not (see NOT_A_BENEFIT_TABLE).
  const underExcludedHeading=(from:number)=>{
    for(let i=from;i>=0;i--){
      const whole=lines[i].text.replace(/\s+/g," ").trim();
      if(NOT_A_BENEFIT_TABLE.test(whole))return true;
      if(i<from&&(NEW_TABLE.test(whole)||tables.some(table=>i>table.from&&i<table.to)))return false;
    }
    return false;
  };
  for(const table of tables){
    for(let i=table.from;i<table.to;i++)inTable.add(i);
    // Round 7 (port): in a two-column schedule a row that says the cover is not there ("Outpatient: Not included
    // in this plan") is a line about what is excluded, not a benefit.
    const twoColumn=table.header.length===2;
    if(!underExcludedHeading(table.from)&&!paymentsTable(table.header,lines[table.from-1]?.text??"")&&!movedMoney(table.header,linesAbove(lines,table.from)))rows.push(...tableRows(lines,table).filter(row=>!(twoColumn&&/^(?:not (?:included|covered|applicable|available)|excluded|nil|none)\b/i.test(row.value.trim()))));
  }
  let stem:string|null=null,suppressed=false;
  // A two-column table states "Head" once and leaves the rows beneath it to
  // continue with a bare dash. Those rows were stored as "- Equals to or
  // greater than 5% but less than 8%", which belongs to no part of the body and
  // to neither burns table, so nothing downstream could tell them apart.
  let area:string|null=null,section:string|null=null;
  // A line that finished the amount of the row above it is part of that row, never a row of its own.
  const consumedLines=new Set<number>();
  // A short list of payments is often not found as a table (two columns, or a first column of bare numbers). Its heading
  // row is read the same way: under one that heads the household's payments, the rows named by nothing but time are not
  // benefits ("Month | Amount deducted" over "January 2027 | S$140.00"). The list ends at the first row that is named.
  // The same for a two-column list of what each benefit costs ("Benefit | Annual premium"): every row under it is a
  // premium, until the next heading. A line that only finishes a wrapped name ("(per policy year)") ends nothing.
  // Under a heading of money that has moved every row is one, whatever names it, until the next heading.
  let underPayments=false,underPremiums=false,underMoved=false;
  for(const [index,line] of lines.entries()){
    if(inTable.has(index)){underPayments=false;underPremiums=false;underMoved=false;continue;}
    if(consumedLines.has(index))continue;
    const whole=line.text.replace(/\s+/g," ").trim();
    if(NOT_A_BENEFIT_TABLE.test(whole))suppressed=true;
    // A premium table ends where the next table or the next bulleted section starts ("• Disability Benefit Schedule"):
    // left on to the foot of the page, it hid the benefit schedule printed under the premium rates.
    else if(suppressed&&(NEW_TABLE.test(whole)||(startsBenefitSchedule(line)&&!firstValueRowIsBand(lines,index))))suppressed=false;
    if(suppressed)continue;
    const valueIndex=line.cells.findIndex(isValueCell);
    if(line.cells.length<2){if(!/^[\p{Ll}(]/u.test(whole))underMoved=false;}
    else if(movedMoney(line.cells,linesAbove(lines,index)))underMoved=true;
    // Any other row with no figure and no worded value heads something new.
    else if(underMoved&&!line.cells.some(cell=>/\d/.test(cell)||valueLike(cell)))underMoved=false;
    if(underMoved&&valueIndex>=0)continue;
    if(valueIndex<0){
      underPayments=line.cells.length>=2&&paymentsTable(line.cells,lines[index-1]?.text??"");
      // Inside the list, a row whose cell is not read as an amount ("Rider D | 35.00", "Maturity | Refund of all
      // premiums paid") is a row of the list; only a line whose first cell heads a column starts something new.
      if(line.cells.length>=2){
        // A heading wrapped over two lines ("Benefit | Monthly", then "contribution" alone) is read whole.
        const under=lines[index+1],wrapped=under&&!inTable.has(index+1)&&under.cells.length===1&&under.text.trim().length<=30&&!AMOUNT.test(under.text)?" "+under.text.trim():"";
        if(!(underPremiums&&line.cells.length===2&&!LABEL_HEADING.test(line.cells[0].replace(/\s+/g," ").trim()))){underPremiums=line.cells.length===2&&(premiumChargedColumn(line.cells,1)||(!!wrapped&&premiumChargedColumn([line.cells[0],line.cells[1]+wrapped],1)));}
      }
      // A line on its own that heads a list of premiums ("Premium payable", then "Basic plan | S$420.00", "Rider |
      // S$152.40", "Total | S$572.40") is weaker evidence than a column heading: a short schedule prints its premium and
      // then its cover under the same line. The list's own total decides: the rows above a Total row that add up to it,
      // to the cent, are the premium's parts, whatever they are named, and nothing else under the heading is touched
      // (Critic 2 and Test engineer on #1423).
      else if(PREMIUM_LIST_HEADING.test(whole)){for(const at of premiumBreakdown(lines,index))consumedLines.add(at);}
      else if(!/^[\p{Ll}(]/u.test(whole))underPremiums=false;
    }
    else if(underPremiums&&line.cells.length===2&&PREMIUM_FIGURE.test(line.cells[1].replace(/\s+/g," ").trim()))continue;
    else if(underPayments){
      if(namedByTime(line.cells.slice(0,valueIndex).join(" ").replace(/\s+/g," ").trim()))continue;
      underPayments=false;
    }
    if(valueIndex<0||line.cells.length<2){
      // "2. Permanent Total Loss of" carries no amount of its own but names the
      // rows under it, which would otherwise read as "(b) Whole eye".
      const heading=line.cells.join(" ").replace(/\s+/g," ").trim();
      if(BURN_SECTION.test(heading)){section=heading;area=null;}
      if(/^\d+[.)]\s+\S/.test(heading)&&heading.length<=90&&!AMOUNT.test(heading))stem=heading;
      continue;
    }
    if(valueIndex<1)continue;
    // A lone ":" printed between the name and its amount ("Treatment for : 10% of …") is not part of the name.
    const stated=line.cells.slice(0,valueIndex).filter(cell=>!/^[:：]$/u.test(cell.trim())).join(" ").replace(/\s+/g," ").trim();
    // Judge what the row itself says before anything is appended to it, so a
    // premium rate table's "50-54" cannot be rescued by the prose beside it.
    if(stated.length<2||stated.length>140||!namesABenefit(stated))continue;
    const continued=withContinuation(stated,lines,index,line.cells[valueIndex]);
    if(continued.consumed!=null)consumedLines.add(continued.consumed);
    let label=continued.label;
    if(label.length<2||label.length>140)continue;
    if(BURN_BAND.test(label)){
      // The row states its own area ("Head - ...") -- remember it for the rows
      // beneath, which state only a dash.
      const own=/^([A-Za-z][A-Za-z ]{1,14}?)\s*[-\u2013]\s*(?=equals? to)/i.exec(label);
      if(own)area=own[1].trim();
      else if(area)label=area+" - "+label.replace(/^[-\u2013]\s*/,"");
      if(section&&!label.toLowerCase().startsWith(section.toLowerCase()))label=section+" \u00b7 "+label;
      if(label.length>140)continue;
    }
    // A numbered row that itself carries "(a)" opens a group; the "(b)", "(c)"
    // rows beneath it inherit its wording so each one stands on its own.
    const opened=parentStem(label);
    if(opened)stem=opened;
    else if(stem&&SUB_ROW.test(label)&&!/^\d/.test(label))label=stem+" "+label;
    else if(/^\d+[.)]/.test(label))stem=null;
    if(label.length>140||!namesABenefit(label))continue;
    rows.push({label,value:(line.cells[valueIndex].trim()+continued.valueSuffix).trim(),line:continued.valueLine?wrappedLine(label,line.cells[valueIndex].trim()+continued.valueSuffix):line.text,index});
  }
  return rows.sort((a,b)=>a.index-b.index);
}

/** Round 7: cost-sharing lines printed outside a table ("Deductible per
 * policy year (A ward, age 80 and below)<TAB>S$3,500", "Co-insurance on
 * claimable amount above the deductible<TAB>10%"). They are never benefits
 * (benefitRows leaves them out); the catalog stores them as the schedule
 * terms they are, typed by their label, so "what is dad's deductible?" can
 * be answered from the page that prints it. */
export function costSharingRowsFromText(text:string):BenefitRow[]{
  const lines=withColumnCurrency(linesFromStoredText(text));
  const inTable=new Set<number>();
  for(const table of findTables(lines))for(let i=table.from;i<table.to;i++)inTable.add(i);
  const rows:BenefitRow[]=[];
  for(const [index,line] of lines.entries()){
    if(inTable.has(index)||line.cells.length!==2)continue;
    const [label,value]=line.cells.map(c=>c.replace(/\s+/g," ").trim());
    if(!COST_SHARING_LABEL.test(label)||PAYMENT_LABEL.test(label)||label.length>140)continue;
    if(!(isValueCell(value)||/^\d{1,3}(?:\.\d+)?\s?%/.test(value)||WORDED_VALUE.test(value)))continue;
    rows.push({label,value,line:line.text,index,tier:null,fromTable:false});
  }
  return rows;
}

/** Rebuilds lines and cells from stored page text.
 *
 * Tabs and newlines are preserved when a page is saved, so a document already
 * in the database can be re-read as a table without re-opening the PDF. */
export function linesFromStoredText(text:string):PageLine[]{
  return (text??"").split("\n").map((line,index)=>{
    const rawCells=line.split("\t").map(cell=>cell.trim());
    const cells=rawCells.filter(Boolean);
    return {cells,rawCells,text:line,y:-index};
  }).filter(line=>line.cells.length>0);
}
export function benefitRowsFromText(text:string){return benefitRows(linesFromStoredText(text));}
