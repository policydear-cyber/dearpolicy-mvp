/** Whether a row of a table that states its currency once (in words above it, or in a column heading) prices its bare
 * figure, judged by the row's own label: never a count, a time, a share, a rate or a code. One list for the chat's
 * answer check (lib/simple-chat/verify.ts) and the document row reader (lib/documents/layout.ts), so a figure one of
 * them will not call money is not stored as money by the other. Moved here unchanged from verify.ts. */
const numbersIn = (text: string) => [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, ""))).filter(Number.isFinite);
/** What a column heading must say for its plain figures to be money: its head word is a money word ("Sum insured",
 * "Limit per policy year", "What we pay"), or it is a plan ("Plan B", "Child Plan"); never with a unit, a share or a
 * count in it ("Limit (days)", "Co-pay %"). A heading whose head word is anything else ("Hours", "Shares", "Benefit
 * duration", "Payout frequency", "Plan code") heads no money. */
export const SAID_MONEY_HEAD = /\b(?:amounts?|limits?|sums?|benefits?|cash|income|premiums?|expenses|allowance|assurance|payable|fees?|assured|insured|cover(?:age)?|payout|indemnity|compensation|deductible|excess|pays?|paid)$/i;
export const SAID_PLAN_COLUMN = /^(?:[\w-]+\s+)?plan(?:\s+(?!no\b|id\b|ref\b)\w{1,3})?$/i;
/** Whether the head of a label or a column heading is a money word: the words before any comma, bracket or "at/until/
 * for/from/within/per/each ..." ("Death benefit, any age", "Lump sum at age 18", "Limit per
 * policy year"; never "Benefit age", "Premium term years", "Sum assured multiplier", "Amount of claims"). */
export const saidHead = (text: string) => text.split(/[,;:(\[–]|\s-\s|\s(?:of|on|in|at|until|till|for|from|within|if|while|when|after|before|up\s+to|per|each|every)\s/i)[0].trim();
export const saidMoneyHead = (text: string) => SAID_MONEY_HEAD.test(saidHead(text));
/** The head words that name a cost in money at any size ("Ambulance fees", "Daily cash", "Policy excess"). */
export const SAID_COST_HEAD = /\b(?:fees?|expenses|cash|income|allowance|deductible|excess|cash\s+benefit|income\s+benefit)$/i;
/** A word of count, time, share or rate. */
export const SAID_COUNT_WORD = /%|\b(?:rates?|units?|points?|percent(?:age)?|per\s+cent|ages?|years?|yrs?|days?|nights?|months?|weeks?|hours?|hrs?|visits?|sessions?|times?|number|nos?\.?|count|dates?|expir\w*|ends?|start|until|duration|period|quantity|qty|stay|trips|weight|claims|co-?insurance|cooling-off|term(?!\s+(?:life|assurance|insurance|care|rider|benefit)))\b/i;
/** In a column heading any bracket names a unit too ("Limit (days)", "Benefit (weeks)"); in a row label a bracket is
 * part of the cover's name ("Death benefit (any cause)"). */
/** A bracket in a row label that is part of the cover's name: the table's own currency, or plain lower-case words
 * ("(any cause)", "(public transport)", "(accident)"). A code, a sign, a digit or a short token in a bracket may be
 * another currency or a unit ("(RM)", "(JPY)", "(mths)", "(kg)", "(x salary)", "(000)"), and the row is not priced. */
export const saidLabelBracketsPlain = (label: string) => [...label.matchAll(/\(([^)]*)\)?/g)].every((m) => {
  const inside = m[1].trim();
  if (/^(?:S\$|SGD)$/.test(inside)) return true;
  const words = inside.split(/\s+/);
  // Each word is three letters or more, a few joining words aside ("(sq ft)", "(cu m)" are units), and none names a
  // currency ("(pounds)", "(us dollars)") or a multiple.
  return m[0].endsWith(")") && words.every((w) => /^[a-z]+(?:-[a-z]+)*,?$/.test(w) && (w.replace(",", "").length >= 3 || /^(?:a|an|of|in|on|at|to|by|or|as|if|no),?$/.test(w))
    && !/^(?:multiples?|salary|pct|percent|dollars?|pounds?|sterling|euros?|yen|yuan|renminbi|rupees?|rupiah|ringgit|baht|pesos?|francs?|won|dong|dirhams?|rand|kroner?|krona|cents?|sen|persons|people|pieces|kilograms|kilometres|metres|litres|hours|minutes)$/.test(w.replace(",", ""))) && (words.length > 1 || inside.length >= 6);
});
export const SAID_NOT_MONEY_COLUMN = new RegExp(String.raw`\((?!S\$\)|SGD\))[^)]*\)|${SAID_COUNT_WORD.source}`, "i");
/** How often a sum applies, which is not what the column counts ("Limit per policy year", "Amount per night", "Long-term limit"). */
export const SAID_APPLIES = /\b(?:per|each|every|a|any\s+one)\s+(?:\w+\s+){0,2}?(?:year|day|night|week|month|visit|period(?:\s+of\s+insurance)?|annum|accident|person|disability|claim|event|admission|illness|injury|life)\b|\b(?:long|short)-term\b/gi;
/** A row label whose figure is never money, whatever else it names ("Benefit multiple", "Number of claims", "Policy no"). */
export const SAID_NEVER_MONEY_LABEL = /\b(?:number\s+of|no\.?\s+of|multiple\s+of|yield|factor|interest|discount|certificate|policy\s+no\.?|ref(?:erence)?|code|multiplier|ratio|instalments?|frequency|deferment|cycles?|ceases?|members?|mileage|id|shares?|capacity|distance|headcount|clinics?|hotline|account|postal|customer|steps|engine|odometer|staff|serial|receipt|agent|minutes|altitude|depth|tel|gst|feet|kilometres|km|holdings?|loading|proportion|invoice|notice|note|illustration|treatments|consultations|dependants|occasions|index)\b|^(?:policy|claim)\s+benefit$|\b(?:level|class|type)(?:\s+(?:of\b.*|\d+))?$|\bmultiple$|^(?:policy|schedule)$|%|^(?:plan|tier|option|class|level|benefits?|cover|item|description|section|year)$/i;
/** Whether a row of a table whose currency is said in words prices its figure, by its label: never a count, a time, a
 * share or a rate, wherever the word stands in the label;
 * a figure under 1,000 ("10", "365", "3.50") or a year-like one ("2,049") only when the label's head word is money,
 * unless each sits under a plan column. */
export function saidLabelPrices(label: string, cells: string[], plans: number): boolean {
  // A word of count, time, share or rate anywhere in the label means its figure is not priced, whatever money word is
  // beside it ("Benefit days", "Days of benefit", "Benefit (days)", "Time limit", "Lump sum at age 18"); only how often a
  // sum applies is set aside first ("per policy year", "each accident").
  if (SAID_NEVER_MONEY_LABEL.test(label) || SAID_COUNT_WORD.test(label.replace(SAID_APPLIES, " ")) || !saidLabelBracketsPlain(label)) return false;
  // A figure printed with a leading zero is a code ("048,583").
  if (cells.some((c) => /^\s*0\d/.test(c))) return false;
  const values = cells.flatMap((c) => numbersIn(c).slice(0, 1));
  const small = values.some((v) => v < 1000);
  const year = values.length === 1 && Number.isInteger(values[0]) && values[0] >= 1900 && values[0] <= 2100;
  // A bare four-digit figure in the range of years, as printed, is a year under any label ("Sum assured	2049"): an
  // amount of that size is printed with its thousands comma or its cents ("2,049", "2,049.00").
  if (cells.some((c) => /^\s*(?:19|20)\d\d\s*$/.test(c))) return false;
  // A year-like figure beside a word of renewal or maturity is a year ("Renewal premium	2,027").
  if (year && /\b(?:renew\w*|matur\w*|commenc\w*|anniversar\w*|vest\w*|first|last|final|survival|endowment)\b/i.test(label)) return false;
  // Under 100, only a label headed by a cost's own name is money ("Ambulance fees	50", "Daily cash	80"): a limit may
  // be a limit of hours or kilograms ("Delay limit	6") and a benefit a count or a scale ("Children benefit	2").
  // Nor is a figure under 100 beside a bracketed label: the bracket may name what is counted ("Cover (persons)	4").
  const tiny = values.some((v) => v < 100);
  if (tiny && /\(/.test(label)) return false;
  return (saidMoneyHead(label) && (!tiny || SAID_COST_HEAD.test(saidHead(label)))) || (!year && (!small || plans > 1));
}
