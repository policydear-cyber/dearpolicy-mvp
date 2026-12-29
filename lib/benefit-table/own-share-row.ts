/** "Deductible: S$3,500" stood in an Ask answer beside the benefits, and nothing said it is the household's own money (chat loop probe,
 * 26 Dec). A row is their part of a bill only when its whole name is one of a closed list and its line prints nothing but the figure:
 * a cover that takes a deductible over ("Deductible waiver", "Rental vehicle excess") pays it, so in doubt the row stays as it is.
 * Pure; any insurer.
 *   Test: scripts/simple-answer/own-share-row-test.ts */
import type { TableRow } from "./assemble";

const KIND = String.raw`(?:(?:annual|yearly|inpatient|in-patient|outpatient|out-patient|hospital|hospitali[sz]ation|surgical|day\s+surgery|policy|your|gp|clinic|specialist|panel|emergency|room)\s+){0,2}`;
const EACH = String.raw`(?:(?:per|each|every|a|an)\s+(?:policy\s+)?(?:year|claim|visit|admission|accident|event|treatment|consultation|person|insured\s+person|insured|disability|illness)|per\s+annum)`;
const NAME = new RegExp(String.raw`^${KIND}(?:deductibles?|co-?\s?pay(?:ments?)?|co-?\s?insurance|out[\s-]of[\s-]pocket\s+(?:maximum|limit|cap)|(?:policy|own\s+damage|windscreen)\s+excess)(?:\s+(?:amount|limit|cap|maximum))?(?:\s*\(?${EACH}\)?){0,2}$`, "i");
/** The name or the line says the figure is the most they pay, not what each bill costs them ("Co-insurance 10%, capped at S$3,000"). */
const MOST = /\b(?:max(?:imum)?|limit|cap(?:ped)?|up\s+to)\b/i;
const SUM = String.raw`(?:(?:S|SG|US|HK|A|NZ)?\$|RM|[A-Z]{3}|[\u20ac\u00a3\u00a5\u20b9])?\s?\d[\d,]*(?:\.\d+)?(?:\s?[A-Z]{3})?`;
const CELL = new RegExp(String.raw`^(?:\d{1,2}\s?%\s*,?\s*(?:of\s+(?:the\s+)?(?:bill|claim|cost)s?\s*,?\s*)?)?\(?(?:(?:capped\s+at|up\s+to|max(?:imum|\.)?(?:\s+of)?|subject\s+to\s+(?:a\s+)?maximum\s+of)\s+)?${SUM}(?:\s+(?:S\$|US\$|HK\$|A\$|\$|RM)\s?\d[\d,]*(?:\.\d\d)?(?![\d%])){0,5}(?:\s*\(?${EACH}\)?){0,2}\)?(?:\s*\((?:ward|class)\s+[A-C][1-4]?\+?\))?\.?$`);
/** A cover with a fourth part in its key is a rider (coverKeyOf). Names of a cover or part that pays the share, or takes it over. */
const TAKES_IT = /\b(?:waiv\w*|reimburs\w*|refund\w*|rebates?|buy[\s-]?back|top[\s-]?up|supplement\w*|riders?|\w*gap|shortfall|rent\w*|hired?|excess|deductible|co-?\s?pay\w*|co-?\s?insurance|cash\s?back)\b/i;

export type OwnShareRow = Pick<TableRow, "benefit" | "figure" | "source"> & Partial<Pick<TableRow, "section" | "cover" | "product" | "plan" | "coverKey" | "conditions" | "besideAmount" | "youPay">>;
/** What a row that is the household's own share is called: "the part you pay", or "the most you pay"; null for every other row. */
export function ownShareRow(r: OwnShareRow): "the part you pay" | "the most you pay" | null {
  const f = r.figure, name = r.benefit.trim();
  if (f.kind !== "printed" || f.unit === "per_day" || !NAME.test(name) || (r.coverKey ?? "").split("|").length > 3 || r.besideAmount) return null;
  if (TAKES_IT.test([r.section, r.cover, r.product, r.plan].filter(Boolean).join(" | "))) return null;
  const line = r.source.excerpt.trim(), own = line.toLowerCase().startsWith(name.toLowerCase()) ? line.slice(name.length).replace(/^\s*[:\u2013\u2014-]?\s*/, "") : line;
  if (r.conditions?.some((c) => !line.includes(c.trim()))) return null;
  const cells = own.split(/[\t\n|]/).map((c) => c.trim()).filter(Boolean);
  if (!cells.length || !cells.every((c) => CELL.test(c))) return null;
  return MOST.test(name) || cells.some((c) => MOST.test(c)) ? "the most you pay" : "the part you pay";
}

/** A heading that says the insurer pays what stands under it: "What we pay", "Benefits payable", "Items covered". */
const WE_PAY = /\b(?:we|us|our|insurer|plan|policy|rider|cover)\b.*\b(?:pays?|paying|payments?|covers?|covered|reimburses?|refunds?)\b|\b(?:benefits?|amounts?|sums?)\s+payable\b|\b(?:items|amounts?|expenses|benefits?)\s+(?:we\s+(?:will\s+)?)?cover(?:ed)?\b|\bcovered\s+(?:under|by|items|expenses)\b|\bbenefits?\s+you\s+(?:will\s+)?(?:receive|get)\b|\b(?:paid|met|borne)\s+by\s+(?!you\b|the\s+(?:insured|member|patient|policyholder)\b)/i;
/** Words that the share is met by somebody else, on a line that speaks of it or stands right under it. */
const MET = /\b(?:waiv\w*|reimburs\w*|refund\w*|cover(?:s|ed)?|(?:we|insurer|plan|policy|rider|employer|company|scheme)\s+(?:will\s+)?(?:pays?|bears?|meets?)|(?:paid|met|borne)\s+by|most\s+we|nil|zero|(?:no|without(?:\s+(?:a|any))?)\s+(?:deductibles?|co-?\s?pay\w*|co-?\s?insurance|excess)|not\s+(?:apply|applicable|payable|need|have\s+to|required|charged))\b/i;
const SHARE_WORD = /\b(?:deductibles?|co-?\s?pay\w*|co-?\s?insurance|out[\s-]of[\s-]pocket|excess)\b/i;
/** Another row or cover of the person takes the share over: a rider's "Deductible and co-insurance | As charged", in its own document. */
const takenOver = (o: TableRow, r: TableRow) => o !== r && [o.benefit, o.section, o.cover, o.product].some((n) => !!n && SHARE_WORD.test(n) && !NAME.test(n.trim()) && (o.coverKey !== r.coverKey || MET.test(n)));
/** "Section 5 Rental car": a line with no cell or sum of its own. */
const heading = (l: string) => !l.includes("\t") && !/\d{3}|\d\.\d|%/.test(l) && l.split(" ").length <= 8 && !/[.]$/.test(l);
/** The same for a row among its person's rows and on its page: only under a cover that also prints a benefit of its own in that document (one
 * that prints shares alone may be the plan that pays them), under no heading of what the insurer pays, and with no line on the
 * page that says somebody else meets it (Test engineer, rounds 58 and 59). */
export function ownShareIn(r: TableRow, rows: readonly TableRow[], page: string | null | undefined): "the part you pay" | "the most you pay" | null {
  const said = ownShareRow(r);
  if (!said || !page || (r.section && (WE_PAY.test(r.section) || MET.test(r.section)))) return null;
  if (!rows.some((o) => o !== r && o.coverKey === r.coverKey && o.source.documentId === r.source.documentId && !o.youPay && !o.coverLine && !SHARE_WORD.test(o.benefit) && !/\bpremium\b/i.test(o.benefit) && o.figure.kind === "printed" && o.figure.amount > 0)) return null;
  if (rows.some((o) => takenOver(o, r))) return null;
  const lines = page.split(/\r?\n/).map((l) => l.replace(/[ \u00a0]+/g, " ").trim()).filter(Boolean), plain = (t: string) => t.replace(/\s+/g, " ").trim();
  const at = lines.findIndex((l) => plain(l).includes(plain(r.source.excerpt)));
  if (at < 0) return null;
  if (lines.slice(0, at).some((l) => heading(l) && (WE_PAY.test(l) || (TAKES_IT.test(l) && !NAME.test(l))))) return null;
  if (lines.some((l, i) => i !== at && MET.test(l) && (SHARE_WORD.test(l) || (i === at + 1 && !l.includes("\t"))))) return null;
  return said;
}
