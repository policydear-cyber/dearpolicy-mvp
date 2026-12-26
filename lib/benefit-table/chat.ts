/** Ask DearPolicy on the benefit table: the chat's amounts come only from each person's table rows. Pure.
 *
 * The table is shown to the model as numbered rows (R1, R2, ...) next to the documents. The model never types an amount:
 * an amount statement names a row, and the server writes that row's figure, person and page into the statement before
 * the simple chat's own checks (lib/simple-chat/verify.ts, unchanged) re-check it against the stored pages. An amount
 * statement without a row, with a row that does not exist, or with another person's row is dropped. So every amount the
 * household sees in the chat is an amount on their Coverage page, checked twice. */
import { billFits, plainBill } from "./plain-bill";
import { youPayThis } from "./you-pay";
import { notInForceNote } from "./row-status";
import type { BenefitTable, Figure, PersonCover, TableRow } from "./assemble";
import type { Source } from "./check";
import { benefitNamesRead, figureText, periodWords } from "./assemble";
import { benefitName, benefitNames, qualifierText } from "./headline";
import { coverSheet, kindOfName } from "@/components/cover-kinds";
import type { Household } from "@/lib/simple-chat/library";
import { documentId, escapeText, unreadable } from "@/lib/simple-chat/library";
import { type ServerFigure, LEFT_OUT_AMOUNT, LEFT_OUT_FACT, docLabel, childrenSaid, conditionApplies, locateQuote, matchMember, membersNamedIn, readModelAnswer, rowWithContinuation, sentences, statesMoney, readStayRule, documentOwnWords, verifyAnswer, type StayRule } from "@/lib/simple-chat/verify";
import { CAP_WORDS, POLICY_START } from "./check";
import { noteMultiple, sameNote, type Multiplier, type RowFacts } from "./multiplier";
import { withoutChildLimit } from "./child-limit";
import { KIND_WORDS, kindAbove, kindSettled, kindsForInjury, namedKinds, rowFractureKind } from "./fracture-kind";
import { dayText, printedDay, singaporeDay } from "./dates";
import { moneyFiguresIn } from "@/lib/chat/answer-verification";
import { MONEY_SIGN, anyMoneyFigures, statedCurrencyCode } from "@/lib/format/currency";
import { PREMIUM } from "@/lib/coverage/table-figures";
import { readablePolicyName } from "@/lib/coverage/home-card";
/** Every benefit name the reading of a row's document named (assemble.ts benefitNamesRead), also rows no person's table
 * shows: what a row multiple's case may not name (multipleFacts). Kept beside the rows, never on them. */
const READ_NAMES = new WeakMap<object, string[]>();

/** The date a cover began, for judging whether a waiting period could still be running: a printed start date, and nothing
 * else. A printed "as of" date is when a summary or value was produced (often this month), not when the cover began; read as
 * a start it made a 2024 policy "started recently" and hid its intensive care benefit (live check 26 Nov). Where the cover
 * was printed on several documents, the latest start any of them prints: a recent start on a copy that was not kept still
 * means the cover may be inside a waiting period (Test engineer, #611). */
export function coverStart(c: { startDate?: string | null; copyStarts?: string[] }): string | null {
  const all = [c.startDate, ...(c.copyStarts ?? [])].filter((d): d is string => !!d);
  let latest: string | null = null, at = -Infinity;
  for (const d of all) { const day = printedDay(d); if (day != null && day > at) { at = day; latest = d; } }
  return latest ?? all[0] ?? null;
}
export type ChatRow = TableRow & { id: string; docIndex: number; baseDocIndex: number | null;
  /** The limit's own line, or the same benefit's line for the same figure in another of the person's documents, says the
   * cost is paid when it is less ("up to $10,000 of the costs ..., whichever is lesser", release-set H7). */
  lesserOf?: boolean;
  /** The date the person's cover started, as its own cover line prints it (its start date only, never an "as of" date): a
   * cover this new may still be inside a waiting period. */
  coverSince?: string | null;
  /** The row's own conditions are always on its card (a total limit's printed sentence: totalLimitRows). */
  scopeOnCard?: boolean;
  /** The row is a premium the household pays, as its cover line prints it (coverRows: the premium, its parts, the first
   * year's premium). Set only there: a row made any other way is never a premium here. */
  premium?: true };
/** `labels`: the server's own wording of each statement it wrote. The chat's checks keep exactly these words (verifyAnswer's
 * serverWords), and an amount whose statement does not read exactly one of them is refused (keepLabelledAmounts). */
export type RowReport = {
  /** The question asked because a fracture row's amount waits on which kind of fracture it was (amountsFromRows). */
  fractureQuestion?: string;
  dropped: { why: string; text: string; notFit?: boolean; row?: string;
  /** The amount is a row's that its document prints for more than one person without saying whose (WithheldRow): the
   * household hears where it is printed (noteLeftOutAmounts), never that it could not be found. */
  withheld?: { note: string } }[]; labels: string[];
  /** For each label of a daily row: the first paid day and the most days the table read for it (one entry per row). */
  days?: Record<string, { fromDay: number | null; maxDays: number | null; alone: boolean; mostBelow?: boolean;
    /** The row's days are days in hospital (stayRow), not days of disablement or leave. */
    stay?: boolean }[]>;
  /** Each "<benefit> also depends on this: <condition>" point, with the condition's own words and the rows whose cards it
   * is said for; and each row's card as given (its label and person). Read by dropConditionsOnCards. */
  conditionPoints?: { text: string; condition: string; rows: string[] }[];
  cards?: Record<string, { text: string; person: string | null }>;
  /** The labels given only for premium rows (ChatRow.premium): an answer whose every amount is one of these gives no benefit
   * amount (noteNarrowedPages). */
  premiumLabels?: string[];
  /** The labels of cards for a list cover (critical illnesses, listed injuries) whose list the pages shown do not print
   * (eventFit "list_not_shown"): each gets a note that the insurer confirms whether the event is on the list. */
  listNotShown?: { label: string; name: string; person: string }[];
  /** Cards shown although a dated waiting period has not ended, because the household gave no date for the event: each
   * gets a note with the day the waiting period ends (noteWaitingUndated). */
  waitingUndated?: { label: string; name: string; person: string; ends: string; from: string; days: number }[];
  /** Cards left out because the event falls inside a dated waiting period: each gets a note naming the cover, its person
   * and the period, even when the answer's own words name the cover (noteWaitingHidden). */
  waitingHidden?: { name: string; person: string; ends: string; from: string; days: number; may: boolean; key: string }[];
  /** Covers of the same kind as a card's (critical illness, death ...), held by a person who has a card, with a figure in
   * the table, that the answer never mentions: named in one note so a documented benefit is never silently left out
   * (noteAlsoInDocuments). */
  alsoIn?: { cover: string; people: string[] }[];
  /** In an answer about an event: covers of the same kind as a person's card whose own schedule row marks them not in force
   * ("Manual Lapse"), never mentioned by the answer (noteLapsedOfKind). */
  lapsedOfKind?: { cover: string; people: string[]; status: string }[];
  /** A card for a cover's own sum insured whose cover names no event it is paid on, given in an answer about an event
   * (noteBareSums). */
  bareSums?: { label: string; name: string; person: string; event: boolean; listed?: boolean }[];
  /** The percentage rows worked out on a person's own sum insured, as pointers the chat's checks verify and work out again
   * (verifyAnswer's serverFigures). */
  figures?: ServerFigure[] };

/** A row with its own figure that the table shows for no one, because its document prints it for two or more people and
 * does not say whose (assemble.ts notToldRows), with where it is printed in the library. */
export type WithheldRow = { benefit: string; value: number | null; excerpt: string; docIndex: number; page: number };
export function withheldRows(table: BenefitTable, household: Household): WithheldRow[] {
  const index = new Map(household.documents.map((d, i) => [d.policyId, i]));
  return (table.notToldRows ?? []).flatMap((r) => { const docIndex = index.get(r.source.documentId);
    return docIndex == null ? [] : [{ benefit: r.benefit, value: r.value, excerpt: r.source.excerpt, docIndex, page: r.source.page }]; });
}
/** What the household hears for an amount left out because its row is printed for several people without saying whose. */
export const withheldNote = (benefit: string, where: string) =>
  `The amount for ${benefit} is printed in ${where}, but the document prints it for more than one insured person and does not say whose it is, so it is not shown here as anyone’s. Check that page, or ask the insurer.`;
const flatWords = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
/** The withheld row a dropped amount statement is about: its quote is that row's printed words, or it names that row's
 * benefit and prints its figure. One row only; otherwise none. */
function withheldFor(raw: Record<string, unknown>, withheld: WithheldRow[], household: Household): { note: string } | undefined {
  if (!withheld.length) return undefined;
  const quote = typeof raw.quote === "string" ? flatWords(raw.quote) : "";
  const said = flatWords([raw.text, raw.rowBenefit].filter((x) => typeof x === "string").join(" "));
  const figures = [raw.amount, raw.text, raw.quote].flatMap((x) => typeof x === "string" ? anyMoneyFigures(x).map((f) => f.value) : []);
  const hits = withheld.filter((w) => {
    const ex = flatWords(w.excerpt);
    if (quote.length >= 8 && (ex.includes(quote) || quote.includes(ex))) return true;
    const name = flatWords(w.benefit);
    return name.length >= 3 && ` ${said} `.includes(` ${name} `) && w.value != null && figures.some((v) => Math.abs(v - w.value!) < 0.005);
  });
  const where = [...new Set(hits.map((w) => `${w.benefit}\u0000${w.docIndex}\u0000${w.page}`))];
  if (where.length !== 1) return undefined;
  const w = hits[0];
  return { note: withheldNote(w.benefit, `${docLabel(household, household.documents[w.docIndex])}, page ${w.page}`) };
}

/** Said when the table has no rows yet, so a missing amount is never silent. */
export const NO_ROWS_YET = "Amounts are not shown yet: your documents have not been read into your Coverage page. They appear there, and here, once they have.";

const SIGN: Record<string, string> = { SGD: "S$", USD: "US$", MYR: "RM", HKD: "HK$" };
const money = (n: number, currency: string | null) => `${currency ? SIGN[currency] ?? currency + " " : "$"}${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const baseName = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, "").trim();

/** A sum somebody else is owed ("damages: you must pay S$5,000") is what a liability cover pays, and one they "claim back" is paid to
 * them: neither is the household's part of a bill (Test engineer, round 55). */
const OWED_TO_OTHERS = /\b(?:damages|liabilit(?:y|ies)|liable|legal(?:ly)?|court|compensation|third[\s-]part(?:y|ies)|injured\s+(?:person|party|people)|(?:we|insurer)\s+(?:will\s+)?settles?|claim\s+(?:it|this|them)\s+back)\b/i;
/** ... but a part of each claim is the household's own, whoever the claim is by: "Third party damage: you pay the first S$500 of each claim". */
const PART_OF_CLAIM = /\b(?:the\s+first|excess|deductible|co-?\s?pay(?:ment)?)\b|\b(?:of|for|on|per|towards)\s+(?:(?:each|every|any|a)\s+)?(?:claim|accident|incident|event|loss)\b/i;
/** A row that is not the household's part keeps the printed words with its figure: "Third party damage S$1,000" alone reads as paid to them. */
function owedToOthers(r: TableRow): Partial<TableRow> {
  if (!r.youPay || !OWED_TO_OTHERS.test([r.benefit, r.section, r.cover, r.source.excerpt].join(" "))) return {};
  const words = youPayThis(r.source.excerpt, r.benefit, r.figure.kind === "printed" ? r.figure.amount : null);
  if (words && PART_OF_CLAIM.test(words) && !/\bback\b/i.test(words)) return {};
  return { youPay: undefined, ...(words && !r.besideAmount ? { besideAmount: words } : {}) };
}
/** Every person's rows, numbered, with the library index of the document each row (and its base) is printed in. A row
 * whose document is not in the library (removed since) is left out. After the benefit rows come each person's own cover
 * lines as the Coverage page shows them: the sum insured and the premium their personal document prints (release-set A3,
 * A6), so those amounts too come only from a row. */
export function chatRows(table: BenefitTable, household: Household): ChatRow[] {
  const index = new Map(household.documents.map((d, i) => [d.policyId, i]));
  const rows: ChatRow[] = [];
  const add = (r: TableRow) => {
    const docIndex = index.get(r.source.documentId);
    if (docIndex == null) return;
    const row: ChatRow = { ...r, ...owedToOthers(r), id: `R${rows.length + 1}`, docIndex, baseDocIndex: r.baseSource ? index.get(r.baseSource.documentId) ?? null : null,
      // A cover its schedule prints as not in force says so on every row, in the schedule's own words: the model reads it
      // and every card for the row carries it (fresh review, 13 Dec: two riders printed "Manual Lapse" read as plain cover).
      ...(r.notInForce ? { conditions: [...r.conditions, notInForceNote(r.notInForce)] } : {}) };
    // Only a premium line coverRows made is a premium; a row copied from one (a rate, an intensive-care row) is not.
    if (PREMIUM_LINES.has(r)) row.premium = true; else delete row.premium;
    READ_NAMES.set(row, benefitNamesRead(table, r.source.documentId));
    rows.push(row);
  };
  // A cover's own schedule line (coverLine) is its "Sum insured" row below already (coverRows): never a second card for one
  // sum (TE #469 F1).
  for (const p of table.people) for (const r of p.rows) if (!r.coverLine) add(r);
  // One premium per policy and person: a schedule read as two covers (a benefit and its death benefit) prints one premium.
  const premiums = new Set<string>();
  // First-year premiums come last, so the other rows keep their numbers.
  const firstYears: TableRow[] = [];
  const firstYearByKey = new Map<string, TableRow>();
  // A premium's parts come after every other row (below), so recorded answers keep their row numbers.
  const parts: TableRow[] = [];
  for (const p of table.people) for (const c of p.covers) for (const r of coverRows(c, p.name)) {
    const firstYear = r.source === c.firstYearSource;
    const part = c.premiumParts?.some((x) => x.source === r.source) ?? false;
    if (r.benefit === premiumName(c) || firstYear || part) {
      // A first-year premium is one printed line for the policy as a whole (first-year-note.ts): each cover on its page
      // carries it, so it is one row per person and line, never one per cover (live 15 Dec, recheck-15dec-865: S$376.68
      // shown under two covers read as twice the cost; Payments counts it once).
      const key = firstYear ? [p.id, "first year", r.source.documentId, r.source.page, r.source.excerpt, c.firstYearPremium].join("|")
        : [p.id, part ? `part ${r.benefit}` : "premium", c.product, c.premium, (c.premiumSource ?? c.source).documentId, (c.premiumSource ?? c.source).excerpt].join("|");
      if (premiums.has(key)) {
        // The kept first-year row is the policy's, not its first cover's: its card names the policy (TE #869 M1).
        const kept = firstYear ? firstYearByKey.get(key) : undefined;
        if (kept && kept.cover !== c.cover && kept.product) kept.cover = kept.product;
        continue;
      }
      premiums.add(key);
      if (firstYear) firstYearByKey.set(key, r);
    }
    if (firstYear) firstYears.push(r); else if (part) parts.push(r); else add(r);
  }
  for (const r of firstYears) add(r);
  // A limit whose own line prints one daily rate ("Capped at S$200 per day" over "S$8,000") pays that rate a day, up to the
  // limit: the rate is a row of its own after it, so the card for "how much a day" is the rate, never the limit (stress run
  // 23 Oct, S016). Added last, so every other row keeps its number.
  for (const r of [...rows]) {
    const rate = r.figure.kind === "printed" && r.figure.unit === "up_to" ? dailyRateOf(r.source.excerpt, r.figure.amount) : null;
    // The rate's own printed currency, never the limit's: "Capped at US$300 per day" under an S$ limit is not S$300 a day,
    // and a rate in another currency than its limit gives no row (a bare "$" states none).
    // The currency is the rate figure's own, never another figure's of the same value on the line (TE pr157 F2).
    if (rate != null && r.figure.kind === "printed" && rate.currency !== "mixed" && (rate.currency == null || rate.currency === r.figure.currency))
      add({ ...r, figure: { kind: "printed", amount: rate.value, currency: rate.currency, unit: "per_day" }, fromDay: null, maxDays: null });
  }
  // Plan-table lines the reading left out ("Sub-limit for laptop / tablet (in total)", overnight run 23 Oct, N112, N113,
  // N133, N263), in the plan column the person's other rows from that table are read in. Added last, after every other row.
  for (const r of planTableRows(rows, household)) add(r);
  // A daily cash whose own words print a second daily rate for a day in intensive care ("daily income amount will be
  // doubled if hospitalised in intensive care, capped at S$400 per day") pays that rate for such a day: it is a row of its
  // own, named for intensive care, so the rate is never left out of an answer about an ICU day (overnight run 23 Oct, N119).
  // Added last, so every other row keeps its number.
  for (const r of intensiveCareRows(rows, household)) add(r);
  // Premium parts and clause total limits (N087, N088, N092) come after the intensive-care rows, so every earlier row keeps its number.
  for (const r of parts) add(r);
  for (const r of totalLimitRows(rows, household)) add(r);
  const since = new Map(table.people.flatMap((p) => p.covers.map((c) => [`${p.id}|${c.holding ?? c.coverKey}`, coverStart(c)] as const)));
  for (const r of rows) r.coverSince = since.get(`${r.personId}|${r.holding ?? r.coverKey}`) ?? null;
  for (const r of rows) if (r.figure.kind === "printed" && r.figure.unit === "up_to" && [r, ...siblings(r, rows)].some((o) => sameFigure(o.figure, r.figure) && lesserOf(o.source.excerpt)))
    r.lesserOf = true;
  return rows;
}

/** A plan table's cell: a money figure, or words printed in place of one. */
// A footnote mark after a figure ("S$2,000*") is the cell's own (TE pr113 P7).
const PLAN_CELL = new RegExp(String.raw`^(?:${MONEY_SIGN}\s?\d[\d,]*(?:\.\d+)?|not\s+covered|not\s+applicable|covered|unlimited)[*^†#]*$`, "i");
const OPTIONAL = /\b(?:optional|add-?ons?|riders?)\b/i;
const SUB_LIMIT = /^(?:sub-?\s?limit|overall\s+limit)\b/i;
/** Rows a plan table prints that the reading left out, for each person's plan: a line that prints exactly one cell per plan
 * column under the table's own heading line ("Premium\tBusiness\tFirst"), named by the line just above it (with the words
 * before its cells), or, when the line above is another row's cells, the line just below it. A sub-limit is named with the
 * benefit whose cells come just before it, and only then. A line with fewer cells (merged across plans), a qualifier
 * ("Adult below 70 years of age"), a family-plan limit, or a name another row from that page already has gives none:
 * a row left out is a missing card, never a wrong one. */
export function planTableRows(rows: ChatRow[], household: Household): TableRow[] {
  // Per-block rows come after the others, so a row read before them keeps its number.
  const out: TableRow[] = [], blocks: TableRow[] = [];
  const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const seen = new Set<string>();
  for (const template of rows) {
    if (!template.column || !template.plan || template.figure.kind !== "printed") continue;
    const group = `${template.personId}|${template.source.documentId}|${template.holding ?? template.coverKey}`;
    if (seen.has(group)) continue;
    seen.add(group);
    const doc = household.documents[template.docIndex];
    const theirs = rows.filter((o) => o.personId === template.personId && o.source.documentId === template.source.documentId);
    for (const page of doc?.pages ?? []) {
      const lines = page.text.split("\n").map((l) => l.trim());
      const cellsOf = (l: string | undefined) => (l ?? "").split("\t").map((c) => c.trim()).filter(Boolean);
      let cols: string[] | null = null, parent: string | null = null;
      // A first cell beyond the plan columns is the line's own name, never a figure ("S$500\tS$1,000\tS$1,500\tS$2,000" under
      // three plans is another table's line: Critic R169-3).
      const valuesOf = (l: string | undefined) => { const c = cellsOf(l); return cols && c.length >= cols.length && c.length <= cols.length + 1 && c.slice(-cols.length).every((x) => PLAN_CELL.test(x)) && !(c.length > cols.length && PLAN_CELL.test(c[0])) ? c : null; };
      const heading = (l: string | undefined) => { const c = cellsOf(l); return c.length >= 2 && c.includes(template.column!) && c.every((x) => /^[A-Z][A-Za-z ]{1,20}$/.test(x)); };
      const labelLine = (l: string | undefined) => !!l && !l.includes("\t") && /^[A-Z]/.test(l) && !/\d/.test(l) && !valuesOf(l) && !/^(?:maximum benefit limit|unless otherwise|note\b)/i.test(l);
      const used = new Set<number>();
      for (let i = 0; i < lines.length; i++) {
        const c = cellsOf(lines[i]);
        // An optional cover's table ("Optional covers" over its heading) is for a cover the person may not hold: never read.
        // Only a table the reading already took one of this plan's rows from: another table under the same plan headings (one
        // for insured persons aged 70 and above, an annual plan's) prints other figures (Critic R169-2).
        if (heading(lines[i])) {
          let end = i + 1;
          while (end < lines.length && !heading(lines[end])) end++;
          const block = plain(lines.slice(i + 1, end).join(" "));
          const anchored = theirs.some((o) => o.column === template.column && o.source.page === page.page && plain(o.source.excerpt.split("\n")[0]).length > 0 && block.includes(plain(o.source.excerpt.split("\n")[0])));
          cols = !anchored || OPTIONAL.test(lines[i - 1] ?? "") ? null : c; parent = null; continue;
        }
        // Another table's heading that does not name the plan ("Single Trip\tAnnual Trip"), or an "Optional covers (pay extra)"
        // line, ends the plan's table (TE pr113 P4, P6).
        if (cols && ((c.length >= 2 && !valuesOf(lines[i]) && c.every((x) => /^[A-Z][A-Za-z ]{1,20}$/.test(x))) || (c.length === 1 && OPTIONAL.test(lines[i])))) { cols = null; parent = null; continue; }
        if (!cols || used.has(i)) continue;
        const block = perBlock(lines[i - 1], cellsOf(lines[i]), cellsOf(lines[i + 1]), lines.slice(i + 2).find((l) => l.trim()), cols.length, labelLine(lines[i - 1]) && !used.has(i - 1));
        if (block) {
          used.add(i - 1).add(i).add(i + 1);
          parent = null;
          const k = cols.indexOf(template.column);
          const keys = [block.name, block.label].map(plain);
          if (theirs.some((o) => o.source.page === page.page && keys.some((key) => plain(o.benefit).includes(key)))) continue;
          const [, sign, figure] = block.cells[k];
          // A bare "$" names no currency: never borrowed from another row (Critic R186-1).
          const currency = statedCurrencyCode(sign);
          blocks.push({ ...template, benefit: block.name, pays: "per_period", conditions: [], fromDay: null, maxDays: null, qualifier: null,
            figure: { kind: "printed", amount: Number(figure.replace(/,/g, "")), currency, unit: "per_period", period: block.periods[k] },
            source: { ...template.source, page: page.page, excerpt: lines.slice(i - 1, i + 2).join("\n") }, baseSource: null, percent: null, percentOf: null, base: null, capSource: null } as TableRow);
          continue;
        }
        const cells = valuesOf(lines[i]);
        if (!cells) {
          // Anything but a sub-limit's name ends the benefit a sub-limit could belong to, except the line describing it.
          if (!(labelLine(lines[i]) && SUB_LIMIT.test(lines[i])) && !(i > 0 && valuesOf(lines[i - 1]) && used.has(i - 1) === false && !labelLine(lines[i]))) parent = null;
          continue;
        }
        const cell = cells[cells.length - cols.length + cols.indexOf(template.column)];
        const inline = cells.length > cols.length ? cells[0] : null;
        // A sub-limit named on its own line ("Overall limit^\tS$300\tS$800") never takes the line above as its name.
        const above = labelLine(lines[i - 1]) && !used.has(i - 1) && !(inline && SUB_LIMIT.test(inline)) ? i - 1 : null;
        // A label below with figures of its own on the next line is theirs (TE pr113 P7).
        const below = above == null && !inline && valuesOf(lines[i - 1]) && labelLine(lines[i + 1]) && !SUB_LIMIT.test(lines[i + 1]) && !/\d/.test(lines[i + 2] ?? "") ? i + 1 : null;
        const own = [above != null ? lines[above] : below != null ? lines[below] : null, inline].filter((x): x is string => !!x).join(": ");
        if (above != null) used.add(above);
        if (below != null) used.add(below);
        used.add(i);
        if (!own) { parent = null; continue; }
        // "Personal accident" over "Adult\tS$50,000\tS$100,000" is for adults only (TE pr113 P8).
        if (inline && /^(?:adults?|child(?:ren)?|juveniles?|seniors?|overall)\b/i.test(inline) && !SUB_LIMIT.test(inline)) { parent = null; continue; }
        // "Personal accident (adult)" on the line above names a group too (TE pr113 R3).
        if (/\b(?:adults?|child(?:ren)?|juveniles?|seniors?|elderly|insured\s+persons?\s+aged)\b/i.test(own)) { parent = null; continue; }
        const sub = SUB_LIMIT.test(own);
        if (!sub) parent = own;
        if (sub && (!parent || /family/i.test(own))) continue;
        const name = sub ? `${parent}: ${own}` : own;
        if (/^(?:adult|child|children|overall)\b/i.test(own) && !sub) { parent = null; continue; }
        const money = new RegExp(String.raw`^(${MONEY_SIGN})\s?(\d[\d,]*(?:\.\d+)?)[*^†#]*$`, "i").exec(cell);
        const notCovered = /^not\s+(?:covered|applicable)[*^†#]*$/i.test(cell);
        // The cell's own currency: "US$10,000" is US$ whatever the row it is read beside (TE pr113 P3).
        const currency = !money ? null : statedCurrencyCode(money[1]) ?? template.figure.currency;
        if (!money && !notCovered) continue;
        // A footnote mark is a qualifier: the cell gives a row only when the page prints that footnote and it names no group,
        // limit or share ("* Reduced to 50% for insured persons aged 70 and above", "^ Limited to S$25,000 for children"), and
        // the footnote goes with the row as its condition (Critic R171-1).
        const mark = /([*^†#]+)$/.exec(cell)?.[1];
        const note = mark ? lines.find((l) => l.startsWith(mark) && !l.startsWith(`${mark}${mark[0]}`) && l.length > mark.length + 3) : undefined;
        // A footnote naming a plan ("^ For Premier plan holders only") is a qualifier too (TE pr113 R14).
        if (mark && note && (/\bplans?\b/i.test(note) || cols.some((p) => p !== template.column && note.includes(p)))) continue;
        if (mark && (!note || /\d|\b(?:child(?:ren)?|juveniles?|adults?|age[ds]?|seniors?|elderly|family|spouse|reduced|limited|sub-?\s?limit|max(?:imum)?|per|each)\b/i.test(note.slice(mark.length)))) continue;
        // A name another row from this page already has (as its name or in its line) is that row's.
        const keys = [own, above != null ? lines[above] : null, below != null ? lines[below] : null].filter((x): x is string => !!x).map(plain);
        if (theirs.some((o) => o.source.page === page.page && keys.some((key) => plain(o.benefit).includes(key) || plain(o.source.excerpt).includes(key)))) continue;
        const excerpt = [above, i, below].filter((x): x is number => x != null).sort((x, y) => x - y).map((k) => lines[k]).join("\n");
        out.push({ ...template, benefit: name, pays: money ? "up_to" : "not_covered", conditions: note ? [note.slice(mark!.length).trim()] : [], fromDay: null, maxDays: null, qualifier: null,
          figure: money ? { kind: "printed", amount: Number(money[2].replace(/,/g, "")), currency, unit: "up_to", period: null } : { kind: "none", why: "printed as not covered" },
          source: { ...template.source, page: page.page, excerpt }, baseSource: null, percent: null, percentOf: null, base: null, capSource: null } as TableRow);
      }
    }
  }
  return [...out, ...blocks];
}

/** A numbered clause heading ("2.2. Critical Illness Benefit", "3.1\tCritical Illness Benefit"): its number, and its words. */
const CLAUSE = /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?[\t ]+(\S.*)$/;
/** Limit wording that says the figure is the most paid in total ("The most We will pay in total ... shall not exceed",
 * "aggregated up to the limit of"), and the scope words that say it is a total, never one claim's payment. */
const TOTAL_LIMIT_WORDS = /\b(?:shall|will|must)\s+not\s+exceed\b|\bmost\s+(?:we|the\s+company|the\s+insurer)\s+(?:will\s+)?pay\b|\bup\s+to\s+(?:a|the)\s+(?:total\s+|aggregate\s+|overall\s+)?limit\s+of\b|\bmaximum\s+(?:total|aggregate)\s+(?:amount|limit|benefit)\b/i;
const TOTAL_SCOPE = /\bin\s+total\b|\baggregated?\b|\ball\s+(?:the\s+)?(?:policies|plans|claims)\b|\bsame\s+life(?:\s+assured)?\b|\bin\s+(?:its|their)\s+lifetime\b/i;
/** A total that is for some insured persons, ages or periods only, or a share, is not the benefit's whole limit. */
const TOTAL_QUALIFIER = /\b(?:child(?:ren)?|juveniles?|minors?|adults?|ages?d?|years?\s+old|spouses?|dependants?|elderly|per\s+(?:day|week|month|year|visit|item|trip|journey|claim|event|accident|admission|condition)|(?:each|every|any\s+one|per)\s+(?:[A-Za-z]+\s+){0,4}(?:claim|event|accident|admission)s?)\b|\b(?:above|below|over|under)\s+(?:the\s+)?(?:age\b|\d)|%|\bper\s*cent\b|\bpercent\b/i;
/** The most a benefit pays in total that its own clause prints, as a row of its own after every other (overnight run
 * 23 Oct, N087: "The most We will pay in total for all Early or Intermediate Stages of Critical Illnesses claims under this
 * Policy and all Policies We have issued covering the same Life Assured shall not exceed S$1,050,000"). The reading left
 * it out, so the chat could only drop it.
 *
 * Read from the stored page, never the model: the row's own line is found once on its page, its clause is the nearest
 * numbered heading above it that names the row's benefit, and the clause runs to the next heading that is not one of its
 * sub-clauses (or the page's end). A sentence in it gives a row only when it says it is a total (limit wording and scope
 * words), prints exactly one money figure in a stated currency, and names no group, age, period or share. A figure that is
 * the row's own cap adds nothing. The row is a limit, never what an event pays (combinedLimit), and its condition, always
 * on its card, is the sentence as printed up to its limit words (what the limit is for), which a sentence must have. A clause that cannot be found, or a sentence that is not plainly one total, gives none: a missing
 * card, never a wrong one. */
export function totalLimitRows(rows: ChatRow[], household: Household): TableRow[] {
  const out: TableRow[] = [];
  const seen = new Set<string>();
  const plain = (t: string) => ` ${t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const STOP = new Set(["benefit", "benefits", "the", "of", "and", "for", "a", "an", "to", "in", "on"]);
  const words = (t: string) => plain(t).trim().split(" ").filter((w) => w && !STOP.has(w));
  for (const r of rows) {
    if (r.combinedLimit || r.linkWhy === "the person's own cover line" || r.pays === "not_covered" || r.figure.kind === "none") continue;
    const page = household.documents[r.docIndex]?.pages.find((p) => p.page === r.source.page);
    if (!page) continue;
    const lines = page.text.split("\n");
    // The row's own line: where its quote's first words start, found once on the page.
    const first = plain(r.source.excerpt).trim().split(" ").slice(0, 6).join(" ");
    if (first.split(" ").length < 4) continue;
    const starts = lines.flatMap((_, i) => plain(lines.slice(i, i + 3).join(" ")).includes(` ${first} `) && !plain(lines.slice(i + 1, i + 3).join(" ")).includes(` ${first} `) ? [i] : []);
    if (starts.length !== 1) continue;
    let head = -1;
    for (let i = starts[0]; i >= 0; i--) {
      const m = CLAUSE.exec(lines[i].trim());
      // A heading is short and is no sentence: "3.1.1 While this Basic Benefit is in force, ..." is a clause's text.
      if (m && m[2].split(/\s+/).length <= 8 && !/[.,;:]$/.test(m[2].trim())) { head = i; break; }
    }
    if (head < 0) continue;
    const [, number, title] = CLAUSE.exec(lines[head].trim())!;
    // The heading names the row's benefit: every word of one is a word of the other.
    const t = words(title), b = words(benefitName(r.benefit));
    if (!t.length || !b.length || !(t.every((w) => b.includes(w)) || b.every((w) => t.includes(w)))) continue;
    let end = head + 1;
    // The clause ends at the next heading that is not one of its sub-clauses, or at any heading-like line without a
    // number ("GENERAL PROVISIONS", "Appendix B"): what follows is not the row's clause (Critic R270 H1).
    while (end < lines.length) {
      const m = CLAUSE.exec(lines[end].trim());
      if (m ? !m[1].startsWith(`${number}.`) : headingLike(lines[end])) break;
      end++;
    }
    // Every clause heading on the page other than the row's and its sub-clauses': a total naming one of their benefits is
    // not only the row's.
    const others = lines.flatMap((l, i) => { const h = CLAUSE.exec(l.trim()); return h && i !== head && !h[1].startsWith(`${number}.`) && h[2].split(/\s+/).length <= 8 && !/[.,;:]$/.test(h[2].trim()) ? [words(h[2])] : []; })
      .filter((w) => w.length && !(w.every((x) => b.includes(x)) && b.every((x) => w.includes(x))));
    // The clause's sentences, each with the page lines it is printed on.
    const body = lines.slice(head + 1, end);
    const offsets: number[] = [];
    let joined = "";
    for (const l of body) { offsets.push(joined.length); joined += `${l} `; }
    const lineAt = (pos: number) => { let k = 0; while (k + 1 < offsets.length && offsets[k + 1] <= pos) k++; return k; };
    const bounds = [0, ...[...joined.matchAll(/[.;](?=\s+(?:[A-Z(“"]|\d{1,2}(?:\.\d{1,2})+))/g)].map((m) => m.index! + 1), joined.length];
    for (let k = 0; k + 1 < bounds.length; k++) {
      const sentence = joined.slice(bounds[k], bounds[k + 1]).replace(/\s+/g, " ").trim().replace(/^\d{1,2}(?:\.\d{1,2})+\s*/, "");
      if (!TOTAL_LIMIT_WORDS.test(sentence) || !TOTAL_SCOPE.test(sentence) || TOTAL_QUALIFIER.test(sentence)) continue;
      const figures = anyMoneyFigures(sentence);
      // A figure with a scale word after it ("S$1 million", "RM2.5 m") is not the number read (TE P155 F1).
      if (figures.some((f) => SCALE_AFTER.test(sentence.slice(f.index + f.length)))) continue;
      const values = new Set(figures.map((f) => f.value));
      if (values.size !== 1) continue;
      const signs = new Set(figures.map((f) => statedCurrencyCode(new RegExp(`^${MONEY_SIGN}`, "i").exec(sentence.slice(f.index, f.index + f.length))?.[0] ?? null)));
      const [amount] = [...values], [currency] = [...signs];
      if (signs.size !== 1 || !currency || !(amount > 0)) continue;
      // The row's own cap ("subject to a maximum amount of S$25,000 per life") said again adds nothing.
      if (r.figure.kind === "worked_out" && r.figure.capped && Math.abs(r.figure.amount - amount) < 0.005) continue;
      if ((r.capSource || r.figure.kind === "printed") && printsAmount(r.source.excerpt, amount)) continue;
      const excerpt = body.slice(lineAt(bounds[k] + (joined.slice(bounds[k]).length - joined.slice(bounds[k]).trimStart().length)), lineAt(bounds[k + 1] - 1) + 1).join("\n");
      if (anyMoneyFigures(excerpt).some((f) => f.value !== amount)) continue;
      // What the limit is printed for, without its figure: the sentence up to its limit words. A card's conditions never
      // state money, so this is what goes on the card with the figure.
      const cut = /\s(?:(?:shall|will|must)\s+not\s+exceed|(?:will\s+be\s+)?aggregated\s+up\s+to|(?:is|are)\s+(?:limited\s+to|capped\s+at)|(?:is|are)\b(?=[^.]*\d))/i.exec(sentence);
      const scope = cut ? sentence.slice(0, cut.index).replace(/[\s,]+$/, "") : "";
      if (scope.split(/\s+/).length < 4 || anyMoneyFigures(scope).length || /\d/.test(scope)) continue;
      // The total names the row's own benefit (every word of its name, plurals too) and no other heading's benefit: a
      // limit for "all Accidental Death claims" printed in the critical illness clause is not the critical illness
      // benefit's (Critic R270 H1).
      const said = words(scope).map(singular);
      const names = (ws: string[]) => ws.every((w) => said.includes(singular(w)));
      // "under this benefit" in the benefit's own clause names it too.
      if (!(names(b) || /\bthis\s+benefit\b/i.test(scope)) || others.some((o) => names(o))) continue;
      // After the limit words, only the figure and words known to change nothing: the amount spelled out, its currency,
      // "(or equivalent currency)", "per life". Anything else ("the higher of", "or the Sum Insured, whichever is lower",
      // "three times the Sum Insured, up to", "less any amount already paid") can change the limit, so no row (TE P155 F2).
      if (!limitTailHarmless(sentence.slice(cut!.index + cut![0].length), figures.map((f) => sentence.slice(f.index, f.index + f.length)))) continue;
      const key = [r.personId, r.coverKey, r.source.documentId, page.page, amount, plain(sentence)].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...r, benefit: `Limit in total on ${benefitName(r.benefit)} claims`, pays: "up_to", conditions: [scope], fromDay: null, maxDays: null, qualifier: null,
        figure: { kind: "printed", amount, currency, unit: "up_to", period: null }, source: { ...r.source, excerpt }, baseSource: null, percent: null, percentOf: null,
        base: null, baseCorrected: false, capSource: null, combinedLimit: true, coverEnded: r.coverEnded ?? null, scopeOnCard: true } as TableRow);
    }
  }
  return out;
}
/** A line that reads as a heading without a number: short, no sentence punctuation at its end, and in capitals or title
 * case ("GENERAL PROVISIONS", "Exclusions"), or opening with "Appendix", "Section", "Schedule", "Part" or "Annex". */
function headingLike(line: string): boolean {
  const t = line.trim();
  if (!t || /[.,;:]$/.test(t) || t.split(/\s+/).length > 6) return false;
  if (/^(?:appendix|section|schedule|part|annex)\b/i.test(t)) return true;
  if (!/[A-Za-z]/.test(t)) return false;
  return t === t.toUpperCase() || t.split(/\s+/).every((w) => /^[A-Z(“"]/.test(w) || /^(?:of|and|the|or|for|in|to|on|a|an|&)$/.test(w));
}
const singular = (w: string) => w.replace(/ies$/, "y").replace(/sses$/, "ss").replace(/([^s])s$/, "$1");
const SCALE_AFTER = /^\s*(?:million|mil|mn|m|billion|bn|b|thousand|k)\b/i;
const EQUIVALENT = /\(\s*or\s+(?:its\s+)?equivalent(?:\s+currency)?(?:\s+based\s+on\s+the\s+exchange\s+rate\s+as\s+(?:decided|determined)\s+by\s+us)?\s*\)/gi;
/** Words that may follow a total's limit words without changing it: the limit verb's own words, the amount spelled out
 * and its currency. An allow-list: a word not on it gives no row. */
const LIMIT_TAIL_WORDS = new Set(("exceed exceeding limited to capped at of a the total sum amount one two three four five six seven eight nine ten eleven twelve "
  + "fifteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million and singapore dollars dollar ringgit malaysia "
  + "pounds pound sterling euros euro us hong kong sgd myr gbp usd hkd eur rm per life").split(" "));
function limitTailHarmless(tail: string, figures: string[]): boolean {
  let rest = tail.replace(EQUIVALENT, " ");
  for (const f of figures) rest = rest.split(f).join(" ");
  // A figure's own brackets ("Dollars (S$1,050,000)") and the closing full stop.
  rest = rest.replace(/[()]/g, " ").replace(/[.\s]+$/, "");
  // "per" only as "per life": "per policy year" or "per claim" is no total.
  if (/\bper\b(?!\s+life\b)/i.test(rest)) return false;
  return rest.toLowerCase().split(/[\s,-]+/).filter(Boolean).every((w) => LIMIT_TAIL_WORDS.has(w));
}
const printsAmount = (text: string, amount: number) => anyMoneyFigures(text).some((f) => Math.abs(f.value - amount) < 0.005);

const BLOCK_FIGURE = new RegExp(String.raw`^(${MONEY_SIGN})\s?(\d[\d,]*(?:\.\d+)?)\s+for\s+every$`, "i");
const BLOCK_LENGTH = /^(?:[a-z]+|\d+)[- ]hours?(?:\s+(?:of\s+)?delay)?$/i;
/** A plan table's per-block cells wrapped over two lines under the benefit's name (overnight run 23 Oct, N106, N107):
 *   Travel delay
 *   S$100 for every\tS$50 for every\tS$50 for every
 *   Delay while overseas\tsix-hour delay\tthree-hour delay\tthree-hour delay
 * read as "Travel delay: Delay while overseas", S$50 for every three-hour delay in the second plan's column. Only this exact
 * shape: one figure cell per plan column, then the line's name and one block length per plan column. Anything else (merged
 * cells, a third line that goes on with the cells, "for the first ... only") gives none. Never worked out for a delay:
 * printed as it is. */
function perBlock(above: string | undefined, figures: string[], lengths: string[], next: string | undefined, columns: number, named: boolean): { name: string; label: string; cells: RegExpExecArray[]; periods: string[] } | null {
  if (!named || !above || figures.length !== columns || lengths.length !== columns + 1) return null;
  // A third line that goes on with the cells ("up to S$1,000\tup to S$500\t...", a lowercase wrap, a limit or total, one
  // figure per plan even in one cell) is part of them: a row without it would drop its limit (Critic R186-2). Blank lines
  // between do not end the block (TE P120-1, P120-2).
  const after = (next ?? "").trim();
  if (after && (/^[a-z]/.test(after) || /^(?:up\s+to|max(?:imum)?|subject|capped|limit|overall|total|aggregate|per\s+(?:trip|journey|period))\b/i.test(after)
    || anyMoneyFigures(after).length >= columns)) return null;
  const cells = figures.map((c) => BLOCK_FIGURE.exec(c));
  if (cells.some((c) => !c)) return null;
  const [label, ...periods] = lengths;
  if (!/^[A-Z][A-Za-z ,()-]{2,60}$/.test(label) || BLOCK_LENGTH.test(label) || !periods.every((p) => BLOCK_LENGTH.test(p))) return null;
  return { name: `${above}: ${label}`, label, cells: cells as RegExpExecArray[], periods: periods.map((p) => p.toLowerCase()) };
}

/** The one daily rate a limit's own line caps it at ("Capped at S$200 per day", "maximum S$300 per day"), when it is not the
 * limit itself; null when it prints none, or more than one. */
function dailyRateOf(excerpt: string, limit: number): { value: number; currency: string | null } | null {
  // A daily figure that is something else (an ICU rate, an excess, a companion's or an allowance's) is never the limit's
  // own rate, so a line that names one gives none (Critic R153-2).
  if (/\b(?:ICU|intensive|excess|deductible|co-?pay\w*|companion|allowance)\b/i.test(excerpt)) return null;
  // A line with its own day rule ("from the 11th day") would lose it on a row of its own (TE R6).
  if (/\b(?:from|after|beyond|starting|commencing)\b[^.\n]{0,25}\bday\b|\bday\s+\d/i.test(excerpt)) return null;
  const figures = moneyFiguresIn(excerpt).filter((f) => {
    const at = excerpt.indexOf(f.raw ?? "");
    // Only a rate that caps what is paid: "Capped at S$200 per day", "maximum S$300 per day".
    return at >= 0 && /^\s*(?:per|a|each|every)\s+day\b/i.test(excerpt.slice(at + (f.raw ?? "").length))
      && /\b(?:capped\s+at|up\s+to|maximum(?:\s+of)?|max\.?|limited\s+to|not\s+exceeding)\s*:?\s*$/i.test(excerpt.slice(Math.max(0, at - 30), at));
  });
  const rates = new Set(figures.map((f) => f.value));
  const [rate] = [...rates];
  if (!(rates.size === 1 && Math.abs(rate - limit) > 0.005 && rate < limit)) return null;
  // The rate figure's own currency: a bare "$" states none; two printings in different currencies are "mixed" (no row).
  const currencies = new Set(figures.map((f) => (f.currency === "$" ? null : statedCurrencyCode(f.currency))));
  return { value: rate, currency: currencies.size === 1 ? [...currencies][0] : "mixed" };
}

const INTENSIVE_CARE = /\bicu\b|\bintensive\s+care\b|\bhigh\s+dependency\b|\bhdu\b/i;
/** Every word a clause giving an intensive-care day's rate may hold besides its one figure. Any other word (a day rule, an
 * age, a plan, "not", "only", "excess") may change what the figure pays, so a clause holding one gives no row. */
const INTENSIVE_CARE_WORDS = new Set(("note the a an this daily day cash income hospital benefit amount will be is shall doubled double twice "
  + "if when while whilst during insured person life assured hospitalised hospitalized confined admitted warded in into to "
  + "intensive care unit icu hdu high dependency capped at up maximum max of limited per each payable paid pays for").split(" "));
/** One clause of a row's own words that prints the daily rate for a day in intensive care, or null: it names intensive care,
 * prints exactly one money figure, paid per day, holds no other number and only the words above (or the benefit's own name's),
 * and a figure with "doubled" is the cap printed after it. */
export function intensiveCareRateOf(clause: string, ownWords: Iterable<string> = []): { amount: number; currency: string | null; doubled: boolean } | null {
  if (!INTENSIVE_CARE.test(clause)) return null;
  const figures = moneyFiguresIn(clause);
  if (figures.length !== 1 || !figures[0].raw) return null;
  const [f] = figures;
  const at = clause.indexOf(f.raw!);
  if (at < 0 || !/^\s*(?:per|a|each)\s+day\b/i.test(clause.slice(at + f.raw!.length))) return null;
  const rest = clause.slice(0, at) + " " + clause.slice(at + f.raw!.length);
  if (/\d/.test(rest)) return null;
  // A place or stay word ("overseas", "abroad") narrows the rate unless the benefit's own name already says it (TE pr154 F2).
  const own = new Set(ownWords);
  if (!(rest.toLowerCase().match(/[a-z]+/g) ?? []).every((w) => INTENSIVE_CARE_WORDS.has(w) || own.has(w))) return null;
  // A clause that doubles the daily amount prints the ICU day's own figure only as the cap after it ("doubled if in intensive
  // care, capped at S$400 per day"). A figure before the multiplier, or with no cap word between them, is the base rate
  // ("S$200 per day, doubled in ICU"), never the ICU day's (Critic R265 H1).
  const times = /\b(?:doubled|double|twice)\b/i.exec(clause);
  if (times && !(times.index < at && /\b(?:capped|up\s+to|maximum|max|limited)\b/i.test(clause.slice(times.index, at)))) return null;
  return { amount: f.value, currency: f.currency !== "$" ? statedCurrencyCode(f.currency) : null, doubled: !!times };
}
/** Rows for a daily cash's intensive-care rate (see chatRows): from a printed row of the benefit that is not itself for
 * intensive care and prints no day rule of its own (a first paid day or most days might hold for an ICU day too, and the
 * row would lose it), each clause of its conditions and its quote (split at brackets, semicolons and lines) that prints
 * such a rate in the row's own document. A rate the person's rows already give for that cover gives none. */
function intensiveCareRows(rows: ChatRow[], household: Household): TableRow[] {
  const out: TableRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.figure.kind !== "printed" || (r.figure.unit !== "up_to" && r.figure.unit !== "per_day")) continue;
    if (INTENSIVE_CARE.test(r.benefit) || INTENSIVE_CARE.test(r.qualifier ?? "")) continue;
    // Its limit's row too (the daily rate of a limit is a row without the limit's day rule).
    const same = rows.filter((o) => o.personId === r.personId && o.coverKey === r.coverKey && o.source.documentId === r.source.documentId && o.benefit === r.benefit);
    if (same.some((o) => o.fromDay != null || o.maxDays != null || /\b(?:from|after|beyond|starting|commencing)\b[^.\n]{0,25}\bday\b|\bday\s+\d/i.test(o.source.excerpt))) continue;
    const ownWords = r.benefit.toLowerCase().match(/[a-z]+/g) ?? [];
    // The row's own daily rate: one figure a day among the benefit's rows (its limit's daily rate is one of them).
    const dailies = [...new Set(same.flatMap((o) => o.figure.kind === "printed" && o.figure.unit === "per_day" ? [`${o.figure.currency}|${o.figure.amount}`] : []))]
      .map((k) => ({ currency: k.slice(0, k.indexOf("|")), amount: Number(k.slice(k.indexOf("|") + 1)) }));
    const clauses = [...r.conditions, r.source.excerpt].flatMap((t) => t.split(/[()\n;]/)).map((t) => t.replace(/^\s*note\s*:\s*/i, "").trim()).filter(Boolean);
    for (const clause of clauses) {
      const rate = intensiveCareRateOf(clause, ownWords);
      if (!rate) continue;
      // "Doubled ..., capped at S$400 per day" pays the cap only when twice the row's own daily rate reaches it: with S$200 a
      // day (or more) an ICU day is S$400; with S$120 it is S$240, and with no known rate it is unknown, so no row (TE pr154 F1).
      // The rate and the cap must be in one stated currency (Critic R268).
      if (rate.doubled && !(dailies.length === 1 && rate.currency != null && dailies[0].currency === rate.currency && 2 * dailies[0].amount >= rate.amount - 0.005)) continue;
      const key = `${r.personId}|${r.coverKey}|${r.source.documentId}|${r.qualifier ?? ""}|${rate.amount}`;
      if (seen.has(key)) continue;
      // The rate is a row already (the reading took it as a row of its own).
      if (rows.some((o) => o.personId === r.personId && o.coverKey === r.coverKey && INTENSIVE_CARE.test(`${o.benefit} ${o.qualifier ?? ""}`)
        && o.figure.kind === "printed" && Math.abs(o.figure.amount - rate.amount) < 0.005)) continue;
      // Printed in the row's own document, where the checks find it again.
      const found = locateQuote(household, clause, r.docIndex);
      if (!found || found.docIndex !== r.docIndex) continue;
      seen.add(key);
      // The clause is the row's condition: "doubled ..., capped at" says the figure is a cap, not what every ICU day pays (R265 M1).
      out.push({ ...r, benefit: `${r.benefit} in intensive care`, pays: "per_day", conditions: [clause], fromDay: null, maxDays: null,
        figure: { kind: "printed", amount: rate.amount, currency: rate.currency, unit: "per_day", period: null },
        source: { ...r.source, page: found.page, excerpt: found.excerpt }, baseSource: null, percent: null, percentOf: null, base: null, capSource: null } as TableRow);
    }
  }
  return out;
}

/** The same benefit of the same cover, for the same person and group, printed in another of their documents. */
/** Rows of one held policy: its holding where the person holds several policies of the cover type (assemble.ts), else
 * its cover type. */
const samePolicy = (a: { coverKey: string; holding?: string }, b: { coverKey: string; holding?: string }) => (a.holding ?? a.coverKey) === (b.holding ?? b.coverKey);
const siblings = (row: ChatRow, rows: ChatRow[]) => rows.filter((o) => o !== row && o.personId === row.personId && samePolicy(o, row)
  && o.source.documentId !== row.source.documentId && o.qualifier === row.qualifier && sameBenefit(o.benefit, row.benefit));
const lesserOf = (excerpt: string) => /\bwhichever\s+is\s+(?:the\s+)?(?:lesser|lower|less)\b|\b(?:the\s+)?(?:lesser|lower)\s+of\b/i.test(excerpt);

/** The words a cover is named by on an answer card: the full product, cover and plan, as printed ("HARBOUR STAFF GROUP
 * INSURANCE SCHEME (GROUP POLICY NO. G000123), GROUP TERM LIFE(POLICY NO.1234567)"). */
const fullCover = (r: Pick<TableRow, "product" | "cover" | "plan">) => [r.product, r.cover !== r.product ? r.cover : null, r.plan ? `plan ${r.plan}` : null].filter(Boolean).join(", ");
const COVER_KIND = /\b(?:life|death|accident\w*|illness\w*|critical|disab\w*|tpd|hospital\w*|medical|medicare|health|surg\w*|ward|cancer|travel|income|care|term|endowment|annuity|savings|retirement|motor|car|home|property|shield|rider|benefit)\b/i;
const noNumbers = (s: string) => s.replace(/\s*\(\s*(?:group\s+)?(?:policy|certificate|cert)\.?\s*(?:no|number)\b[^)]*\)/gi, "").replace(/\s+/g, " ").trim();
/** Each cover's short name for an answer card, keyed by its full printed name (fullCover): the cover's own words without a
 * printed policy number, with its plan ("GROUP TERM LIFE"). When two covers would read the same, the product is added;
 * when that still reads the same, the full printed names are kept. The citation under the card names the document and page. */
export function coverLabels(rows: Pick<TableRow, "product" | "cover" | "plan">[]): Map<string, string> {
  const covers = [...new Map(rows.map((r) => [fullCover(r), r])).values()];
  type C = (typeof covers)[number];
  const unique = (name: (c: C) => string) => {
    const count = new Map<string, number>();
    for (const c of covers) count.set(name(c), (count.get(name(c)) ?? 0) + 1);
    return (c: C) => count.get(name(c)) === 1;
  };
  // A plan or product printed with the cover's own name ("PRO LIFETIME PROTECTOR - MAX", plan "AIA PRO LIFETIME PROTECTOR -
  // MAX") says nothing more: it is not repeated (a household's new documents, 24 Oct, AIA).
  // Only when every word of it is shown already, but for the insurer's name the product opens with: "Travel Insurance Premier"
  // or "Hospital & Surgical (Plan 2)" still names the plan (Critic R173-1).
  const words = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const repeats = (a: string | null | undefined, b: string | null | undefined, c: C) => {
    if (!a || !b) return false;
    const shown = new Set(words(b)), extra = words(a).filter((w) => !shown.has(w));
    return extra.length === 0 || (extra.length === 1 && extra[0] === words(c.product ?? "")[0]);
  };
  // A plan that holds every word of the cover's name and more ("PruFlexiCash Protection Plus (7th Series) (EJ7)" for cover
  // "PruFlexiCash Protection Plus") is the fuller name of the same thing: it is said once, alone (live 15 Dec: "Premium
  // (PruFlexiCash Protection Plus, plan PruFlexiCash Protection Plus (7th Series) (EJ7))").
  const own = (c: C) => (c.cover !== c.product ? c.cover : c.product);
  // Only a plan that begins with the cover's name ("Early Critical Illness Plus" is not cover "Critical Illness"'s fuller
  // name; TE #864 LOW).
  const fuller = (c: C) => !!c.plan && words(own(c)).length > 0 && words(c.plan).slice(0, words(own(c)).length).join(" ") === words(own(c)).join(" ");
  const short = (c: C) => c.plan && !repeats(c.plan, own(c), c) && fuller(c) ? c.plan
    : [noNumbers(own(c)) || c.cover, c.plan && !repeats(c.plan, own(c), c) ? `plan ${c.plan}` : null].filter(Boolean).join(", ");
  // Nor when the cover's name and plan together already show every word of the product (live check, 12 Dec: "PruLink
  // Enhanced Protector, plan PruLink Enhanced Protector (PW9), PruLink Enhanced Protector (PW9)").
  const withProduct = (c: C) => c.cover !== c.product && !repeats(c.product, c.cover, c) && !repeats(c.product, short(c), c) ? `${short(c)}, ${noNumbers(c.product) || c.product}` : short(c);
  const shortUnique = unique(short), productUnique = unique(withProduct);
  // A cover name that says no kind of cover ("Single Trip") keeps its product, so the card still says what it is (Critic R117-1).
  const saysKind = (c: C) => COVER_KIND.test(short(c));
  const picked = covers.map((c) => [c, shortUnique(c) && saysKind(c) ? short(c) : productUnique(c) ? withProduct(c) : fullCover(c)] as const);
  // Two different rules can still land on the same words ("Life, Beta" as a cover, and "Life" in product Beta): any label
  // used twice falls back to the full printed name (TE #99).
  const used = new Map<string, number>();
  for (const [, l] of picked) used.set(l, (used.get(l) ?? 0) + 1);
  return new Map(picked.map(([c, l]) => [fullCover(c), used.get(l)! > 1 ? fullCover(c) : l]));
}

/** What a row says when its cover's own schedule row prints that it is not in force. */
export { notInForceNote };

/** A premium row's name: the premium line's own words ("Instalment Premium"), how often it is paid when printed, and that
 * the first policy year's premium is different when its page says so. */
const premiumName = (c: PersonCover) => `${c.premiumLabel || "Premium"}${c.premiumFrequency && !saysHowOften(c.premiumLabel ?? "", c.premiumFrequency) ? `, ${c.premiumFrequency}` : ""}${c.premiumNote ? ` (${c.premiumNote})` : ""}`;
/** The premium's own label already says how often it is paid ("Annual premium" with "annual", "Yearly premium" with
 * "annually", "Monthly instalment" with "per month"): the name does not say it twice ("Annual premium, annual"). */
const HOW_OFTEN: [RegExp, string][] = [[/\b(?:annual(?:ly)?|yearly|per\s+(?:year|annum)|a\s+year|every\s+year)\b/i, "year"], [/\b(?:half[\s-]?yearly|semi[\s-]?annual(?:ly)?|every\s+(?:six|6)\s+months)\b/i, "half"],
  [/\b(?:quarterly|per\s+quarter|every\s+(?:three|3)\s+months)\b/i, "quarter"], [/\b(?:monthly|per\s+month|a\s+month|every\s+month)\b/i, "month"]];
const howOften = (text: string) => (/\bhalf[\s-]?yearly|semi[\s-]?annual/i.test(text) ? "half" : HOW_OFTEN.find(([re]) => re.test(text))?.[1]) ?? null;
export function saysHowOften(label: string, frequency: string): boolean {
  const said = howOften(frequency);
  return said != null ? howOften(label) === said : !!frequency.trim() && label.toLowerCase().includes(frequency.trim().toLowerCase());
}

/** The premium rows coverRows made (the premium, its parts, the first year's premium), by identity. */
const PREMIUM_LINES = new WeakSet<TableRow>();
/** A cover's own printed figures as rows: its sum insured (as of the date printed with it) and its premium. A sum insured
 * the household corrected is not printed anywhere, so that row has no amount (the Coverage page shows the correction). */
function coverRows(c: PersonCover, person: string): TableRow[] {
  const row = (benefit: string, figure: Figure, source: Source): TableRow => ({ personId: c.personId, person, coverKey: c.coverKey, product: c.product, cover: c.cover,
    plan: c.plan, benefit, section: null, column: null, pays: "amount", figure, fromDay: null, maxDays: null, conditions: [], source, baseSource: null,
    linkWhy: "the person's own cover line", qualifier: null, percent: null, base: null, baseCorrected: false, percentOf: null, capSource: null,
    // The cover's currency is the household's own setting (household-currency.ts): its sum insured and its premium say so
    // in the chat as they do on Coverage and Payments, never "Currency not stated" beside the same figure shown with the
    // set currency there (fresh review, 12 Dec). A premium that prints a currency of its own is not marked.
    ...(c.fromSettings && figure.kind === "printed" && figure.currency === c.currency ? { fromSettings: true as const } : {}),
    ...(c.notInForce ? { notInForce: c.notInForce } : {}) });
  const out: TableRow[] = [];
  if (c.sumInsured != null) {
    const corrected = c.confirmation?.status === "corrected";
    out.push(row(`Sum insured${c.asOf ? `, dated ${c.asOf}` : ""}`, corrected ? { kind: "none", why: "corrected by you on the Coverage page" }
      : { kind: "printed", amount: c.sumInsured, currency: c.currency, unit: "lump_sum" }, c.source));
  }
  const charged = (r: TableRow) => { PREMIUM_LINES.add(r); return r; };
  if (c.premium != null)
    out.push(charged(row(premiumName(c), { kind: "printed", amount: c.premium, currency: c.premiumCurrency === undefined ? c.currency : c.premiumCurrency, unit: "lump_sum" }, c.premiumSource ?? c.source)));
  // The first policy year's premium its page prints (release-set A6), named as that page names it.
  // The premium's parts its schedule line prints (the benefit's own premium and an extra such as "Health Extra": overnight
  // run 23 Oct, N088, N092), named as parts of the premium, never as premiums of their own.
  for (const part of c.premium != null ? c.premiumParts ?? [] : [])
    out.push(charged(row(`${part.label == null ? `Premium for ${noNumbers(c.cover) || c.cover}` : `${part.label}${/premium/i.test(part.label) ? "" : " (premium)"}`}${c.premiumFrequency ? `, ${c.premiumFrequency}` : ""} (part of the ${c.premiumLabel || "Premium"}${c.premiumNote ? "; the first policy year's premium is different" : ""})`,
      { kind: "printed", amount: part.amount, currency: c.premiumCurrency === undefined ? c.currency : c.premiumCurrency, unit: "lump_sum" }, part.source)));
  if (c.premium != null && c.firstYearPremium != null && c.firstYearSource)
    out.push(charged(row(`${c.firstYearLabel || "First Year Premium"}${c.premiumFrequency ? `, ${c.premiumFrequency}` : ""} (first policy year only)`, { kind: "printed", amount: c.firstYearPremium, currency: c.premiumCurrency === undefined ? c.currency : c.premiumCurrency, unit: "lump_sum" }, c.firstYearSource)));
  return out;
}

/** The table as the model sees it: what each row is and what it shows, never a figure the Coverage page does not show. */
/** The pages the rows come from (each row's own page, its base's and its cap's), as `${policyId}#${page}`: what the
 * chat sends with the table instead of the whole library. */
export function citedPages(rows: ChatRow[]): Set<string> {
  return new Set(rows.flatMap((r) => [r.source, r.baseSource, r.capSource].flatMap((s) => (s ? [`${s.documentId}#${s.page}`] : []))));
}

/** Wording that can stop a benefit being paid: a waiting or survival period, an exclusion, a pre-existing condition, or a
 * "will not pay", or whom a claim is paid to ("paid directly to the Insured Person, proper claimant or legal representative",
 * release-set H10). A page that prints it is sent for every document a row comes from, cited or not (Critic R113-1). */
export const RULE_PAGE = /\bwaiting\s+period|\bexclusions?\b|pre-?\s?existing|\bwill\s+not\s+pay\b|\bdoes\s+not\s+cover\b|\bnot\s+covered\b|\bsurvival\s+period|\bnot\s+(?:be\s+)?payable\b|\bnot\s+be\s+liable\b|can\s+only\s+be\s+claimed|\beither\s+under\b|no\s+other\s+benefit\s+(?:has\s+been\s+)?paid|balance\s+of\s+the\s+sum|terminated\s+upon\s+payment|\binstead\s+of\b|\bin\s+lieu\b|\breduce[sd]?\b|\bdeducted\b|paid\s+(?:directly\s+)?to\s+the\s+(?:insured|policy\s*holder|life\s+assured|proper|estate|legal|nominee)|proper\s+claimant|legal\s+(?:personal\s+)?representatives?\b|\bnominees?\b/i;

/** At most this many start-date pages are sent for one document. */
const START_PAGES = 2;
const START_PAGE = new RegExp(POLICY_START.source, "i");

/** Documents of at most this many pages that no row comes from are sent whole (pagesToSend). */
const SHORT_DOCUMENT_PAGES = 3;
/** At most this many pages in all are sent for such documents, so a household of many receipts stays small (Critic R126-3). */
const SHORT_DOCUMENTS_BUDGET = 15;
/** What the chat sends with the table: the pages its rows come from, and every page of those documents that prints a
 * rule that can stop a payment (RULE_PAGE). A short document the app has read but no row comes from (a premium receipt)
 * is sent whole: with none of its pages sent the model said it "could not be read" (release-set E1, E2). Keys as in
 * citedPages. */
export function pagesToSend(rows: ChatRow[], household: Household): Set<string> {
  const sent = citedPages(rows);
  const docs = new Set([...sent].map((k) => k.slice(0, k.indexOf("#"))));
  let whole = 0;
  for (const d of household.documents) {
    if (docs.has(d.policyId)) {
      for (const p of d.pages) if (RULE_PAGE.test(p.text)) sent.add(`${d.policyId}#${p.page}`);
      // The page that prints the policy's start ("Policy Effective Date"), at most START_PAGES for the document (a pack or a renewal can print more than one): a waiting period is
      // measured from it, and without it the answer said the date "could not be checked" (live run 26 Nov, ICU).
      // The first page for each different start date, so the same date printed on many pages does not crowd out another.
      const seen = new Set<string>();
      for (const p of d.pages) {
        const m = START_PAGE.exec(p.text);
        if (!m) continue;
        const day = String(printedDay(m[1]) ?? m[1]);
        if (seen.has(day) || seen.size >= START_PAGES) continue;
        seen.add(day); sent.add(`${d.policyId}#${p.page}`);
      }
    }
    else if (!unreadable(d) && d.pages.length <= SHORT_DOCUMENT_PAGES && whole + d.pages.length <= SHORT_DOCUMENTS_BUDGET) {
      for (const p of d.pages) sent.add(`${d.policyId}#${p.page}`);
      whole += d.pages.length;
    }
  }
  return sent;
}

/** Said on every answer that gives an amount while the chat was sent only some pages (Critic R113-1): a fixed server
 * note, whatever the model wrote. No figure in it. An answer whose every amount is a premium row's own card (a premium is
 * charged, never claimed) has nothing to claim and goes without it; any other amount, or one the server cannot tie to a
 * premium row, keeps it. */
export const NARROWED_PAGES_NOTE = "Waiting periods, exclusions and other conditions can be printed on pages not used for this answer. Check the full document, or ask the insurer, before you claim.";
export function noteNarrowedPages<T extends { id: string; kind: string; text: string; amount?: unknown }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  const charged = new Set(report.premiumLabels ?? []);
  const amounts = statements.filter((s) => s.amount);
  if (!amounts.length || amounts.every((s) => charged.has(s.text)) || statements.some((s) => s.id === "narrowed-pages")) return statements;
  return [...statements, make("narrowed-pages", NARROWED_PAGES_NOTE)];
}

export function renderTable(rows: ChatRow[]): string {
  if (!rows.length) return "";
  const line = (r: ChatRow) => [r.id, r.person, [r.product, r.cover !== r.product ? r.cover : null, r.plan ? `plan ${r.plan}` : null].filter(Boolean).join(" / "),
    r.benefit, qualifierText(r.qualifier), figureText(r.figure), r.fromDay != null ? `from day ${r.fromDay}` : null,
    r.maxDays != null ? `for at most ${r.maxDays} days` : null, r.conditions.length ? `conditions: ${r.conditions.join("; ")}` : null,
    r.besideAmount ? `printed with the figure: ${r.besideAmount}` : null, r.youPay ? "the household pays this figure, it is not paid to them" : null,
    `${documentId(r.docIndex)} page ${r.source.page}`].filter(Boolean).join(" | ");
  return `\n<benefit_table>
Each person's benefit table, as their Coverage page shows it. One row per line: id | person | cover | benefit | qualifier | figure | conditions | where printed.
For every statement that gives a row's amount, or points at one ("this amount"), set "eventFit": "on_list" when the row pays only for what a list names (critical illnesses, early critical illnesses, listed injuries) and the event asked about is on that list; "not_on_list" when it pays only for a list and the event is not on it (that card is never shown, so say in a fact that it is not on the list); "list_not_shown" when it pays only for a list and the pages shown do not print that list, or do not say whether the event is on it (the card is shown with a note that the insurer confirms it; never leave such a row out or call it not covered); "any_event" when the row is not limited to a list and pays on the event itself; "not_described" when the row pays only if a further thing happened that the household has not said happened, even one that often follows such an event (an ambulance was used, a hospital or intensive care stay, equipment bought, a death: that card is never shown either, so say in a fact what it needs); "no_event" when the question names no event (asking what a benefit is, or what a person has, is no event). For an event, give every row that pays on it, also one paid for a family member (per child, for a spouse), saying its condition. For a statement about an event ("on_list", "list_not_shown" or "any_event"), set "waiting" when a waiting period printed for the row's cover could apply to it: {"applies": "yes", "unsure" or "no" (whether it covers this event), "days": its length in days as printed (3 months is 90), "from": the date it runs from as printed for this person (the policy's issue, start or cover date, as DD/MM/YYYY)}; null when the cover prints no waiting period. The app compares those dates with today and hides a card inside a waiting period that applies or may apply, unless the household gave no date for the event (then the card says when the period ends), so say in a fact what the waiting period covers and when it ends, never whether an amount is shown. Set "period" for every statement; for an amount whose cover prints its own period of cover (a trip's dates, a policy's start and end): {"from": its first day, "to": its last day, as printed (DD/MM/YYYY, "" when not printed), "eventOn": the date the event happened as the household said it (DD/MM/YYYY; today's date when they say it is happening now; "" when they did not say when)}; all three "" when no period is printed for the cover. Every policy on file is treated as in force: never say a cover has ended, expired, lapsed or not started because of a printed date or period, and never leave an amount out for that reason. Set "row" to the id of the row it gives and "rowBenefit" to that row's benefit name, copied exactly from the table ("" for a statement with no row; the app leaves out a card whose name is not its row's), and leave "amount" and "percentOf" null: the app fills in the row's figure. Give only amounts that are a row here, always with its id, also when you read the figure in another document (a premium on a tax invoice is the premium row); an amount no row shows is not given (say in a "fact" what the documents print instead). The person must be that row's person. A row "for child" or "per family" is only that; say so in the text. A projected figure is not guaranteed; say so.
On an amount statement, set "multiplierNote" to "" unless one of the row's own conditions pays a multiple of its amount in one case (paid at double, doubled, twice, treble, N times, 150% of the amount) and the household's words about the event asked about now speak of that case (said it happened, or asked whether it pays more); then copy that one condition exactly as the row's conditions print it. The app keeps the row's single amount on the card and adds beside it, in the condition's own printed words, what is paid if that case applies, worked out within the row's maximum; never write that multiplied amount yourself, and never say whose case it is or that it applies. Example: a row's conditions print "Note: loss of sight in both eyes is paid at twice the amount" and the household writes "Tomas lost the sight in both eyes in the accident": set it to that note on Tomas's card. Leave it "" on every other statement.
${rows.map((r) => escapeText(line(r))).join("\n")}
</benefit_table>`;
}

export { printedDay };
/** A waiting period runs this long at most: a cover that started earlier is past every one. */
const LONGEST_WAIT_DAYS = 365;
/** Why a card is not shown because of a waiting period, or null. The model says for each card whether a waiting period
 * applies to the event and, as printed, how many days it runs and from what date; the server compares the dates itself.
 * A period that applies or may apply, and has not ended today (or cannot be dated), hides the card: an amount inside a
 * waiting period is never shown as payable (stress run 23 Oct, S023). A list cover (critical illnesses, listed injuries)
 * whose cover started within a year, for an event, with no waiting period said, is hidden too: it was not checked. */
/** The event may be on the row's list: it is ("on_list"), or the pages shown do not print the list ("list_not_shown"). */
const onList = (fit: unknown) => fit === "on_list" || fit === "list_not_shown";
/** A cover that pays from a list of conditions or injuries: its own cover, benefit or section names a critical, dread,
 * major or early-stage illness, a crisis cover, a list, a scale or specified conditions. Only such a row may be given as
 * "list_not_shown"; any other row's note would call it a list cover, and its card would show an amount for an event the
 * cover may not pay (Critic #741 MED 1). */
const LIST_COVER = /\b(?:critical|dread|crisis|cancer|heart\s+attack|stroke|ci|(?:major|serious)\s+(?:illness|disease)|early[\s-]+(?:stage|critical)|specified|listed|scale|schedule\s+of\s+(?:injuries|conditions)|fractures?|dismemberment)\b/i;
// A screening or check-up benefit is paid for a test, not a listed condition, whatever illness it names (TE #741 LOW 1).
const listCover = (r: ChatRow) => { const t = `${r.cover} ${r.benefit} ${r.section ?? ""}`; return LIST_COVER.test(t) && !/\b(?:screening|check[\s-]?ups?|tests?|vaccinations?)\b/i.test(t); };
/** A waiting period the model read as applying or maybe applying, with its length and start printed, that has not ended
 * today: its days and first day. */
function datedWaiting(raw: Record<string, unknown>, today: number): { days: number; from: number } | null {
  const w = raw.waiting as { applies?: unknown; days?: unknown; from?: unknown } | null | undefined;
  if (!w || typeof w !== "object" || w.applies === "no") return null;
  const days = typeof w.days === "number" && Number.isInteger(w.days) && w.days > 0 ? w.days : null;
  const from = printedDay(w.from);
  return days != null && from != null && today < from + days ? { days, from } : null;
}
/** The household asks what would be paid if something happened ("what do we get if diagnosed with a critical illness"),
 * and nothing they wrote says when, or that it has already happened. Then "today" is not the event's date: a card inside
 * a dated waiting period is shown with the day that period ends, never hidden (live 14 Dec: a S$300,000 critical illness
 * cover started 19/10/2026 was left out of "what do we each get if diagnosed", though most illnesses on its list have
 * no waiting period and nobody said when). */
/** Anything that says when, or that the event has happened or is happening: kept hidden as before (Critic #804 MED: "Dad was
 * diagnosed with cancer, what would we get?" is not a "what if"). When unsure, it counts as said. */
const WEEKDAY = "(?:mon|tues|wednes|thurs|fri|satur|sun)day";
const EVENT_WORD = String.raw`(?:diagnosed|admitted|hospitali[sz]ed|warded|injured|hurt|operated|told|found|confirmed|discharged|treated|bitten|involved|knocked|hit|struck|in\s+(?:the\s+)?(?:hospital|icu|intensive|a\s+coma)|(?:a|an)\s+(?:\w+\s+)?(?:heart\s+attack|stroke|fall|fracture|seizure|surgery|operation|accident))`;
const SAYS_WHEN = new RegExp([
  String.raw`\b(?:today|tonight|yesterday|ago|just|already|currently|now|recently|earlier|lately|since)\b`,
  String.raw`\b(?:last|this|past|on)\s+(?:night|morning|afternoon|evening|week|weekend|month|year|few|${WEEKDAY})\b`,
  String.raw`\b${WEEKDAY}\b`,
  // Was, were, had, got + an event word, with up to two words between ("was just told", "got into a car accident"): always said.
  // ("If I were to be diagnosed" is a conditional, not a past event.) Present wording ("has cancer", "is in hospital") is a
  // fact only outside a conditional clause, which EVENT_NAMED below checks.
  String.raw`\b(?:was|were(?!\s+to\b)|had|got|gotten)\s+(?:\w+\s+){0,2}?${EVENT_WORD}\b`,
  String.raw`\b(?:passed\s+away|died|broke|broken|fractured|crashed|fell|slipped|collapsed|suffered|sustained|underwent|developed|contracted|happened|occurred)\b`,
  String.raw`\b(?:has|have)\s+been\b`,
  String.raw`\b\d{1,2}\s*[/.-]\s*\d{1,2}(?:\s*[/.-]\s*\d{2,4})?\b`,
  String.raw`\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)`,
  String.raw`\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b`,
  String.raw`\b(?:in|on|since)\s+(?:19|20)\d{2}\b`,
].join("|"), "i");
/** Any word for an illness, an injury, a treatment or a stay: the event. Broad on purpose (TE #804 MED-HIGH: "has stage 2
 * breast cancer", "the scan showed cancer", "is on dialysis", "kena cancer" were read as "what if"). */
const EVENT_NAMED = /\b(?:cancer\w*|tumou?r\w*|malignan\w*|carcinoma\w*|leuk\w*|lymphoma\w*|aneurysm\w*|stroke\w*|heart|cardiac|bypass|attack\w*|parkinson\w*|dementia|alzheimer\w*|diagnos\w*|biops\w*|scans?|x-?rays?|results?|doctors?|specialists?|chemo\w*|radio\w*|dialysis|transplant\w*|surger\w*|operat\w*|procedures?|treat\w*|therap\w*|hospital\w*|ward\w*|icu|intensive|a&e|emergency|coma\w*|unconscious\w*|consciousness|ill|illness\w*|sick\w*|unwell|disease\w*|conditions?|patients?|remission|terminal\w*|dying|die[ds]?|death|dead|deceased|passed|disab\w*|blind\w*|deaf\w*|paraly\w*|amputat\w*|injur\w*|hurt|fractur\w*|broke\w*|accident\w*|crash\w*|fell|fall\w*|kidney\w*|liver|lungs?|brain|organ\w*|critical\w*|pregnan\w*|miscarr\w*|disorders?|syndrome\w*|infect\w*|dengue|covid\w*)\b/i;
/** A symptom: something already felt. Only ever context that keeps a card hidden, never the "what if" a clause asks about
 * ("If my chest pain continues" is about pain the person has; TE #809 HIGH). */
const SYMPTOM_NAMED = /\b(?:pain\w*|lumps?|cough\w*|slurr\w*|bleed\w*|faint\w*|collaps\w*|seizures?|numb\w*|swell\w*|fevers?|vomit\w*)\b/i;
/** A conditional clause: from its marker to the next stop or question word ("if I have a stroke" in "If I have a stroke,
 * what would I get?"). */
const IF_CLAUSE = /\b(?:if|in\s+case|suppose|supposing|should\s+(?:\w+\s+){1,2}(?:be|get|need)|were\s+\w+\s+to)\b[^,.;:?!\n]*?(?=[,.;:?!\n]|\b(?:what|how|which|would|will|can|could|shall|then)\b|$)/gi;
/** Something already there that a clause may say the cause of: a symptom, a finding or a test. */
const THING = String.raw`(?:cause|reason|results?|problem|illness|condition|diagnosis|scans?|biops(?:y|ies)|tests?|lumps?|growths?|pain|aches?|headaches?|cough|symptoms?|mole|rash|bleeding|swelling|tumou?rs?|spots?|shadow|mass|cyst|fever|tiredness|weakness|numbness|fits?|seizures?|blackouts?|fainting|bruising|discharge)`;
// "If they find it is cancer", "if the doctor says it is a stroke": the same as "if it is".
const COND = String.raw`^(?:if|in\s+case|suppose|supposing)\s+(?:(?:they|the\s+doctors?|doctors?|the\s+tests?)\s+(?:find|finds|found|say|says|confirm|confirms|show|shows)\s+(?:that\s+)?)?`;
// it/this/that/these/those, or my/his/her/our/their/your/the + a thing ("If my lump is cancer", "Supposing the cough is ...").
// The thing may carry where it is ("the lump in her breast").
const CAUSE_SUBJECT = String.raw`(?:it|this|that|these|those|(?:my|his|her|our|their|your|the|[\p{L}]+'s)\s+(?:[\p{L}'-]+\s+){0,2}?${THING}(?:\s+(?:in|on|of|at)\s+(?:[\p{L}'-]+\s+){0,1}[\p{L}'-]+)?)`;
const IDENTITY = String.raw`(?:'s\s+caused\s+by|'re\s+caused\s+by|'s|'re|\s+(?:is|are|was|turns?\s+out\s+to\s+be|turned\s+out\s+to\s+be|(?:is|was|are)\s+due\s+to|(?:(?:is|was|are)\s+)?caused\s+by|could\s+be|might\s+be|may\s+be|proves?\s+to\s+be))`;
// Up to four words before the illness, digits too ("stage 3 lung cancer", "some kind of cancer"), never a participle first.
// A person or "with" in the gap makes it a what-if about someone ("If it's Mum with cancer"); after the illness it is not
// ("If it's cancer in her breast" is a cause; TE #809 HIGH).
const GAP = String.raw`\s+(?!\w+ed\b)(?:(?!(?:with|me|him|her|them|us|mum|mom|dad|mother|father)\b)[\p{L}\d'-]+\s+){0,5}?`;
const EVENT_WORD_ONLY = EVENT_NAMED.source.replace(/^\\b/, "");
// "they" only with the illness straight after ("If they are cancer"; "If they are in hospital" is a what-if, TE #809 MED).
const CAUSE_CLAUSE = new RegExp(`${COND}(?:${CAUSE_SUBJECT}${IDENTITY}${GAP}|they${IDENTITY}\\s+(?:a\\s+|an\\s+)?(?!\\w+ed\\b))${EVENT_WORD_ONLY}`, "iu");
/** "If the growth means cancer": "means" only with the illness straight after it ("If this means I get cancer later" is a
 * what-if). */
const CAUSE_MEANS = new RegExp(`${COND}${CAUSE_SUBJECT}\\s+means?\\s+(?:a\\s+|an\\s+)?${EVENT_WORD_ONLY}`, "iu");
/** Words in a clause that make it a what-if even after "it is": a time to come, a person ("If it's Mum with cancer"), a claim. */
const STILL_WHAT_IF = /\b(?:ever|later|one\s+day|someday|some\s+day|in\s+future|in\s+the\s+future|claim\w*)\b/i;
/** Undated only when every word naming the event sits inside a conditional clause of this question, no earlier message
 * names one outside such a clause, and nothing says when or that it happened. Anything else keeps the card hidden as before
 * (safe side: a card shown inside its waiting period for an event that has happened is a wrong amount). */
export function eventUndated(question: string, earlier: readonly string[] = []): boolean {
  const clauses = question.match(IF_CLAUSE) ?? [];
  if (!clauses.some((c) => EVENT_NAMED.test(c))) return false;
  // "If it is a stroke", "if this turns out to be cancer", "if that's due to cancer": the clause names the cause of something
  // that is already there (TE #804: "She can no longer walk. If it is a stroke..."), so it is not a "what if".
  // Only "<it/this/the result ...> is/was/turns out to be <...>": the subject is something already there and the verb says
  // what it is; "If they diagnose me", "If it happens to me", "If it's ever cancer" stay what-ifs (TE #807 HIGH).
  // A bare "it", "this" or "they" points at something only when something came before: a sentence before the clause, or an
  // earlier message ("If it's cancer, what would I get?" asked cold is a what-if; TE #807).
  const before = question.slice(0, Math.max(0, question.search(IF_CLAUSE)));
  // Any word before the conditional counts ("My dad has a lump, if it's cancer..."; Critic #809 MED).
  const somethingThere = /\S/.test(before) || earlier.some((t) => /\S/.test(t));
  const pronoun = (c: string) => /^\S+(?:\s+case)?\s+(?:it|this|that|these|those|they)\b/i.test(c);
  if (clauses.some((c) => (CAUSE_CLAUSE.test(c) || CAUSE_MEANS.test(c)) && !STILL_WHAT_IF.test(c) && (somethingThere || !pronoun(c)))) return false;
  const outside = (t: string) => t.replace(IF_CLAUSE, " ");
  return ![question, ...earlier].some((t) => SAYS_WHEN.test(t) || EVENT_NAMED.test(outside(t)) || SYMPTOM_NAMED.test(outside(t)));
}
/** The note under a card shown inside a dated waiting period that the household gave no date for. */
export function waitingUndatedNote(name: string, days: number, from: string, ends: string): string {
  return `${name}: a ${days}-day waiting period printed for this cover runs from ${from} to ${ends}. If the event falls within this period, this amount is not paid; the insurer confirms whether it does.`;
}
function insideWaiting(raw: Record<string, unknown>, row: ChatRow, today: number, household: Household): string | null {
  // Only for an event: a cover listed with no event asked about ("what is Alex covered for") is not a payment.
  if (!onList(raw.eventFit) && raw.eventFit !== "any_event") return null;
  const w = raw.waiting as { applies?: unknown; days?: unknown; from?: unknown } | null | undefined;
  if (w && typeof w === "object") {
    if (w.applies === "no") return null;
    const days = typeof w.days === "number" && Number.isInteger(w.days) && w.days > 0 ? w.days : null;
    const from = printedDay(w.from);
    if (days != null && from != null) return today < from + days ? `the event falls inside its ${days}-day waiting period` : null;
    return "a waiting period applies that could not be dated";
  }
  // Only where the row's own document prints a waiting period on a page that names the row's cover: a fracture scale on a
  // certificate printed this year prints none, and is not hidden for it (Critic R153-1). A cover with no printed start date is not judged new.
  const since = printedDay(row.coverSince);
  if (!onList(raw.eventFit) || since == null || today - since >= LONGEST_WAIT_DAYS) return null;
  const cover = noNumbers(row.cover).replace(/^group\s+/i, "").toLowerCase();
  const prints = cover.length > 2 && (household.documents[row.docIndex]?.pages.some((p) => /\bwaiting\s+period/i.test(p.text) && p.text.toLowerCase().includes(cover)) ?? false);
  return prints ? "its cover started less than a year ago and no waiting period was checked" : null;
  return null;
}

/** Whether the question asks about the row's benefit by its name: the whole name, or the name before the event it is
 * paid on ("Mobility aid" of "Mobility aid upon Accidental Total & Permanent Disablement"), at least two words long. */
function asksFor(question: string, row: ChatRow): boolean {
  // The benefit's own name, never its cover's: "what does my personal accident cover pay" asks about no one benefit (TE A3).
  if (!question.trim()) return false;
  const q = plainWords(question), whole = plainWords(benefitName(row.benefit)), head = nameHead(row);
  // At least two words: "hip" alone names no one benefit.
  return (whole.trim().split(" ").length >= 2 && q.includes(whole)) || (!!head && q.includes(head));
}
const plainWords = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
/** A benefit's name before the event it is paid on, without a list letter or a closing "benefit": "mobility aid" of "H.
 * Mobility aid upon accidental total & permanent disablement". Null when shorter than two words. */
function nameHead(row: ChatRow): string | null {
  const head = plainWords(benefitName(row.benefit).replace(/^\s*[a-z]\s*[.,]\s+/i, "").split(/\b(?:upon|on|following|after|due\s+to|for|while|in\s+case\s+of|arising|caused\s+by)\b/i)[0].replace(/\bbenefits?\s*$/i, ""));
  return head.trim().split(" ").length >= 2 ? head : null;
}
/** The question asks for a most or a cap (MOST_WORDS) about a plan, and nothing else: every other word is on a closed
 * list of question, plan and cover words, or a word of the name of a product the household holds. Any other word ("dengue",
 * "bitten", "stolen", "crash", or a language the list does not hold) may tell of an event, so the answer is no (Critic
 * and TE #319: an event deny-list let 21 of 25 event questions through). "What's the most my hospital plan pays?" is
 * about the plan, not a stay. */
const MOST_ONLY_PHRASES = /\b(?:(?:hospital|hospitalisation|hospitalization|travel|life|medical|health|critical\s+illness(?:es)?|personal\s+accident|term\s+life|whole\s+life|daily|integrated\s+shield)\s+(?:cash|income|plans?|polic(?:y|ies)|cover|coverage|insurance|benefits?|schemes?)|room\s+and\s+board|up\s+to|had\s+(?:maksimum|keseluruhan))\b/g;
// No word of state or pointing ("was", "are", "there", "at", "this"): "I was at the hospital" tells of a stay (TE #319 round 2).
const MOST_ONLY_WORDS = new Set(("what what's whats how much many is the a an my our your his her their me i we us you can could would will does do should "
  + "get gets give gives pay pays paid payout payouts payable claim claims claimable cover covers covered coverage plan plans policy policies scheme schemes insurance insurer "
  + "benefit benefits most maximum max highest limit limits cap caps capped ceiling in total totals overall altogether combined under from for of on to by with "
  + "each per year yearly annual annually lifetime amount amounts sum sums any which plan's policy's scheme's").split(" "));
export function asksMostOfNothing(question: string, rows: ChatRow[] = []): boolean {
  const q = question.normalize("NFKC").toLowerCase().replace(/[’`]/g, "'");
  if (!MOST_WORDS.some((w) => w.test(q)) || EVENT_WORDS.some((w) => w.test(q))) return false;
  // A product the household holds counts only as its whole name, as one phrase ("dengue shield"): a single word of it is
  // often an illness or a place ("cancer", "japan"), which tells of an event (Critic #319 H1b).
  const spaced = (t: string) => ` ${t.toLowerCase().split(/[^\p{L}\d']+/u).filter(Boolean).join(" ")} `;
  const names = [...new Set(rows.map((r) => spaced(r.product ?? "").trim()).filter((n) => n.split(" ").length >= 2 && !EVENT_WORDS.some((e) => e.test(n))))].sort((a, b) => b.length - a.length);
  let left = spaced(q.replace(MOST_ONLY_PHRASES, " "));
  for (const n of names) left = left.split(` ${n} `).join("  ");
  return left.split(" ").filter(Boolean).every((w) => MOST_ONLY_WORDS.has(w));
}
/** Words that ask for a most, a maximum or a cap; words that ask about many claims together (all claims, over the years,
 * a lifetime); and words that say an event has happened (a stay, a diagnosis, an accident). All closed lists, in the
 * languages households write in (asksOverallMost). "Total" alone is no together word: it asks for a sum of payouts, and
 * is part of cover names ("total and permanent disability", masked first). "Had" alone is English, never the Malay limit. */
/** The same pattern with \b as a word edge in any script: JavaScript's \b sees "é" and "ñ" as no letter, so
 * "hospitalisé" would never end a word. */
const lettersEdge = (r: RegExp) => new RegExp(r.source.replace(/\\b/g, "(?:(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}]))"), r.flags.replace("u", "") + "u");
const MOST_WORDS = [/\b(?:most|maximum|max|highest|ceiling|caps?(?=\s+(?:on|of|for))|capped|limits?|up\s+to\s+how\s+much)\b/].map(lettersEdge);
const TOGETHER_WORDS = [/\b(?:all\s+(?:of\s+)?(?:my\s+|the\s+|his\s+|her\s+|our\s+|their\s+|these\s+)?claims|every\s+claim|(?:several|multiple|repeated|many)\s+claims|claims\s+combined|combined\s+claims|aggregate|cumulative(?:ly)?|lifetime\s+(?:limit|limits|cap|maximum|max)|(?:in|over|during)\s+(?:my|his|her|their|a)\s+lifetime|over\s+(?:the|many)\s+years|(?:two|three|several|multiple|different|more\s+than\s+one|repeated|many)\s+(?:\w+\s+){0,3}(?:claims|illnesses|conditions|diagnoses)|each\s+time\s+(?:i|he|she|we|they)\s+claim|over\s+(?:my|his|her|their)\s+(?:life|lifetime)|across\s+(?:all|both|every)\b|overall\s+(?:limit|cap|maximum|max|most))\b/].map(lettersEdge);
const EVENT_WORDS = [/\b(?:diagnos(?:ed|is)|hospitali[sz](?:ed|ation)|admitted|in\s+(?:the\s+)?hospital|warded|icu|intensive\s+care|broke|broken|fractured?|accident|injur(?:ed|y|ies)|surgery|operation|operated|died|passed\s+away|death\s+of|stroke|heart\s+attack|disabled|ambulance|spent\s+\d+\s+days?)\b/,
  /\b(?:didiagnosis|disahkan|dimasukkan\s+ke\s+hospital|masuk\s+hospital|kemalangan|patah|cedera|pembedahan|meninggal)\b/, /(?:住院|确诊|確診|手术|手術|意外|骨折|去世|过世|過世|受伤|受傷)/,
  /(?:\bhospitalis[ée]e?s?\b|\bdiagnostiqu[ée]e?s?\b|\bop[ée]r[ée]e?s?\b|\baccident\b|\bfracture\b|\bd[ée]c[ée]d[ée]e?s?\b|\bbless[ée]e?s?\b)/,
  /(?:\bhospitalizad[oa]s?\b|\bdiagnosticad[oa]s?\b|\boperaron\b|\boperad[oa]s?\b|\baccidente\b|\bfractura\b|\bfalleci[óo]\b|\bherid[oa]s?\b)/].map(lettersEdge);
/** Cover names that hold a together or most word without asking for one. */
const COVER_NAMES = /\b(?:total\s+(?:and|&)\s+permanent\s+disab\w*|total\s+permanent\s+disab\w*|tpd|total\s+disab\w*|totally\s+disabled|maximum\s+care)\b/g;
/** Whether the question asks for the most paid for many claims together ("if I claim for two illnesses over the years,
 * what's the most the plan will pay", "is there a lifetime limit on all my claims"), with no event described. Only then
 * is a limit on what several benefits pay together (combinedLimit) what was asked. A question about an event ("I was in
 * hospital, what's the most I can claim in total") asks what that event pays, which such a limit never is; so does "in
 * total" alone (a sum of payouts) and "the most" alone (the most one event pays). Unsure is no: the limit stays out. */
export function asksOverallMost(question: string): boolean {
  const q = question.normalize("NFKC").toLowerCase().replace(COVER_NAMES, " ");
  if (!MOST_WORDS.some((w) => w.test(q)) || !TOGETHER_WORDS.some((w) => w.test(q)) || EVENT_WORDS.some((w) => w.test(q))) return false;
  // Allowed words, not a list of events (which always misses one: "bitten by a dog", "collapsed at work"): every part of
  // the message that is not the limit question itself must be an "if" clause (TE #312 round 2). "My son was bitten by a
  // dog. What's the most across all his policies?" says something happened, so the limit stays out.
  const parts = q.split(/[.;,!?:，。？！；：、]+|\s[-–—]\s/).map((x) => x.trim()).filter(Boolean);
  const asking = (x: string) => MOST_WORDS.some((w) => w.test(x)) || TOGETHER_WORDS.some((w) => w.test(x));
  return parts.every((x) => asking(x) || HYPOTHETICAL.test(x));
}
/** How a clause that only supposes something opens: "if I claim twice", "jika", "如果", "si", "en caso de". */
const HYPOTHETICAL = lettersEdge(/^(?:(?:and|but|so)\s+)?(?:if|what\s+if|suppose|supposing|say|assuming|in\s+case|jika|kalau|sekiranya|andainya|seandainya|如果|假如|要是|假设|假設|si|s'il|s'ils|en\s+caso\s+de|supongamos)\b/);

/** Whether a limit row's card says it is a limit: its card carries the printed sentence (scopeOnCard), or its own name
 * has limit words ("Limits of compensation", "Aggregate limit"). One that does not is never shown as the answer to a
 * total question: it would read as a payout. */
function readsAsLimit(r: ChatRow): boolean {
  const name = r.benefit.normalize("NFKC").toLowerCase().replace(COVER_NAMES, " ");
  return !!r.scopeOnCard || MOST_WORDS.some((w) => w.test(name)) || /\b(?:in\s+total|total|aggregate|overall|combined)\b/.test(name);
}

/** The model's raw reply with every amount statement rewritten from its row, before readModelAnswer and verifyAnswer see
 * it. Statements of other kinds are left as they are. */
/** `earlier`: the household's earlier messages in this conversation, latest first. */
/** Whether the household's words name one of its members: a word of a member's name that no other member shares, or a
 * family word (closed list, in the languages households write in). */
const FAMILY_WORDS = /\b(?:wife|husband|spouse|partner|son|sons|daughter|daughters|child|children|kid|kids|baby|mother|father|mum|mom|dad|mummy|daddy|parents?|brother|sister|grandma|grandpa|grandmother|grandfather|isteri|suami|anak|ibu|ayah|emak|bapa|esposa|esposo|hijo|hija|madre|padre|femme|mari|fils|fille|m[eè]re|p[eè]re)\b|妻子|老婆|丈夫|老公|儿子|兒子|女儿|女兒|孩子|妈妈|媽媽|爸爸|父亲|父親|母亲|母親/i;
export function namesSomeone(said: string[], household: Household): boolean {
  const text = said.join(" ").normalize("NFKC").toLowerCase();
  if (FAMILY_WORDS.test(text)) return true;
  const words = (n: string) => baseName(n).toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length >= 2);
  const people = household.members.map((m) => m.name);
  const heard = new Set(text.split(/[^\p{L}]+/u));
  // Any word of a member's name, shared or not: "Is Tan covered?" names one of several Tans (Critic #345).
  return people.some((p) => words(p).some((w) => heard.has(w)));
}
/** The speaker alone ("I", "my", "saya", "我", "je", "yo"): the account's own member (relationship "self") is meant, as
 * the model is told, so the words ask for one person. "We", "our" and "我们" ask for the household. Closed list. */
const FIRST_PERSON = /\b(?:i|me|my|mine|myself|i'm|i’m|im|i've|i’ve|i'd|i’d|i'll|i’ll|saya|aku|daku|je|j'|moi|mon|ma|mes|yo|mi|mis|me)\b|我(?![们們])/i;
/** Whether the household's words ask for nobody in particular: no member named (namesSomeone), and not the speaker alone. */
/** Words that ask for more than one person (closed list). */
const MANY_PEOPLE = /\b(?:we|our|ours|us|everyone|everybody|each|both|all\s+of\s+us|the\s+family|who|whose|anyone|anybody|per\s+person|each\s+person)\b/i;
/** Words that point at one person without naming them: a third-person pronoun (closed list). */
const ONE_PERSON = /\b(?:he|she|him|her|his|hers|they|them|their|theirs|himself|herself|themselves)\b/i;
/** What "the", "our" or a possessive may be about without pointing at a person: the policy itself (closed list). */
const POLICY_NOUN = /^(?:polic(?:y|ies)|plans?|schemes?|group|insurers?|insurance|family|cover|coverage)$/i;
/** Whether the household's words ask for nobody in particular: allow-list, default no (Critic #345). They must ask for
 * several people (MANY_PEOPLE) or be about the policy alone, and never point at one person: no member's name word, no
 * family word, not the speaker alone, no third-person pronoun, no possessive "'s" on anything but the policy, and every
 * "the …" or "our …" is the policy itself ("our helper", "the maid", "the employee", "the boy" point at someone). */
export function asksForNobody(said: string[], household: Household, rows: readonly ChatRow[] = []): boolean {
  // "Tell me", "show me", "give me" ask for the answer, not about the speaker (TE #345).
  const text = said.join(" ").normalize("NFKC").replace(/[’`]/g, "'").replace(/\b(?:tell|show|give)\s+me\b/gi, "tell");
  if (namesSomeone(said, household) || FIRST_PERSON.test(text) || ONE_PERSON.test(text)) return false;
  // The words of the benefits, products and covers the household holds: "the ambulance benefit" is about the policy.
  const own = new Set(rows.flatMap((r) => `${r.benefit} ${r.product ?? ""} ${r.cover ?? ""}`.toLowerCase().split(/[^\p{L}\d]+/u)).filter((w) => w.length >= 3));
  const policyWord = (w: string) => POLICY_NOUN.test(w) || own.has(w.toLowerCase());
  for (const m of text.matchAll(/\b([\p{L}]+)'s?\b/gu)) if (/'s?$/.test(m[0]) && !policyWord(m[1])) return false;
  for (const m of text.matchAll(/\b(?:the|our|this|that|these|those)\s+([\p{L}]+)/giu)) if (!policyWord(m[1])) return false;
  // Several people, or the policy alone: every word is a question, policy, pay or several-people word, or a word of a
  // benefit's or product's name the household holds ("How much hospital cash does the group policy pay?", "Who gets
  // hospital cash?"). Any other word ("grandson", "mak", "junior", "maid") may be a person, so no (Critic #345).
  const words = text.toLowerCase().split(/[^\p{L}\d']+/u).filter(Boolean);
  return words.length > 0 && words.every((w) => POLICY_ONLY_WORDS.has(w) || own.has(w));
}
const POLICY_ONLY_WORDS = new Set(("what what's whats how much many is are does do the a an can will would pay pays paid payout payable claim claimable cover covers covered tell "
  + "coverage plan plans policy policies scheme group insurance insurer benefit benefits amount amounts sum get gets give gives for of on under from in per day year total "
  + "most maximum max limit there any which we our ours us everyone everybody each both all who whose anyone anybody person family day days").split(" "));
/** `forNobody`: the chat is about no one in particular and the household's words ask for nobody (asksForNobody). Then a
 * card given for one person's row is given for every other member's own row of the same benefit and document: each
 * person the document is linked to and the table holds a row for is named, never only the one the model picked (live
 * 637c547: a group scheme's hospital cash named one of the two insured people). Each card is that person's own row. */
export function amountsFromRows(json: unknown, rows: ChatRow[], household: Household, now: Date = new Date(), question = "", earlier: string[] = [], forNobody = false, withheld: WithheldRow[] = []): { json: unknown; report: RowReport } {
  // A row's kind of fracture: its own name's, else the one its page prints as its table's heading (kindAbove).
  const kindCache = new Map<string, string | null>();
  const fractureKindOf = (r: ChatRow): string | null => {
    if (!kindCache.has(r.id)) {
      const page = household.documents[r.docIndex]?.pages.find((p) => p.page === r.source.page)?.text;
      // Only when the row's excerpt is its own line, printing the first word of its name: a page's heading is never read
      // for a row quoted from elsewhere.
      const first = /\p{L}{2,}/u.exec(r.benefit)?.[0]?.toLowerCase();
      const ownLine = !!first && new RegExp(String.raw`(?<!\p{L})${first}(?!\p{L})`, "iu").test(r.source.excerpt);
      kindCache.set(r.id, rowFractureKind(fullName(r)) ?? (ownLine && /\bfractures?\b/i.test(page ?? "") ? kindAbove(page!, r.source.excerpt) : null));
    }
    return kindCache.get(r.id)!;
  };
  const pageHeaded = (r: ChatRow) => !rowFractureKind(fullName(r)) && !!fractureKindOf(r);
  const bones = (r: ChatRow) => bonesOf(r, pageHeaded(r));
  const bareName = (r: ChatRow) => bareNameOf(r, pageHeaded(r));
  const report: RowReport = { dropped: [], labels: [], days: {}, conditionPoints: [], cards: {} };
  // A condition said as a point of its own, for the rows whose cards it belongs to (dropConditionsOnCards).
  const pointFor = (text: string, condition: string, row: ChatRow) => {
    const seen = report.conditionPoints!.find((p) => p.text === text && p.condition === condition);
    if (seen) { if (!seen.rows.includes(row.id)) seen.rows.push(row.id); } else report.conditionPoints!.push({ text, condition, rows: [row.id] });
  };
  if (!json || typeof json !== "object" || !Array.isArray((json as { statements?: unknown }).statements)) return { json, report };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const labels = coverLabels(rows), names = benefitNames(rows);
  const billGiven = plainBill(question, earlier, household.members.map((m) => baseName(m.name)));
  const statements: unknown[] = [];
  const charges = new Set<string>(), benefits = new Set<string>();
  const given = new Set<string>();
  // Limit cards given for an event (asksOverallMost), with the statement each is: kept only beside a card of the same
  // person's own per-claim amount on the same policy, so the limit is never the only figure (Critic #312 M1).
  const limitsOnEvent: { row: ChatRow; st: Record<string, unknown> }[] = [];
  // Each person's kinds of fracture whose amounts wait on which kind it was (rowFractureKind): asked about once at the end.
  const fractureKinds = new Map<string, Set<string>>();
  // The rows shown as one kind of fracture among others (above), with their kind: named on their cards' points.
  const kindRows = new Map<string, string>();
  // Each group's kind the household said (a printed one): its card comes first.
  const saidKinds = new Map<string, string>();
  // Each group's kind the household settled (kindSettled): its card is named "the kind you described".
  const settledKinds = new Map<string, string>();
  // Each row's own card statement, by row id: cards for the same bones may carry the same label.
  const cardOf = new Map<string, Record<string, unknown>>();
  const away = new Map<string, Record<string, unknown>>();
  const said = [(json as { bottomLine?: unknown }).bottomLine, ...((json as { statements: Record<string, unknown>[] }).statements ?? []).filter((x) => x && x.kind !== "amount").map((x) => x.text)]
    .filter((x): x is string => typeof x === "string").join(" ");
  // A row ruled out anywhere in the answer, with its twins in the person's other documents, is never shown: not when
  // named again with another flag, pointed at, or brought back as a companion (TE #107 E7, E8b, E8c).
  // Built after pointers become cards, so a ruled-out pointer counts too (TE #107 E8d).
  const pointed = pointedRows(oneRowEach((json as { statements: Record<string, unknown>[] }).statements, byId, household), rows, household);
  const ruledOut = new Map<string, string>();
  const today = singaporeDay(now);
  // Rows kept although a dated waiting period has not ended, because no date was given for the event (eventUndated).
  const undated = eventUndated(question, earlier);
  const waitingKept = new Map<string, { days: number; from: number }>();
  // Rows ruled out because the event falls inside a dated waiting period: the household hears which cover and until when.
  const waitingHid = new Map<string, { days: number; from: number; may: boolean }>();
  for (const x of pointed) {
    const r = x && x.kind === "amount" && typeof x.row === "string" ? byId.get(x.row.trim().toUpperCase()) : undefined;
    // A cover still inside a waiting period for the event is ruled out with its twins, like one the event is not listed for.
    // So is one that pays only on something the household has not described (an ambulance, a hospital stay; stress run
    // 23 Oct, S088).
    // A benefit the question asks about by name is what was asked, never "not described" (live run 23 Oct, H7: "what is
    // the mobility aid benefit" lost its S$10,000).
    const why = !r ? null : x.eventFit === "not_on_list" ? `the event is not on ${names(r)}'s list`
      // So is a figure paid per child, when the household gives a number of children right after asking about that benefit by
      // name ("what's the child education fund" then "how much in total if we have two kids", overnight run 23 Oct, N023).
      // Nor is one when the question asks for a most and describes nothing at all ("what's the most my hospital plan pays in
      // total?"): there is no event for anything to be missing from (live 637c547, hospital cash lost its daily figure).
      : x.eventFit === "list_not_shown" && !listCover(r) ? `${names(r)}${NOT_A_LIST}`
      : x.eventFit === "not_described" ? (asksFor(question, r) || asksMostOfNothing(question, rows) || (childrenSaid(question) != null && perChild(r) && asksFor(earlier[0] ?? "", r)) ? null : `${names(r)} pays only on something not described`)
      // A limit on what several benefits pay together is never what an event pays (check.ts combinedLimit; live 27f35c1),
      // unless the question asks for exactly that: the most paid for everything together (chat-speed run 3 Nov, S4). Its
      // card always says it is a limit and what it is printed for (scopeOnCard).
      : r.combinedLimit && (onList(x.eventFit) || x.eventFit === "any_event") && !(asksOverallMost(question) && readsAsLimit(r)) ? `${names(r)} is the most paid for several benefits together, not what this event pays`
      // A premium is charged, never paid on an event: no waiting period or cover dates hide it (live run 23 Oct, A6).
      : PREMIUM_ROW.test(r.benefit) ? null
      : undated && datedWaiting(x, today) ? (waitingKept.set(r.id, datedWaiting(x, today)!), null)
      : insideWaiting(x, r, today, household);
    if (r && why) for (const o of rows) if (!ruledOut.has(o.id) && (o.id === r.id || (o.personId === r.personId && samePolicy(o, r) && o.qualifier === r.qualifier && sameBenefit(o.benefit, r.benefit)))) {
      ruledOut.set(o.id, why);
      const dated = why.startsWith("the event falls inside its ") ? datedWaiting(x, today) : null;
      if (dated) waitingHid.set(o.id, { ...dated, may: (x.waiting as { applies?: unknown }).applies !== "yes" });
    }
  }
  // Every row the model itself gives a card for: a person's own card from the model (with its own conditions) is never
  // replaced by a spread one made from another person's card (forNobody).
  const modelRows = pointed.flatMap((x) => { const r = x && x.kind === "amount" && typeof x.row === "string" ? byId.get(x.row.trim().toUpperCase()) : undefined; return r ? [r] : []; });
  for (const raw of pointed) {
    if (!raw || typeof raw !== "object" || raw.kind !== "amount") { statements.push(raw); continue; }
    const text = typeof raw.text === "string" ? raw.text : "";
    const named = (typeof raw.row === "string" ? byId.get(raw.row.trim().toUpperCase()) : undefined);
    if (!named) { const held = withheldFor(raw, withheld, household); report.dropped.push({ why: raw.row ? "no such row in the benefit table" : "an amount with no table row", text, ...(held ? { withheld: held } : {}) }); continue; }
    // The model copies the benefit name of the row it gives: a name that is not that row's means the id slipped to another
    // row (round 9 check, S088: the recuperation benefit given as the Child Education Fund's row). The card is left out: a
    // missing amount, never a wrong one. An answer recorded before the field existed has none, and is not checked.
    if (typeof raw.rowBenefit === "string" && !copiedName(raw.rowBenefit, named, rows) && !quotesRow(raw.quote, named, rows)) {
      const held = withheldFor(raw, withheld, household);
      report.dropped.push({ why: `row ${named.id} is ${names(named)}, not "${raw.rowBenefit.slice(0, 80)}"`, text, row: named.id, ...(held ? { withheld: held } : {}) }); continue;
    }
    const { row, carried } = checkedRow(named, raw, rows, household, labels, names, given);
    // Every amount statement says whether the event fits its row: a cover that pays only for what its list names, with
    // the event not on that list, is never shown (live run 23 Oct, H2). Decided per card, never read from the prose.
    // The answer says why only when its own words name the cover or benefit; otherwise the household hears an amount was
    // left out (Critic R143-2).
    if (raw.eventFit === "not_on_list" || ruledOut.has(row.id) || ruledOut.has(named.id)) {
      // Inside a dated waiting period: the note names the cover and the period (noteWaitingHidden), so no other note is needed.
      const hid = raw.eventFit === "not_on_list" ? undefined : waitingHid.get(named.id) ?? waitingHid.get(row.id);
      if (hid && !row.premium) {
        // Named by its cover and its benefit, so two covers with a benefit of the same name are told apart; one note per cover,
        // person and period (TE #812 MED).
        // The plan first, so the household can find it ("Singlife Comprehensive Critical Illness II"), then the cover and the
        // benefit, each only when its words are not already said ("Comprehensive Critical Illness Benefit, Critical Illness
        // Benefit" read twice; live 14 Dec).
        const parts: string[] = [];
        for (const part of [row.product ?? "", row.cover ?? "", benefitName(row.benefit)].map(coverDisplayName))
          if (part && !parts.some((p) => namedIn(part, p.toLowerCase(), true))) parts.push(part);
        // Never an unstripped name: one of figures only would put an amount in the note (TE #813).
        const name = parts.length ? parts.join(", ") : coverDisplayName(names(row)) || "A cover";
        const w = { name, person: baseName(row.person), days: hid.days, from: dayText(hid.from), ends: dayText(hid.from + hid.days), may: hid.may,
          key: `${baseName(row.person)}|${row.coverKey}|${hid.days}|${hid.from}` };
        if (!(report.waitingHidden ??= []).some((o) => o.key === w.key)) report.waitingHidden.push(w);
      }
      report.dropped.push({ why: ruledOut.get(named.id) ?? ruledOut.get(row.id) ?? `the event is not on ${names(row)}'s list`, text, notFit: hid ? true : namesRow(said, row, rows) }); continue;
    }
    const person = matchMember(household, typeof raw.person === "string" ? raw.person : null);
    if (!person || person !== baseName(row.person)) { report.dropped.push({ why: `the row is ${row.person}'s, not ${raw.person ?? "nobody's"}`, text }); continue; }
    // A row that pays for one kind of fracture ("(Other Fracture)", "Simple Fracture due to Accident: Arm"), when the
    // person's documents pay another kind differently and the household has not said which kind it was: each kind's card
    // is shown as an alternative (never a total), the smaller first, each named for its kind, and the answer asks which
    // kind it was (live walk 17 Nov: "broke his arm" led with S$120,000 for an "Other Fracture" alone, while the
    // simple-fracture row for the same bones paid far less). The other kinds' rows for the same bones come with it even
    // when the model gave only one. A kind the household said rules the others out: theirs get no amount.
    const kind = fractureKindOf((row));
    if (kind) {
      const told = [...earlier].reverse().concat(question);
      const said = kindsForInjury(told), settled = kindSettled(told, household.members.map((m) => m.name));
      // The kinds printed for the same bones: the row's own name's, and the person's other rows for those bones.
      const others = new Set([...namedKinds(fullName(row)), ...rows.filter((o) => o.personId === row.personId && bones(o) === bones(row))
        .map((o) => fractureKindOf((o))).filter((k): k is string => !!k)]);
      others.delete(kind);
      const who = baseName(row.person);
      // Only a kind the documents print counts as said: "it was compound" says nothing about "Simple" or "Other Fracture".
      // Two printed kinds said ("simple or other?") settle nothing. A kind said only puts its card first; only a kind
      // settled as a whole answer ("It was a simple fracture.") rules the others' amounts out (kindSettled).
      const printedSaid = [...said].filter((k) => k === kind || others.has(k));
      if (printedSaid.length > 1) printedSaid.length = 0;
      // Only for the person whose injury it is (kindSettled's whose; none named: the person the chat is about).
      const settledKind = settled && (settled.kind === kind || others.has(settled.kind)) && (!settled.whose || [...settled.whose].some((n) => baseName(n) === baseName(row.person))) ? settled.kind : null;
      if (others.size) {
        // One group per person, bones and policy: a second policy's amounts for the same bones are not its alternatives.
        const group = `fracture kinds ${who}: ${bones(row)}: ${row.holding ?? row.coverKey}`;
        raw.alternativeGroup = group;
        const saidKind = settledKind ?? printedSaid[0] ?? null;
        if (!settledKind) {
          const ask = fractureKinds.get(who) ?? new Set<string>();
          for (const k of [kind, ...others]) ask.add(k);
          fractureKinds.set(who, ask);
        }
        if (saidKind) saidKinds.set(group, saidKind);
        if (settledKind) settledKinds.set(group, settledKind);
        // The same bones' rows of the other kinds on the same policy, in any of its documents, when the model did not give
        // them: every kind when none was said, else only the kind said (live 17 Nov: the simple row, printed in the
        // Product Summary, never came beside the Benefit Summary's "Other Fracture" card).
        for (const o of rows) {
          const k = fractureKindOf((o));
          if (!k || k === kind || (settledKind && k !== settledKind) || o.personId !== row.personId || !samePolicy(o, row) || given.has(o.id) || ruledOut.has(o.id) || bones(o) !== bones(row)) continue;
          if (pointed.some((x) => x && x.kind === "amount" && typeof x.row === "string" && x.row.trim().toUpperCase() === o.id)) continue;
          pointed.push({ ...raw, text: o.benefit, row: o.id, rowBenefit: o.benefit, quote: null, conditions: [], multiplierNote: "", alternativeGroup: group });
        }
        // A kind the household said for this injury rules the others out: their amounts are not shown (live 17 Nov: "it
        // was a simple fracture" still showed only the "Other Fracture" S$120,000).
        if (settledKind && kind !== settledKind) {
          report.dropped.push({ why: `${names(row)} pays for what the policy calls ${kindName(kind)}; the household said it was ${kindName(settledKind)}`, text, row: row.id });
          continue;
        }
        kindRows.set(row.id, kind);
      }
    }
    // A label carries the row's names past the money filter, so a name that states money is never labelled (Critic R92-2).
    if (nameStatesMoney(row.benefit) || nameStatesMoney(row.qualifier ?? "") || nameStatesMoney(row.product, "product") || nameStatesMoney(row.cover, "product") || nameStatesMoney(row.plan ?? "", "plan")) {
      report.dropped.push({ why: `row ${row.id}'s name states money`, text }); continue;
    }
    // The same row named twice is given once (Critic R91-3).
    // A card for a row already given, or for the same benefit with the same figure from another document already given
    // (live run 23 Oct, B5), is not given again. Its own conditions are not lost: each is a point quoting its row's
    // document, as a carried condition is (TE #111 T5; a row first given with another card's benefit, round 11 replay).
    const kept = given.has(row.id) ? row : given.has(named.id) ? named : rows.find((o) => given.has(o.id) && twinOf(o, row) && sameFigure(o.figure, row.figure));
    if (kept) {
      for (const c of Array.isArray(raw.conditions) ? raw.conditions as { text?: unknown; quote?: unknown }[] : []) {
        const t = typeof c?.text === "string" ? c.text.trim() : "", quote = typeof c?.quote === "string" ? c.quote.trim() : "";
        const said = `${names(kept)} also depends on this: ${t}`;
        // One the answer already gives in other words ("... within 365 days." and "... within 365 days of the accident.") is
        // not said twice: most of its words are in a condition already given.
        const words = (x: unknown) => new Set(typeof x === "string" ? x.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3) : []);
        const same = (x: unknown) => { const a = words(t), b = words(x); return a.size > 0 && [...a].filter((w) => b.has(w)).length >= 0.8 * a.size; };
        // Only the kept card's own conditions count: another card's ("The fracture must result from an accident" on the
        // Product Summary's card) says nothing for this one.
        const card = rowLabel(kept, labels, names);
        if (!t || !quote || statesMoney(t) || statements.some((x) => { const y = x as { text?: unknown; conditions?: unknown };
          return y.text === said || (y.text === card && Array.isArray(y.conditions) && (y.conditions as { text?: unknown }[]).some((k) => same(k?.text))); })) continue;
        // The same row's card already shown (given with another card's benefit) takes it as its own condition; a card from
        // another document cannot quote this one's page, so there it is a point.
        // One its page does not print but the same benefit's row in another document does goes as a point quoting that
        // document, as it would on the card given alone (TE #112 M1b).
        const shown = kept.id === row.id ? statements.find((x) => (x as { text?: unknown }).text === card) as { conditions?: unknown } | undefined : undefined;
        const elsewhere = shown ? awayConditions(kept, [{ text: t, quote }], rows, household)[0] : undefined;
        if (elsewhere) {
          const text = `${names(kept)} also depends on this: ${t}`, key = `${text}|${elsewhere.at.docIndex}`;
          if (away.has(key)) continue;
          const st: Record<string, unknown> = { kind: "fact", text, person: baseName(kept.person), document: documentId(elsewhere.at.docIndex),
            quote, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null };
          away.set(key, st); statements.push(st); pointFor(text, t, kept); continue;
        }
        if (shown && Array.isArray(shown.conditions)) { shown.conditions.push({ text: t, quote }); continue; }
        statements.push({ kind: "fact", text: said, person: baseName(row.person), document: documentId(row.docIndex), quote, amount: null, percentOf: null,
          conditions: [], alternativeGroup: null, perDay: null, ofBill: null });
        pointFor(said, t, kept);
      }
      continue;
    }
    given.add(row.id); given.add(named.id);
    // The same benefit of the same cover printed in another of the person's documents ("Neck, Skull or Spine (Full Break)"
    // at 100% of S$5,000 in the product summary, and at 100% of S$600,000 in the benefit summary) is given with it, as an
    // alternative that is not a total: an answer that gives one document's figure alone hides the other (release-set B7,
    // H7, H10).
    const companions = rows.filter((o) => o.id !== row.id && !given.has(o.id) && !ruledOut.has(o.id) && o.personId === row.personId && samePolicy(o, row)
      && o.source.documentId !== row.source.documentId && o.qualifier === row.qualifier && sameBenefit(o.benefit, row.benefit)
      // Another kind of fracture is not the same benefit: the kinds are shown, or ruled out, by the fracture rule above.
      && !(fractureKindOf((o)) && fractureKindOf((row)) && fractureKindOf((o)) !== fractureKindOf((row)))
      // The same figure printed again adds nothing.
      && !sameFigure(o.figure, row.figure));
    const group = companions.length ? (typeof raw.alternativeGroup === "string" && raw.alternativeGroup.trim() ? raw.alternativeGroup : `same benefit ${row.id}`) : raw.alternativeGroup;
    // A premium whose page prints a different first-year premium is given with that first-year premium (release-set A6):
    // one after the other, never alternatives and never a total.
    const firstYear = /first policy year\)$/.test(row.benefit) ? rows.filter((o) => !given.has(o.id) && o.personId === row.personId && samePolicy(o, row)
      && o.source.documentId === row.source.documentId && /\(first policy year only\)$/.test(o.benefit)) : [];
    // A premium is given with the other premiums the same document charges that person for the same product (its basic
    // plan and each rider that prints a premium of its own), one after the other, never alternatives and never a total:
    // asked what a policy costs, the model named only the riders' premiums one time and only the basic premium another
    // (live check, 12 Dec). A premium's parts and a first-year premium have their own rules and are not added here; a row
    // the model names itself is given in its own turn.
    // Only where each of those premiums is for a cover of its own: two premiums printed for one cover are two policies of
    // the same product, which nothing here tells apart, so none is added and no card shows another policy's figure
    // (Critic, #712).
    const plainPremium = (o: ChatRow) => !!o.premium && !PERIOD_ROW.test(o.benefit) && !PART_ROW.test(o.benefit) && o.figure.kind === "printed";
    const policyPremiums = plainPremium(row) ? rows.filter((o) => plainPremium(o) && o.personId === row.personId && o.product === row.product && o.source.documentId === row.source.documentId) : [];
    // And never beside a total: a premium the page calls a total already holds the others, and side by side they would
    // be added up twice.
    const otherPremiums = new Set(policyPremiums.map((o) => o.holding ?? o.coverKey)).size === policyPremiums.length
      && !policyPremiums.some((o) => /\btotal\b/i.test(`${o.benefit} ${o.source.excerpt ?? ""}`.replace(NOT_A_TOTAL, " ")))
      // A cover printed with a premium of nil is not something the household pays: it is given only when the model names it
      // (live check, 12 Dec: six S$0 cards beside the four real premiums).
      ? policyPremiums.filter((o) => o.id !== row.id && !given.has(o.id) && !ruledOut.has(o.id) && !modelRows.some((x) => x.id === o.id) && o.figure.kind === "printed" && o.figure.amount > 0
        // Nor the premium of a cover its schedule prints as not in force ("Manual Lapse"): given only when the model names it.
        && !o.notInForce) : [];
    // The named row's own conditions that the row given in its place does not print go with it, each as a point quoting
    // the named row's document (Critic R131-2).
    // Said after the card they belong to, never before it (live run 23 Oct, S087: a condition line with no card above it).
    const points: Record<string, unknown>[] = [];
    for (const c of carried) {
      points.push({ kind: "fact", text: `${names(named)} also depends on this: ${c}`, person: baseName(named.person), document: documentId(named.docIndex),
        quote: c, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null });
      pointFor(`${names(named)} also depends on this: ${c}`, c, row);
    }
    // The model's conditions that the given row's page does not print, but the same benefit's row in another of the
    // person's documents does (the Benefit Summary's "proof of need" for the Product Summary's mobility aid row,
    // release-set H7), are points of their own quoting that document. Each must apply to that row there (conditionApplies:
    // its section, its footnote mark), and never states money.
    // One point for everyone it is carried for: said for nobody in particular once it is carried for a second person.
    for (const c of awayConditions(row, raw.conditions, rows, household)) {
      if (carried.includes(c.text)) continue;
      const text = `${names(row)} also depends on this: ${c.text}`, key = `${text}|${c.at.docIndex}`;
      const seen = away.get(key);
      pointFor(text, c.text, row);
      if (seen) { if (seen.person !== baseName(row.person)) seen.person = null; continue; }
      const st: Record<string, unknown> = { kind: "fact", text, person: baseName(row.person), document: documentId(c.at.docIndex),
        quote: c.quote, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null };
      away.set(key, st); points.push(st);
    }
    // The same row of every other member, when the chat is for nobody in particular (forNobody).
    const others = forNobody ? rows.filter((o) => o.personId !== row.personId && !given.has(o.id) && !ruledOut.has(o.id) && o.docIndex === row.docIndex
      && !o.qualifier && !row.qualifier && sameBenefit(o.benefit, row.benefit) && !o.premium && !row.premium
      && !rows.some((x) => x.personId === o.personId && given.has(x.id) && x.docIndex === o.docIndex && sameBenefit(x.benefit, o.benefit))
      && !modelRows.some((x) => x.personId === o.personId && x.docIndex === o.docIndex && sameBenefit(x.benefit, o.benefit))) : [];
    // The row condition the model names as paying a multiple in the case asked about ("" or missing: none; old answers parse).
    const noteSaid = typeof raw.multiplierNote === "string" ? raw.multiplierNote.trim() : "";
    for (const r of [row, ...companions, ...firstYear, ...otherPremiums, ...others]) {
      given.add(r.id);
      // A companion carries its own row's conditions, never the model's for the row it named (Critic R126-2).
      // Premiums for different policy years are paid one after the other, never alternatives (live run 23 Oct, A6).
      // A total limit's card always says what the limit is printed for (its sentence), whatever the model gave: its name
      // alone ("Limit in total on Critical Illness Benefit claims") would leave out a scope such as early stages only.
      const own = r.conditions.map((t) => ({ text: r.scopeOnCard ? `${t}, up to this amount.` : t, quote: t }));
      // A spread card (others) keeps only its own row's printed conditions: a model condition may be about the person it was
      // given for ("she has been insured over 10 months") and is never copied to another person's card (TE #345).
      const conditions = r !== named ? own : r.scopeOnCard ? [...own, ...(Array.isArray(raw.conditions) ? raw.conditions : [])] : undefined;
      const st = statementFromRow(r, { ...raw, alternativeGroup: firstYear.includes(r) || otherPremiums.includes(r) || others.includes(r) || PERIOD_ROW.test(r.benefit) ? null : group, ...(conditions ? { conditions } : {}) }, labels, names);
      // A printed cover period never changes what a card says: every policy on file is treated as in force (DC, 31 Oct).
      // The row's own printed conditions ride with it, so a total is never worked out past a cap the model left out
      // (Critic R275 M1).
      if (st) st.rowConditions = r.conditions;
      // What its line prints beside the amount goes with it, and a figure the household pays is never worked out as a payout.
      if (st && r.besideAmount) st.rowBeside = r.besideAmount;
      // Set against a bill only where the question and the row are both plain (plain-bill.ts).
      if (st && st.ofBill && !billFits(r, rows, billGiven, household.currency)) st.ofBill = null;
      if (st && r.youPay) Object.assign(st, { rowYouPay: true, perDay: null, ofBill: null, alternativeGroup: null });
      // A row condition paying a multiple of the amount in one case ("a compound fracture is paid at double the Section 3
      // amount"), named by the model in "multiplierNote": the card keeps the row's single amount, and the chat's checks add
      // the multiple as a condition in the note's own printed words with its figure worked out within the printed maximum
      // (lib/simple-chat/verify.ts serverFigureChecked). The line is true whoever the case is, so the household's words are
      // not read for it (PR #472 round 7). Only a note that is one of the row's own conditions and pays one plain multiple
      // (lib/benefit-table/multiplier.ts noteMultiple), on the named row's own person; anything else is the card as before
      // (Harbourline test, 13 Nov).
      const facts = st && noteSaid && r.personId === row.personId ? multipleFacts(r, rows) : null;
      const printed = facts ? r.conditions.find((c) => sameNote(noteSaid, c)) : undefined;
      const times = facts && printed ? noteMultiple(printed, facts) : null;
      if (st) {
        statements.push(st); report.labels.push(String(st.text)); cardOf.set(r.id, st);
        const sf = (times && serverFigureOf(r, st, household, times, facts)) || serverFigureOf(r, st, household);
        if (sf) (report.figures ??= []).push(sf);
        report.cards![r.id] = { text: String(st.text), person: baseName(r.person) };
        if (r.combinedLimit && (onList(raw.eventFit) || raw.eventFit === "any_event")) limitsOnEvent.push({ row: r, st });
        // A list cover whose list the pages shown do not print: its card is shown, never left out (missing wording is no
        // exclusion), and the answer says the insurer confirms whether the event is on the list (noteListNotShown).
        const kept = r === row ? waitingKept.get(named.id) ?? waitingKept.get(row.id) : undefined;
        if (kept && !r.premium) { const label = String(st.text), name = names(r), cut = label.startsWith(name) ? label.indexOf(": ", name.length) : -1;
          (report.waitingUndated ??= []).push({ label, name: cut > 0 ? label.slice(0, cut) : name, person: baseName(r.person), days: kept.days, from: dayText(kept.from), ends: dayText(kept.from + kept.days) }); }
        if (r === row && raw.eventFit === "list_not_shown" && !r.premium) { const label = String(st.text), name = names(r), cut = label.startsWith(name) ? label.indexOf(": ", name.length) : -1;
          (report.listNotShown ??= []).push({ label, name: cut > 0 ? label.slice(0, cut) : name, person: baseName(r.person) }); }
        // A cover's own sum insured, where the cover's name says nothing of what it is paid on ("PruFlexiCash Protection
        // Plus"): the figure is what the plan is written for, and nothing shown says it is what this event pays (live check
        // 14 Dec: a death question got a bare "S$13,500 Sum insured" card under a line saying no death benefit is printed).
        if (r === row && bareSum(r)) (report.bareSums ??= []).push({ label: String(st.text), name: String(st.text).split(": ")[0], person: baseName(r.person),
          // A cover the model placed on a list for the event ("on_list", "list_not_shown") is paid for what its list names: the
          // event is on it, or the list note says so (live 14 Dec: early cancer on "Living Care Plus" and "Early Crisis Cover").
          event: raw.eventFit === "any_event", listed: onList(raw.eventFit) || raw.eventFit === "list_not_shown" });
        (r.premium ? charges : benefits).add(String(st.text));
        if (r.figure.kind === "printed" && r.figure.unit === "per_day")
          { const rule = dailyRateRule(r, household); (report.days![String(st.text)] ??= []).push({ fromDay: r.fromDay, maxDays: r.maxDays, alone: rule != null, ...(rule?.mostBelow ? { mostBelow: true } : {}), ...(stayRow(r) ? { stay: true } : {}) }); }
      }
      else if (r === row) {
        report.dropped.push({ why: `row ${row.id} has no amount (${figureText(row.figure)})`, text });
        // A child's share printed in the row's cell for a person the schedule does not prove is or is not that child: no
        // amount, and the printed condition is quoted, so the household sees what decides it (lib/benefit-table/child-limit.ts).
        if (r.childLimit && !r.childLimit.status && r.figure.kind === "none") {
          const said = `${names(r)} pays ${r.childLimit.own}% of the sum insured, and the policy says: "${r.childLimit.words.replace(/[.;]+$/, "")}". ${baseName(r.person)}'s own line of the schedule ${r.childLimit.why ?? "does not settle whether this applies"}, so no amount is worked out.`;
          points.push({ kind: "fact", text: said, person: baseName(r.person), document: documentId(r.docIndex), quote: r.childLimit.words, amount: null, percentOf: null,
            conditions: [], alternativeGroup: null, perDay: null, ofBill: null });
        }
      }
    }
    statements.push(...points);
  }
  // A card left out for its copied name whose row is shown anyway (given with the same benefit from another document) is
  // not missing: no "left out an amount" for it.
  for (const { row: r, st } of limitsOnEvent) {
    const beside = Object.keys(report.cards!).some((id) => { const o = byId.get(id);
      return !!o && !o.combinedLimit && !o.premium && !PREMIUM_ROW.test(o.benefit) && o.personId === r.personId && samePolicy(o, r); });
    if (beside) continue;
    const at = statements.indexOf(st);
    if (at >= 0) statements.splice(at, 1);
    const label = String(st.text);
    if (!statements.some((x) => (x as { text?: unknown })?.text === label)) report.labels = report.labels.filter((l) => l !== label);
    delete report.cards![r.id]; given.delete(r.id);
    report.dropped.push({ why: `${names(r)} is the most paid for several benefits together, not what this event pays`, text: label, row: r.id });
  }
  // The kinds' cards, smaller amount first, each followed by what kind it is for: never the larger alone at the top.
  // Once the household settled the kind of fracture, a point of the model's that still weighs the kinds against each other
  // ("lists it as a simple or other fracture ... the two figures differ and the insurer confirms which applies") brings back
  // the doubt the household's answer removed, without its figure (launch recheck 22 Dec, C5). Only a card-less point that
  // names two kinds (or a kind other than the one settled), says the figures differ or which figure applies, and names no
  // household member other than the person whose kind was settled; never while another injury's kind is still being asked
  // about (fractureKinds). A point on how the insurer decides the kind, or one that only mentions a fracture, stays (Critic
  // and TE2 on #1119).
  if (settledKinds.size && !fractureKinds.size) {
    const settled = new Set(settledKinds.values());
    const whose = new Set([...settledKinds.keys()].map((g) => baseName(/^fracture kinds (.*?): /.exec(g)?.[1] ?? "")));
    const others = household.members.map((m) => m.name).filter((n) => !whose.has(baseName(n)));
    const weighs = (t: string) => {
      const kinds = namedKinds(t);
      if (!(kinds.size >= 2 || [...kinds].some((k) => !settled.has(k)))) return false;
      if (!/\b(?:(?:two\s+)?(?:figures?|amounts?)\s+differ|differ\w*\s+(?:figures?|amounts?)|which\s+(?:one\s+|figure\s+|amount\s+|of\s+them\s+)?applies)\b/i.test(t)) return false;
      return !membersNamedIn({ ...household, members: household.members.filter((m) => others.includes(m.name)) }, t).length;
    };
    for (let i = statements.length - 1; i >= 0; i--) {
      const st = statements[i] as { kind?: unknown; text?: unknown; row?: unknown };
      if ((st.kind === "fact" || st.kind === "uncertainty") && !(typeof st.row === "string" && st.row.trim()) && typeof st.text === "string" && weighs(st.text)) statements.splice(i, 1);
    }
    // The opening too: a sentence that says the documents print the fracture amount differently, naming no kind but the one
    // settled and no other member, brings the settled doubt back above the one amount shown (live recheck 23 Dec of #1261:
    // "The two Singlife documents list the fracture amount differently." above S$1,250 alone). Only that sentence; never
    // the whole opening.
    const j = json as { bottomLine?: unknown };
    if (typeof j.bottomLine === "string") {
      // Allow-list: the documents, policies or insurers (or "they") list, print or show the amount differently, or their
      // amounts differ; no figure, no currency and no condition word (Critic on #1267: "differs by plan: S$1,250 under Plan A",
      // "differs if the injury needs surgery", "for children under 12" carry a document's own terms and stay).
      // Anchored at both ends: the documents (by any insurer's name), the policies, the insurers or "they" list, print or
      // show "the fracture amount" differently, or their fracture amounts differ, and the sentence ends there. Anything
      // before or after ("in the first policy year", "after the waiting period", "for children") keeps it, as does any
      // figure (Critic on #1267).
      // A capitalised word before "documents"/"policies" must be a word of a household insurer's name ("Singlife"), never a
      // qualifier that only starts the sentence ("Overseas policies list …"; Critic on #1267).
      const insurerWords = new Set(household.documents.flatMap((d) => (d.insurer ?? "").toLowerCase().split(/[^\p{L}&]+/u)).filter(Boolean));
      const namesInsurers = (t: string) => {
        const head = /^(.*?)\b(?:[Dd]ocuments?|[Pp]olicies|[Pp]olicy|[Ii]nsurers?|[Ss]chedules?|[Ss]ummaries)\b/u.exec(t.trim())?.[1] ?? "";
        return head.split(/\s+/).filter((w) => w && !/^(?:the|your|both|these|those|two|all|and|&)$/i.test(w)).every((w) => insurerWords.has(w.toLowerCase().replace(/[^\p{L}&]+/gu, "")));
      };
      const listsApart = (t: string) => /\bfractur/i.test(t) && (LISTS_APART.test(t.trim()) || AMOUNTS_DIFFER.test(t.trim())) && namesInsurers(t) && !/\d|[$\u00a3\u20ac\u00a5]/.test(t)
        && [...namedKinds(t)].every((k) => settled.has(k))
        && !membersNamedIn({ ...household, members: household.members.filter((m) => others.includes(m.name)) }, t).length;
      const parts = j.bottomLine.split(/(?<=[.!?])\s+/);
      const kept = parts.filter((t) => !listsApart(t));
      if (kept.length && kept.length < parts.length) j.bottomLine = kept.join(" ");
    }
  }
  if (kindRows.size) {
    const cardRow = new Map<unknown, ChatRow>();
    for (const id of kindRows.keys()) { const st = cardOf.get(id), r = byId.get(id); if (st && r && statements.includes(st)) cardRow.set(st, r); }
    const amountOf = (r: ChatRow) => r.figure.kind === "printed" || r.figure.kind === "worked_out" ? r.figure.amount : Number.POSITIVE_INFINITY;
    // Each group of the same bones in its own places, smaller amount first.
    const sorted: Record<string, unknown>[] = [];
    for (const g of new Set([...cardRow.keys()].map((st) => (st as { alternativeGroup?: unknown }).alternativeGroup))) {
      const at = statements.map((x, k) => cardRow.has(x) && (x as { alternativeGroup?: unknown }).alternativeGroup === g ? k : -1).filter((k) => k >= 0);
      const first = saidKinds.get(String(g));
      const rank = (st: Record<string, unknown>) => kindRows.get(cardRow.get(st)!.id) === first ? 0 : 1;
      const order = at.map((k) => statements[k] as Record<string, unknown>).sort((a, b) => rank(a) - rank(b) || amountOf(cardRow.get(a)!) - amountOf(cardRow.get(b)!));
      at.forEach((k, n) => { statements[k] = order[n]; });
      sorted.push(...order);
    }
    for (const st of sorted) {
      const r = cardRow.get(st)!;
      const g = String((st as { alternativeGroup?: unknown }).alternativeGroup);
      const fact = `${bareName(r)}: this amount is for what the policy calls ${kindName(kindRows.get(r.id)!)}${settledKinds.get(g) === kindRows.get(r.id) ? ", the kind you described" : ""}.`;
      const k = statements.indexOf(st);
      if (!statements.some((x) => (x as { text?: unknown; document?: unknown }).text === fact && (x as { document?: unknown }).document === documentId(r.docIndex)))
        statements.splice(k + 1, 0, { kind: "fact", text: fact, person: baseName(r.person), document: documentId(r.docIndex), quote: r.source.excerpt, amount: null, percentOf: null,
          conditions: [], alternativeGroup: null, perDay: null, ofBill: null });
    }
  }
  report.dropped = report.dropped.filter((d) => !d.row || !given.has(d.row));
  // One question for the kinds of fracture held back, unless the answer already asks one.
  let ask: string | null = null;
  if (fractureKinds.size) {
    const [who, kinds] = [...fractureKinds.entries()][0];
    const list = [...kinds].sort((a, b) => (a === "other" ? 1 : 0) - (b === "other" ? 1 : 0)).map(kindName);
    ask = `Which kind of fracture did ${fractureKinds.size > 1 ? "each person" : who} have: ${list.slice(0, -1).join(", ")} or ${list[list.length - 1]}? The policy pays a different amount for each kind.`;
    report.fractureQuestion = ask;
  }
  // A label also given for a row that is not a premium is not a premium's.
  report.premiumLabels = [...charges].filter((l) => !benefits.has(l));
  if (!rows.length && report.dropped.length)
    statements.push({ kind: "uncertainty", text: NO_ROWS_YET, person: null, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null });
  const asked = (json as { question?: unknown }).question;
  // A row ruled out only because the model placed it on a list it does not have was never weighed for this event: it is
  // not "considered", so it can still be named (live 15 Dec: a S$100,000 accident cover left out of an accidental-death
  // answer without a word, because the model said its list was not shown).
  const unweighed = new Set([...ruledOut].filter(([, why]) => why.endsWith(NOT_A_LIST)).map(([id]) => id));
  const alsoIn = alsoInDocuments(rows, (json as { statements: Record<string, unknown>[] }).statements, new Set(Object.keys(report.cards!)), new Set([...ruledOut.keys()].filter((id) => !unweighed.has(id))), false, unweighed, household.documents.map((d) => d.productName), household.documents.map((d) => d.policyId));
  if (alsoIn.length) report.alsoIn = alsoIn;
  const lapsedOfKind = alsoInDocuments(rows, (json as { statements: Record<string, unknown>[] }).statements, new Set(Object.keys(report.cards!)), new Set(ruledOut.keys()), true, new Set(), household.documents.map((d) => d.productName), household.documents.map((d) => d.policyId));
  if (lapsedOfKind.length) report.lapsedOfKind = lapsedOfKind.map((x) => ({ ...x, status: x.status ?? "" }));
  // The kind of fracture decides between the amounts shown, so its question wins over another one the model asked (launch
  // pass 22 Dec: "when did it happen, was an ambulance used?" was asked while S$1,250 and S$120,000 waited on the kind),
  // unless the model's own question already asks about the kind.
  const asksKind = typeof asked === "string" && new RegExp(String.raw`\b(?:${KIND_WORDS})\b`, "i").test(asked) && /\bfractur|\bbreak|\bbroken\b/i.test(asked);
  return { json: { ...(json as object), statements, ...(ask && !asksKind ? { question: ask } : {}) }, report };
}
/** A row's section and benefit together: "Simple Fracture or Other Fracture: Arm, Elbow, Wrist or Ribs (Other Fracture)". */
const fullName = (r: ChatRow) => [r.section, r.benefit].filter(Boolean).join(": ");
/** A fracture row's name without its kind: the closing bracket and a leading "... Fracture ...:" heading go. */
/** A section heading that numbers or names the cover, not the bones: "BENEFIT 2", "Section A", "GROUP PERSONAL ACCIDENT" (a
 * capitalised heading only when it names a cover, never a body heading such as "UPPER LIMB" or "SKULL"; TE2 on #1114). */
const COVER_WORDS = /\b(?:benefits?|accident(?:al)?|insurance|cover(?:age)?|group|personal|life|plan|section|part|scheme|policy|term|health|medical)\b/i;
const sectionHeading = (p: string, r?: { cover?: string; product?: string }) => {
  if (/^\s*(?:benefit|section|part)\s*[\dA-Z]{1,3}\b/i.test(p)) return true;
  const letters = p.replace(/[^A-Za-z]/g, "");
  if (letters.length < 4 || letters !== letters.toUpperCase()) return false;
  const w = (x: string | undefined) => (x ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return COVER_WORDS.test(p) || (!!w(p) && [r?.cover, r?.product].some((c) => w(c) === w(p.replace(/^\s*(?:[A-Za-z]|\d{1,2})[.)]\s+/, ""))));
};
/** A name without the list letter or number printed before it ("E. Arm" -> "Arm", "3) Hip" -> "Hip"). */
const unlisted = (p: string) => p.replace(/^\s*(?:[A-Za-z]|\d{1,2})[.)]\s+/, "");
const bareNameOf = (r: ChatRow, pageHeaded = false) => {
  // A row whose kind its page prints above its table (kindAbove): its section is the page's heading, not its bones; only a
  // part of it that names a fracture of its own ("Fracture of Leg") stays with the row's own name.
  if (pageHeaded) return [...(r.section ?? "").split(/\s*:\s*/).filter((p) => /\bfractures?\b/i.test(p)), r.benefit.replace(/\s*\([^()]*\)\s*$/, "")].join(": ").trim() || r.benefit;
  const parts = fullName(r).replace(/\s*\([^()]*\)\s*$/, "").split(/\s*:\s*/);
  // The last part that names a kind ("E. Simple Fracture or Other Fracture", "Simple Fracture due to Accident") is a heading:
  // the bones are what follows it, with any earlier heading that names a fracture of its own ("Fracture of Leg"), never a
  // numbered section above it ("BENEFIT 2", "GROUP PERSONAL ACCIDENT"; live 17 Nov). Bones are never dropped: "Fracture
  // of Leg: Simple Fracture: Lump sum" and "Fracture of Arm: Other Fracture: Lump sum" stay apart (Critic on #520, NEW-HIGH 2).
  let k = -1;
  parts.forEach((p, i) => { if (i < parts.length - 1 && namedKinds(p).size) k = i; });
  // With no kind heading, a numbered or capitalised section above the row ("BENEFIT 2", "GROUP PERSONAL ACCIDENT") is not
  // its bones either, nor is a list letter before its name ("E. Arm, Elbow, Wrist or Ribs (Other Fracture)"): launch pass
  // 22 Dec, where the Benefit Summary's other-fracture row and the Product Summary's simple-fracture row for the same bones
  // never met, so neither kind was asked about or ruled out.
  const kept = k < 0 ? [parts.filter((p, i) => i === parts.length - 1 || !sectionHeading(p, r)).map(unlisted).join(": ").replace(/^[^:]*\bfractures?\b[^:]*:\s*/i, "")]
    : [...parts.slice(0, k).filter((p) => /\bfractures?\b/i.test(p)), ...parts.slice(k + 1).map(unlisted)];
  return kept.join(": ").trim() || r.benefit;
};
/** The bones a fracture row pays for, compared without case or punctuation. */
const bonesOf = (r: ChatRow, pageHeaded = false) => bareNameOf(r, pageHeaded).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** A kind of fracture as the policy names it: "Simple Fracture", "Other Fracture", in quotes. */
const kindName = (kind: string) => `"${kind.charAt(0).toUpperCase()}${kind.slice(1)} Fracture"`;

/** Words that promise the printed figure is shown with the answer ("the daily figure is quoted below as the policy prints
 * it", "the amount quoted here", "the daily rate quoted below"). Only the server shows what a document prints, on a card or
 * as a point's quote: once no amount is shown the promise is of nothing (live run 13 Nov, a family schedule's hospital
 * cash: the answer said its figure was "quoted below" and nothing followed). Only an amount, figure, sum or limit, or a
 * benefit's rate from an allow-list (daily, weekly, monthly, benefit, cash or hospital rate), said to be quoted: "the claims
 * rule quoted below" is about words, and a premium, exchange, interest or tax rate is no benefit amount; both are kept. */
const QUOTED_NOUN = String.raw`(?:amounts?|figures?|sums?|limits?|(?:daily|weekly|monthly|benefit|cash|hospital)\s+rates?)`;
const QUOTED_WORDS = String.raw`(?:quoted|cited|reproduced)\s+(?:in\s+full\s+)?(?:below|here)\b`;
const QUOTE_POINTER = new RegExp(String.raw`\b${QUOTED_NOUN}\s+(?:(?:is|are)\s+)?${QUOTED_WORDS}`, "i");
/** The same words used as a name ("the amount quoted below is not paid if ..."), with the determiner and the one word before
 * the noun ("the daily figure", "the daily rate"): said of the benefit, as "shown below" is (benefitFor). */
const QUOTED_AS_NAME = new RegExp(String.raw`\b(?:(the|this|that|these|those)\s+)?(?:(daily|weekly|monthly|benefit|cash|hospital)\s+)?(amount|figure|sum|limit|rate)(s?)\s+${QUOTED_WORDS}`, "giu");
/** "The figure is quoted below and paid from day 3": the promise goes, what the figure is said to do stays. */
const QUOTED_AND = new RegExp(String.raw`\b(?:(the|this|that|these|those)\s+)?(?:(daily|weekly|monthly|benefit|cash|hospital)\s+)?(amount|figure|sum|limit|rate)(s?)\s+(is|are)\s+${QUOTED_WORDS}(?:\s+(?:from|in|as)\s+the\s+(?:policy|schedule|document|table)(?:\s+prints\s+it)?)?\s+and\s+`, "giu");
/** Words after which the name is the object of what is said ("up to the limit quoted below", "paid as the figure quoted
 * below"): said as a kind of figure, never as "this benefit". */
const AS_OBJECT = /\b(?:up\s+to|as|at|of|to|within|above|beyond|under|over|by|from|than|with|exceeds?|exceeding)\s*$/i;
/** What a quoted name is said as: the subject is the benefit ("This benefit is not paid if ..."); an object is a kind of
 * figure ("up to a limit", "paid as a set amount", "at a daily rate"). Null for a rate with no benefit word before it. */
function benefitFor(det: string | undefined, adj: string | undefined, noun: string, plural: string, before: string): string | null {
  const n = noun.toLowerCase();
  if (n === "rate" && !adj) return null;
  // "Benefit" before the noun names nothing more: "the benefit rate quoted below" is the benefit, never "benefit benefit".
  const word = adj && !/^benefit$/i.test(adj) ? adj.toLowerCase() : null;
  if (AS_OBJECT.test(before)) {
    // A period stays with its limit or rate ("up to a monthly limit", "at a daily rate").
    const kind = n === "limit" ? (word ? `${word} limit` : "limit") : n === "rate" ? (word ? `${word} rate` : "rate") : word ? `${word} amount` : "set amount";
    return plural ? `${kind}s` : `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;
  }
  if (word) return `${det ? `${det} ` : ""}${word} benefit${plural}`;
  return det ? (plural ? "these benefits" : "this benefit") : plural ? "benefits" : "benefit";
}
/** Whether "is" or "are" goes before what follows "X is quoted below and ...": only before a verb of its own. Kept by
 * default ("is paid", "is available from day 3", "are the same for each child"); dropped before an auxiliary or modal
 * ("does not apply", "can be claimed"), before a singular verb in "-s" after "is" ("applies", "stops"), and before a
 * plural verb from a closed list after "are" ("need", "exceed", "apply"). When unsure, kept. */
const AUXILIARY = /^(?:does|do|did|doesn['’]t|don['’]t|didn['’]t|can|cannot|can['’]t|will|won['’]t|would|wouldn['’]t|may|might|must|should|shouldn['’]t|has|have|had|hasn['’]t|haven['’]t)\b/i;
const PLURAL_VERB = /^(?:apply|stop|cover|need|exceed|include|require|end|start|begin|depend|count|reduce|increase|pay|differ|vary|follow|continue|remain|run|last|rise|fall|change|cease|lapse)\b/i;
const SINGULAR_VERB = /^[a-z]+(?<!ss|us|is)s\b/;
function dropsVerb(verb: string, next: string): boolean {
  const word = next.trimStart();
  if (AUXILIARY.test(word)) return true;
  return /^is$/i.test(verb) ? SINGULAR_VERB.test(word) : PLURAL_VERB.test(word);
}
/** A clause that does nothing but promise the quote ("so the daily amount is quoted here from the policy, not given as a
 * card"): it goes whole. */
const ONLY_QUOTE_PROMISE = new RegExp(String.raw`^(?:(?:and|but|so|while|although|though)\s+)?(?:[\p{L}'’-]+\s+){0,4}${QUOTED_NOUN}\s+(?:is|are)\s+${QUOTED_WORDS}(?:\s+(?:from|in|as)\b[^,;.]*)?(?:,\s*(?:and\s+)?not\s+(?:given|shown)\s+(?:as|on)\s+(?:a\s+)?cards?)?\s*[.!?]?$`, "iu");
/** Where a figure is quoted, said beside a point ("..., with the limit quoted in full below", "..., quoted below"). */
const QUOTED_WHERE = new RegExp(String.raw`,\s*(?:with\s+(?:the|its|their)\s+(?:[\p{L}-]+\s+){0,2}${QUOTED_NOUN}\s+|(?:as\s+|(?:which|that)\s+(?:is|are)\s+)?)${QUOTED_WORDS},?`, "giu");
/** Words that point at an amount shown with them ("the Product Summary shows this amount", "the amounts below"), or at a
 * quote of it (QUOTE_POINTER). */
export const AMOUNT_POINTER = new RegExp(String.raw`\b(?:this|that|these|those)\s+(?:amounts?|figures?|sums?|limits?)\b(?!\s+(?:insured|assured)\b)|\b(?:the\s+)?(?:amounts?|figures?|cards?)\s+(?:below|shown(?!\s+(?:in|on|by)\b)|here)\b|\b(?:amounts?|figures?)\s+(?:is|are)\s+(?:shown\s+|listed\s+)?below(?=\s*(?:[.,;:!]|$))|\b(?:shown|listed|set\s+out)\s+below\b|${QUOTE_POINTER.source}`, "i");
/** "this amount" in a sentence that says something of it ("This amount is not paid if the injury was self-inflicted"): the
 * benefit is meant, and the sentence is kept saying so (TE #105 Y13). */
const DEICTIC = /\b(this|that|these|those)\s+(amount|figure|sum|limit)(s?)\b(?!\s+(?:insured|assured)\b)/gi;
const asBenefit = (sentence: string) => sentence.replace(DEICTIC, (_m, w: string, _n: string, pl: string) => `${w} benefit${pl ? "s" : ""}`);
/** A sentence without the clauses that point at an amount; null when its first clause does. A clause that only says the
 * amount is shown goes; one that says something of "this amount" keeps it, said of the benefit. */
const clauses = (sentence: string) => sentence.split(/(?:,|;)\s+(?=(?:and|but|so|while|although|though)\b)|;\s+/);
/** A condition about the amounts shown ("the amounts below do not apply if the injury was self-inflicted") is a condition
 * of the benefit: kept, said of the benefit (TE #108 D8). */
const CONDITION_OF_AMOUNT = (sentence: string) => clauses(sentence).some((c) => AMOUNT_POINTER.test(c) && /\b(?:not|no|never|cannot|exclu\w*)\b|n['’]t\b/i.test(c)
  // A condition, or a denial that says what it is about ("does not apply to pre-existing conditions", "is not paid in
  // addition to the death benefit"); never one that only says the amounts shown don't apply.
  && (CONDITIONAL.test(c) || !DENIES_END.test(c)));
const ofBenefit = (sentence: string) => {
  // "The Advance Payment amount below" is "The Advance Payment benefit", not "... this benefit" (Critic R149-2).
  const said = sentence.replace(new RegExp(AMOUNT_POINTER.source, "gi"), (m) => {
    const many = /\b(?:amounts|figures|sums|limits|cards|these|those)\b/i.test(m);
    return /^(?:the|this|that|these|those)\b/i.test(m) ? (many ? "these benefits" : "this benefit") : many ? "benefits" : "benefit";
  });
  return said.charAt(0).toUpperCase() + said.slice(1);
};
function withoutPointer(sentence: string): string | null {
  if (!AMOUNT_POINTER.test(sentence)) return sentence;
  // "..., shown below" only says where: the sentence stays without it (live run 23 Oct after #111, A6).
  const where = sentence.replace(/,\s*(?:as\s+|(?:which|that)\s+(?:is|are)\s+)?(?:shown|listed|set\s+out)\s+below\b,?/gi, "").replace(/\s+([.,;:!?])/g, "$1").trim();
  if (where !== sentence.trim() && where && !AMOUNT_POINTER.test(where)) return where;
  if (QUOTE_POINTER.test(sentence)) return withoutQuotePointer(sentence);
  if (CONDITION_OF_AMOUNT(sentence)) return ofBenefit(sentence);
  if (!POSITIVE_POINTER.test(sentence)) { const said = asBenefit(sentence); if (!AMOUNT_POINTER.test(said)) return said; }
  const parts = clauses(sentence);
  if (AMOUNT_POINTER.test(parts[0])) return null;
  const kept = parts.filter((x) => !AMOUNT_POINTER.test(x)).join(", ").replace(/[\s,;:]+$/, "");
  return /[.!?]$/.test(kept) ? kept : `${kept}.`;
}
/** A sentence without its promise of a quoted figure: "..., with the limit quoted in full below" and a clause that only
 * promises the quote go; "the amount quoted below" in a clause that says something of it is said of the benefit ("This
 * benefit is not paid if ..."), as "the amount shown below" is. Null when the sentence opens with only the promise. */
function withoutQuotePointer(sentence: string): string | null {
  const where = sentence.replace(QUOTED_WHERE, "").replace(/\s+([.,;:!?])/g, "$1").trim();
  if (where !== sentence.trim()) return where ? withoutPointer(where) : null;
  const parts = clauses(sentence);
  if (ONLY_QUOTE_PROMISE.test(parts[0].trim())) return null;
  const kept = parts.filter((c) => !ONLY_QUOTE_PROMISE.test(c.trim()))
    .map((c) => c
      .replace(QUOTED_AND, (m, det: string | undefined, adj: string | undefined, noun: string, pl: string, verb: string, at: number, all: string) => {
        const said = benefitFor(det, adj, noun, pl, all.slice(0, at));
        if (!said) return m;
        return dropsVerb(verb, all.slice(at + m.length)) ? `${said} ` : `${said} ${said.endsWith("benefits") ? "are" : verb.toLowerCase()} `;
      })
      .replace(QUOTED_AS_NAME, (m, det: string | undefined, adj: string | undefined, noun: string, pl: string, at: number, all: string) => benefitFor(det, adj, noun, pl, all.slice(0, at)) ?? m))
    // A promise left inside a clause that says more ("the figure is quoted below and paid from day 3") cannot be said of
    // the benefit: that clause goes.
    .filter((c) => !QUOTE_POINTER.test(c));
  if (!kept.length) return null;
  const joined = kept.join(", ").replace(/[\s,;:]+$/, "");
  const said = /[.!?]$/.test(joined) ? joined : `${joined}.`;
  const text = said.charAt(0).toUpperCase() + said.slice(1);
  return AMOUNT_POINTER.test(text) ? withoutPointer(text) : text;
}
/** A text without what points at an amount. */
export const withoutPointers = (text: string) => sentences(text ?? "").map(withoutPointer).filter((x): x is string => !!x).join(" ").trim();

/** Words that promise the policy's own words are shown with the answer ("the policy's wording is quoted below", "the terms
 * are set out below", "see the quote below", "..., quoted below", "I've quoted the wording below"). Only the server shows
 * what a document prints, as a point's quote: a promise with no quote of that benefit is of nothing (TE R3 H2-A t2: "I
 * can't show it as an amount benefit, but the policy's wording is quoted below", and nothing followed). An allow-list of
 * words for printed words (wording, words, terms, text, clause, definition, extract, excerpt, passage, quote). Kept only
 * when the answer carries a quote of that benefit (dropQuotePointers). */
const WORDING_NOUN = String.raw`(?:wording|words|terms|text|clauses?|definitions?|extracts?|excerpts?|passages?|quotes?|quotations?)`;
const WORDING_WORDS = String.raw`(?:(?:quoted|cited|reproduced)\s+(?:in\s+full\s+)?(?:below|here)|(?:shown|set\s+out|given|printed|included|listed)\s+(?:in\s+full\s+)?below)\b`;
const SEE_NOUN = String.raw`(?:quotes?|quotations?|wording|words|text|clauses?|extracts?|excerpts?|passages?)`;
const SEE_QUOTE = String.raw`\bsee\s+(?:the\s+)?(?:policy['’]s\s+|its\s+|their\s+)?${SEE_NOUN}\s+below\b`;
/** Up to four words before the noun ("the policy's", "the angioplasty"), never across a joining word. */
const NOUN_WORDS = String.raw`(?:(?!(?:and|but|so|or|as|while|although|though)\b)[\p{L}'’-]+\s+){0,4}?`;
/** The promise as a clause of its own, and nothing else: "the policy's wording is quoted below", "see the quote below",
 * "I've quoted the angioplasty wording below", "it is set out below with its terms". */
const PROMISE = String.raw`(?:${NOUN_WORDS}${WORDING_NOUN}\s+(?:is|are)\s+${WORDING_WORDS}(?:\s+(?:from|in)\s+the\s+(?:policy|schedule|document))?`
  + String.raw`|${SEE_QUOTE}|I(?:['’]ve|\s+have)\s+(?:quoted|set\s+out|reproduced)\s+${NOUN_WORDS}${WORDING_NOUN}\s+(?:in\s+full\s+)?below\b`
  + String.raw`|(?:it\s+is|it['’]s|they\s+are)\s+(?:quoted|set\s+out|listed|shown)\s+below(?:\s+with\s+(?:its|their)\s+(?:terms|wording))?\b)`;
export const WORDING_POINTER = new RegExp(String.raw`\b${WORDING_NOUN}\s+(?:(?:is|are)\s+)?${WORDING_WORDS}|\bquoted\s+(?:in\s+full\s+)?below\b|\b(?:the|a)\s+(?:quotes?|quotations?)\s+below\b|${SEE_QUOTE}`
  + String.raw`|\bI(?:['’]ve|\s+have)\s+(?:quoted|set\s+out|reproduced)\b[^.!?]{0,60}\bbelow\b|\b(?:listed|set\s+out|shown)\s+below\s+with\s+(?:its|their)\s+(?:terms|wording)\b`, "iu");
/** After "<words> is/are quoted below and", a closed list of verbs said of printed words (and the auxiliaries "is", "are",
 * "has", "does", "can", "must" …): the words keep the clause as theirs ("The terms say RM 20,000", "The terms are the same
 * for Hafiz", "The clause has no figure"). Also after one adverb from a closed list ("The wording therefore pays …",
 * "The clause only pays …"). Gate round 3: no guessing from a word's ending. */
const AND_VERB = String.raw`(?:pays?|says?|states?|covers?|excludes?|limits?|mentions?|does|do|doesn['’]t|don['’]t|lists?|sets\s+out|set\s+out|shows?|names?|includes?|appl(?:y|ies)`
  + String.raw`|is|are|was|were|isn['’]t|aren['’]t|has|have|had|can|cannot|can['’]t|will|won['’]t|may|might|must|should|would|needs?|requires?)`;
const AND_ADVERB = String.raw`(?:therefore|clearly|expressly|together|also|only|still|never|in\s+turn|in\s+full|between\s+them|on\s+page\s+\d+)`;
const KEEPS_CLAUSE = new RegExp(String.raw`^(?:${AND_ADVERB}\s+)?${AND_VERB}\b`, "i");
/** A closed list of past participles said of printed words, before a preposition or a date ("signed by the insurer",
 * "limited to angioplasty", "dated 1 March 2024"): the words keep "is"/"are" ("The wording is signed by the insurer"). */
const KEEPS_VERB = /^(?:signed|dated|limited|needed|used|required|attached|printed|written|issued|stamped|endorsed)\s+(?:to|by|for|in|on|at|from|with|under|\d)/i;
/** A promise that opens the sentence, joined to what follows by "and", "but" or "so". */
const LEADING_AND = new RegExp(String.raw`^\s*${PROMISE}\s*,?\s+(?:and|but|so)\s+`, "iu");
const STEPS: [RegExp, string | ((...m: string[]) => string)][] = [
  // "(the wording is quoted below)", "(see the quote below)": the aside goes.
  [new RegExp(String.raw`\s*\(\s*${PROMISE}\s*\)`, "giu"), ""],
  // "— the wording is quoted below —" in the middle: the aside goes.
  [new RegExp(String.raw`\s+[-–—]\s+${PROMISE}\s+[-–—]\s+`, "giu"), " "],
  // "; see the wording below for what counts": the whole "see … below …" tail.
  [new RegExp(String.raw`\s*(?:[;,]\s*|\s+[-–—]\s+)${SEE_QUOTE}[^.!?]*(?=[.!?]?\s*$)`, "giu"), ""],
  // "…, but the policy's wording is quoted below.", "… and the wording is quoted below.", "… - the policy text is quoted
  // below.", "…; its wording is quoted below.": the last clause goes.
  [new RegExp(String.raw`(?:,?\s+(?:and|but|so)\s+|\s*;\s+|\s+[-–—]\s+|,\s+)${PROMISE}(?=\s*[.!?]?\s*$)`, "giu"), ""],
  // ", quoted below", ", as quoted below", ", with the clause set out below": where, said beside a point.
  [new RegExp(String.raw`,\s*(?:with\s+(?:the|its|their)\s+(?:[\p{L}'’-]+\s+){0,2}${WORDING_NOUN}\s+${WORDING_WORDS}|(?:as\s+|(?:which|that)\s+(?:is|are)\s+)?quoted\s+(?:in\s+full\s+)?below\b)(?:\s+(?:from|in)\s+the\s+(?:policy|schedule|document))?(?=\s*[,.!?;]|\s*$)`, "giu"), ""],
  // "The policy words are quoted below: angioplasty is …": the clause after the colon.
  [new RegExp(String.raw`^\s*${PROMISE}\s*:\s+`, "iu"), ""],
];
/** "The terms are quoted below and are the same …", "the clause is quoted below but has no figure": the promise goes and
 * the words keep the clause ("The terms are the same …", "the clause has no figure"); only before a listed verb or
 * participle (KEEPS_CLAUSE, KEEPS_VERB). */
const WORDING_AND = new RegExp(String.raw`\b(${WORDING_NOUN})\s+(is|are)\s+${WORDING_WORDS}(?:\s+(?:from|in|as)\s+the\s+(?:policy|schedule|document|table))?\s+(?:and|but)\s+`, "giu");
/** The same words used as a name ("the wording quoted below says ..."): the name stays without the promise. */
const WORDING_AS_NAME = new RegExp(String.raw`\b(${WORDING_NOUN})\s+${WORDING_WORDS}(?=\s+[a-z])`, "gu");
/** A sentence without its promise of quoted words: only the promise goes, the rest stays word for word; null when the
 * sentence is only the promise. When no step cuts just the promise, the sentence stays as it is (a promise kept is a small
 * fault; words or a figure lost are worse). */
function withoutWordingPointer(sentence: string): string | null {
  const text = sentence.trim();
  if (!WORDING_POINTER.test(text)) return sentence;
  if (new RegExp(String.raw`^\s*\(?\s*${PROMISE}\s*\)?\s*[.!?]?\s*$`, "iu").test(text)) return null;
  const tidy = (t: string) => {
    let out = t.replace(/\s{2,}/g, " ").replace(/\s+([.,;:!?)])/g, "$1").replace(/,\s*([.!?])/g, "$1").trim();
    if (!/[.!?]$/.test(out) && /[.!?]$/.test(text)) out += text.slice(-1);
    return out.charAt(0).toUpperCase() + out.slice(1);
  };
  let t = text;
  for (const [re, by] of STEPS) {
    const next = t.replace(re, by as string);
    if (next !== t && /[\p{L}\d]/u.test(next)) t = next;
  }
  // "<words> is/are quoted below and REST": with a listed verb (after a listed adverb or not) the words keep REST as their
  // clause; with a listed participle they keep "is"/"are" too; else, when the promise opens the sentence, REST stands on
  // its own ("Bed charges are paid …", "Fred is covered …"), word for word. Anything else stays as it is.
  const lead = LEADING_AND.exec(t);
  if (lead) {
    const rest = t.slice(lead[0].length);
    if (!KEEPS_CLAUSE.test(rest) && !KEEPS_VERB.test(rest)) t = rest;
  }
  t = t.replace(WORDING_AND, (m, noun: string, verb: string, at: number, all: string) => {
    const rest = all.slice(at + m.length);
    if (KEEPS_CLAUSE.test(rest)) return `${noun} `;
    if (KEEPS_VERB.test(rest)) return `${noun} ${verb.toLowerCase()} `;
    return m;
  }).replace(WORDING_AS_NAME, (_m, noun: string) => noun);
  if (t === text) return sentence;
  const out = tidy(t);
  return /[\p{L}\d]/u.test(out) ? out : null;
}
/** Words of a sentence that say nothing of which benefit it is about: short and common words, the promise's own words,
 * and general words for a policy, a benefit, an amount, a time or a stay (TE gate on #476: "early", "stage", "maximum",
 * "year", "hospital", "start", "date" matched another row's quote). */
const NOT_A_BENEFIT_WORD = new Set(("this that these those with from have will would could should what when where which while there their they them then than "
  + "into onto about also only just very more most much many some such each every other another separate separately show shown shows quoted quote quotes "
  + "quotation below here wording words terms text clause clauses definition definitions extract extracts excerpt excerpts passage passages your yours does "
  + "cannot been being were want need able sure exact exactly full fully same different listed given printed included reproduced cited "
  + "policy policies plan plans cover covers covered coverage benefit benefits amount amounts figure figures payable paid pays payment payments insurer "
  + "insured document documents page pages schedule table card cards answer treatment treatments illness illnesses critical insurance under upon after before "
  + "during because however though although still even either neither whether since until unless stage stages early late maximum minimum lifetime once "
  + "twice year years yearly month months monthly week weeks days daily within start started starts date dates hospital hospitals period periods waiting "
  + "wait claim claims claimed share sum sums total limit limits capped up done made make makes give gives gets said says apply applies applied count "
  + "counts part parts stay stays case cases event events person people life lives time times first second last next under over less below above "
  + "separate own type kind kinds rider riders basic main extra additional").split(" "));
const wordsOfText = (text: string) => (text.toLowerCase().replace(/['’]s\b/g, "").match(/[a-z]+/g) ?? []).filter((w) => w.length >= 4 && !NOT_A_BENEFIT_WORD.has(w));
const hasWord = (text: string, w: string) => new RegExp(String.raw`\b${w}\b`, "i").test(text);
/** Applied to the checked answer: a promise of the policy's words "quoted below" (WORDING_POINTER) is judged on the
 * sentence that holds it. It is kept when the point carries its own quote, or when the sentence names a benefit and some
 * point's quote prints that name: the sentence's words that are words of a table row's benefit name, else its words that
 * are not common, general or a person's, product's or insurer's name (`names`). A sentence that names no benefit, in a
 * text with no quote of its own, loses the promise. Only the promise goes (withoutWordingPointer); a sentence no step can
 * cut stays. A server label is never changed. */
export function dropQuotePointers<T extends { text: string; fullText?: string; source?: { citationIds?: string[] } | null }>(
  answer: { summary: string; bottomLine?: string | null; statements?: T[]; citations?: { chunkId: string; excerpt?: string | null }[] | null },
  labels: readonly string[], names: readonly string[] = [], benefits: readonly string[] = []): string[] {
  const statements = answer.statements ?? [];
  const cited = new Map((answer.citations ?? []).map((c) => [c.chunkId, c.excerpt ?? ""]));
  const quotesOf = (s: T) => (s.source?.citationIds ?? []).map((id) => cited.get(id) ?? "").filter((x) => x.trim());
  const quotes = statements.flatMap(quotesOf);
  const named = new Set(names.flatMap((n) => n.toLowerCase().match(/[a-z]+/g) ?? []));
  const rowWords = new Set(benefits.flatMap((b) => wordsOfText(benefitName(b))));
  const carried = (sentence: string, own: string[]) => {
    if (own.length) return true;
    const words = wordsOfText(sentence).filter((w) => !named.has(w));
    const ofRows = words.filter((w) => rowWords.has(w));
    const name = ofRows.length ? ofRows : words;
    return name.length > 0 && quotes.some((q) => name.some((w) => hasWord(q, w)));
  };
  const left: string[] = [];
  const cut = (text: string, own: string[]) => {
    const parts = sentences(text);
    const kept = parts.map((x) => (WORDING_POINTER.test(x) && !carried(x, own) ? withoutWordingPointer(x) : x));
    left.push(...parts.filter((x, i) => kept[i] !== x));
    return kept.filter((x): x is string => !!x).join(" ").trim();
  };
  const bottom = answer.bottomLine ?? answer.summary;
  if (bottom && WORDING_POINTER.test(bottom)) {
    const b = cut(bottom, []);
    if (b !== bottom.trim()) {
      answer.summary = b || "Here is what your documents say.";
      if (answer.bottomLine != null) answer.bottomLine = answer.summary;
    }
  }
  for (const s of [...statements]) {
    if (labels.includes(s.text) || !WORDING_POINTER.test(s.text)) continue;
    const text = cut(s.text, quotesOf(s));
    if (text === s.text.trim()) continue;
    if (!text) statements.splice(statements.indexOf(s), 1);
    else { s.text = text; s.fullText = text; }
  }
  return left;
}

/** A point the model wrote about an amount it did not give ("If it is a full break of the spine ... the Product Summary shows
 * this amount", quoting that row's own line, live run 23 Oct, B7) is given that amount: the one row, of the person it is
 * about, whose line in the document it quotes is that quote. An answer left with no amount at all loses what points at
 * one (dropAmountPointers). */
/** Whether words name a row's cover ("Living Care Plus" for "GROUP LIVING CARE PLUS(POLICY NO. 1)") or its benefit. */
function namesRow(text: string, row: ChatRow, rows: ChatRow[]): boolean {
  const plain = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const coverOf = (r: ChatRow) => plain(noNumbers(r.cover).replace(/^group\s+/i, ""));
  const cover = coverOf(row), benefit = plain(benefitName(row.benefit));
  // A longer cover name is not this one: "Living Care Plus" does not name Living Care (TE #107 L4).
  let t = plain(text);
  for (const o of new Set(rows.map(coverOf))) if (o !== cover && o.includes(cover)) t = t.split(o).join(" ");
  return (cover.trim().length > 2 && t.includes(cover)) || (benefit.trim().length > 2 && t.includes(benefit));
}
/** A row for one policy year's premium, or for the premium after it ("(first policy year only)", "(the page prints a
 * different premium for the first policy year)"). */
const PERIOD_ROW = /first policy year(?: only)?\)$/;
/** "Total" that names a disability or a loss, never a total premium ("Total and Permanent Disability Rider", "Total loss"). */
const NOT_A_TOTAL = /\btotal\s+(?:(?:and|&|or)\s+)?(?:permanent|partial|temporary|disab\w+|loss\b)/gi;
/** A row for one part of a premium ("Health Extra (premium), Annual (part of the Annual Premium)": coverRows). */
const PART_ROW = /\(part of the [^()]*\)$/;
/** A row for a premium the household pays: never a benefit paid on an event that names premiums ("Waiver of Premium",
 * "Return of Premium", Critic R162-1). */
const PREMIUM_ROW = PREMIUM;
/** The same benefit of the same cover, printed in another of the person's documents. */
const twinOf = (o: ChatRow, row: ChatRow) => o.id !== row.id && o.personId === row.personId && samePolicy(o, row)
  && o.source.documentId !== row.source.documentId && o.qualifier === row.qualifier && sameBenefit(o.benefit, row.benefit);
/** An amount statement that gives several rows at once ("R990, R989", "R990 and R989", a list of ids) becomes one
 * statement per row, so each row is checked and shown on its own. Before, the whole string was looked up as one id and
 * matched nothing, so neither cover was shown or named (TE2 #886). Each copy keeps the copied name that is its own: names
 * listed in the same count as the ids are paired with their own row, otherwise the whole name is checked against every row, so a
 * slipped id is still caught. Rows of different people are never either/or of each other. A person field naming several
 * members ("Desmond and Charmaine") is each row's own person when it names that row's; any other person field is kept as
 * given, so a row of someone it does not name is still left out as another person's. */
function oneRowEach(raws: Record<string, unknown>[], byId: Map<string, ChatRow>, household: Household): Record<string, unknown>[] {
  if (!Array.isArray(raws)) return raws;
  // Rows the model gives on their own: a list never adds a second statement for one of them, with the list's event fit
  // or conditions (a list said "list_not_shown" would rule out a row its own statement gives as "any_event").
  const idsOf = (raw: Record<string, unknown>) => {
    const listed = Array.isArray(raw.row) ? raw.row : typeof raw.row === "string" ? [raw.row] : [];
    return [...new Set(listed.flatMap((v) => typeof v === "string" ? v.split(/\s*(?:[,;&/]|\band\b)\s*/i) : [])
      .map((v) => v.trim().toUpperCase()).filter(Boolean))];
  };
  const own = new Set(raws.flatMap((raw) => { if (!raw || typeof raw !== "object" || raw.kind !== "amount") return [];
    const ids = idsOf(raw); return ids.length === 1 ? ids : []; }));
  return raws.flatMap((raw) => {
    if (!raw || typeof raw !== "object" || raw.kind !== "amount") return [raw];
    const ids = idsOf(raw);
    if (!ids.length) return [raw];
    if (ids.length === 1) return [{ ...raw, row: ids[0] }];
    const names = typeof raw.rowBenefit === "string" ? raw.rowBenefit.split(/\s*[,;]\s*/).map((n) => n.trim()).filter(Boolean) : [];
    const people = new Set(ids.flatMap((id) => { const r = byId.get(id); return r ? [r.personId] : []; }));
    const several = typeof raw.person === "string" ? membersNamedIn(household, raw.person) : [];
    // The name in the same place, or else any listed name that is that row's own (names given in another order, TE2 #887
    // M1), also when fewer or more names than ids are listed (M2); with none, the whole list, which fails the copied-name
    // check as a slipped id should.
    const all = [...byId.values()];
    const ownName = (id: string, i: number) => { const r = byId.get(id); if (!r) return names[i];
      return names[i] && copiedName(names[i], r, all) ? names[i] : names.find((n) => copiedName(n, r, all)) ?? raw.rowBenefit; };
    const kept = ids.map((id, i) => [id, i] as const).filter(([id]) => !own.has(id));
    return kept.map(([id, i]) => ({ ...raw, row: id,
      ...(several.length > 1 && byId.get(id) && several.includes(baseName(byId.get(id)!.person)) ? { person: baseName(byId.get(id)!.person) } : {}),
      ...(names.length > 1 ? { rowBenefit: ownName(id, i) } : {}),
      ...(people.size > 1 ? { alternativeGroup: null } : {}) }));
  });
}

function pointedRows(raws: Record<string, unknown>[], rows: ChatRow[], household: Household): Record<string, unknown>[] {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
  const out: Record<string, unknown>[] = [];
  for (const raw of raws) {
    const text = raw && typeof raw.text === "string" ? raw.text : "";
    if (!raw || typeof raw !== "object" || raw.kind === "amount" || !AMOUNT_POINTER.test(text)) { out.push(raw); continue; }
    const person = matchMember(household, typeof raw.person === "string" ? raw.person : null);
    const di = typeof raw.document === "string" ? Number(/^D(\d+)$/i.exec(raw.document.trim())?.[1] ?? NaN) - 1 : NaN;
    const quote = typeof raw.quote === "string" ? norm(raw.quote) : "";
    // Only a point that says the amount is shown, about the person it is for and no one else, with no word that it is not
    // paid, does not apply or is someone else's ("this amount is not payable", "that limit is for Tan's policy only",
    // Critic R134-1). Any other point loses its pointing words.
    const shows = POSITIVE_POINTER.test(text) && !NOT_PAID.test(text) && membersNamedIn(household, text).every((m) => m === person);
    const hits = shows && person && Number.isFinite(di) && quote.length >= 8 ? rows.filter((r) => baseName(r.person) === person && r.docIndex === di
      && (norm(r.source.excerpt) === quote || (norm(r.source.excerpt).includes(quote) && norm(benefitName(r.benefit)).length && quote.includes(norm(benefitName(r.benefit)))))) : [];
    if (hits.length === 1) {
      out.push({ ...raw, conditions: [] });
      // Bound by its quote, not by an id the model gave: no copied name to check.
      out.push({ ...raw, kind: "amount", row: hits[0].id, rowBenefit: undefined, amount: null, percentOf: null, alternativeGroup: null, perDay: null, ofBill: null });
      continue;
    }
    const kept = withoutPointers(text);
    if (kept) out.push({ ...raw, text: kept });
  }
  return out;
}
const POSITIVE_POINTER = new RegExp(String.raw`\b(?:shows?|gives?|prints?|lists?|sets?\s+out|is|are|pays?|would\s+be|comes?\s+to)\s+(?:this|that|these|those)\s+(?:amounts?|figures?|sums?|limits?)\b|\b(?:the\s+)?(?:amounts?|figures?)\s+(?:below|shown(?!\s+(?:in|on|by)\b))\b|\b(?:shown|listed|set\s+out)\s+below\b|${QUOTE_POINTER.source}`, "i");
const NOT_PAID = /\b(?:not|no|never|none|nothing|cannot|excluded?|exclusions?|ended|expired|lapsed|only|instead|unless|except)\b|n't\b/i;

/** Words that say an amount does not apply or is not paid. */
const DENIES_AMOUNT = /\b(?:don['’]t|do\s+not|does\s+not|doesn['’]t|won['’]t|will\s+not|would\s+not|wouldn['’]t|cannot|can['’]t)\s+(?:apply|be\s+paid|pay|count)\b|\bnot\s+(?:payable|paid|applicable)\b/i;
const DENIES_END = new RegExp(`(?:${DENIES_AMOUNT.source})(?:\\s+(?:here|to\\s+(?:it|this|them|this\\s+event)|for\\s+(?:it|this|that|them)))?\\s*[.!?]?\\s*$`, "i");
const CONDITIONAL = /\b(?:if|unless|until|within|before|after|during|while|when|where|provided|except|only|for\s+(?:a|an|any)|in\s+the\s+first)\b/i;
const DIFFERENT_FIGURES = /\b(?:print|prints|printed|show|shows|give|gives|list|lists|state|states)\s+(?:different|differing)\b[^.]*\b(?:figures?|amounts?|sums?)\b|\bnot\s+(?:a|the)\s+total\b/i;
/** The day rules a sentence states: each first paid day ("after the 10th day" is 11, "from the 11th day", "from day 11",
 * "11th to 40th day") and each most-days figure ("up to 30 days", "for at most thirty (30) days", "11th to 40th day" is 30). */
function dayRulesIn(sentence: string): { starts: number[]; maxes: number[] } {
  const starts: number[] = [], maxes: number[] = [];
  // "After the 10th day" and "after 10 days" are day 11 (TE D8).
  for (const m of sentence.matchAll(/\bafter\s+(?:the\s+)?(?:first\s+)?(?:(\d+)(?:st|nd|rd|th)\s+day|(\d+)\s+(?:consecutive\s+|continuous\s+)?days)\b/gi)) starts.push(Number(m[1] ?? m[2]) + 1);
  // An ordinal counts only with "day" after it, or a range ending in one: "on 11th October" is a date (TE D9).
  for (const m of sentence.matchAll(/\b(?:from|on)\s+(?:the\s+)?(?:day\s+(\d+)|(\d+)(?:st|nd|rd|th)(?=\s+day\b|\s+(?:to|until|through|-)\s+(?:the\s+)?\d+(?:st|nd|rd|th)?\s+day\b))(?:\s+day)?(?:\s+(?:to|until|through|-)\s+(?:the\s+)?(?:day\s+(\d+)|(\d+)(?:st|nd|rd|th)?\s+day))?/gi)) {
    const start = Number(m[1] ?? m[2]);
    starts.push(start);
    // "From day 11 to day 60" ends on day 60 (TE D11).
    const end = m[3] ?? m[4];
    if (end) maxes.push(Number(end) - start + 1);
  }
  for (const m of sentence.matchAll(/\b(?:up\s+to|at\s+most|max(?:imum)?(?:\s+of)?:?|for)\s+(?:(?:a\s+)?(?:maximum|total)\s+of\s+)?(?:[a-z]+\s+)?\(?(\d+)\)?\s+(?:continuous\s+|consecutive\s+)?days?\b/gi)) maxes.push(Number(m[1]));
  return { starts, maxes };
}
/** Applied to the checked answer: a daily card whose table row is paid only from a day after the whole stay the household
 * describes ("from day 11", a 5-day stay) pays nothing for that stay. It is said so, with no amount, as the page check says
 * it when it reads the rule itself (verify stayPays); the table's own first paid day decides when the page check reads none
 * (live 15 Dec: a 5-day stay got a S$30-a-day card that starts on day 11, and nothing said it pays nothing). Only when every
 * row behind the card's label starts after the stay. */
/** A daily row whose days are days in hospital: only when its own words count the paid days as days OF the stay ("after the
 * 10th day of Hospital stay", "from the 4th day of hospitalisation", "per day of confinement", "per day in hospital").
 * Anything else keeps its card and its first-day condition: a wrong "pays nothing" hides a documented benefit (TE #850:
 * days of disablement, days after discharge, "per day once out of hospital, from the 3rd day" all name a hospital and are
 * not days of the stay). */
const ORDINAL = String.raw`(?:\d{1,3}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|fifteenth|twentieth|thirtieth)`;
const STAY_NOUN = String.raw`(?:(?:continuous|consecutive|any|each|the|a|one)\s+)*(?:hospital(?:i[sz]ation)?(?:\s+stay)?|confinement|in-?patient\s+stay|stay\s+in\s+hospital|admission|intensive\s+care|icu)`;
const DAY_OF_STAY = new RegExp(String.raw`\b${ORDINAL}\s+(?:(?:consecutive|continuous)\s+)?day\s+(?:of|in)\s+${STAY_NOUN}\b|\bday\s+\d{1,3}\s+of\s+${STAY_NOUN}\b|\bper\s+day\s+(?:of|in)\s+${STAY_NOUN}\b|\b(?:for\s+)?each\s+day\s+(?:of|in)\s+${STAY_NOUN}\b`, "i");
// A first day counted from anything but the stay ("payable from the 4th day of illness", "the 3rd day after discharge")
// leaves it in doubt which days are paid, so the card stays (TE #850 LOW). Only a counted day ("<ordinal> day of/after X")
// whose X is the stay itself passes.
const OTHER_DAY_COUNT = new RegExp(String.raw`(?:\b${ORDINAL}\s+(?:(?:consecutive|continuous)\s+)?day|\bday\s+\d{1,3})\s+(?:of|in|after|from|following|since)\s+(?!${STAY_NOUN}\b)`, "i");
// A backstop only: any of these words beside it still keeps the card.
const NOT_STAY_WORDS = /\b(?:disab(?:led|lement|ility)|incapacit\w*|medical\s+leave|sick\s+leave|recuperat\w*|convalesc\w*|home\s+(?:care|nursing)|unable\s+to\s+work|off\s+work|outpatient|out-patient|discharg\w*|post[-\s]?hospital\w*|rehabilit\w*|recover\w*)\b/i;
export function stayRow(r: Pick<TableRow, "cover" | "benefit" | "section" | "conditions" | "source">): boolean {
  const text = [r.cover, r.benefit, r.section ?? "", ...r.conditions, r.source?.excerpt ?? ""].join(" ").replace(/\s+/g, " ");
  return DAY_OF_STAY.test(text) && !NOT_STAY_WORDS.test(text) && !OTHER_DAY_COUNT.test(text);
}
export function noteStayBeforeDailyStart<T extends { kind: string; text: string; fullText?: string; amount?: unknown }>(statements: T[], report: RowReport, stay: number | null): T[] {
  if (!stay || !Number.isInteger(stay) || stay < 1) return statements;
  const a = `${stay === 11 || stay === 18 || String(stay).startsWith("8") ? "An" : "A"} ${stay}`;
  return statements.map((s) => {
    const rules = s.amount ? report.days?.[s.text] : undefined;
    if (!rules?.length || !rules.every((r) => r.stay && r.fromDay != null && r.fromDay > stay)) return s;
    const text = `${s.text.replace(/[.\s]+$/, "")}. ${a}-day stay ends before this daily benefit starts, so it pays nothing for that stay.`;
    return { ...s, kind: "fact", text, fullText: text, amount: null };
  });
}
/** Applied to the checked answer: a sentence that states the daily cards' day rule twice over, both the same rule ("one
 * says after the 10th day for up to 30 days, the other says from the 11th to the 40th day"), sets one rule against itself.
 * It is left out, with its whole point when it opens that point (live run 23 Oct, H4; the B3 type). Only when every daily
 * card in the answer was read with the same first paid day and most days. A server label is never changed. */
export function dropAgreeingDayRules<T extends { text: string; fullText?: string; amount?: unknown }>(answer: { summary: string; bottomLine?: string | null; statements?: T[] }, report: RowReport): string[] {
  const rules = Object.values(report.days ?? {}).flat();
  if (!rules.length || rules.some((r) => r.fromDay == null || r.maxDays == null || r.fromDay !== rules[0].fromDay || r.maxDays !== rules[0].maxDays)) return [];
  const { fromDay, maxDays } = rules[0];
  const twice = (x: string) => { const d = dayRulesIn(x); return d.starts.length >= 2 && d.starts.every((n) => n === fromDay) && d.maxes.every((n) => n === maxDays); };
  const left: string[] = [];
  const bottom = answer.bottomLine ?? answer.summary;
  if (bottom && sentences(bottom).some(twice)) {
    left.push(...sentences(bottom).filter(twice));
    const b = sentences(bottom).filter((x) => !twice(x)).join(" ").trim() || "Here is what your documents say.";
    answer.summary = b;
    if (answer.bottomLine != null) answer.bottomLine = b;
  }
  const statements = answer.statements ?? [];
  for (const s of [...statements]) {
    if (report.labels.includes(s.text) || s.amount) continue;
    const parts = sentences(s.text);
    if (!parts.some(twice)) continue;
    left.push(s.text);
    const kept = twice(parts[0]) ? "" : parts.filter((x) => !twice(x)).join(" ").trim();
    if (!kept) statements.splice(statements.indexOf(s), 1);
    else { s.text = kept; s.fullText = kept; }
  }
  return left;
}

/** With no amount in the answer, what points at one ("the amounts below only apply if ...") is left out of its bottom line
 * and points. A server label is never changed. */
export function dropAmountPointers<T extends { text: string; fullText?: string; amount?: unknown }>(answer: { summary: string; bottomLine?: string | null; statements?: T[] }, labels: readonly string[], amountLeftOut = false): string[] {
  const statements = answer.statements ?? [];
  const shown = statements.some((s) => s.amount);
  // With an amount left out, words that point at the amounts shown may point at the one that is not ("the CI II premiums,
  // shown below", live run 23 Oct after #111, A6): they go, as with no amount shown; the rest of the sentence stays.
  const lost = shown && amountLeftOut;
  const left: string[] = [];
  // With no amount shown, "the two documents print different figures, so the insurer decides which applies" is about
  // nothing either (unseen set U16).
  // With amounts shown, only words that say the amounts shown do not apply go ("so the amounts below for it don't apply",
  // unseen set U8): they were about a card the server did not show, and every card shown is one the answer gives.
  // A denial with a condition ("the amount below is not payable for an illness diagnosed in the first 90 days") is a
  // condition, and stays.
  // Only a denial that ends its clause: "is not paid in addition to the death benefit" is a coordination rule, and stays
  // (Critic R147-2).
  const denies = (x: string) => clauses(x).some((c) => AMOUNT_POINTER.test(c) && DENIES_END.test(c) && !CONDITIONAL.test(c));
  const point = (x: string) => (!shown ? (DIFFERENT_FIGURES.test(x) ? null : withoutPointer(x)) : denies(x) || (lost && AMOUNT_POINTER.test(x)) ? withoutPointer(x) : x);
  const flagged = (x: string) => (!shown ? AMOUNT_POINTER.test(x) || DIFFERENT_FIGURES.test(x) : denies(x) || (lost && AMOUNT_POINTER.test(x)));
  const cut = (text: string) => {
    const kept = sentences(text).map(point).filter((x): x is string => !!x).join(" ").trim();
    if (kept !== text.trim()) left.push(...sentences(text).filter((x) => point(x) !== x));
    return kept;
  };
  const bottom = answer.bottomLine ?? answer.summary;
  if (bottom && flagged(bottom)) {
    const b = cut(bottom) || "Here is what your documents say.";
    answer.summary = b;
    if (answer.bottomLine != null) answer.bottomLine = b;
  }
  for (const s of [...statements]) {
    if (labels.includes(s.text) || !flagged(s.text)) continue;
    const text = cut(s.text);
    if (!text) statements.splice(statements.indexOf(s), 1);
    else { s.text = text; s.fullText = text; }
  }
  return left;
}

/** How often a premium is paid, as a sentence says it ("per month", "annual", "every 12 months", "p.a."), each period in
 * turn: a wider list than HOW_OFTEN, which names premium rows (Critic #740). */
const PERIOD_WORDS: [RegExp, string][] = [
  [/\b(?:half[\s-]?yearly|semi[\s-]?annual(?:ly)?|(?:every|each)\s+(?:six|6)\s+months)\b/gi, "half"],
  [/\b(?:annual(?:ly)?|yearly|per\s+(?:year|annum)|a\s+year|(?:every|each)\s+year|(?:every|each)\s+(?:twelve|12)\s+months|for\s+(?:the|a|each|every)\s+year)\b|\bp\.\s?a\.?(?=\s|$|[,;)])|\/\s?(?:year|yr|annum)\b/gi, "year"],
  [/\b(?:quarterly|per\s+quarter|(?:every|each)\s+quarter|(?:every|each)\s+(?:three|3)\s+months)\b/gi, "quarter"],
  [/\b(?:monthly|per\s+(?:month|mth)|a\s+month|(?:every|each)\s+month|for\s+(?:the|a|each|every)\s+month|on\s+a\s+monthly\s+basis)\b|\/\s?(?:month|mth|mo)\b/gi, "month"],
  [/\b(?:weekly|per\s+week|a\s+week|(?:every|each)\s+week)\b/gi, "week"],
  [/\b(?:fortnightly|(?:every|each)\s+(?:two|2)\s+weeks)\b/gi, "fortnight"],
];
/** A renewal named by its period ("the annual renewal premium may change") says when the premium is reviewed, not how
 * often it is paid (Critic #740). */
const RENEWAL = /\b(?:annual|yearly)\s+(?:policy\s+)?renewals?\b/gi;
/** The text with each period phrase as one marker word ("§year"), for telling how far it stands from the premium word. */
// "No yearly total" names no period: only those words are shielded, never the rest of the clause (TE #744 F1). "Goes up"
// is a word of change; "paid out" is a payout to the household, not a premium paid.
const markPeriods = (text: string) => PERIOD_WORDS.reduce((t, [re, p]) => t.replace(re, ` §${p} `),
  text.replace(RENEWAL, " renewal ").replace(/\bno\s+(?:[a-z-]+\s+)?totals?\b/gi, " no total ").replace(/\b(?:go|goes|going|went|gone)\s+up\b/gi, " rises ")
    .replace(/\b(?:paid|pays?|paying)\s+out\b/gi, " payout "));
const periodsIn = (text: string) => new Set([...markPeriods(text).matchAll(/§(\w+)/g)].map((m) => m[1]));
/** A word about what the household pays: its premium, contribution or instalment, or what the policy costs. */
const PAYS_WORD = /^(?:premiums?|contributions?|instal(?:l)?ments?|costs?|billing)$/i;
/** How many words a period may stand from the premium word and still say how often that premium is paid: "the premium is
 * printed per month" is; "the benefit pays up to S$5,000 per year and your premium is S$30" is not (Critic #740 a). */
const NEAR = 6;
const BENEFIT_WORD = /^(?:pays?|limits?|limited|benefits?|claims?|reimburs\w*|up|max(?:imum)?)$/i;
/** A period next to a word of change says how often the premium is reviewed or rises ("reviewed annually", "may increase
 * yearly"), not how often it is paid (TE #740 FP1). */
const CHANGE_WORD = /^(?:review\w*|increas\w*|decreas\w*|chang\w*|rises?|rising|rose|adjust\w*|revis\w*)$/i;
/** Someone else's contribution ("CPF contributions", "employer contribution") is not the household's premium (TE #740). A
 * premium paid from Medisave is still the household's premium, so only a contribution word is read this way (Critic #744). */
const OTHERS_PAY = /^(?:cpf|employer'?s?|employers'?|employee'?s?|government)$/i;
const CONTRIBUTION_WORD = /^contributions?$/i;
/** What a clause's words are, for telling how far a period stands from what is paid ("§year" for each period phrase). */
const clauseWords = (c: string) => markPeriods(c).split(/\s+/).map((w) => w.replace(/^[^\p{L}\d§$]+|[^\p{L}\d]+$/gu, "")).filter(Boolean);
const PERSON = /^(?:you|we|they|he|she|i|owner|policyholder|policy-holder|holder|insured|household|customer|subscriber|member)$/i;
const MODAL = /^(?:will|would|must|to|have|has|had|need|needs|are|is|am|be|get|gets|also|still|then|only|now)$/i;
/** A cost the household pays at claim time ("you pay a S$500 excess", "you pay S$3,500 before the plan pays"), not its
 * premium (TE #744). */
const CLAIM_SHARE = /\b(?:excess|deductibles?|co-?pay\w*|co-?insurance|before\s+the\s+(?:plan|policy|insurer)\s+pays)\b/i;
/** A word where the household pays for its cover: "you (will) pay S$30", "she pays it monthly", "you are charged S$30", "Ann
 * pays yearly", "Ann pays S$100 every year for this policy", a sentence that opens "Pay S$30 monthly" (TE #744). A named
 * payer counts only when what follows is the premium itself (it, this, more, a period) or the policy, so "Insurer X pays
 * S$500 per month" stays a benefit. */
function payerAt(words: readonly string[], i: number, clause: string, members: readonly string[]): boolean {
  if (!/^(?:pay|pays|paying|charged|charge|charges)$/i.test(words[i]) || CLAIM_SHARE.test(clause)) return false;
  if (i === 0 && /^pay$/i.test(words[i]) && /\d/.test(words[1] ?? "")) return true;
  const tokens = members.map((m) => m.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean));
  // A capitalised word that is a member's name is that member, not a modal ("Will pays S$30 monthly", Critic #744 LOW).
  const member = (w: string) => /^[A-Z]/.test(w) && tokens.some((t) => t.includes(w.toLowerCase()));
  let k = i - 1;
  while (k >= 0 && i - k <= 3 && MODAL.test(words[k]) && !member(words[k])) k--;
  if (PERSON.test(words[k] ?? "")) return true;
  // A named payer is one of the household's own members ("Ann", "Tan Wei", "Mr Tan", "Ann's"), never an insurer or a plan
  // ("Prudential pays S$500 per month", "It pays ..."), whatever follows.
  const run: string[] = [];
  while (k >= 0 && /^[A-Z][a-z]+(?:['’]s)?$/.test(words[k])) run.unshift(words[k--].replace(/['’]s$/, "").toLowerCase());
  const named = run.filter((w) => !/^(?:mr|mrs|ms|mdm|miss|dr)$/.test(w));
  return named.length > 0 && tokens.some((t) => named.every((w) => t.includes(w)));
}
/** The clause names what the household pays: a premium, contribution or instalment word, or a payer paying for the cover. */
const namesPremium = (c: string, members: readonly string[]) => !NOT_KNOWN_CLAUSE.test(c) && (/\b(?:premiums?|contributions?|instal(?:l)?ments?|billing)\b/i.test(c)
  || clauseWords(c).some((_w, i, words) => payerAt(words, i, c, members)));
/** A clause about what the household pays: its premium, contribution or instalment, or what the policy costs. */
const PAYS_CLAUSE = /\b(?:premiums?|contributions?|instal(?:l)?ments?|billing)\b|\b(?:pay|pays|paying|charged|charges?)\b|\b(?:policy|plan|cover|it|this|that)\s+costs?\b|\bcosts?\s+(?:of\s+)?(?:the|this|that|your|her|his|their)\s+(?:policy|plan|cover)\b/i;
/** A clause that says how often is not known ("does not say how often", "the frequency is not printed"): never a claim. */
const NOT_KNOWN_CLAUSE = /\bhow\s+often\b|\bfrequency\b|\bnot\s+(?:stated|printed|shown|given|said|known)\b|\b(?:do(?:es)?|did)\s+not\s+(?:say|state|print|show|give)\b|\bnor?\s+(?:does|do)\b/i;
/** Words of an insurer's name that say only what kind of company it is ("Prudential Assurance Company Singapore (Pte) Limited"). */
const INSURER_COMPANY_WORD = /^(?:company|limited|ltd|pte|berhad|bhd|branch|singapore|malaysia|corporation|corp|group|holdings|inc|the|and|general|takaful|international|asia|pacific|financial|services)$/;
/** Words of a plan's name too common to tell plans apart ("Life Plan", "Premium", "Insurance"). */
const GENERIC_PLAN_WORD = /^(?:plan|plans|policy|life|insurance|assurance|premium|premiums|cover|coverage|protection|protector|health|medical|term|whole|rider|riders|basic|plus|benefit|benefits|series|group|personal|accident|critical|illness|hospital|shield|saver|savings|income|family|care|enhanced|max|elite|gold|silver|standard|annual|monthly|yearly)$/;
/** Words in the model's own prose that say how often a premium is paid ("the premium is printed per month, not per year")
 * where no premium row the household's table holds says it (its label, "Annual Premium", or its printed frequency): the
 * model chose the period, and a yearly cost worked out from it would be wrong by twelve (live check 13 Dec: the schedule
 * prints no frequency, the card said so, and the opening line said "per month"). The clause goes; the rest of the sentence
 * stays. Cards and the server's own lines are never touched. Returns the sentences changed. */
export function dropUnprintedPremiumPeriods<T extends { text: string; fullText?: string; amount?: unknown }>(answer: { summary: string; bottomLine?: string | null; statements?: T[] }, rows: readonly ChatRow[], labels: readonly string[], members: readonly string[] = [], shown?: Readonly<Record<string, unknown>>, insurers: Readonly<Record<string, string | null | undefined>> = {}): string[] {
  // Only the premium rows the answer shows a card for say which periods are printed: another policy's "Monthly Premium"
  // never lets the model call this policy's premium monthly (live check 14 Dec: "a monthly-style premium figure" about a
  // schedule that prints no frequency, while another document of the household prints one).
  const shownPremiums = rows.filter((r) => r.premium && (!shown || r.id in shown));
  const printed = new Set(shownPremiums.flatMap((r) => [...periodsIn(r.benefit)]));
  // And per plan: a period another plan's row prints is not this plan's (live 17 Dec, recheck-17dec-1030: "Monthly premiums
  // are printed for AIA, READYBUILDER 10, PruLink and PruFlexiCash" while the Prudential rows print no frequency and Payments
  // says their documents do not say how often). A plan is named in a clause by a word of its own name that no other shown
  // plan's name has (four letters or more, not a generic word).
  const planOf = (r: ChatRow) => (r.product ?? r.cover ?? "").trim();
  const plans = new Map<string, { periods: Set<string>; words: Set<string> }>();
  for (const r of shownPremiums) {
    const key = planOf(r).toLowerCase();
    if (!key) continue;
    const entry = plans.get(key) ?? { periods: new Set<string>(), words: new Set<string>() };
    for (const p of periodsIn(r.benefit)) entry.periods.add(p);
    for (const w of `${r.product ?? ""} ${r.cover ?? ""}`.toLowerCase().match(/\p{L}[\p{L}\d]{3,}/gu) ?? []) if (!GENERIC_PLAN_WORD.test(w)) entry.words.add(w);
    plans.set(key, entry);
  }
  // A plan whose premium row the answer leaves without a card is still a plan the clause can name, with no period printed
  // for it (live 17 Dec, recheck-17dec-1044: no Prudential card was shown, so "Prudential" named no plan and "Monthly
  // premiums are printed for … Prudential policies" stood on another plan's monthly row).
  const unshownPremiums = shown ? rows.filter((r) => r.premium && !(r.id in shown)) : [];
  for (const r of unshownPremiums) {
    const key = planOf(r).toLowerCase();
    if (!key || shownPremiums.some((s) => planOf(s).toLowerCase() === key)) continue;
    // Its own row's printed period still counts for it (TE2 #1047 MED: a monthly plan with no card stays monthly).
    const entry = plans.get(key) ?? { periods: new Set<string>(), words: new Set((`${r.product ?? ""} ${r.cover ?? ""}`.toLowerCase().match(/\p{L}[\p{L}\d]{3,}/gu) ?? []).filter((w) => !GENERIC_PLAN_WORD.test(w))) };
    for (const p of periodsIn(r.benefit)) entry.periods.add(p);
    plans.set(key, entry);
  }
  // A word two plans share names neither, whichever plan comes first (TE2 #1039: "Singlife" deleted from the first plan only
  // was left naming the second, so "Singlife Shield Plan 2 is paid monthly" was read as about "Singlife Flexi Life").
  const shared = new Set([...plans].flatMap(([key, e]) => [...e.words].filter((w) => [...plans].some(([k, o]) => k !== key && o.words.has(w)))));
  // Such a word said alone ("Singlife is paid monthly") stands for every plan that has it, like an insurer's name below
  // (TE2 #1044): the period must be printed for each.
  const sharedPlans = new Map([...shared].map((w) => [w, new Set([...plans].filter(([, e]) => e.words.has(w)).map(([k]) => k))]));
  for (const entry of plans.values()) for (const w of shared) entry.words.delete(w);
  // A period word inside a shown plan's own name ("Marine Cargo Annual") is part of the name, never a period the clause
  // states (TE2 #1039): the name written out in full is read without it.
  // The name is replaced by a token of its own that names that plan alone, so "Monthly Income Plan is paid monthly" is still
  // about that plan, whose row may print another period (TE2 #1044: with "Monthly" dropped, "Income Plan" named nothing).
  const namePeriodWords = [...plans.keys()].flatMap((k, i) => {
    const tokens = k.match(/[\p{L}\d]+/gu) ?? ([] as string[]);
    if (tokens.length < 2 || !tokens.some((t) => periodsIn(t).size)) return [];
    const plain = `zqplan${String(i).padStart(3, "0")}`;
    plans.get(k)!.words.add(plain);
    return [{ re: new RegExp(`(?<![\\p{L}\\d])${tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^\\p{L}\\d]+")}(?![\\p{L}\\d])`, "giu"), plain }];
  });
  const withoutNamePeriods = (c: string) => namePeriodWords.reduce((t, n) => t.replace(n.re, n.plain), c);
  // A plan named only by its insurer ("Charmaine's AIA, Manulife and Prudential policies are paid monthly"; live 17 Dec,
  // recheck-17dec-1035): the insurer's name stands for every shown plan of that insurer, so the period must be printed for
  // each of them. Words of the insurer's own name (three letters or more), never a generic or company word.
  const insurerPlans = new Map<string, Set<string>>();
  for (const r of [...shownPremiums, ...unshownPremiums]) {
    const key = planOf(r).toLowerCase(), by = insurers[r.source?.documentId ?? ""];
    if (!key || !by) continue;
    for (const w of by.toLowerCase().match(/\p{L}[\p{L}\d]{2,}/gu) ?? []) if (!GENERIC_PLAN_WORD.test(w) && !INSURER_COMPANY_WORD.test(w)) insurerPlans.set(w, (insurerPlans.get(w) ?? new Set()).add(key));
  }
  /** The period is printed for every plan the clause names (and, naming none, on some shown premium row). */
  const printedFor = (clause: string, period: string) => {
    if (!printed.has(period)) return false;
    // The name as written another way counts too (TE2 #1035): with its spaces ("PRU FlexiCash"), or its fused word's own
    // end ("Flexicash" of "PRUFlexiCash", six letters or more).
    const said = clause.toLowerCase().match(/\p{L}[\p{L}\d]{3,}/gu) ?? [];
    const joined = clause.toLowerCase().replace(/[^\p{L}\d]+/gu, "");
    const names = (w: string) => joined.includes(w) || said.some((t) => t.length >= 6 && t !== w && w.endsWith(t));
    if ([...plans.values()].some((e) => !e.periods.has(period) && [...e.words].some(names))) return false;
    const list = clause.toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
    const tokens = new Set(list), spaced = ` ${list.join(" ")} `;
    // A plan written out in full whose own name holds the insurer's word ("AIA Pro Lifetime Protector", "Singlife Shield Plan
    // 2"): there the word is part of that plan's name, and that plan alone answers for it (TE2 #1039 MED).
    const inFull = [...plans.keys()].filter((k) => { const n = (k.match(/[\p{L}\d]+/gu) ?? []).join(" "); return n.includes(" ") && spaced.includes(` ${n} `); });
    return ![...insurerPlans, ...sharedPlans].some(([w, keys]) => {
      if (!tokens.has(w)) return false;
      const own = inFull.filter((k) => (k.match(/[\p{L}\d]+/gu) ?? ([] as string[])).includes(w));
      return (own.length ? own : [...keys]).some((k) => !plans.get(k)?.periods.has(period));
    });
  };
  // A plan's own name as the subject of "is paid" ("PruLink is paid monthly", "Your PRUFlexiCash is payable every month")
  // says how often that plan's premium is paid, with no premium word (TE2 #1035). Only when every word before the verb is
  // the plan's own name or a determiner: "PruFlexiCash's income is paid monthly" is a payout, never a premium.
  const nameText = [...plans.keys()].map((k) => k.replace(/[^\p{L}\d]+/gu, ""));
  // Or "is/are <period>" ending the clause ("Singlife plans are monthly", TE2 #1044); "is monthly income" is a payout.
  const PLAN_PAID = /^(.*?)\b(?:(?:is|are|gets?|(?:will|must|should|can|may)\s+be)\s+(?:\w+\s+)?(?:paid(?!\s+out\b)|payable|due|charged|billed|deducted)\b|(?:is|are)\s+(?:(?:paid|payable|billed)\s+)?(?:monthly|yearly|annually|quarterly|half[- ]yearly|semi[- ]annually|weekly|fortnightly)\s*[.;,!]?\s*$)/i;
  const SUBJECT_FILLER = /^(?:and|but|so|while|although|though|the|your|you|my|our|her|his|their|its|this|that|these|those|plan|plans|policy|policies|both|all|each|s)$/;
  const planSubject = (c: string) => {
    const m = PLAN_PAID.exec(c.trim());
    if (!m || !plans.size) return false;
    const tokens = (m[1].toLowerCase().match(/[\p{L}\d]+/gu) ?? []).filter((t) => !SUBJECT_FILLER.test(t) && !members.some((n) => n.toLowerCase().split(/\s+/).includes(t)));
    if (!tokens.length || tokens.length > 5) return false;
    const ofName = (t: string) => /^zqplan\d+$/.test(t) || nameText.some((n) => n.includes(t)) || (t.length >= 6 && [...plans.values()].some((e) => [...e.words].some((w) => w.endsWith(t))));
    return tokens.every(ofName) && (tokens.some((t) => sharedPlans.has(t))
      || [...plans.values()].some((e) => [...e.words].some((w) => tokens.join("").includes(w) || tokens.some((t) => t.length >= 6 && w.endsWith(t)))));
  };
  // A clause whose subject stands for the premium the clause or sentence before named ("There is no total premium shown,
  // but it is paid monthly", "The premium is S$30. It is paid monthly.", "Payments are due monthly", "Payable monthly")
  // says how often that premium is paid (TE #744 F1).
  const CARRIED_SUBJECT = /^(?:(?:and|but|so|while|although|though)\s+)?(?:(?:it|they|this|that|which)\s+(?:is|are|was|were|gets?|(?:will|must|should|can|may)\s+be)\s+(?:\w+\s+)?(?:paid(?!\s+out\b)|payable|due|charged|deducted|billed)\b|(?:payments?|instal(?:l)?ments?)\s+(?:are|is|will\s+be|fall|come)\b|(?:paid(?!\s+out\b)|payable|charged|billed|due)\b)/i;
  const claims = (said: string, carried = false) => {
    const c = withoutNamePeriods(said);
    if (NOT_KNOWN_CLAUSE.test(c)) return false;
    const carriedHere = (carried && CARRIED_SUBJECT.test(c.trim())) || planSubject(c);
    if (!PAYS_CLAUSE.test(c) && !carriedHere) return false;
    const words = clauseWords(c);
    // "You pay S$30 every month", "she pays it monthly": the household paying for its cover is paying the premium.
    const personPays = (i: number) => payerAt(words, i, c, members);
    // Not a premium word: one that is someone else's contribution (unless the clause also names the household's own premium:
    // "your premium is paid from your CPF contributions monthly"), or a premium something is included in, when nothing
    // after it says how it is paid ("included in the premium", but not "included in the premium, which is paid monthly").
    const isPays = words.map((w, i) => PAYS_WORD.test(w) || personPays(i));
    const someoneElses = (i: number) => CONTRIBUTION_WORD.test(words[i]) && OTHERS_PAY.test(words[i - 1] ?? "");
    const includedIn = (i: number) => /^the$/i.test(words[i - 1] ?? "") && /^(?:in|within|by|into)$/i.test(words[i - 2] ?? "")
      && !words.slice(i + 1, i + 4).some((x) => /^(?:which|that|is|are|was|paid|pay|payable|charged|due|deducted)$/i.test(x));
    const pays = words.flatMap((_w, i) => (isPays[i] && !(someoneElses(i) && !words.some((_x, k) => isPays[k] && !someoneElses(k) && !includedIn(k))) && !includedIn(i) ? [i] : []));
    if (!pays.length && !carriedHere) return false;
    // Words of paying anywhere in the clause ("paid on the first of every month", "payments are monthly").
    const PAY_VERB = /^(?:paid|pay|pays|paying|payable|due|charged|deducted|billed|payments?)$/i;
    const payAt = words.flatMap((x, i) => (PAY_VERB.test(x) ? [i] : []));
    // A period on an amount ("S$30 per month", "S$30 every month") says what is paid each period.
    const onAmount = (i: number) => /\d/.test(words[i - 1] ?? "");
    // The one shield, kept narrow: a period that a word of change governs ("reviewed annually", "may increase yearly", "goes
    // up yearly") says how often the premium is reviewed or rises, not how often it is paid (TE #740 FP1). Never when the
    // period sits on an amount ("S$30 per month, reviewed annually"), and never when a word of paying comes before the period
    // with the change word after it ("paid in the first week of each month, reviewed annually"): that period is paid
    // (TE #744 F1).
    const changed = (i: number) => {
      if (onAmount(i)) return false;
      const c = [i - 1, i + 1].find((k) => CHANGE_WORD.test(words[k] ?? ""));
      if (c === undefined) return false;
      return !payAt.some((p) => Math.abs(p - i) <= 2 || (p < i && c > i));
    };
    // A word that a benefit pays or limits between them ("pays up to S$5,000 per year and your premium is S$30") ties the
    // period to that benefit, not to the premium (Critic #740 a). "You pay" is itself a premium word, so a period beside it
    // is still cut.
    const between = (i: number, j: number) => words.slice(Math.min(i, j) + 1, Math.max(i, j)).some((x) => BENEFIT_WORD.test(x))
      || (j > i && words.slice(Math.max(0, i - 4), i).some((x) => BENEFIT_WORD.test(x)));
    return words.some((w, i) => {
      if (!w.startsWith("§") || printedFor(c, w.slice(1)) || changed(i)) return false;
      if (carriedHere && !pays.some((j) => between(i, j))) return true;
      return pays.some((j) => (Math.abs(i - j) <= NEAR || payAt.length > 0) && !between(i, j));
    });
  };
  const left: string[] = [];
  const cutSentence = (sentence: string, carriedIn = false) => {
    const parts = sentence.split(/((?:,|;)\s+(?=(?:and|but|so|while|although|though)\b)|;\s+)/);
    const kept: string[] = [];
    let carried = carriedIn;
    for (let i = 0; i < parts.length; i += 2) {
      const said = claims(parts[i], carried);
      carried ||= namesPremium(parts[i], members);
      if (said) continue;
      kept.push(kept.length ? `${parts[i - 1]}${parts[i]}` : parts[i]);
    }
    if (kept.length === (parts.length + 1) / 2) return sentence;
    left.push(sentence);
    if (!kept.length) return "";
    const out = kept.join("").trim().replace(/^(?:and|but|so|while|although|though)\s+/i, "").replace(/[,;:\s]+$/, "");
    return `${out.charAt(0).toUpperCase()}${out.slice(1)}${/[.!?]$/.test(out) ? "" : "."}`;
  };
  // The premium a sentence names carries to the next sentence only ("The premium is S$30. It is paid monthly.").
  const cut = (text: string) => sentences(text).map((t, n, all) => cutSentence(t, n > 0 && namesPremium(all[n - 1], members))).filter(Boolean).join(" ").trim();
  const bottom = answer.bottomLine ?? answer.summary;
  if (bottom) {
    const b = cut(bottom);
    if (b !== bottom.trim()) {
      answer.summary = b || "Here is what your documents say.";
      if (answer.bottomLine != null) answer.bottomLine = answer.summary;
    }
  }
  const statements = answer.statements ?? [];
  for (const s of [...statements]) {
    if (s.amount || labels.includes(s.text)) continue;
    const text = cut(s.text);
    if (text === s.text.trim()) continue;
    if (!text) statements.splice(statements.indexOf(s), 1);
    else { s.text = text; s.fullText = text; }
  }
  return left;
}

/** The model's conditions for a row that its own page does not print but a sibling row's page does, where they apply to
 * that sibling row. */
function awayConditions(row: ChatRow, conditions: unknown, rows: ChatRow[], household: Household): { text: string; quote: string; at: ChatRow }[] {
  if (!Array.isArray(conditions)) return [];
  const own = locateQuote(household, row.source.excerpt, row.docIndex);
  const out: { text: string; quote: string; at: ChatRow }[] = [];
  for (const c of conditions as { text?: unknown; quote?: unknown }[]) {
    const text = typeof c?.text === "string" ? c.text.trim() : "", quote = typeof c?.quote === "string" ? c.quote.trim() : "";
    if (!text || !quote || statesMoney(text)) continue;
    if (own && own.docIndex === row.docIndex && conditionApplies(household, own, quote)) continue;
    for (const o of siblings(row, rows)) {
      const at = locateQuote(household, o.source.excerpt, o.docIndex);
      // The point cites where its quote is first printed in that document, so it must be the sibling row's page.
      const cited = locateQuote(household, quote, o.docIndex);
      if (at && at.docIndex === o.docIndex && at.page === o.source.page && cited?.docIndex === o.docIndex && cited.page === o.source.page && conditionApplies(household, at, quote)) { out.push({ text, quote, at: o }); break; }
    }
  }
  return out;
}

/** The row to give for the one the model named: itself, unless the checks would refuse its amount (a percentage printed in
 * prose, wrapped over two lines, release-set H1) and the same benefit of the same cover is printed with the same figure in
 * another of the person's documents (a table row) that they accept. The other row is then given in its place, with its own
 * conditions, and the named row's conditions that its page does not print are carried as points of their own. Never a
 * different figure: that is a companion, given with it. */
function checkedRow(row: ChatRow, raw: Record<string, unknown>, rows: ChatRow[], household: Household, labels: Map<string, string>, names: (row: ChatRow) => string, given: Set<string>): { row: ChatRow; carried: string[] } {
  const twins = rows.filter((o) => o.id !== row.id && !given.has(o.id) && o.personId === row.personId && samePolicy(o, row)
    && o.source.documentId !== row.source.documentId && o.qualifier === row.qualifier && sameBenefit(o.benefit, row.benefit) && sameFigure(o.figure, row.figure));
  const named = { row, carried: [] as string[] };
  if (!twins.length) return named;
  const passes = (r: ChatRow, conditions: unknown) => {
    const st = statementFromRow(r, { ...raw, conditions, alternativeGroup: null }, labels, names);
    if (!st) return false;
    const parsed = readModelAnswer({ bottomLine: "-", nextSteps: [], question: null, statements: [st] });
    const sf = serverFigureOf(r, st, household);
    return !!parsed && (verifyAnswer(household, parsed, [], new Set([String(st.text)]), sf ? [sf] : []).answer.statements ?? []).some((x) => x.amount && x.text === st.text);
  };
  if (passes(row, raw.conditions)) return named;
  for (const o of twins) {
    // The named row's conditions the twin's page does not print are carried with it; one that states money cannot be said
    // as a point, so that twin is not used (Critic R131-2).
    const carried = row.conditions.filter((c) => { const f = locateQuote(household, c, o.docIndex); return !(f && f.docIndex === o.docIndex && f.page === o.source.page); });
    if (carried.some((c) => statesMoney(c))) continue;
    if (passes(o, o.conditions.map((t) => ({ text: t, quote: t })))) return { row: o, carried };
  }
  return named;
}

/** A benefit's name without its row letter, case or punctuation, split into its section ("Simple Fracture ...") and the
 * benefit ("Neck, Skull or Spine (Full Break)"). */
const nameParts = (benefit: string) => {
  const at = benefit.lastIndexOf(": ");
  // The list numbers a document prints ("2.", "(a)", "(iii)") are where it puts the benefit, not its name: the Benefit
  // Summary's "2. Permanent Total Loss of (a) Sight in at least one eye" is the Product Summary's "Permanent Total Loss of
  // Sight in at least one eye" (live run 23 Oct, B5).
  const plain = (t: string) => benefitName(t.trim()).toLowerCase().replace(LIST_MARKS, " ").replace(/[^a-z0-9]+/g, " ").trim();
  return { section: at < 0 ? null : plain(benefit.slice(0, at)), core: plain(at < 0 ? benefit : benefit.slice(at + 1)) };
};
/** Whether a benefit name the model copied is the row's: the same name, letters and digits only, with any list letter
 * ("D.", "J,") dropped and its section kept; or the same once words that name no benefit are taken out ("Child
 * Education Fund" of "Child Education Fund Benefit"). */
export function copiedName(copied: string, row: ChatRow, rows: ChatRow[] = []): boolean {
  const plain = (t: string) => benefitName(t.trim()).toLowerCase().replace(/^\s*[a-z]\s*[.,]\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
  const a = plain(copied), b = plain(row.benefit);
  if (!a) return false;
  // The section is part of the name: "Wrist" is neither "Simple Fracture: Wrist" nor "Compound Fracture: Wrist" (TE K8).
  if (a === b) return true;
  // Never one name inside another: "Hospital Cash" is not "ICU Hospital Cash" (Critic R157-1). Only words that name no
  // benefit ("the", "benefit", "cover", "limit") may differ.
  const core = (t: string) => ` ${t} `.replace(/\s(?:the|benefits?|cover(?:age)?|amount|limit|plan|payment)(?=\s)/g, " ").replace(/\s+/g, " ").trim();
  if (core(a) && core(a) === core(b)) return true;
  // A copy without what the server adds to a name, or a document prints after it: a note in brackets ("(first policy year
  // only)", "(the page prints a different premium for the first policy year)"), a premium's frequency (", Monthly") and
  // list numbers ("2.", "(a)"). Live run 23 Oct, A6 and A2: the CI II premiums and death benefit were left out. Taken only
  // when no other of the person's rows has that short name, other than the same benefit in another document. A copy may
  // leave a note out, never add one ("Child Education Fund (per child)" is not "Child Education Fund").
  const short = (t: string, notes: RegExp) => core(plain(t.replace(notes, "").replace(LIST_MARKS, " ")));
  // A frequency may be left out, never changed: "Premium, Annual" is not the monthly row (TE #111 C5).
  const freq = (t: string) => FREQUENCY.exec(t.replace(/(?:\s*\([^()]*\))+\s*$/, ""))?.[0].toLowerCase().replace(/[^a-z]/g, "").replace(/ly$/, "") ?? null;
  // A copy may still add the frequency the row's own name already says ("Annual premium, annual" for the row "Annual
  // premium", as the row was named before it said it once): the same row (Critic on #706).
  const copiedFrequency = FREQUENCY.exec(copied.replace(/(?:\s*\([^()]*\))+\s*$/, ""))?.[0].replace(/^[,\s]+/, "").trim() ?? "";
  if (freq(copied) && freq(copied) !== freq(row.benefit) && !(freq(row.benefit) == null && saysHowOften(row.benefit, copiedFrequency))) return false;
  // Rows that could be the one meant: the person's other rows, not the same benefit in another document.
  // Only a same-name twin from another document is no rival; "Accidental Death (Public Transport)" still is.
  const others = rows.filter((o) => o.id !== row.id && o.personId === row.personId && !(samePolicy(o, row) && o.qualifier === row.qualifier
    && o.source.documentId !== row.source.documentId && nameParts(o.benefit).core === nameParts(row.benefit).core && sameBenefit(o.benefit, row.benefit)));
  const s = short(copied, FREQUENCY);
  if (s && s === short(row.benefit, TRAILING_NOTES)) return !others.some((o) => short(o.benefit, TRAILING_NOTES) === s);
  // Any other copy in the model's own words ("Monthly Instalment Premium", "Arm, Elbow, Wrist or Ribs (Other Fracture)"
  // for the Benefit Summary's sectioned row): the row's when every word of it is printed in the row's name or cover, it
  // says at least half of the row's own name, and it fits no other row of the person as well (live run 23 Oct after
  // #111, A6 and D1: correct cards left out). A slipped id is still caught: the copy fits the row meant better ("Hospital
  // Cash" against "ICU Hospital Cash"), or has words the named row does not print (S088, the Child Education Fund).
  const fit = (o: ChatRow): [number, number] => {
    // The server's own note on a premium row ("(the page prints a different premium for the first policy year)") is not
    // the row's name: its words would let "First Year ..." fit the later premium too.
    const pool = new Set([o.benefit.replace(PERIOD_NOTE, ""), o.cover, o.plan ?? "", o.product ?? "", o.qualifier ?? ""].flatMap(nameWords));
    const own = nameWords(o.benefit.replace(TRAILING_NOTES, "")), said = nameWords(copied);
    const ownSet = new Set(own.length ? own : nameWords(o.benefit));
    return [said.filter((w) => pool.has(w)).length / said.length, [...ownSet].filter((w) => said.includes(w)).length / ownSet.size];
  };
  if (!nameWords(copied).length) return false;
  // A copy that is another of the person's cover names is that cover, never this row ("Critical Illness" is the CRITICAL
  // ILLNESS policy, not the EARLY CRITICAL ILLNESS row, TE #112 B4).
  // Words that name a policy, not a cover ("Critical Illness Policy", TE #112 B4b), are left out on both sides.
  const asCover = (t: string) => [...new Set(nameWords(t).filter((w) => !/^(?:policy|policies|insurance|rider|no|\d+)$/.test(w)))].sort().join(" ");
  const coverName = (c: string) => asCover(c.replace(/\([^()]*\)/g, " "));
  const saidName = asCover(copied);
  if (!saidName) return false;
  if (coverName(row.cover) !== saidName && rows.some((o) => o.personId === row.personId && o.cover !== row.cover && coverName(o.cover) === saidName)) return false;
  const [all, half] = fit(row);
  if (all < 1 || half < 0.5) return false;
  return others.every((o) => { const [x, y] = fit(o); return x < all || (x === all && y < half); });
}
/** The note the server adds to a premium row's name (chatRows, premiumName). */
const PERIOD_NOTE = /\s*\((?:first policy year only|the page prints a different premium for the first policy year)\)\s*$/i;
/** The words of a name that tell benefits apart: no list numbers, and none of "the", "of", "benefit", "cover". */
const NAME_FILLER = new Set(["the", "of", "or", "and", "for", "a", "an", "to", "in", "on", "at", "by", "with", "due", "benefit", "benefits", "cover", "coverage", "amount", "limit", "plan", "payment", "s"]);
const nameWords = (t: string) => t.replace(LIST_MARKS, " ").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !NAME_FILLER.has(w));
/** Whether the model's quote for a card is the named row's own printed line, and no other of the person's rows: the id
 * is right whatever name was copied. The live A6 premiums were copied as their cover's name ("Comprehensive Critical
 * Illness Benefit") while quoting "Instalment Premium : 470.85" (round 11 check). A slipped id quotes the row meant (S088:
 * the Child Education Fund's id with the recuperation benefit's "$250 per hospitalisation"), and is still left out. */
function quotesRow(quote: unknown, row: ChatRow, rows: ChatRow[]): boolean {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const q = typeof quote === "string" ? norm(quote) : "";
  if (q.length < 8) return false;
  // A short excerpt inside a longer quote counts only when it names its own benefit (not a bare "S$50,000").
  const holds = (o: ChatRow) => {
    const e = norm(o.source.excerpt ?? "");
    return e.length >= 8 && (e.includes(q) || (q.includes(e) && nameWords(o.benefit).some((w) => e.split(" ").includes(w))));
  };
  return holds(row) && !rows.some((o) => o.id !== row.id && o.personId === row.personId && holds(o));
}
/** A premium's frequency at the end of a name; with notes in brackets. */
const FREQUENCY = /,\s*(?:monthly|quarterly|half[-\s]?yearly|semi[-\s]?annual(?:ly)?|annual(?:ly)?|yearly|single)\s*$/i;
const TRAILING_NOTES = /(?:\s*(?:\([^()]*\)|,\s*(?:monthly|quarterly|half[-\s]?yearly|semi[-\s]?annual(?:ly)?|annual(?:ly)?|yearly|single)))+\s*$/i;
/** List numbers a document prints in or before a benefit's name: "2.", "B.", "(a)", "(iii)". */
const LIST_MARKS = /^\s*(?:\d{1,2}|[a-z])\s*[.,]\s+|\(\s*(?:[a-z]|[ivx]{1,4})\s*\)/gi;
/** One benefit printed in two documents: the same name, or the same benefit where only one of them prints a section
 * before it. Two different sections ("Simple Fracture: Wrist", "Compound Fracture: Wrist") are different benefits (TE #103 C4). */
function sameBenefit(a: string, b: string): boolean {
  const x = nameParts(a), y = nameParts(b);
  if (!(x.section === y.section || x.section == null || y.section == null)) return false;
  if (x.core === y.core) return true;
  // A note in brackets that only one document prints after the name ("Arm, Elbow, Wrist or Ribs (Other Fracture)" in the
  // Benefit Summary, "Arm, Elbow, Wrist or Ribs" in the Product Summary, live run 23 Oct after #111, D1; TE #111 C8). Two
  // different notes ("(Full Break)", "(Partial Break)") are different benefits.
  const note = /\([^()]*\)\s*$/;
  const bare = (t: string) => nameParts(t.replace(/(?:\s*\([^()]*\))+\s*$/, "")).core;
  // The server's own first-year note is not a document's: the first-year premium is not the later one (TE #112 N4).
  if (PERIOD_NOTE.test(a) || PERIOD_NOTE.test(b)) return false;
  return note.test(a) !== note.test(b) && bare(a) === bare(b);
}

const sameFigure = (a: Figure, b: Figure) => (a.kind === "printed" || a.kind === "worked_out") && (b.kind === "printed" || b.kind === "worked_out")
  && Math.abs(a.amount - b.amount) < 0.005 && (a.kind === "printed" ? a.unit : "lump_sum") === (b.kind === "printed" ? b.unit : "lump_sum");

/** The stay rule a daily row's printed words (its line, the lines that continue it, and its quote) give, or null when the
 * checks cannot work one out: no money figure other than the daily rate and a yearly cap in its own currency, and no other cap word. A
 * stay is never worked out past an overall limit ("S$100 a day, max 30 days, overall limit S$2,000", Critic R108-1). */
function dailyRateRule(row: ChatRow, household: Household): StayRule | null {
  if (row.figure.kind !== "printed") return null;
  const found = locateQuote(household, row.source.excerpt, row.docIndex);
  const page = found && household.documents[found.docIndex].pages.find((p) => p.page === found.page);
  if (!found || !page) return null;
  // The same reading the checks work a stay out from (readStayRule): the row and every line under it, non-benefit fields
  // left out (stayBlock); one waiting period in a read form, one most days (a year of cover may be its period) and at
  // most one yearly cap in the row's own currency. A limit, aggregate, day rule or condition anywhere else below the row
  // gives no total (Critic P392, TE #392, R4 H2-C).
  return readStayRule(page.text, found.offset, found.excerpt, row.figure.amount, household.members.map((m) => m.name), documentOwnWords(household.documents[found.docIndex]));
}

/** Words that make a limit one shared by the insurer's other policies on the same life, not one policy's own: "this Policy
 * and all Policies We have issued", "all policies issued covering the same Life Assured", "across all policies", "combined
 * with any other policy". Closed list; anything else is read as the policy's own limit, as before. */
/** Other policies of the insurer, as a group: "all (other) policies", "every (other) policy", "any other policy". A lone
 * "any policy" or "this policy" is the policy itself (Critic on #523, round 2). */
const OTHER_POLICIES = String.raw`(?:all\s+(?:other\s+)?(?:policies|plans|certificates|contracts)|every\s+(?:other\s+)?(?:policy|plan|certificate|contract)|any\s+other\s+(?:polic(?:y|ies)|plans?|certificates?|contracts?))`;
/** The word before the group that puts the figure under the other policies too: "under / for / across / in respect of all
 * policies ...". Any other link ("in addition to", "regardless of", "separate from") keeps the limit the policy's own
 * (Critic on #523, round 3). */
const UNDER = String.raw`(?:under|for|across|in\s+respect\s+of|from)\s+`;
const ACROSS_POLICIES = new RegExp([
  String.raw`\b(?:this|the)\s+(?:polic(?:y|ies)|plans?|certificates?|contracts?)\s+(?:and|or|together\s+with)\s+${OTHER_POLICIES}\b`,
  String.raw`\b${UNDER}${OTHER_POLICIES}\s+(?:(?:that|which)\s+)?(?:we|the\s+(?:company|insurer))\s+(?:have\s+|has\s+)?issued\b`,
  String.raw`\b${UNDER}${OTHER_POLICIES}\s+(?:in\s+force\s+)?(?:issued\s+)?(?:(?:by|with)\s+(?:us|the\s+(?:company|insurer))\s+)?(?:covering|on|for|in\s+respect\s+of)\s+the\s+(?:same\s+(?:life|person|insured)|life\s+of)`,
  String.raw`\b${UNDER}${OTHER_POLICIES}\s+(?:in\s+force\s+)?(?:issued\s+by|with)\s+(?:us|the\s+(?:company|insurer))\b`,
  String.raw`\bacross\s+(?:all|every|any\s+other)\s+(?:(?:of\s+)?(?:our|the\s+insurer'?s|its)\s+)?(?:polic(?:y|ies)|plans?)\b`,
].join("|"), "i");
/** "all Kestrel policies ...": an insurer's or brand's name between "all" and "policies", in capitals as printed. */
const ALL_NAMED_POLICIES = /\b(?:[Uu]nder|[Ff]or|[Aa]cross|[Ii]n\s+respect\s+of)\s+(?:[Aa]ll|[Ee]very)\s+(?:[Oo]ther\s+)?(?:[A-Z][\w&'-]*\s+){1,3}(?:[Pp]olicies|[Pp]lans|[Cc]ertificates|[Cc]ontracts)\s+(?:in\s+force\s+)?(?:(?:issued\s+by|with)\s+(?:us|the\s+(?:[Cc]ompany|[Ii]nsurer))|(?:issued\s+)?on\s+the\s+(?:life\s+of|same\s+life))\b/;
/** Words that make a sentence about other policies something other than a shared limit: an exclusion, an offset or a
 * condition ("No benefit is payable if a claim has been paid under any other policy", "less any amount paid under any other
 * policy", "not combined with any other policy"). */
const NOT_SHARED_LIMIT = /\b(?:in\s+addition\s+to|irrespective\s+of|regardless\s+of|separate(?:ly)?\s+from|independent(?:ly)?\s+of|apart\s+from|may\s+also\s+pay|no\s+benefits?|not\s+(?:be\s+)?(?:payable|paid|combined)|less\s+(?:any|the)|minus|deduct\w*|reduced\s+by|offset|if\s+(?:a|any)\s+claim\s+(?:has\s+been|is|was)\s+(?:paid|made|admitted))\b/i;
/** Words that make a sentence a limit on what is paid. */
/** The other policies as the sentence's subject, at its start: "All Kestrel policies on the same life ...", "In total, all
 * plans issued by the Company ...", "This policy and all other policies we have issued on the same life ...". */
const SUBJECT_POLICIES = /^\s*(?:(?:[Ii]n\s+total|[Oo]verall|[Ii]n\s+aggregate),?\s+)?(?:(?:[Tt]his|[Tt]he)\s+(?:[Pp]olicy|[Pp]lan|[Cc]ertificate|[Cc]ontract)\s+(?:and|together\s+with)\s+)?(?:[Aa]ll|[Ee]very)\s+(?:other\s+)?(?:[A-Z][\w&'-]*\s+){0,3}(?:policies|plans|certificates|contracts|Policies|Plans|Certificates|Contracts)\b/;
/** A limit on all the policies together, said after them. */
const JOINT_LIMIT = /\b(?:(?:shall|will|must|does|do|is|are)\s+not\s+exceed|not\s+exceed(?:ing)?|no\s+more\s+than|not\s+more\s+than|limited\s+to|capped\s+at|in\s+total|together|combined|in\s+aggregate|aggregate)\b/i;
/** Words that give each policy its own limit. */
const OWN_LIMIT_WORDS = /\b(?:this\s+(?:policy|plan|one|certificate|contract)|separate(?:ly)?|independent(?:ly)?|each|own)\b/i;
/** Words after a figure that make it each policy's own. */
const PER_POLICY_AFTER = /\b(?:for\s+each|each|per\s+(?:policy|plan|certificate|contract)|own)\b/i;
const LIMIT_WORDS = /\b(?:no\s+more\s+than|not\s+more\s+than|most|maximum|max\.|not\s+exceed|exceed|limit(?:ed|s)?|in\s+total|total|aggregate\w*|up\s+to|capped)\b/i;
export const SHARED_POLICIES_WORDS = "the most the insurer pays for these claims under this and all its other policies on the same person together, not this policy's own cover";
/** Whether a row's printed words say its limit is shared with the insurer's other policies on the same life (ACROSS_POLICIES). */
export function acrossPolicies(row: Pick<ChatRow, "source" | "figure">): boolean {
  if (row.figure.kind !== "printed") return false;
  const amount = row.figure.amount;
  // Only the sentence of the row's own words that prints the row's own figure counts: another clause of the excerpt, the
  // row's name or its conditions about other policies say nothing about this figure (Critic on #523, NEW-HIGH).
  const text = row.source.excerpt.replace(/\s+/g, " ");
  // A ";" parts clauses whatever follows it ("... are separate; the most this policy pays is ...", Critic on #523, round 6).
  const sentences = text.split(/(?<=\.)\s+(?=[A-Z("“])|;\s*/);
  // The row's figure is the sentence's only money figure: a sentence that also prints another sum ("benefit of S$500,000,
  // provided that the total under this and all other policies shall not exceed S$3,000,000") is not about one figure.
  // Order (Critic on #523, round 4): a limit word and the other-policies group both come before the figure, in its sentence
  // ("The most ... under this Policy and all Policies ... shall not exceed S$1,050,000"; "All Kestrel policies on the same life
  // are limited to S$..."). Words about other policies after the figure ("S$100,000, plus whatever is paid under any other
  // policy", "regardless of ...") never make it shared.
  return sentences.some((t) => {
    const figs = anyMoneyFigures(t);
    if (!figs.length || figs.some((f) => Math.abs(f.value - amount) >= 0.005)) return false;
    const pre = t.slice(0, Math.min(...figs.map((f) => f.index)));
    const last = figs.reduce((a, b) => (b.index > a.index ? b : a));
    // "... is S$500,000 for each Policy": a limit per policy, never joint (TE on #523).
    if (PER_POLICY_AFTER.test(t.slice(last.index + last.length))) return false;
    if (!LIMIT_WORDS.test(pre) || NOT_SHARED_LIMIT.test(pre)) return false;
    // Between the policies and the figure, nothing that gives each policy its own limit ("separate", "each", "this policy").
    const apart = (between: string) => OWN_LIMIT_WORDS.test(between);
    // The policies as the subject: only a limit on all of them together ("shall not exceed", "no more than", "limited to",
    // "in total") counts (Critic on #523, round 6).
    const subject = SUBJECT_POLICIES.exec(pre);
    if (subject) { const between = pre.slice(subject[0].length); return JOINT_LIMIT.test(between) && !apart(between); }
    // Otherwise the limit word comes first too: "The most ... under this Policy and all Policies ...". A clause about other
    // policies that opens the sentence ("Even if you claim under any other policy we have issued, the most we pay is ...")
    // sets this policy apart from them (Critic on #523, round 5).
    const group = [ACROSS_POLICIES.exec(pre), ALL_NAMED_POLICIES.exec(pre)].filter((m): m is RegExpExecArray => !!m);
    if (!group.length) return false;
    const first = group.reduce((a, b) => (b.index < a.index ? b : a));
    return LIMIT_WORDS.test(pre.slice(0, first.index)) && !apart(pre.slice(first.index + first[0].length));
  });
}

/** What a row is, in the server's words only: its benefit and cover, whom it is for, how it is paid, and whether it is
 * a projection. The model's own sentence is not used for an amount, so a figure is never labelled as another benefit. */
export function rowLabel(row: ChatRow, labels?: Map<string, string>, names?: (row: ChatRow) => string): string {
  const f = row.figure;
  const cover = labels?.get(fullCover(row)) ?? fullCover(row);
  // A daily row's first paid day and most days are part of what it pays, so its card always says them (stress run 23 Oct,
  // S008, S016: "S$30 per day" shown without "from day 11").
  const daily = `paid per day${row.fromDay != null && row.fromDay > 1 ? `, from day ${row.fromDay} of the stay` : ""}${row.maxDays != null ? `, for at most ${row.maxDays} days` : ""}`;
  const how = f.kind === "printed" ? (f.unit === "per_day" ? daily : f.unit === "per_period" ? (/\s/.test(f.period ?? "") ? `paid ${periodWords(f.period)}` : `paid per ${(f.period ?? "period").replace("_", " ")}`) : f.unit === "up_to" ? (row.lesserOf && !/%/.test(row.besideAmount ?? "") ? "the cost, up to this limit, whichever is less" : "up to this limit") : null)
    : f.kind === "value" ? `a value${f.asOf ? ` as of ${f.asOf}` : ", date not printed"}`
    : f.kind === "projected" ? `projected, not guaranteed${f.asOf ? ` (${f.asOf})` : ""}`
    // A worked-out figure's card shows how it is worked out ("25% of S$5,000") on its own line, so the label does not. A
    // capped one is given as its printed cap, with no such line, so its label says what the cap limits.
    : f.kind === "worked_out" && f.capped && row.percent != null ? `${row.percent}% of ${row.percentOf === "sum_insured" ? "the sum insured" : "the figure its table prints"}, up to this limit` : null;
  // A table's row letter or number ("J, ", "D. ") is the document's layout, not the benefit's name.
  // A figure its quote prints "per child (up to 2 children)" is that, never a sum for the family (release-set H10).
  const per = f.kind === "printed" && f.unit !== "per_day" && f.unit !== "per_period" ? perUnit(row.source.excerpt, f.amount) : null;
  // A limit its words say is shared with the insurer's other policies on the same life ("under this Policy and all Policies We
  // have issued covering the same Life Assured shall not exceed S$1,050,000") is never this policy's own cover: its card says
  // so, in place of "up to this limit" (launch checklist C2, release-candidate run 17 Nov).
  const shared = f.kind === "printed" && f.unit !== "per_day" && f.unit !== "per_period" && acrossPolicies(row);
  const said = row.youPay ? "the part you pay" : shared ? SHARED_POLICIES_WORDS : how;
  // A cover's own line is named by the cover ("DOUBLE CRITICAL COVER"): the bracket does not say that name again, only what
  // else it holds ("DOUBLE CRITICAL COVER (plan AIA PRO LIFETIME PROTECTOR - MAX)", not "DOUBLE CRITICAL COVER (DOUBLE
  // CRITICAL COVER, plan ...)"; live 15 Dec).
  const name = names ? names(row) : row.benefit;
  const first = cover.split(", ")[0];
  // Also when the row's name holds the cover's name as whole words ("Accident Assist Sum Assured" under "Accident Assist",
  // "Instalment Premium - Comprehensive Critical Illness Benefit"; live 15 Dec).
  // A hyphen joins words ("Non-Rider benefit" does not hold "Rider"; TE #864 LOW).
  const holds = (n: string, c: string) => { const a = n.trim().toLowerCase(), b = c.trim().toLowerCase(); return !!b && (a === b || new RegExp(`(?:^|[^\\p{L}\\p{N}-])${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^\\p{L}\\p{N}-])`, "u").test(a)); };
  // Held but not equal: only when the name holds no other cover's name of the household, so two different covers' rows
  // never share a card's words ("Hospital Cash Benefit" under "Hospital" and under "Hospital Cash"; TE #864 D1). Without
  // the household's labels, only an equal name.
  const exact = name.trim().toLowerCase() === first.trim().toLowerCase();
  const others = labels ? [...new Set([...labels.values()].map((l) => l.split(", ")[0]))].filter((o) => o.trim().toLowerCase() !== first.trim().toLowerCase()) : null;
  const rest = exact || (others && holds(name, first) && !others.some((o) => holds(name, o))) ? cover.slice(first.length).replace(/^,\s*/, "") : cover;
  return `${name}${rest ? ` (${rest})` : ""}${row.qualifier ? `, ${qualifierText(row.qualifier)} only` : ""}${said ? `: ${said}` : ""}${per && !shared ? `${said ? "," : ":"} ${per}` : ""}.`;
}

/** A row whose printed figure is paid per child ("S$5,000 per child (up to 2 children)"). */
const perChild = (row: ChatRow) => row.figure.kind === "printed" && /^per\s+(?:dependant\s+|dependent\s+|eligible\s+)?(?:child(?:ren)?|dependants?|dependents?)\b/i.test(perUnit(row.source.excerpt, row.figure.amount) ?? "");
/** What a printed figure is counted per, as its quote prints it right after the figure: "S$5,000 per child (up to 2
 * children)" gives "per child (up to 2 children)". Null when nothing follows. */
function perUnit(excerpt: string, amount: number): string | null {
  for (const m of excerpt.matchAll(new RegExp(String.raw`${MONEY_SIGN}?\s?(\d[\d,]*(?:\.\d+)?)\s*(?:each\s+)?(per\s+(?:child|children|person|insured(?:\s+person)?|life|member|dependant|family|claim|visit|trip|event|accident|incident|injury|bone|fracture|policy\s+year|year|disability|confinement|admission)\b(?:\s*\((?:up\s+to|maximum|max\.?|subject\s+to)[^)]{1,40}\))?(?:,?\s*subject\s+to\s+a\s+maximum\s+of\s+\w+\s+\w+)?)`, "gi")))
    if (Math.abs(Number(m[1].replace(/,/g, "")) - amount) < 0.005) return m[2].replace(/\s+/g, " ").trim();
  return null;
}

/** A word before a number that makes it an identifier, not money: "Plan 300", "Policy No. 1234567", "Certificate 000123". */
const ID_BEFORE = /(?:\b(?:no|nos|number|plan|option|policy|certificate|cert|scheme|section|ward|class|part|clause|schedule|version|ref|reference|code|id|tier|level)\.?|#)\s*:?\s*$/i;
const NUMBER_WORD = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred|thousand|million|billion)\b/i;

/** A name states money when it prints a currency figure ("S$1,000,000", "$500"), a figure grouped in thousands
 * ("1,000,000", "1 000 000", "1.000.000"), a size word ("1 million", "5k"), dollars with a number ("one million dollars"),
 * a rate ("200 per day", "200/day"), a limit or sum ("up to 5000", "of 600000", "Sum insured: 300000") or a bare figure of
 * five or more digits ("Accidental death 200000"). A benefit's own name also states money with any other bare number of
 * 100 or more ("Room & Board 300"), unless it counts days, visits or claims (Critic R94, TE #96). Products and covers are
 * often named with a number ("Shield 360", "Smart Life 100", "MER 1500"), so for them, and for plans, a bare number needs
 * one of those money cues. A number is a name's own when it is glued to letters or signs ("G000123", "SG-2026-001234"),
 * starts with 0, is a year, or follows a word that numbers things ("Plan 300", "Policy No. 1234567"). */
export function nameStatesMoney(name: string, role: "benefit" | "product" | "plan" = "benefit"): boolean {
  const t = (name ?? "").normalize("NFKC");
  if (moneyFiguresIn(t).length || /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/.test(t) || /\b\d{1,3}(?:\.\d{3}){2,}\b/.test(t) || /(?<![\w.,/-])\d{1,3}(?: \d{3})+(?![\w.,/-])/.test(t)) return true;
  if (/\d(?:[\d,.]*\d)?\s*(?:k|m|mn|mil|million|thousand|grand|bn|billion|lakhs?|crores?)\b/i.test(t)) return true;
  if (/\b(?:dollars?|SGD|USD|lakhs?|crores?)\b/i.test(t) && (/\d/.test(t) || NUMBER_WORD.test(t))) return true;
  if (/\d{2,}\s*(?:per|\/|a|an|each)\s*(?:day|night|visit|week|month|year|annum|trip|accident|event)\b/i.test(t)) return true;
  if (role === "plan") return false;
  if (/\b(?:up\s+to|limit|max(?:imum)?|of|sum\s+(?:insured|assured)|benefit\s+amount|lump\s+sum|payable)\s*:?\s*\d{2,}/i.test(t)) return true;
  for (const m of t.matchAll(/(?<![\w.,/-])\d+(?:\.\d+)?(?![\w,/-]|\.\d)/g)) {
    if (!(Number(m[0]) >= 100) || /^0\d/.test(m[0]) || /^(?:19|20)\d\d$/.test(m[0]) || ID_BEFORE.test(t.slice(0, m.index))) continue;
    // A count of days, visits or claims is not money ("Benefit 365 days").
    if (/^\s*(?:-\s*)?(?:calendar\s+)?(?:days?|nights?|weeks?|months?|years?|hours?|visits?|sessions?|claims?|times|treatments?|km|kilometres?|miles?|%)\b/i.test(t.slice(m.index! + m[0].length))) continue;
    if (role === "benefit" || m[0].replace(/\.\d+$/, "").length >= 5) return true;
  }
  return false;
}

/** A condition's words as compared between a card and a point: case, spacing and closing punctuation aside, nothing else. */
const conditionWords = (x: string) => x.toLowerCase().replace(/\s+/g, " ").replace(/[\s.;,:]+$/, "").trim();
/** Each "<benefit> also depends on this: <condition>" point whose condition, word for word, every card it is said for
 * already shows among its own conditions, is left out: the checks can keep a condition on the card (by moving the card to
 * the line of the document that prints it) that the row step had said apart, and the household would read it twice (live
 * run 25 Oct). A point is kept while any card it belongs to is not shown or does not show those same words: a condition is
 * never lost. */
export function dropConditionsOnCards<T extends { kind: string; text: string; amount?: unknown; personName?: string | null; conditions?: string[] }>(statements: T[], report: RowReport): T[] {
  const points = report.conditionPoints ?? [], cards = report.cards ?? {};
  if (!points.length) return statements;
  return statements.filter((s) => {
    if (s.amount || s.kind !== "fact") return true;
    const point = points.find((p) => p.text === s.text);
    if (!point) return true;
    const want = conditionWords(point.condition);
    return !point.rows.every((id) => {
      const card = cards[id];
      if (!card) return false;
      const shown = statements.filter((x) => x.amount && x.text === card.text && (x.personName ?? null) === card.person);
      return shown.length > 0 && shown.every((x) => (x.conditions ?? []).some((c) => conditionWords(c) === want));
    });
  });
}

/** Applied to the checked answer: an amount whose statement is not exactly one of the server's labels lost its label to
 * the checks (or was never labelled), so its amount is refused. One exception: what a stay the household described could
 * pay under a labelled daily row (the checks' own "For a 12-day stay ..." card, release-set B3, H4), kept only when every
 * row with that label was read with the same most days and first paid day the checks found printed. A reading with no
 * most days passes only when the printed most days stand on a line of their own below the row, with nothing else left
 * there (readStayRule mostBelow: "Maximum days\t10 days per hospital stay", TE-ACC-20261116). */
export function keepLabelledAmounts<T extends { id?: string; amount?: unknown; text: string; basis?: string | null }>(statements: T[], report: RowReport): { kept: T[]; refused: T[] } {
  const labels = new Set(report.labels);
  const stayOf = (st: T) => {
    if (!st.id?.endsWith("-stay")) return false;
    const parent = statements.find((s) => s.id === st.id!.slice(0, -"-stay".length));
    const rule = /paid from day (\d+), for at most (\d+) days/.exec(st.basis ?? "");
    const rows = parent && labels.has(parent.text) ? report.days?.[parent.text] ?? [] : [];
    return !!rule && rows.length > 0 && rows.every((r) => r.alone && (r.maxDays === Number(rule[2]) || (r.maxDays == null && r.mostBelow === true)) && (r.fromDay == null || r.fromDay === Number(rule[1])));
  };
  // What a number of children could pay under a labelled per-child row (the checks' own "For 2 children ..." card,
  // overnight run 23 Oct, N023): kept only when the row's label prints the same per-child words and the same most children,
  // and the amount is that many times the row's own.
  const countOf = (st: T) => {
    if (!st.id?.endsWith("-count")) return false;
    const parent = statements.find((s) => s.id === st.id!.slice(0, -"-count".length));
    const rule = /^(.+?) (per (?:dependant |dependent |eligible )?(?:child(?:ren)?|dependants?|dependents?))(?:, for at most (\d+) child(?:ren)?)? \((\d+) × (.+?)\), for the children you described$/.exec(st.basis ?? "");
    if (!rule || !parent || !labels.has(parent.text) || !parent.amount || !parent.text.toLowerCase().includes(rule[2])) return false;
    const most = rule[3] != null ? Number(rule[3]) : null, times = Number(rule[4]);
    const said = /\(?(?:up\s+to|subject\s+to\s+a\s+maximum\s+of|a\s+maximum\s+of|maximum\s+of|max(?:imum)?\.?(?:\s+of)?)\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:dependant\s+|dependent\s+|eligible\s+)?(?:child(?:ren)?|dependants?|dependents?)/i.exec(parent.text);
    const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    const printed = said ? (/^\d+$/.test(said[1]) ? Number(said[1]) : WORDS.indexOf(said[1].toLowerCase())) : null;
    if (printed !== most || (most != null && times > most)) return false;
    const figure = (x: unknown) => { const t = (x as { text?: unknown } | null)?.text; const m = typeof t === "string" ? /(\d[\d,]*(?:\.\d+)?)\s*$/.exec(t) : null; return m ? Number(m[1].replace(/,/g, "")) : NaN; };
    const sign = (x: unknown) => String((x as { text?: unknown }).text ?? "").replace(/[\d,.\s]+$/, "");
    return rule[5] === (parent.amount as { text?: unknown }).text && sign(st.amount) === sign(parent.amount)
      && Math.abs(figure(st.amount) - times * figure(parent.amount)) < 0.005;
  };
  // A bill the household gave, set against a labelled row's printed limit (the checks' own "The $800 bill you gave is above the
  // S$100 limit"): kept only beside that very card, with its person and its limit. It was refused for every row of the table, so
  // no household with a read schedule was ever told (chat loop probe, 26 Dec).
  const billOf = (st: T) => {
    if (!st.id?.endsWith("-bill")) return false;
    const parent = statements.find((s) => s.id === st.id!.slice(0, -"-bill".length)), limit = (x: T) => String((x.amount as { text?: unknown } | null)?.text ?? "").replace(/^Up to /, "");
    const person = (x: T) => (x as { personName?: string | null }).personName ?? null;
    return !!parent?.amount && labels.has(parent.text) && !!limit(st) && limit(st) === limit(parent) && person(st) === person(parent) && (st.basis ?? "").includes(`set against the ${limit(parent)} limit printed in the document`);
  };
  const refused = statements.filter((st) => st.amount && !labels.has(st.text) && !stayOf(st) && !countOf(st) && !billOf(st));
  return { kept: statements.filter((st) => !refused.includes(st)), refused };
}

/** Applied last: an amount the row step dropped or refused never reached verifyAnswer, so its "left out an amount" note
 * is added here (in place of the weaker "left out a point"), and the household always hears that an amount was left out. */
export function noteLeftOutAmounts<T extends { id: string; kind: string; text: string }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  // An amount the answer itself says does not fit the event is not one the documents fail to print: no note for it.
  const left = report.dropped.filter((d) => !d.notFit);
  if (!left.length) return statements;
  // An amount whose row is printed for several people without saying whose is printed: the household hears where, once
  // for each place, never that it could not be found.
  const notes = [...new Set(left.flatMap((d) => d.withheld ? [d.withheld.note] : []))].filter((n) => !statements.some((s) => s.text === n));
  const missing = left.some((d) => !d.withheld) && !statements.some((s) => s.id === "left-out-amount");
  if (!notes.length && !missing) return statements;
  return [...statements.filter((s) => !(s.id === "left-out-fact" && s.text === LEFT_OUT_FACT)), ...notes.map((n, i) => make(`withheld-amount-${i + 1}`, n)),
    ...(missing ? [make("left-out-amount", LEFT_OUT_AMOUNT)] : [])];
}

/** A row's kind of cover: its benefit's own name first ("Coverage against 10 early critical illnesses"), else its cover's
 * and product's ("Early Crisis Cover Provider" under a critical illness plan). "other" when neither says. */
function rowKind(r: ChatRow): string {
  const own = kindOfName(r.benefit).id;
  return own !== "other" ? own : coverSheet(r.product ?? "", r.cover ?? "").card;
}
/** In an answer about an event: for each person with a card, the covers of the same kind as one of that person's cards that
 * hold a figure in the table but that the answer never mentions (no statement names any of the cover's rows, none is ruled
 * out, and none is carded). Not premiums, not covers marked not in force or ended. Live 14 Dec: the same two-person
 * critical illness question showed a S$300,000 early critical illness cover in one answer and left it out of the next two. */
/** `lapsed`: instead, the covers of that kind whose own schedule row marks them not in force, with the status as printed:
 * left out of the answer on purpose, they are named so a lapsed cover is never silently missing (live re-score 15 Dec: an
 * accidental death question left out a "Manual Lapse" accident rider without a word). */
/** `unweighed`: rows the answer pointed at but that were ruled out without being weighed for the event; pointing at them
 * does not count as mentioning their cover. */
export function alsoInDocuments(rows: ChatRow[], statements: Record<string, unknown>[] | undefined, carded: Set<string>, ruled: Set<string>, lapsed = false, unweighed: Set<string> = new Set(), docProducts: (string | null | undefined)[] = [], docIds: string[] = []): { cover: string; people: string[]; status?: string }[] {
  const list = (statements ?? []).filter((x) => x && typeof x === "object");
  if (!list.some((x) => x.kind === "amount" && typeof x.eventFit === "string" && x.eventFit !== "no_event")) return [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  // A statement's row field may hold one id, several ("R981, R982") or a list (TE #814 LOW 1).
  const rowIds = (x: Record<string, unknown>) => (Array.isArray(x.row) ? x.row : [x.row]).flatMap((v) => typeof v === "string" ? v.split(/[\s,;]+/) : [])
    .map((v) => v.trim().toUpperCase()).filter(Boolean);
  // An amount statement pointing at several rows is shown only as the cards it gives (carded) or the rows it rules out
  // (ruled): those rows count through them, never by its pointing or words (TE #886 D1: one statement for "Accident Guard
  // and Group Personal Accident" carded one cover and hid the other). One pointing at one row is that row's card, ruling
  // or fact, as before.
  const shown = (x: Record<string, unknown>) => x.kind !== "amount" || rowIds(x).length <= 1;
  const named = new Set(list.filter(shown).flatMap(rowIds).filter((id) => !unweighed.has(id)));
  // A cover is "mentioned" when any of its rows for that person is named, ruled out or carded.
  const coverOf = (r: ChatRow) => `${baseName(r.person)}|${r.coverKey}`;
  // A premium row says what the cover costs, not what it pays, so naming it does not count (TE #846 LOW).
  const mentioned = new Set([...named, ...ruled, ...carded].flatMap((id) => { const r = byId.get(id); return r && !r.premium ? [coverOf(r)] : []; }));
  // A cover's kind: its row's own, else the first any of its rows for that person gives ("LIVING CARE PLUS" with a
  // "Sum Assured" row beside "Coverage against 10 early critical illnesses"; TE #808 MED).
  const coverKinds = new Map<string, string>();
  for (const r of rows) { const k = rowKind(r); if (k !== "other" && !coverKinds.has(coverOf(r))) coverKinds.set(coverOf(r), k); }
  const kindOf = (r: ChatRow) => { const k = rowKind(r); return k !== "other" ? k : coverKinds.get(coverOf(r)) ?? "other"; };
  // A cover the answer names in its words, with no row, was considered too (TE #808 LOW).
  // Each person's words: the statements about that person and those about no one (TE #810 MED: one person's Early Crisis
  // Cover named in the answer is not the other person's).
  // A statement that points at a row is that row's person's, whatever person the model gave it (live 14 Dec: one spouse's
  // "GROUP LIVING CARE" card, given with no person, counted as said for the other spouse too, whose own cover then went
  // unnamed).
  // Several rows: the statement is each of those rows' people's.
  const peopleOf = (x: Record<string, unknown>): string[] | null => { const own = rowIds(x).flatMap((id) => { const r = byId.get(id); return r ? [baseName(r.person)] : []; }); return own.length ? own : null; };
  // A statement about a premium row only (its ids all premium rows) says what a cover costs, not what it pays: its words do
  // not count the cover as considered either (TE #851 LOW: "Your EARLY CRISIS COVER annual premium is S$300.").
  const premiumOnly = (x: Record<string, unknown>) => { const ids = rowIds(x).map((id) => byId.get(id)).filter((r): r is ChatRow => !!r); return ids.length > 0 && ids.every((r) => r.premium); };
  // Nor do the words of a statement pointing at any row ruled out unweighed: that statement is not shown as written (TE #886
  // D1: one statement for "Accident Guard and Group Personal Accident").
  const unweighedOnly = (x: Record<string, unknown>) => !shown(x) || rowIds(x).some((id) => unweighed.has(id));
  const saidFor = (who: string) => list.filter((x) => !premiumOnly(x) && !unweighedOnly(x)).filter((x) => { const own = peopleOf(x); if (own) return own.includes(who); const p = x.person; return typeof p !== "string" || !p.trim() || baseName(p) === who; })
    .map((x) => [x.text, x.fullText].filter((t) => typeof t === "string").join(" ")).join(" ").toLowerCase();
  const kinds = new Map<string, Set<string>>();
  for (const id of carded) {
    const r = byId.get(id);
    if (!r || r.premium) continue;
    const k = kindOf(r);
    if (k === "other") continue;
    const who = baseName(r.person);
    if (!kinds.has(who)) kinds.set(who, new Set());
    kinds.get(who)!.add(k);
  }
  // A row ruled out unweighed was pointed at for this very event: its kind is the event's kind for its person, as a card's
  // is, so that person's other covers of the kind are named too, never only the one pointed at (TE2 #890).
  for (const id of unweighed) {
    const r = byId.get(id);
    if (!r || r.premium) continue;
    const k = kindOf(r);
    if (k === "other") continue;
    const who = baseName(r.person);
    if (!kinds.has(who)) kinds.set(who, new Set());
    kinds.get(who)!.add(k);
  }
  // For each cover name, the household's longer cover names that hold it as whole words ("living care plus" for "living care").
  const allNames = [...new Set(rows.map((r) => (r.cover || r.product || "").trim().toLowerCase()).filter(Boolean))];
  const longerNames = new Map(allNames.map((n) => [n, allNames.filter((m) => m !== n && m.length > n.length && namedIn(n, m, true))]));
  const out = new Map<string, string[]>();
  const spelling = new Map<string, string>();
  for (const r of rows) {
    const who = baseName(r.person);
    if (r.premium || (lapsed ? !r.notInForce : r.notInForce) || r.coverEnded || mentioned.has(coverOf(r))
      // A row ruled out unweighed was pointed at for this very event, so it needs no card of its kind beside it (TE2 #887:
      // a person's only accident cover, said to be on a list it does not have, went unnamed).
      || !(unweighed.has(r.id) || kinds.get(who)?.has(kindOf(r)))) continue;
    // A waiver rider pays the premiums, never the event's benefit (Critic #808 LOW 3).
    if (/\bwaiv/i.test(`${r.cover} ${r.benefit}`)) continue;
    if (r.figure.kind !== "printed" && r.figure.kind !== "worked_out") continue;
    // Never a figure in the note: any number in a cover's own name is taken out, with its sign and a k/m (TE #808, #810 LOW);
    // a code glued to letters ("PW9", "EJ7") stays, so the cover can still be asked for by name (Critic #810 LOW).
    // Matched on the name as printed ("Gold 65" said is not "Gold 70"), with any longer cover name of the household's that
    // holds it taken out first ("LIVING CARE PLUS" said is not "LIVING CARE"; TE #810 MED-LOW).
    const raw = (r.cover || r.product || "").trim();
    // A cover whose own name is only generic words that its product's name holds ("Business" of "Business Single Trip") is
    // named by the product: the note names a policy a person can find, never only a word of it (live pass 23 Dec).
    // The row's product, else its document's own product name (a travel cover read as plan "Business" of product "Travel
    // insurance", on a schedule titled "Business Single Trip": live recheck 23 Dec of #1250).
    // A row read from a wording or table that names no product is placed under a cover read from another document (the
    // person's schedule): that document's product name names it too (live recheck 23 Dec of #1254: the travel wording's
    // "Business" column rows, under Desmond's "Business" cover of his "Business Single Trip" schedule).
    const coverDoc = r.coverSource ? docIds.indexOf(r.coverSource.documentId) : -1;
    const fuller = readablePolicyName(raw) ? undefined : [r.product, coverDoc >= 0 ? docProducts[coverDoc] : null, docProducts[r.docIndex]].map((x) => (x ?? "").trim())
      .find((x) => readablePolicyName(x) && namedIn(raw, x.toLowerCase(), true));
    const name = coverDisplayName(fuller ?? raw);
    if (!name) continue;
    let text = saidFor(who);
    for (const longer of longerNames.get(raw.toLowerCase()) ?? []) text = text.split(longer).join(" ");
    if (namedIn(raw, text)) continue;
    // A lapsed cover the answer already says has the status its schedule prints, in a plain statement that names it by a
    // word of its own names, is not said again (live 15 Dec: "Charmaine's PruFlexiCash accident cover is marked Manual
    // Lapse" above the note naming the same rider). The printed status itself, never any lapse word: "the policy is
    // terminated once the benefit is paid" or "if premiums are not paid, the plan lapses" says nothing about this cover's
    // schedule (TE #881 D1).
    // When another lapsed cover of the same product could be named in this note for this person, the product's words name
    // neither, so only the cover's and plan's own words count (Critic #881 LOW: two "Manual Lapse" riders of one plan).
    // Nor any word the other cover's names share with this one's. Any other lapsed cover of the product counts, whatever its
    // kind: "the ZenSure accident cover is marked Manual Lapse" never clears the critical illness rider (TE #884 D1).
    const twins = lapsed ? rows.filter((o) => o !== r && o.notInForce && baseName(o.person) === who && o.product === r.product && o.coverKey !== r.coverKey) : [];
    const shared = new Set(twins.length ? [{ cover: null, product: r.product, plan: null }, ...twins].flatMap((o) => ownWords(o as never)).map((w) => w.toLowerCase()) : []);
    if (lapsed && saysStatus(text, statusWords(r.notInForce!), ownWords(r).filter((w) => !shared.has(w.toLowerCase())))) continue;
    // Lapsed: one entry per cover and status as printed, so one person's status is never said for another (TE #872 D1).
    const status = lapsed ? statusWords(r.notInForce!) : "";
    // One cover printed in two documents in other capitals ("Group Personal Accident", "GROUP PERSONAL ACCIDENT") is one
    // entry, with the first spelling met (TE2 #890 LOW).
    const spelt = lapsed ? `${name}\u0000${status}` : name;
    const key = spelling.get(spelt.toLowerCase()) ?? (spelling.set(spelt.toLowerCase(), spelt), spelt);
    const people = out.get(key) ?? [];
    if (!people.includes(who)) people.push(who);
    out.set(key, people);
  }
  return [...out.entries()].map(([key, people]) => { const [cover, status] = key.split("\u0000"); return { cover, people, ...(lapsed ? { status: status ?? "" } : {}) }; });
}
/** A printed status as said in a note: its dates kept ("Lapsed 01/03/2024"), any other figure never ("Surrendered -
 * S$1,200 paid" is said as no status at all; TE #872 D2). */
export function statusWords(status: string): string {
  const s = status.replace(/\s+/g, " ").trim();
  const noDates = s.replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{1,4}\b|\b\d{1,2}[ -](?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?[ -,]*\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}\b/gi, " ");
  // Nor a status with a currency in it, whatever its digits look like ("Terminated - SGD 12.30.10"; TE #872 LOW).
  return /\d/.test(noDates) || new RegExp(MONEY_SIGN, "i").test(s) ? "" : s;
}
/** An opening sentence that only says the documents list the fracture amount differently, and nothing else (chat.ts,
 * settled fracture kind): "The two Singlife documents list the fracture amount differently." */
// Case-sensitive: an insurer's name words must start with a capital, so a lowercase qualifier ("Abroad the documents",
// "overseas policies") is never taken for one (Critic on #1267). The sentence's own first word may be capitalised.
const APART_SUBJECT = String.raw`(?:(?:[Tt]he|[Yy]our|[Bb]oth|[Tt]hese|[Tt]hose|[Tt]wo|[Aa]ll|two|both)\s+){0,2}(?:(?:\p{Lu}[\p{L}&'.-]*|and|&)\s+){0,3}(?:[Dd]ocuments?|[Pp]olicies|[Pp]olicy|[Ii]nsurers?|[Ss]chedules?|[Ss]ummaries)`;
const LISTS_APART = new RegExp(String.raw`^(?:${APART_SUBJECT}|[Tt]hey)\s+(?:list|lists|listed|print|prints|printed|show|shows|shown|state|states|stated|give|gives)\s+(?:the\s+|their\s+|its\s+)?(?:fracture\s+)?(?:amounts?|figures?|benefits?)(?:\s+for\s+(?:the\s+|a\s+)?fractures?)?\s+(?:differently|as\s+different\s+(?:amounts?|figures?))(?:\s+to\s+each\s+other)?\s*[.!]?$`, "u");
const AMOUNTS_DIFFER = new RegExp(String.raw`^${APART_SUBJECT}['\u2019]?\s+(?:fracture\s+)?(?:amounts?|figures?)\s+differ(?:\s+from\s+each\s+other)?\s*[.!]?$`, "u");
/** The end of the reason a row is ruled out when the model placed it on a list it does not have. */
const NOT_A_LIST = " does not pay from a list of conditions";
/** A cover's name as shown in a note: any number taken out, with its sign and a k/m, so no figure is ever shown (TE #808,
 * #810 LOW); a code glued to letters ("PW9", "EJ7") stays (Critic #810 LOW). Empty when no letter is left. */
export function coverDisplayName(raw: string): string {
  const name = raw.trim().replace(new RegExp(`(?:${MONEY_SIGN}\\s?\\d[\\d,.]*|(?<![\\p{L}\\d])\\d[\\d,.]*(?:st|nd|rd|th)?)(?:\\s?(?:k|m|mil|million|thousand)(?![\\p{L}\\d]))?`, "giu"), " ")
    .replace(/[-_/]+(?=\s|$)/g, " ").replace(/(?:^|\s)[-_/]+/g, " ").replace(/\s+/g, " ").trim();
  return /\p{L}/u.test(name) ? name : "";
}
/** Whether one sentence of `text` says the cover is MARKED with its printed `status`, for a cover named by one of
 * `words`: the status's own words right after a word that reports a marking ("is marked Manual Lapse", "shows",
 * "listed as", "status"), a name word in the same sentence, and no condition or negation anywhere in that sentence. A
 * sentence that only uses the status's word as a verb ("is terminated upon payment of the benefit") says nothing about
 * this cover's schedule (TE #881 D1, D2). */
const STATUS_IF = /\b(?:if|once|after|would|could|unless|when|whenever|until|whether|should|may|might)\b/i;
/** What may follow a reported status: a preposition, a joining word, or a figure of a date. */
const STATUS_AFTER = "on|at|since|from|under|per|according|so|which|because|\\d+|jan\\w*|feb\\w*|mar\\w*|apr\\w*|may|jun\\w*|jul\\w*|aug\\w*|sep\\w*|oct\\w*|nov\\w*|dec\\w*";
/** Words that report a status as marked on a schedule, right before it ("is marked Manual Lapse"). */
const MARKED_AS = ["marked", "marked as", "shown as", "shows", "showing", "listed as", "status", "status is", "status of", "says", "reads"];
const NEGATION = /\b(?:not|no|nothing|never|none|neither|nor)\b|n['\u2019]t\b/i;
export function saysStatus(text: string, status: string, words: string[]): boolean {
  if (!status || !words.length) return false;
  const want = status.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
  return text.split(/(?<=[.!?;:])\s+|\n+/).some((sentence) => {
    const flat = ` ${sentence.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim()} `;
    // The status ends its phrase: after it, the sentence ends, a clause breaks, or a preposition or a date follows ("is
    // marked Manual Lapse, so", "listed as Terminated on its schedule"); never a word it describes ("shows terminated
    // benefits in grey", "reads cancelled policies get a refund"; TE #881 LOW).
    const frame = MARKED_AS.find((f) => new RegExp(` ${f} ${want} (?:$|(?:${STATUS_AFTER}) )`).test(flat));
    if (!frame || STATUS_IF.test(flat) || !words.some((w) => namedIn(w, sentence, true))) return false;
    // No negation before the status, nor in its own clause after it ("is marked Manual Lapse, which does not apply");
    // a later clause may ("…, so it is not counted here").
    const at = flat.indexOf(` ${frame} ${want} `), status = sentence.toLowerCase().search(new RegExp(want.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^\\p{L}\\d]+"), "u"));
    const clause = status >= 0 ? sentence.slice(status).split(/[,;:(\u2013\u2014]|\s-\s/)[0] : "";
    return !NEGATION.test(flat.slice(0, at)) && !NEGATION.test(clause);
  });
}
/** Words for a product's edition, shared by many products ("7th Series"). */
const EDITION_WORDS = /^(?:series|edition|version|issue|revised|enhanced|premier|max|plus|cover|policy)$/i;
/** The words of a row's own cover, product and plan names that name it and nothing else: no figure, no generic word, at
 * least four letters ("PruFlexiCash" of "PruFlexiCash Protection Plus (7th Series) (EJ7)"). */
function ownWords(r: Pick<ChatRow, "cover" | "product" | "plan">): string[] {
  return [...new Set([r.cover, r.product, r.plan].filter((x): x is string => !!x).flatMap((n) => n.split(/[^\p{L}\d]+/u))
    .filter((w) => w.length >= 4 && !/\d/.test(w) && !GENERIC_COVER_WORDS.has(w.toLowerCase()) && !EDITION_WORDS.test(w)))];
}
/** Words any cover may be called by: a name of only these is never taken as said ("Take care", "a critical illness"). */
const GENERIC_COVER_WORDS = new Set(("critical illness illnesses care cover coverage plan plus benefit benefits life health insurance protection sum assured insured "
  + "basic rider group term accident accidental hospital medical early major the of and for with").split(" "));
/** A cover's whole name, as words on word boundaries, in the answer's words; a name of generic words only never counts. */
function namedIn(name: string, text: string, anyWords = false): boolean {
  const words = name.toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean);
  if (!words.length || (!anyWords && words.every((w) => GENERIC_COVER_WORDS.has(w)))) return false;
  return new RegExp(`(?<![\\p{L}\\d])${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^\\p{L}\\d]+")}(?![\\p{L}\\d])`, "u").test(text);
}
const andList = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
export const alsoInNote = (items: { cover: string; people: string[] }[]) =>
  `Also in your documents, not part of this answer: ${items.slice(0, items.length > 5 ? 4 : 5).map((x) => `${x.cover} (${andList(x.people)})`).join("; ")}${items.length > 5 ? `; and ${items.length - 4} more` : ""}. Ask about it by name to see what it pays and whether it applies.`;
/** The note naming covers of the event's kind that their own schedule marks not in force (alsoInDocuments, lapsed). */
export const lapsedOfKindNote = (items: { cover: string; people: string[]; status: string }[]) =>
  `Not counted in this answer, because its own schedule shows it as no longer in force: ${items.slice(0, items.length > 5 ? 4 : 5).map((x) => `${x.cover} (${andList(x.people)}${x.status ? `; the schedule says \u201c${x.status}\u201d` : ""})`).join("; ")}${items.length > 5 ? `; and ${items.length - 4} more` : ""}. The insurer confirms whether it is still in force.`;
export function noteLapsedOfKind<T extends { id: string; kind: string; text: string }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  if (!report.lapsedOfKind?.length) return statements;
  const text = lapsedOfKindNote(report.lapsedOfKind);
  return statements.some((s) => s.text === text) ? statements : [...statements, make("lapsed-of-kind", text)];
}
/** One note at the end naming the covers the answer left out (alsoInDocuments). */
export function noteAlsoInDocuments<T extends { id: string; kind: string; text: string }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  if (!report.alsoIn?.length) return statements;
  const text = alsoInNote(report.alsoIn);
  return statements.some((s) => s.text === text) ? statements : [...statements, make("also-in-documents", text)];
}

/** The note under a card for a list cover whose list the pages shown do not print: the amount is what the cover pays if
 * the event is on its list, and the insurer confirms that. Missing wording is never an exclusion, and never a promise
 * (live check 13 Dec: an early-stage cancer question left out a S$50,000 early crisis cover and a S$100,000 critical
 * illness cover because the pages shown did not list the illnesses). */
export const listNotShownNote = (label: string) => `${label.replace(/[.\s]+$/, "")}: paid only for the conditions on this cover's own list, which the pages shown do not print. If this is one of them, it pays the amount above; the insurer confirms whether it is.`;
/** The note for a cover left out because the event falls inside its dated waiting period. */
export function waitingHiddenNote(name: string, person: string, days: number, from: string, ends: string, may = false): string {
  return `${name} (${person}): left out of this answer because its ${days}-day waiting period runs from ${from} to ${ends}, and an event within that period ${may ? "may not be" : "is not"} paid. If the event's date is after ${ends}, give the date and ask again; the insurer confirms.`;
}
/** One note for each cover left out because the event falls inside its dated waiting period (live 14 Dec: a S$300,000
 * critical illness cover was left out of a told-event answer whose own words named the plan but never said why). */
/** Words that only say what a waiting-period note says: that a period of days runs from a start to an end, and an event
 * inside it is not paid. A point whose every word is one of these, the note's own numbers, the left-out cover's or
 * person's names, or a word of the question, adds nothing to the note. */
const WAITING_STOCK = new Set(("the a an its it this that these those plan plans policy policies cover covers benefit benefits waiting period periods day days "
  + "counted count counts from start started starts starting date dated issue issued of for so runs run running to until till before then after ends end ended "
  + "ending is are was were be being been will would can cannot not no nothing paid pay pays payable payment claim claims made make diagnosed diagnosis event "
  + "events within during inside any because due covered and which there").split(" "));
export function noteWaitingHidden<T extends { id: string; kind: string; text: string; amount?: unknown }>(statements: T[], report: RowReport, make: (id: string, text: string) => T, asked = ""): T[] {
  const had = new Set(statements.map((s) => s.text));
  const hidden = report.waitingHidden ?? [];
  const add = hidden.map((w) => waitingHiddenNote(w.name, w.person, w.days, w.from, w.ends, w.may)).filter((t) => !had.has(t));
  // A point of the model's that only says what a note says is said once, by the note (DC, 16 Dec: no line twice; live "Is
  // Desmond covered for cancer?" gave the same 90 days to 17/01/2027 in a point and again in the note under it). Only a
  // point with no amount that names a note's end date and has nothing left once that note's numbers, its cover's and
  // person's names, the stock words above and the question's own words are taken out. Any other word (accidents,
  // reinstatement, excluded, another person, "only") keeps it (TE2 #930).
  const words = (t: string) => t.toLowerCase().replace(/[\u2019']s\b/g, "").match(/[a-z]+/g) ?? [];
  const askedWords = new Set(words(asked));
  const restatesNote = (s: T) => !s.amount && /\bwaiting\b/i.test(s.text) && hidden.some((w) => {
    if (!s.text.includes(w.ends)) return false;
    if (!(s.text.match(/\d+(?:[\/.-]\d+)*/g) ?? []).every((n) => n === String(w.days) || n === w.from || n === w.ends)) return false;
    const own = new Set([...words(w.name), ...words(w.person)]);
    return words(s.text.replace(/\d+(?:[\/.-]\d+)*/g, " ")).every((x) => WAITING_STOCK.has(x) || own.has(x) || askedWords.has(x));
  });
  const kept = add.length ? statements.filter((s) => !restatesNote(s)) : statements;
  return add.length ? [...kept, ...[...new Set(add)].map((t, i) => make(`waiting-hidden-${i + 1}`, t))] : statements;
}
/** Under each card kept inside a dated waiting period (no date given for the event), the day that period ends. */
export function noteWaitingUndated<T extends { id: string; kind: string; text: string; amount?: unknown; personName?: string | null }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  const left = [...(report.waitingUndated ?? [])];
  if (!left.length) return statements;
  const had = new Set(statements.map((s) => s.text));
  const out: T[] = [];
  let n = 0;
  for (const s of statements) {
    out.push(s);
    if (!s.amount) continue;
    const at = left.findIndex((x) => x.label === s.text && x.person === baseName(s.personName ?? ""));
    if (at < 0) continue;
    const w = left.splice(at, 1)[0], text = waitingUndatedNote(w.name, w.days, w.from, w.ends);
    if (!had.has(text)) { out.push(make(`waiting-undated-${++n}`, text)); had.add(text); }
  }
  return out;
}

export function noteListNotShown<T extends { id: string; kind: string; text: string; amount?: unknown; personName?: string | null }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  // One note for each such card, found by its label and its person: two people's cards share a label, and only the one
  // given as "list_not_shown" gets the note (Critic #741 MED 2).
  const left = [...(report.listNotShown ?? [])];
  if (!left.length) return statements;
  const had = new Set(statements.map((s) => s.text));
  const out: T[] = [];
  let n = 0;
  for (const s of statements) {
    out.push(s);
    if (!s.amount) continue;
    const at = left.findIndex((x) => x.label === s.text && x.person === baseName(s.personName ?? ""));
    if (at < 0) continue;
    const text = listNotShownNote(left[at].name);
    left.splice(at, 1);
    if (!had.has(text)) out.push(make(`list-not-shown-${++n}`, text));
  }
  return out;
}

/** A row that names only a sum insured or assured, once the cover's, product's and plan's own names are taken out: the
 * cover line's "Sum insured", or a schedule row "PruFlexiCash Protection Plus Sum Assured" (live 14 Dec: after a re-read
 * the same figure came back under that name and lost its note). */
function sumOnly(r: ChatRow): boolean {
  // Every word of the cover's, product's and plan's names is taken out, so a row naming only part of the plan ("Protection
  // Plus Sum Assured" under "PruFlexiCash Protection Plus", TE #758) is the same bare sum. A word naming an event stays
  // unless the plan's own name holds it, and then the plan's kind decides (bareSum).
  // Both sides are cut into pieces the same way (letters and digits), so "Max-Plus", "O'Brien" or "Smart & Safe" in the row
  // matches the same name (TE #766 HIGH); a word goes only when every piece of it is one of the names' pieces.
  const pieces = (w: string) => w.toLowerCase().split(/[^\p{L}\d]+/u).filter(Boolean);
  const own = new Set(pieces([r.cover, r.product ?? "", r.plan ?? ""].join(" ")).filter((w) => !/^(?:sum|amount|insured|assured)$/.test(w)));
  const bare = (words: string[]) => /^(?:basic\s+|plan\s+)?(?:sum|amount)\s+(?:insured|assured)(?:\s*\(\s*\))?(?:,\s*dated\b.*)?$/i
    .test(words.filter((w) => !pieces(w).every((x) => own.has(x))).join(" ").replace(/\s+/g, " ").trim());
  const words = benefitName(r.benefit).split(/\s+/).filter(Boolean);
  // A name holding "Sum" or "Assured" ("Assured Saver") never gives those words to `own`, so the row repeating the whole
  // name ("Assured Saver Sum Assured") is also tried with that whole run of words taken out first (TE #766 LOW).
  const named = [r.cover, r.product ?? "", r.plan ?? ""].map(pieces).filter((n) => n.length).map((n) => {
    for (let i = 0; i < words.length; i++) {
      const got: string[] = [];
      let j = i;
      while (j < words.length && got.length < n.length) got.push(...pieces(words[j++]));
      if (got.length === n.length && got.every((x, k) => x === n[k])) return [...words.slice(0, i), ...words.slice(j)];
    }
    return null;
  }).filter((w): w is string[] => !!w);
  return bare(words) || named.some(bare);
}
/** A sum insured row (sumOnly) whose cover, product and plan name no kind of event: it says what the plan is
 * written for, never what it pays on. A cover named for its event ("Life", "Critical illness") is not one. */
function bareSum(r: ChatRow): boolean {
  if (r.premium || !sumOnly(r)) return false;
  // The section and qualifier count too: a "Sum Assured" row under the section "Death Benefit" is named for death (Critic #758).
  const kind = kindOfName([r.cover, r.product ?? "", r.plan ?? "", r.section ?? "", r.qualifier ?? ""].join(" ")).id;
  return kind === "other";
}
export const bareSumNote = (name: string, person?: string) => `${name.replace(/[.\s]+$/, "")}${person ? ` for ${person}` : ""}: this is the sum insured the schedule prints for the plan. The pages shown do not say what it is paid for, so it may not be the amount you asked about.`;
/** Each bare sum insured card (bareSum) gets a note saying what the figure is, when the answer is about an event: the model
 * gave the card for one, or one of its own statements says the person's documents do not print what was asked. A figure
 * the plan is written for is never shown as if it were an event's payout, and never left out (it is printed). */
export function noteBareSums<T extends { id: string; kind: string; text: string; amount?: unknown; personName?: string | null }>(statements: T[], report: RowReport, make: (id: string, text: string) => T): T[] {
  const left = [...(report.bareSums ?? [])];
  if (!left.length) return statements;
  const notFound = (person: string) => statements.some((s) => s.kind === "not_found" && !s.amount && (!s.personName || baseName(s.personName) === person));
  // Two people's cards can share a label ("Sum insured (Guard Plan)"): each gets its own note, naming its person (TE #752).
  const people = new Set(left.map((x) => x.person)).size > 1;
  const had = new Set(statements.map((s) => s.text));
  const out: T[] = [];
  let n = 0;
  for (const s of statements) {
    out.push(s);
    if (!s.amount) continue;
    const at = left.findIndex((x) => x.label === s.text && x.person === baseName(s.personName ?? ""));
    if (at < 0) continue;
    const x = left.splice(at, 1)[0];
    if (x.listed || (!x.event && !notFound(x.person))) continue;
    const text = bareSumNote(x.name, people ? s.personName ?? x.person : undefined);
    if (!had.has(text)) { out.push(make(`bare-sum-${++n}`, text)); had.add(text); }
  }
  return out;
}

/** What a row brings to a multiple the model names (lib/benefit-table/multiplier.ts noteMultiple): its own words (benefit
 * and quote), its section, its printed maximum, and the benefit names of the person's other rows (W4). */
function multipleFacts(row: ChatRow, rows: readonly ChatRow[]): RowFacts {
  const cap = row.figure.kind === "worked_out" && row.figure.capped ? row.figure.amount
    : row.capSource ? (moneyFiguresIn(row.capSource.excerpt).find((m) => row.base == null || Math.abs(m.value - row.base) >= 0.005)?.value ?? null) : null;
  const others = [...new Set(rows.filter((o) => o.personId === row.personId && !sameBenefit(o.benefit, row.benefit)).map((o) => benefitName(o.benefit)))].join("\n");
  // Every other benefit read from the same document, whoever's row (gate round 10: a note's case naming one is that
  // benefit's, "hospital cash for a compound fracture is paid at double").
  // Read from the document's reading too (READ_NAMES), so a fixed-amount row a family schedule shows for no one counts.
  const docNames = [...new Set([...rows.filter((o) => o.docIndex === row.docIndex).map((o) => o.benefit), ...(READ_NAMES.get(row) ?? [])]
    .filter((b) => !sameBenefit(b, row.benefit)).map((b) => benefitName(b)))].join("\n");
  const perDay = row.figure.kind === "printed" && row.figure.unit === "per_day";
  return { own: `${row.benefit}\n${row.source.excerpt}`, section: row.section ?? null, cap, others, docNames, perDay };
}

/** A percentage row worked out on the person's own printed sum insured (not a corrected one), with where that sum is. */
const sumInsuredShare = (row: ChatRow) => row.figure.kind === "worked_out" && row.percentOf === "sum_insured" && row.percent != null && row.percent > 0
  && row.base != null && !row.baseCorrected && !!row.baseSource && row.baseDocIndex != null && !!row.figure.currency;
/** The pointers the chat's checks need to show a percentage row's amount (lib/simple-chat/verify.ts serverFigureChecked): the
 * row's percentage, the person's own sum insured line and the row's printed maximum. The checks find each in the stored pages
 * and work the amount out again; nothing here is shown as it is. Null for any other row, or when the row's maximum cannot
 * be read as one figure. */
export function serverFigureOf(row: ChatRow, st: Record<string, unknown>, household: Household, times: Multiplier | null = null, facts: RowFacts | null = null): ServerFigure | null {
  if (!sumInsuredShare(row) || row.figure.kind !== "worked_out" || typeof st.quote !== "string") return null;
  const currency = row.figure.currency!;
  let cap: ServerFigure["cap"] = null;
  if (row.capSource) {
    const capDoc = household.documents.findIndex((d) => d.policyId === row.capSource!.documentId);
    const values = [...new Set(moneyFiguresIn(row.capSource.excerpt).filter((m) => m.currency === currency && Math.abs(m.value - row.base!) >= 0.005).map((m) => m.value))];
    const value = row.figure.capped ? row.figure.amount : values.length === 1 ? values[0] : null;
    if (capDoc < 0 || value == null) return null;
    cap = { value, docIndex: capDoc, page: row.capSource.page, quote: row.capSource.excerpt };
  }
  // A row whose own conditions print money other than its own cap, or limit words with no figure ("No more than S$1,000 is
  // paid for any one fracture"; "a reduced amount applies") is never given this way: the worked-out share could be more
  // than it pays. A note that repeats the row's own cap ("still subject to the GBP 1,500 maximum") is the same limit.
  // The row's own child share ("For an insured child under 18, limited to 25% of the Sum Insured") is the share itself, never
  // a cap on it (lib/benefit-table/child-limit.ts); the chat's checks read it again from the row's line.
  if (row.childLimit && !row.childLimit.status) return null;
  for (const c of row.conditions.map((x) => withoutChildLimit(x, row.childLimit)).filter((x) => x.trim())) {
    const figs = moneyFiguresIn(c);
    if (figs.some((f) => !cap || f.currency !== currency || Math.abs(f.value - cap.value) >= 0.005)) return null;
    // The multiple's own condition saying the same maximum still applies ("subject to the same limit") is that cap.
    if (!figs.length && times && c === times.condition && times.keepsCap) continue;
    if (!figs.length && (statesMoney(c) || CAP_WORDS.test(c) || /\b(?:no\s+more\s+than|not\s+more\s+than|at\s+most|limit|reduc)/i.test(c))) return null;
  }
  // A named note's multiple, said beside the single amount as a condition (the card's figure is still the row's own): the
  // share of the sum times the multiple, never past the printed maximum; above it only when the condition keeps that
  // maximum (otherwise whether the maximum is multiplied too is not said: null, and the card is as before). The condition
  // must be printed in the row's own document, where the checks read the multiple again.
  let multiple: ServerFigure["times"] = null;
  if (times) {
    if (!facts) return null;
    const worked = Math.round(row.base! * row.percent! * times.times) / 100;
    if ((cap && worked > cap.value + 0.005 && !times.keepsCap) || (!cap && row.figure.capped)) return null;
    // A fraction of a share already above the maximum: of the share or of what is paid is not said (gate round 9).
    if (times.times < 1 && (row.figure.capped || (cap && row.base! * row.percent! / 100 > cap.value + 0.005))) return null;
    const at = locateQuote(household, times.condition, row.docIndex);
    if (!at || at.docIndex !== row.docIndex) return null;
    multiple = { times: times.times, docIndex: at.docIndex, page: at.page, quote: times.condition, own: facts.own, section: facts.section, others: facts.others ?? "",
      docNames: facts.docNames ?? "", perDay: !!facts.perDay };
  }
  return { text: String(st.text), person: baseName(row.person), quote: st.quote, percent: row.percent!, currency, value: row.figure.amount,
    row: { docIndex: row.docIndex, page: row.source.page, quote: row.source.excerpt },
    base: { value: row.base!, docIndex: row.baseDocIndex!, quote: row.baseSource!.excerpt }, cap, benefit: row.benefit, times: multiple,
    ...(row.childLimit ? { child: { percent: row.childLimit.percent, belowAge: row.childLimit.belowAge, own: row.childLimit.own,
      status: row.childLimit.status!, days: row.childLimit.days, benefit: row.benefit, section: row.section ?? null, others: row.childLimit.others ?? [], sums: row.childLimit.sums ?? [] } } : {}),
    ...(row.childNote?.adult ? { adult: { days: row.childNote.days, age: row.childNote.age } } : {}) };
}

/** One row as a statement the simple chat's checks understand: the figure as printed with the row's own words, or the
 * percentage with the base it is worked out on and the words that print that base. */
function statementFromRow(row: ChatRow, raw: Record<string, unknown>, labels: Map<string, string>, names?: (row: ChatRow) => string): Record<string, unknown> | null {
  const f = row.figure;
  const said = rowLabel(row, labels, names);
  const base = { ...raw, text: said, person: baseName(row.person), document: documentId(row.docIndex), quote: row.source.excerpt, amount: null, percentOf: null };
  if (f.kind === "none") return null;
  if (f.kind !== "worked_out") return { ...base, amount: money(f.amount, f.currency) };
  // Capped: the amount is the printed cap, checked against the words that print it.
  if (f.capped) return row.capSource ? { ...base, quote: row.capSource.excerpt, amount: money(f.amount, f.currency) } : null;
  if (row.percent == null || row.base == null) return null;
  // A sum insured the household corrected is not printed anywhere, so the checks cannot find it: the row is given as its
  // printed percentage, with where the amount is shown.
  if (row.baseCorrected)
    return { ...base, kind: "fact", text: `${said.replace(/\.$/, "")}: ${row.percent}% of the sum insured you corrected on the Coverage page, which shows the amount.`, alternativeGroup: null, perDay: null, ofBill: null };
  const own = row.baseSource && row.baseSource.page === row.source.page && row.baseSource.documentId === row.source.documentId;
  return { ...base, percentOf: { percent: row.percent, baseAmount: money(row.base, f.currency),
    baseDocument: own || row.baseDocIndex == null ? null : documentId(row.baseDocIndex), baseQuote: own || !row.baseSource ? null : row.baseSource.excerpt } };
}

/** A sentence of the model's own words that shuts a person out of a cover by ownership ("they belong to Alex, not
 * Jamie", "only Alex has it", "Alex's alone") while the answer's cards, or that person's own table rows for the
 * same benefit, show they have it (live run 22 Oct, C5). Such a sentence is a wrong-person statement even without an
 * amount, so it is left out. A sentence that names a kind of cover the person has no row for ("Jamie is not covered by
 * the travel policy") is kept. */
export const PERSON_OVERRULED = "a sentence said a person does not have a cover their own rows show";
const NOT_COVER_WORD = new Set(["benefit"]);
export function dropPeopleShutOut<T extends { kind: string; text: string; fullText?: string; amount?: unknown; personName?: string | null }>(
  answer: { summary: string; bottomLine?: string | null; statements?: T[] }, rows: ChatRow[], household: Household, labels: readonly string[]): string[] {
  const people = household.members.map((m) => baseName(m.name));
  const words = (n: string) => n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
  // The words that name each person and no one else ("wei", "ming", "ling").
  const own = new Map(people.map((p) => [p, words(p).filter((w) => !people.some((o) => o !== p && words(o).includes(w)))]));
  const alt = (p: string) => own.get(p)!.length ? `(?:${own.get(p)!.join("|")})` : null;
  const statements = answer.statements ?? [];
  const cards = statements.filter((s) => s.amount);
  // The rows behind the cards: the row whose server label a card reads.
  const labelled = new Set(labels);
  // Each row's label is worked out once: before, both name tables were rebuilt for every row and card, which took
  // seconds on a household with hundreds of rows (live 14 Dec: 4.1 s of a 4-amount answer's checks).
  const coverNames = coverLabels(rows), benefitNamesOf = benefitNames(rows);
  const cardTexts = new Set(cards.map((c) => c.text).filter((t) => labelled.has(t)));
  const carded = cardTexts.size ? rows.filter((r) => cardTexts.has(rowLabel(r, coverNames, benefitNamesOf))) : [];
  const rowText = (r: ChatRow) => [r.product, r.cover, r.plan, r.benefit].join(" ").toLowerCase();
  // Y is shut out of a cover the answer itself shows is Y's: a card of Y's, or Y's own row for a carded benefit, of the
  // kind the sentence names. A card of Y's for another cover says nothing about it ("Only Alex has the Term Life
  // policy" beside her accident card, while her term life is a group policy, TE #104 S4).
  // The product and cover names' own words ("savemore", "shield"), so a sentence naming a policy is held to that policy.
  const GENERIC = new Set(["group", "scheme", "plan", "cover", "policy", "benefit", "benefits", "insurance", "with"]);
  const productWords = new Set(rows.flatMap((r) => `${r.product} ${r.cover}`.toLowerCase().split(/[^a-z]+/)).filter((w) => w.length >= 4 && !GENERIC.has(w)));
  const has = (p: string, sentence: string) => {
    const kinds = [...sentence.toLowerCase().matchAll(new RegExp(COVER_KIND.source, "gi"))].map((m) => m[0]).filter((w) => !NOT_COVER_WORD.has(w))
      .concat(sentence.toLowerCase().split(/[^a-z]+/).filter((w) => productWords.has(w)));
    const named = (r: ChatRow) => kinds.every((k) => rowText(r).includes(k));
    if (carded.some((r) => baseName(r.person) === p && named(r))) return true;
    if (!kinds.length && cards.some((c) => c.personName && baseName(c.personName) === p)) return true;
    return carded.some((r) => baseName(r.person) !== p && rows.some((o) => baseName(o.person) === p && named(o) && fullCover(o) === fullCover(r) && sameBenefit(o.benefit, r.benefit)));
  };
  // Only ownership or exclusivity is read ("belongs to Alex, not Jamie", "Alex's alone", "only Alex has it"). A
  // sentence that gives a reason or a condition ("Tan does not get the ambulance benefit, because no ambulance was used") is
  // never left out (Critic R131-1).
  const REASON = /\b(?:because|unless|if|until|since|without|provided|as\s+long\s+as|only\s+when|so\s+long\s+as|due\s+to)\b/i;
  const OWNED = /\b(?:belong\w*|held\s+by|holds?|owns?|owned)\b|\w's(?:,|\s+(?:alone|only|cover|policy|policies)\b)/i;
  const shutOut = (sentence: string): boolean => !REASON.test(sentence) && people.some((y) => {
    const Y = alt(y);
    if (!Y) return false;
    const notY = OWNED.test(sentence) && new RegExp(String.raw`\b(?:not|but\s+not|rather\s+than|instead\s+of)\s+(?:to\s+|by\s+)?${Y}\b`, "i").test(sentence);
    const others = people.filter((x) => x !== y && alt(x) && new RegExp(String.raw`\b(?:only|solely|exclusively)\s+(?:[a-z]+\s+){0,3}?${alt(x)}(?:\s+[a-z]+){0,3}?(?:'s)?\s+(?:has|have|holds?|owns?|is\s+covered|are\s+covered)\b|\b${alt(x)}'s\s+alone\b|\b${alt(x)}'s\s+(?:[a-z]+\s+)?(?:cover|policy|policies|plan|benefit)s?\s+only\s*(?:[.,;:!?)]|$)|\b${alt(x)}\s+alone\s+(?:has|holds?|owns?|is\s+covered)\b|\bbelongs?\s+only\s+to\s+${alt(x)}\b|\bonly\s+(?:belongs?|held)\s+(?:to|by)\s+${alt(x)}\b`, "i").test(sentence));
    const shut = notY || (others.length > 0 && !new RegExp(String.raw`\b${Y}\b`, "i").test(sentence));
    return shut && has(y, sentence);
  });
  const left: string[] = [];
  const keep = (text: string) => sentences(text).filter((x) => { const out = shutOut(x); if (out) left.push(x); return !out; }).join(" ");
  const bottom = keep(answer.bottomLine ?? answer.summary);
  for (const s of [...statements]) {
    if (s.amount || labelled.has(s.text)) continue;
    const text = keep(s.text);
    if (text === s.text) continue;
    if (!text) statements.splice(statements.indexOf(s), 1);
    else { s.text = text; s.fullText = text; }
  }
  if (left.length) {
    const b = bottom || (cards.length ? "Here is what your documents show for each person." : "Here is what your documents say.");
    answer.summary = b;
    if (answer.bottomLine != null) answer.bottomLine = b;
  }
  return left;
}
