/** The benefit table, step 2: each person's table from the checked readings. Pure.
 *
 * A person's covers come only from a personal document that prints their name (lib/benefit-table/check.ts). A benefit
 * section reaches a person only through a link from that section to a cover they hold: proposed by the model
 * (LINKING_PROMPT), shown to the household with its reason, and changed by them. Never a name match or "first cover"
 * join in code. The server then works out each amount from the rows themselves:
 *   a printed amount, limit or daily rate      as printed;
 *   a percentage of a fixed amount              the percentage of the figure printed on the same page;
 *   a percentage of the sum insured             the percentage of THIS person's sum insured for the linked cover;
 *   anything else                               no amount, with the reason.
 *   a fund, cash or maturity value              as printed, with the date it is printed for;
 *   a figure the document calls non-guaranteed, or one from an illustration, is shown only as a projection, never as an
 *   amount the person holds or will be paid.
 * Rows from different documents are never added together; each row stands alone. A cover read from an illustration
 * (a quotation) is not proof that the person holds it. */
import type { ThingInsured } from "./thing-insured";
import { carriesOn } from "./own-words";
import { familyNameCandidates, findFamilyMatchWithKind } from "@/lib/policies/linking";
import { nameKey } from "@/lib/policies/name-dismissals";
import { printedDay, singaporeDay } from "./dates";
import { changesSumOf, type NewSum, type WholeSum } from "./sum-amendment";
import { categoryOfBenefit, PREMIUM, SCHEME_NAME, travelName } from "@/lib/coverage/table-figures";
import { planTypeOf, type PlanType } from "@/lib/coverage/plan-type";
import { shareOf as readShare } from "@/lib/format/share-of";
import { anyMoneyFigures } from "@/lib/format/currency";
import { alsoPrinted } from "./also-printed";
import { payPartUnsaid, payPartWords } from "./pay-part";
import { printedHowOften, printedPerDay, printedPerPerson, printedPerUnit } from "./per-unit";
import { shareBeforeCap } from "./share-words";
import { lineQualifier } from "./line-qualifier";
import { limitPeriodPrinted } from "./check";
import { WORDS_SHARE_WHY, ownShareName } from "./headline";
import { youPayThis } from "./you-pay";
const OWN_SHARE_PERIODS = ["year", "half_year", "quarter", "month", "week"];
import { CAP_WORDS, FIGURE_CHANGE, SHARED_LIMIT, TIED_TO_LIVES, livesTogether, marksIn, namesTheLives, noteMarkOf, numbersIn, bindsToGroup, sharesLimitStrongly, sharesStronglyAmong, withoutOwnShareCap, withoutTravelTogether, type CheckedBenefit, type CheckedCover, type CheckedReading, type Source } from "./check";
import type { CoverType, SectionLink, SectionRef } from "./reading";
import { headingIsLife } from "./life-heading";
import { benefitWords, rowHead } from "./cover-rows";
import { rowSectionCode, rowSectionNumber } from "./section-id";
import { childCase, personStatus, personStatusWhy, provenAdult, statusDays, withoutChildLimit, type ChildLimit, householdLife } from "./child-limit";
import { classTable, roleColumnProblem, roleFitsColumn, type Role } from "./roles";

export type FamilyMember = { id: string; display_name: string; preferred_name?: string | null;
  /** Who the household says this person is on the Family page ("self", "spouse", "child", ...): "self" or "spouse" settles
   * that they are not an insured child when their schedule line prints nothing to say (householdLife). */
  relationship?: string | null;
  /** The date of birth the household entered on the Family page (YYYY-MM-DD), when it did: tells which age group's row of a
   * wording is the person's (tierProblem). */
  date_of_birth?: string | null;
  /** The documents this person is linked to by their own record (policy_members: chosen at upload, ticked in the "who does
   * this cover" picker, or matched when read), and the printed names on a document the household matched to them
   * (policy_detected_people). Used only to tell apart people whose names are the same. */
  documents?: string[]; printedAs?: { documentId: string; name: string }[];
  /** The household's own word on who a printed name is, which wins over any match by name (householdRecord):
   * `chosenAs`, the printed names on a document the household matched to this person by hand; `excludedFrom`, the
   * documents the household took this person off; `notThem`, printed names on a document the household said are no one
   * in the family ("Not in my family"), the same list on every person. */
  chosenAs?: { documentId: string; name: string }[]; excludedFrom?: string[]; notThem?: { documentId: string; name: string }[];
  /** Every printed name stored for a document (policy_detected_people), so a cover's printing of a name is judged
   * against the closest stored one, not only the ones the household answered. */
  namedOn?: { documentId: string; name: string }[] };
/** A cover printed for a name two or more family members share, which neither the document's own links nor a match the
 * household made tells apart: shown with everyone it may be, never dropped and never given to one of them by guess. */
/** `sameName`: every candidate has the printed name itself; false when each only fits part of it ("Wei Jie" and "Wei"). */
export type AmbiguousCover = { cover: CheckedCover; documentId: string; candidates: { id: string; name: string }[]; sameName: boolean };
export type Figure =
  | { kind: "printed"; amount: number; currency: string | null; unit: "lump_sum" | "up_to" | "per_day" | "per_period"; period?: string | null; /** A daily or periodic figure its line prints as the most it pays ("up to S$500 a day"). */ most?: true }
  | { kind: "value"; amount: number; currency: string | null; asOf: string | null }
  | { kind: "projected"; amount: number; currency: string | null; basis: "non_guaranteed" | "illustrated"; asOf: string | null }
  /** capped: the percentage came to more than the most the row pays, so the amount is that printed cap. */
  | { kind: "worked_out"; amount: number; currency: string | null; how: string; capped?: boolean }
  /** share: a percentage row whose amount is not worked out (its maximum was not captured, or the amount it is a share
   * of is not stated with it) still says the share it pays, in the row's own words ("10% of Prevailing Insured Amount").
   * Never an amount: capWords is the maximum exactly as printed, or null; capMissing says a maximum applies but its
   * figure was not captured. held: the sum it is a share of, or its maximum, is printed but the page-image check has not
   * confirmed it yet ("checking") or could not ("confirm"). */
  | { kind: "none"; why: string; share?: { percent: number; of: string; capWords: string | null; capPage: number | null; capMissing: boolean; held?: Held } };
export type Held = { what: "sum_insured" | "cap"; status: "checking" | "confirm" };
export { carriesOn } from "./own-words";
export type TableRow = {
  /** Its own line gives the figure to each insured person (each-person-line.ts), or this one to this person by name (lineLife). */
  eachPerson?: true;
  /** What it covers is a home, a vehicle or a pet that the people on the document share, never one person (thing-insured.ts). */
  thing?: ThingInsured;
  /** Those of its conditions quoted from elsewhere in the document (CheckedBenefit.quoted). */
  quoted?: string[];
  /** The line below carries on this row or caps it ("up to S$500,000"), so the row's own words alone are not all it says. */
  moreBelow?: true;
  personId: string; person: string; coverKey: string; product: string; cover: string; plan: string | null;
  benefit: string; section: string | null; column: string | null; pays: CheckedBenefit["pays"]; figure: Figure;
  fromDay: number | null; maxDays: number | null; conditions: string[]; source: Source; baseSource: Source | null; linkWhy: string;
  /** Who or what the column's figure is for when its heading says so ("child", "per family"): dropped when matching the
   * column to a plan, so it must be shown with the figure and said in any answer (Critic R89-1). */
  qualifier: string | null;
  /** The unit printed straight after the row's own figure ("per disability", "per accident"): what the limit is for
   * (per-unit.ts). Shown beside the figure on Coverage; chat cards already quote the row's own words. Left out when none. */
  perUnit?: string;
  /** What the row's own line prints beside its amount, as printed, when no condition says it (line-qualifier.ts). Shown with the conditions. */
  besideAmount?: string;
  /** The figure is what the household pays, by its own printed words (you-pay.ts): never a benefit paid. */
  youPay?: true;
  /** Where the cover this row was placed under was read: a person can hold two covers of one cover type (two policies of
   * one product, a renewal), so a card shows only the rows placed under its very cover (lib/benefit-table/cover-rows.ts;
   * new-household score round 27: an RM 30,000 policy's card listed the RM 80,000 policy's rows). */
  coverSource?: Source;
  /** For a percentage row: the percentage, the base it was worked out on, and whether that base is the household's
   * correction rather than a printed figure. */
  percent: number | null; base: number | null; baseCorrected: boolean;
  /** What a percentage row's percentage is of: the person's sum insured, or a fixed amount printed with it. */
  percentOf: CheckedBenefit["percentOf"] | null;
  /** Where a percentage row's printed cap is, when it has one. */
  capSource: Source | null;
  /** The row is a limit on what several benefits or policies pay together, never a benefit of its own (check.ts). */
  combinedLimit?: boolean;
  /** The held policy the row was built for, when the person holds several of its cover type (PersonCover.holding). */
  holding?: string;
  /** The last day of the row's cover, as printed, when that cover was for one short term that is over (a single trip):
   * the row is no longer current cover, but it still answers for an event inside that term. */
  coverEnded?: string | null;
  /** The words the row's cover prints on its own schedule row to say it is not in force ("Manual Lapse"; CheckedCover
   * .notInForce). The row stays in view and says so; it is never counted as cover. Unset for a cover in force. */
  notInForce?: string;
  /** A child's share printed in the row's own cell (CheckedBenefit.childLimit), and whether the cover's own line proves the
   * person is that child ("child": `percent` is the child's share), is not ("not_child"), or neither (null: no amount). */
  childLimit?: ChildLimit & { own: number; status: "child" | "not_child" | null; days: number[]; why?: string | null };
  /** The row's page prints other words about an insured child (CheckedBenefit.childNote): worked out only for a person the
   * cover's own line proves is not a child, on every one of `days`. */
  childNote?: { adult: boolean; age: number | null; days: number[] };
  /** The row is the cover's own line as the schedule prints it (check.ts coverLine): its policy wording is not on file. */
  coverLine?: boolean;
  /** For a value printed for an age or policy year (a table of values by year): that age and year as printed, and the
   * yearly rate its column is illustrated at (check.ts valueAt). Life stages places the value by these, never by the label. */
  valueAt?: { age?: number; policyYear?: number; rate?: string };
  /** The row's currency is the household's own setting, applied when shown (household-currency.ts): the card says so. */
  fromSettings?: true;
  /** Other policy years where the same running total is printed again with the same amount (collapseRepeats). */
  repeatedAt?: number[];
  /** Other documents of the same cover that print this very row again, conditions included (foldCopiedRows). */
  alsoPrintedIn?: Source[];
};
/** What the household said about one person's cover: that its sum insured is right, or the figure it should be. */
export type Confirmation = { personId: string; coverKey: string; status: "confirmed" | "corrected"; sumInsured: number | null; updatedAt?: string | null };
export type PersonCover = CheckedCover & { personId: string; coverKey: string;
  /** This person has reached the age from which every benefit of the page pays a share of its printed sum (ageStep), so
   * notionalSum holds that sum and sumInsured is null. */
  agedWords?: string;
  /** Set when the person holds two or more policies of this cover type with different printed policy numbers: this one's
   * own key, so a tile counts each policy (coversOf). Unset otherwise. */
  holding?: string;
  /** Set when another copy of this same cover (same person, cover type and sum) that was not kept prints a policy number
   * this copy does not: every number its copies print, so a reader that must not join two policies sees them all. */
  copyNumbers?: string[];
  /** Every start date the copies of this cover print (the kept one's included), set when it was printed on more than one
   * document: a recent start printed on a copy that was not kept still counts when judging a waiting period (lib/benefit-table/chat.ts coverStart). */
  copyStarts?: string[];
  /** Set when this cover was printed on more than one document: every copy's document and its reading's kind, the kept
   * one included, so a reader asking what documents hold it sees them all, in whatever order they were read. */
  copyDocuments?: { documentId: string; kind: CheckedReading["kind"] | null }[];
  /** The benefits its document prints without saying whose they are (also-printed.ts). */
  alsoPrinted?: string;
  /** What the household pays of a claim itself, quoted, where no row says it (pay-part.ts). */
  payPart?: string;
  /** Earlier schedules of this very policy (same person, cover type and printed policy number, an earlier printed start):
   * named on its card, never counted as a cover, and their rows not shown under it (coversOf, round 27). */
  earlierSchedules?: { documentId: string; document: string; page: number; from: string | null; to: string | null; sumInsured?: number | null; currency?: string | null;
    /** Kept by an endorsement that set a new sum: the schedule's benefits still apply (earlier-schedule.ts words it so). */
    amended?: true }[];
  /** Set when the household confirmed or corrected this cover; `printed` is the sum insured the document prints. */
  confirmation: (Confirmation & { printed: number | null }) | null;
  /** Set when the cover was for one short term that has ended (coverEnded below): its last day, as printed. */
  ended?: string | null;
  /** The period of cover its document prints for the whole document (CheckedReading.periodFrom, periodTo), when printed. */
  documentPeriodFrom?: string | null; documentPeriodTo?: string | null;
  /** What its document is (CheckedReading.kind): a premium is taken for Home only from a personal schedule or certificate. */
  documentKind?: CheckedReading["kind"];
  /** Its document is an amendment setting the policy's sum insured to a new figure (CheckedReading.setsSum). */
  setsSum?: WholeSum;
  /** Its document is an amendment that sets only this death cover's sum (CheckedReading.setsDeath). */
  setsDeath?: NewSum;
  /** Savings or investment, when the cover's name or its document's own words say so (lib/coverage/plan-type.ts). */
  planType?: PlanType | null };
export type BenefitTable = {
  people: { id: string; name: string; covers: PersonCover[]; rows: TableRow[] }[];
  /** Covers printed for someone who is not a family member; `notFamily` when the household said so ("Not in my family"),
   * otherwise no one has chosen who the name is yet. */
  unmatchedCovers: (CheckedCover & { notFamily?: true })[];
  /** Covers printed for a name several family members share, that nothing on record tells apart (AmbiguousCover). */
  ambiguousCovers: AmbiguousCover[];
  /** Covers printed in an illustration (a quotation): not proof the person holds them. */
  illustrationCovers: CheckedCover[];
  /** Sections no cover was linked to, with why: shown to the household, never silently dropped. */
  unlinkedSections: { section: SectionRef; why: string; source: Source | null }[];
  /** Confirmations for a cover the documents no longer show for that person (a re-read changed it): shown to check again. */
  staleConfirmations: Confirmation[];
  /** Links refused by the server's own checks. */
  refusedLinks: { link: SectionLink; why: string }[];
  /** Rows of a linked section shown with no amount for a person because they are printed for a kind of insured person or
   * plan (a family plan, a child, one of several age groups) that the person's own documents do not say they are
   * (tierProblem); each is also on the person's rows, with the reason as its figure's why. */
  notForPerson?: { personId: string; benefit: string; section: string | null; column: string | null; why: string; source: Source }[];
  /** Each row with a figure of its own shown for no one because its document prints the cover for two or more people and
   * the row does not say whose (whoseRows, NOT_TOLD_WHY): the chat says where it is printed instead of that it is missing. */
  notToldRows?: { benefit: string; section: string | null; column: string | null; value: number | null; currency: string | null; source: Source; coverKey?: string }[];
};

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const coverKeyOf = (c: { product: string; cover: string; plan: string | null; riderOf?: string | null }) =>
  [norm(c.product), norm(c.cover), norm(c.plan), ...(c.riderOf ? [norm(c.riderOf)] : [])].join("|");
/** A cover key without the words for the paper its product or cover was printed on: the reader names one policy's documents
 * "X" on one schedule and "X Certificate of Insurance" on the next (TE2 #921, 3 of 3 real uploads). Used only to match a
 * renewal's schedules (coversOf) and to withhold the replaced schedule's rows (assembleTable). */
const PAPER_WORDS = /(?:\s+(?:certificate(?:\s+of\s+(?:insurance|cover(?:age)?))?|policy\s+schedule|schedule(?:\s+of\s+(?:benefits|insurance))?|policy\s+document|contract))+$/;
export const renewalKeyOf = (coverKey: string) => coverKey.split("|").map((part, i) => (i < 2 ? part.replace(PAPER_WORDS, "").trim() : part)).join("|");
/** Two renewal keys name the same product when they are equal, or the product is the other's with words in front ("AIA
 * HealthShield" / "HealthShield"): the reader keeps an insurer or code prefix on one schedule and drops it on the next (TE2
 * #928). The cover must match exactly, unless on both sides it is only the product's own name: "Critical Illness" and "Early
 * Critical Illness" are two covers of one policy (Critic #932). Plan and rider must match exactly. Only used with a matching
 * policy number and consecutive periods, and only when no later schedule matches exactly. */
export function sameRenewalKey(a: string, b: string): boolean {
  if (a === b) return true;
  const x = a.split("|"), y = b.split("|");
  if (x.length !== y.length || x.slice(2).join("|") !== y.slice(2).join("|")) return false;
  const named = (p: string, q: string) => p === q || (!!p && !!q && (p.endsWith(" " + q) || q.endsWith(" " + p)));
  return named(x[0], y[0]) && (x[1] === y[1] || (x[1] === x[0] && y[1] === y[0]));
}
/** An endorsement names itself, not the product ("Maple Endorsement" for the "Maple Critical Illness" schedule), so beside
 * the renewal match its cover counts when it is named exactly as the schedule's, and on neither is only the product's own
 * name; plan and rider must match exactly. Only used with the same person and printed policy number (coversOf, round 43). */
export function sameAmendedCover(a: string, b: string): boolean {
  if (sameRenewalKey(a, b)) return true;
  const x = a.split("|"), y = b.split("|");
  if (x.length !== y.length || x.slice(2).join("|") !== y.slice(2).join("|")) return false;
  return !!x[1] && x[1] === y[1] && x[1] !== x[0] && y[1] !== y[0];
}
/** The key of a replaced schedule's rows: the person, the renewal key and the document (separated by a character no key holds). */
export const earlierKey = (personId: string, coverKey: string, documentId: string) => [personId, renewalKeyOf(coverKey), documentId].join("\u0001");
/** A printed policy number compared by its letters and digits alone, without leading zeros. */
const policyNumberKey = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]+/g, "").replace(/^0+(?=.)/, "");
/** Two printed policy numbers that may be one policy's: the same letters and digits ("MT-104455", "mt104455",
 * "00104455" and "104455"), or one printed as the other with a short suffix after a separator ("104455-01"). A number that
 * only starts with the other ("MT1001", "MT10011") is another policy (TE P152 F3). Unrelated-looking numbers stay apart, and
 * the tiles never add them up. */
export const samePolicyNumber = (a: string, b: string) => {
  if (policyNumberKey(a) === policyNumberKey(b)) return true;
  const suffixed = (long: string, short: string) => { const m = long.trim().match(/^(.*?)[\s\-/.]+([A-Za-z0-9]{1,3})$/); return !!m && policyNumberKey(m[1]) === policyNumberKey(short); };
  return suffixed(a, b) || suffixed(b, a);
};
export const sectionKeyOf = (documentId: string, b: { section: string | null; column: string | null }) => [documentId, norm(b.section), norm(b.column)].join("|");
const cents = (n: number) => Math.round(n * 100) / 100;
const money = (amount: number, currency: string | null) =>
  `${currency === "SGD" ? "S$" : currency ? currency + " " : "$"}${amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Whom a printed name is when several family members share it: the one the household matched this printed name to on
 * this document, else, between people with the very same name, the one of them this document is linked to by their own
 * record. Nobody on record, or several,
 * gives the candidates (never a guess). A name nobody in the family has gives null. */
function sharedNameMatch(name: string, documentId: string, family: FamilyMember[]): { member: FamilyMember } | { candidates: { id: string; name: string }[]; sameName: boolean } | null {
  const { members: candidates, exact } = familyNameCandidates(name, family);
  if (candidates.length < 2) return null;
  const key = nameKey(name);
  const printed = candidates.filter((m) => (m.printedAs ?? []).some((p) => p.documentId === documentId && nameKey(p.name) === key));
  if (printed.length === 1) return { member: printed[0] };
  // A document link decides only between true namesakes. People whose different names each fit part of the printed name
  // ("Wei Jie" and his son "Wei" for "Tan Wei Jie") are never told apart by it: the document may be linked to the son for
  // his own cover while this line is the father's (Critic H1 on #254).
  const linked = exact ? candidates.filter((m) => (m.documents ?? []).includes(documentId)) : [];
  if (linked.length === 1) return { member: linked[0] };
  return { candidates: candidates.map((m) => ({ id: m.id, name: m.display_name })), sameName: exact };
}

/** Who a printed name on a document is by the household's own word, before any match by name: the one person it matched
 * the name to by hand there; "nobody" when it said the name is no one in the family, or took the person the name would
 * match off that document; null when it said nothing, and the name decides as before. A name matched by hand to two
 * people (an older build) decides nothing. */
export function householdRecord(name: string, documentId: string, family: FamilyMember[]): { member: FamilyMember } | "nobody" | null {
  // Every printed name stored for this document, with the household's word on it (chosen for someone, not family, or
  // neither). The cover's own printing of a name can differ from the stored one: "Surname, Given", "Mrs Given Surname",
  // "陈伟明（受保人）". So it is compared as the matcher reads names, by words, and the closest stored name decides.
  type Said = { name: string; who: string | "nobody" | null };
  const said: Said[] = [];
  const seen = new Set<string>();
  const add = (n: string, who: Said["who"]) => { const k = `${nameKey(n)}|${who}`; if (!seen.has(k)) { seen.add(k); said.push({ name: n, who }); } };
  for (const m of family) {
    for (const p of m.chosenAs ?? []) if (p.documentId === documentId) add(p.name, m.id);
    for (const p of m.notThem ?? []) if (p.documentId === documentId) add(p.name, "nobody");
  }
  // The document's other printed names, which the household has said nothing about (a name it answered is listed once).
  const answered = new Set(said.map((x) => nameKey(x.name)));
  for (const m of family) for (const p of m.namedOn ?? []) if (p.documentId === documentId && !answered.has(nameKey(p.name))) add(p.name, null);
  const printed = nameWords(name);
  const closeness = (stored: string): number => {
    if (nameKey(stored) === nameKey(name)) return 3;
    const own = nameWords(stored);
    if (!own.length || !printed.length) return 0;
    if ([...own].sort().join(" ") === [...printed].sort().join(" ")) return 2;
    // Every word of the stored name is printed, and every other printed word is a title or a role word ("Sra.",
    // "(Life Assured)", "（受保人）"), never another name word: a fuller name with another name word is not the shorter stored one.
    const extra = printed.filter((w) => !own.includes(w));
    return own.every((w) => printed.includes(w)) && extra.every((w) => NOT_NAME_WORDS.has(w)) ? 1 : 0;
  };
  const scored = said.map((s) => ({ ...s, score: closeness(s.name) })).filter((s) => s.score > 0);
  const best = Math.max(0, ...scored.map((s) => s.score));
  const closest = scored.filter((s) => s.score === best);
  const answers = new Set(closest.map((s) => s.who));
  if (answers.size > 1) {
    // Stored names this close disagree on who it is: no one rather than possibly the wrong person.
    if ([...answers].some((a) => a !== null)) return "nobody";
  } else if (answers.size === 1) {
    const who = [...answers][0];
    if (who === "nobody") return "nobody";
    if (who) { const member = family.find((m) => m.id === who); if (member) return { member }; }
  }
  const named = findFamilyMatchWithKind(name, family);
  if (named && (named.member.excludedFrom ?? []).includes(documentId)) return "nobody";
  return null;
}

/** Words printed around a name that are never part of it: titles and honorifics, and the role a document gives the
 * person, in the languages DearPolicy reads (closed list; anything else beside a name counts as a name word). */
const NOT_NAME_WORDS = new Set([
  // Not here, because they are also names or initials: "Tan" (a surname, and "Tan Sri"), "Don", "M", "Haji".
  "mr", "mrs", "ms", "mdm", "madam", "miss", "mx", "dr", "prof", "sr", "sra", "srta", "doña", "mme", "mlle",
  "encik", "puan", "cik", "tuan",
  "先生", "女士", "小姐", "太太",
  "insured", "assured", "life", "policyholder", "policy", "holder", "owner", "member", "principal", "dependant", "dependent",
  "受保人", "被保险人", "被保人", "投保人", "保单持有人", "assuré", "assurée", "asegurado", "asegurada", "tertanggung", "pemegang", "polisi", "diinsuranskan",
]);

/** The words of a name in any script, ignoring case and punctuation (full-width brackets and commas included). */
function nameWords(name: string): string[] {
  return name.normalize("NFKC").toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}

/** The household's cover types and their holders, and the covers printed for nobody in the family. */
export function coversOf(readings: CheckedReading[], family: FamilyMember[], today: number = singaporeDay(new Date())) {
  const covers: PersonCover[] = [], unmatched: (CheckedCover & { notFamily?: true })[] = [], illustration: CheckedCover[] = [], ambiguous: AmbiguousCover[] = [];
  const found: PersonCover[] = [];
  for (const r of readings) for (const c of r.covers) {
    if (r.kind === "illustration") { illustration.push(c); continue; }
    // The household's own word first (a name it moved to someone else, or said is not its family's): a cover is never
    // shown for a person the household said it is not (audit 3 Nov: a member kept a cousin's certificate matched by a shared given name).
    const record = householdRecord(c.person, r.documentId, family);
    if (record === "nobody") { unmatched.push({ ...c, notFamily: true }); continue; }
    const named = record ?? findFamilyMatchWithKind(c.person, family);
    const shared = named ? null : sharedNameMatch(c.person, r.documentId, family);
    if (shared && "candidates" in shared) {
      // Someone the household took off this document is not offered as who it might be.
      const candidates = shared.candidates.filter((k) => !(family.find((f) => f.id === k.id)?.excludedFrom ?? []).includes(r.documentId));
      if (candidates.length) ambiguous.push({ cover: c, documentId: r.documentId, candidates, sameName: shared.sameName }); else unmatched.push(c);
      continue;
    }
    const match = named ?? shared;
    if (!match) { unmatched.push(c); continue; }
    // The household's "self" is no proof of an adult on a document that also insures someone it records as a parent: the
    // self may be insured there as that parent's dependent child (Critic on #518 round 2).
    const parentHere = match.member.relationship?.trim().toLowerCase() === "self" && r.covers.some((o) => o !== c
      && /^(?:parent|mother|father)$/i.test(((m) => m && m !== "nobody" ? m.member.relationship?.trim() ?? "" : "")(householdRecord(o.person, r.documentId, family) ?? findFamilyMatchWithKind(o.person, family))));
    const aged = c.ageStep && c.sumInsured != null && (ageOn(match.member.date_of_birth, today) ?? 0) >= c.ageStep.age ? { sumInsured: null, notionalSum: c.sumInsured, agedWords: c.ageStep.words } : {};
    found.push({ ...c, ...aged, ...householdLife(c.life, parentHere ? { relationship: null } : match.member), personId: match.member.id, coverKey: coverKeyOf(c), confirmation: null, ended: coverEnded(c, r, today), documentPeriodFrom: r.periodFrom ?? null, documentPeriodTo: r.periodTo ?? null, documentKind: r.kind, ...(r.setsSum ? (changesSumOf(r.setsSum, c) ? { setsSum: r.setsSum } : {}) : r.setsDeath && c.sumInsured === r.setsDeath.to && categoryOfBenefit(c.cover || c.product || "") === "Death" ? { setsDeath: r.setsDeath } : {}), planType: planTypeOf(c, r.planType ?? null, { product: r.product, baseCovers: r.covers.filter((x) => !x.riderOf).length }) });
  }
  // One person's printed policy numbers for one cover type, grouped where they may be one policy's number written two ways
  // ("MT-104455", "MT104455", "00104455", "104455-01"; TE P152 F1).
  const numberOf = new Map<PersonCover, string>();
  for (const c of found) {
    if (!c.policyNumber || !policyNumberKey(c.policyNumber)) continue;
    const same = [...numberOf].find(([x, n]) => x.personId === c.personId && x.coverKey === c.coverKey && samePolicyNumber(x.policyNumber!, c.policyNumber!));
    numberOf.set(c, same ? same[1] : policyNumberKey(c.policyNumber));
  }
  // The same cover printed twice for one person (a pack that repeats its schedule, a summary and its certificate) is one
  // cover, the first read. Where its copies print two or more different policy numbers, the first of each number is kept
  // and a copy with no number is dropped, in whatever order they were read (TE P152 F2): two policies of one product
  // (TE P148-3, Critic Q4), or one policy re-numbered, which the tiles list but never add up (Critic R258).
  const groups = new Map<string, PersonCover[]>();
  // An endorsement that puts a sum back to what it was ("reduced from S$150,000 to S$100,000", after a raise from S$100,000) is
  // no copy of the first schedule, though number and sum are the same: the raised sum stood as the cover (Critic on #1586).
  const putsBack = (c: PersonCover) => { const from = (c.setsSum ?? c.setsDeath)?.from; return from != null && from !== c.sumInsured && found.some((x) => x !== c && (x.setsSum || x.setsDeath) && x.sumInsured === from
    && x.personId === c.personId && sameAmendedCover(renewalKeyOf(x.coverKey), renewalKeyOf(c.coverKey)) && !!x.policyNumber && !!c.policyNumber && samePolicyNumber(x.policyNumber, c.policyNumber)); };
  const groupKey = (c: PersonCover) => `${c.personId}\u0000${c.coverKey}\u0000${c.sumInsured}${putsBack(c) ? `\u0000${c.source.documentId}` : ""}`;
  for (const c of found) { const k = groupKey(c); groups.set(k, [...(groups.get(k) ?? []), c]); }
  for (const c of found) {
    const group = groups.get(groupKey(c))!;
    const numbers = new Set(group.map((x) => numberOf.get(x)).filter(Boolean));
    if (numbers.size <= 1 ? group[0] === c : numberOf.has(c) && group.find((x) => numberOf.get(x) === numberOf.get(c)) === c) {
      // A copy that was not kept may print a number the kept copy does not (a wording page with none, read before the
      // contract): the kept cover carries every printed number of its copies (Critic R303 H1).
      const printed = [...new Set(group.map((x) => x.policyNumber).filter((n): n is string => !!n && !!policyNumberKey(n)))];
      if (printed.some((n) => !c.policyNumber || policyNumberKey(n) !== policyNumberKey(c.policyNumber))) c.copyNumbers = printed;
      // Only copies of this very policy: two policies of one product keep their own start dates.
      const ofThisPolicy = numbers.size <= 1 ? group : group.filter((x) => numberOf.get(x) === numberOf.get(c));
      const starts = [...new Set(ofThisPolicy.map((x) => x.startDate).filter((d): d is string => !!d))];
      if (ofThisPolicy.length > 1 && starts.length) c.copyStarts = starts;
      // The schedule printed again with the new sum, read before the endorsement that set it: the change is still said of it.
      const change = c.setsSum || c.setsDeath ? undefined : ofThisPolicy.find((x) => x.setsSum || x.setsDeath);
      if (change?.setsSum) c.setsSum = change.setsSum; else if (change?.setsDeath) c.setsDeath = change.setsDeath;
      if (group.length > 1) c.copyDocuments = group.map((x) => ({ documentId: x.source.documentId, kind: x.documentKind ?? null }));
      covers.push(c);
    }
  }
  // A copy that proves no sum (a pack's name line, a page with two sum lines) beside the same person's one copy of the cover
  // type that proves a sum is that cover printed again, not a second cover: it is kept as a copy of it, so its rows are
  // not shown twice, once with no amount (Critic #454 M2). A copy with a printed policy number, or beside two or more
  // proved copies, stays as read.
  // Only a copy whose document prints no benefit rows of its own: a document with rows keeps its own cover, so its rows are
  // never worked out on another document's sum (Critic #454 round 2: a renewal whose new sum was not proved).
  const printsRows = new Set(readings.filter((r) => r.benefits.length).map((r) => r.documentId));
  for (const c of [...covers]) {
    if (c.sumInsured != null || c.notionalSum != null || numberOf.has(c) || printsRows.has(c.source.documentId)) continue;
    const proved = covers.filter((x) => x !== c && x.personId === c.personId && x.coverKey === c.coverKey && (x.sumInsured != null || x.notionalSum != null));
    if (proved.length !== 1) continue;
    const kept = proved[0];
    const docs = (x: PersonCover) => x.copyDocuments ?? [{ documentId: x.source.documentId, kind: x.documentKind ?? null }];
    kept.copyDocuments = [...docs(kept), ...docs(c).filter((d) => !docs(kept).some((k) => k.documentId === d.documentId))];
    covers.splice(covers.indexOf(c), 1);
  }
  // A renewal: one person's cover of one cover type printed on two documents with the same policy number and different
  // printed starts (a new period's schedule, often with a new sum). The schedule that starts later is the policy as it
  // stands; the earlier one is not a second cover (new-household score round 27: Coverage and Home said "2 covers" and a
  // household could add RM 80,000 and RM 90,000). The earlier schedule is named on the kept card, never counted, and its
  // rows are not shown under the policy (assembleTable). Only on both printed starts and the same printed number: without
  // either, both stay as read. Not an expiry judgement (DC, 31 Oct): no cover is ended, the older paper is only replaced.
  // Only between two personal schedules or certificates of the same product and the same base-or-rider standing, whose starts
  // are printed in the same field (the policy's start on both, or the period's start on both): a rider endorsement or top-up
  // under the same number and cover type, or a start compared with a period, is another cover, kept as read (Critic #921).
  const earlier = new Set<string>();
  /** Schedules whose sum a later endorsement sets anew (below): earlierKey -> the old sum and premium they print. */
  const amended = new Map<string, { sum: number | null; premium: number | null; into: string; deathOnly?: boolean }>();
  const startField = (c: PersonCover) => (c.startDate ? "start" : c.documentPeriodFrom ? "period" : null);
  const startOf = (c: PersonCover) => printedDay(c.startDate ?? c.documentPeriodFrom ?? null);
  const endOf = (c: PersonCover) => printedDay(startField(c) === "start" ? c.endDate ?? null : c.documentPeriodTo ?? null);
  // The product and cover as named, without the words for the paper they are printed on (renewalKeyOf).
  const renewalKey = (c: PersonCover) => renewalKeyOf(c.coverKey);
  for (const c of [...covers]) {
    const s = startOf(c);
    // The earlier one's period has run its course when the later one starts (consecutive periods): a document starting
    // inside a printed period that runs on (a mid-term top-up or endorsement) is not its renewal. No printed end: no fold.
    const e = endOf(c);
    if (!c.policyNumber || s == null || e == null || c.documentKind !== "personal_proof") continue;
    const later = covers.filter((x) => x !== c && x.personId === c.personId && sameRenewalKey(renewalKey(x), renewalKey(c)) && !!x.policyNumber && samePolicyNumber(x.policyNumber, c.policyNumber!)
      && x.source.documentId !== c.source.documentId && x.documentKind === "personal_proof" && startField(x) === startField(c)
      && (startOf(x) ?? -Infinity) > s && (startOf(x) ?? -Infinity) >= e - 1);
    if (!later.length) continue;
    // A later schedule printing the same name exactly wins over one matched only by a prefix (Critic #932).
    const exact = later.filter((x) => renewalKey(x) === renewalKey(c));
    const kept = (exact.length ? exact : later).reduce((a, b) => (startOf(b)! > startOf(a)! ? b : a));
    kept.earlierSchedules = [...(kept.earlierSchedules ?? []), { documentId: c.source.documentId, document: c.source.document, page: c.source.page, from: c.startDate ?? c.documentPeriodFrom ?? null, to: c.endDate ?? c.documentPeriodTo ?? null, sumInsured: c.sumInsured ?? null, currency: c.currency ?? null },
      ...(c.earlierSchedules ?? [])];
    // Its rows are withheld by its own name and by the kept cover's, under which they may be placed.
    for (const d of [c.source.documentId, ...(c.copyDocuments ?? []).map((x) => x.documentId)]) for (const k of new Set([c.coverKey, kept.coverKey])) earlier.add(earlierKey(c.personId, k, d));
    covers.splice(covers.indexOf(c), 1);
  }
  // An endorsement that sets the policy's sum insured to a new figure from a later printed start (round 43 #1: "the sum
  // insured is increased to S$200,000 from 1 January 2026") replaces the cover its earlier schedule prints: the same person,
  // cover type and printed policy number, both personal, both starts printed in the same field, the endorsement's later,
  // and the endorsement printing its own sum. Its card names the earlier schedule, which is not counted, and the earlier
  // schedule's other rows stay listed under the kept cover (an endorsement changes the sum, not the benefits it lists): a
  // percentage of the sum is worked out on the new sum, and an amount, which may be a share of the old sum, shows none.
  // A row printing the old sum or the old premium is withheld, with the reason. Without every one of these, or where the endorsement adds to the sum (sum-amendment.ts), both stay as read.
  // A sum changed twice: the first endorsement's sum is itself replaced, by a later one that prints this very sum as the one it
  // changes. Oldest first, so each schedule is taken in before its own replacement goes.
  for (const c of [...covers].sort((a, b) => (startOf(a) ?? Infinity) - (startOf(b) ?? Infinity))) {
    const s = startOf(c);
    if (!c.policyNumber || s == null || c.documentKind !== "personal_proof") continue;
    const by = covers.filter((x) => x !== c && (x.setsSum || x.setsDeath) && x.personId === c.personId && sameAmendedCover(renewalKey(x), renewalKey(c)) && !!x.policyNumber
      && samePolicyNumber(x.policyNumber, c.policyNumber!) && x.source.documentId !== c.source.documentId && x.documentKind === "personal_proof"
      && startField(x) === startField(c) && (startOf(x) ?? -Infinity) > s && x.sumInsured != null
      // A change that starts after today leaves today's sum in force, so both stay, each with its own start (Critic on #1560);
      // and one "from" another sum than this schedule's is of another cover.
      && startOf(x)! <= today && (printedDay((x.setsSum ?? x.setsDeath)!.on) ?? -Infinity) <= today
      && ((x.setsSum ?? x.setsDeath)!.from === c.sumInsured || ((x.setsSum ?? x.setsDeath)!.from == null && !c.setsSum && !c.setsDeath)));
    if (!by.length) continue;
    const kept = by.reduce((a, b) => (startOf(b)! > startOf(a)! ? b : a));
    kept.earlierSchedules = [...(kept.earlierSchedules ?? []), { documentId: c.source.documentId, document: c.source.document, page: c.source.page, from: c.startDate ?? c.documentPeriodFrom ?? null, to: c.endDate ?? c.documentPeriodTo ?? null, sumInsured: c.sumInsured ?? null, currency: c.currency ?? null, amended: true },
      ...(c.earlierSchedules ?? [])];
    // What this one had replaced now stands under the kept cover too.
    for (const old of c.earlierSchedules ?? []) if (old.amended) for (const [k, v] of [...amended]) if (v.into === c.coverKey && k.split("\u0001")[0] === c.personId && k.split("\u0001")[2] === old.documentId) {
      const moved = { ...v, into: kept.coverKey, deathOnly: v.deathOnly && !!kept.setsDeath };
      amended.set(k, moved); amended.set(earlierKey(c.personId, kept.coverKey, old.documentId), moved);
    }
    for (const d of [c.source.documentId, ...(c.copyDocuments ?? []).map((x) => x.documentId)]) for (const k of new Set([c.coverKey, kept.coverKey])) amended.set(earlierKey(c.personId, k, d), { sum: c.sumInsured ?? null, premium: c.premium ?? null, into: kept.coverKey, ...(kept.setsDeath ? { deathOnly: true } : {}) });
    covers.splice(covers.indexOf(c), 1);
  }
  // A document that still prints another kept cover of the same person and type (a pack with a second policy) keeps its rows
  // placed as read: only a document whose every cover of that type was replaced is withheld (Critic #921).
  for (const k of [...earlier]) {
    const [pid, rk, d] = k.split("\u0001");
    if (covers.some((x) => x.personId === pid && renewalKeyOf(x.coverKey) === rk && (x.source.documentId === d || (x.copyDocuments ?? []).some((y) => y.documentId === d)))) earlier.delete(k);
  }
  // One person's covers of one cover type that print different policy numbers are separate holdings: each is its own part
  // on a Home tile. The cover type (and its stored links and confirmations) stays shared, so a scheme's wording still links
  // once for everyone who holds it. A cover with no printed number, or the only number, has no holding.
  for (const c of covers) {
    const numbers = new Set(covers.filter((x) => x.personId === c.personId && x.coverKey === c.coverKey && numberOf.has(x)).map((x) => numberOf.get(x)));
    if (numbers.size > 1 && numberOf.has(c)) c.holding = `${c.coverKey}#${numberOf.get(c)}`;
  }
  const types = new Map<string, CoverType>();
  for (const c of covers) {
    const t = types.get(c.coverKey) ?? { key: c.coverKey, product: c.product, cover: c.cover, plan: c.plan, riderOf: c.riderOf ?? null, holders: [] };
    const name = family.find((m) => m.id === c.personId)!.display_name;
    if (!t.holders.includes(name)) t.holders.push(name);
    types.set(c.coverKey, t);
  }
  return { covers, unmatched, illustration, ambiguous, types: [...types.values()], earlier, amended };
}

/** A travel cover's term is short when its printed period runs at most this many days: a trip, never an annual plan. */
export const SHORT_TERM_DAYS = 183;
/** Every policy on file is treated as in force (DC, 31 Oct: "ignore all expiry dates ... assume all policies are still in
 * force"). A printed end date, period or expiry is a fact of the document, never a status: no cover is ever ended by one,
 * so this is always null. Kept so every reader of `ended` / `coverEnded` sees one answer. */
export function coverEnded(_c: Pick<CheckedCover, "startDate" | "endDate" | "cover" | "plan" | "product"> & { riderOf?: string | null }, _r: Pick<CheckedReading, "periodFrom" | "periodTo">, _today: number): string | null {
  return null;
}

/** Whether a row under a heading that names the limits of compensation is one of those limits: a printed lump sum or
 * "up to" figure above its cover's stated sum insured (or in another currency), or any such figure when no sum insured
 * is held ("Critical Illness up to S$2,000,000", TE P150-2). Such a figure is never what a claim or a tile pays. A figure
 * within the sum insured ("Death Benefit S$100,000"), one worked out from it ("25% of the sum assured"), a daily or
 * periodic payment ("S$100 a day") or a row with no figure stays cover (TE P150-3). */
/** A lump sum or "up to" figure under that heading below the cover's sum insured stays cover, but its own line is kept
 * as a condition, so no tile shows it as the person's sum. */
function belowSumInsured(f: Figure, c: PersonCover): boolean {
  return f.kind === "printed" && (f.unit === "lump_sum" || f.unit === "up_to") && c.sumInsured != null && f.amount < c.sumInsured;
}
function limitUnderHeading(f: Figure, c: PersonCover): boolean {
  if (f.kind !== "printed" || (f.unit !== "lump_sum" && f.unit !== "up_to")) return false;
  if (c.sumInsured == null) return true;
  return f.amount > c.sumInsured || (!!f.currency && !!c.currency && f.currency !== c.currency);
}

/** One entry per (document, heading, column) that prints a benefit row. */
export function sectionsOf(readings: CheckedReading[]): SectionRef[] {
  const map = new Map<string, SectionRef>();
  // A cover's own schedule line (coverLine) is no section: it is placed by its line alone, so nothing is asked about it.
  for (const r of readings) for (const b of r.benefits) {
    if (b.coverLine) continue;
    const key = sectionKeyOf(r.documentId, b);
    const s = map.get(key) ?? { key, document: r.document, kind: r.kind, product: r.product, section: b.section, column: b.column, examples: [] };
    if (s.examples.length < 3) s.examples.push(b.benefit);
    map.set(key, s);
  }
  return [...map.values()];
}

/** Words that mark a figure as a projection whatever the model said: "non-guaranteed", an illustration, "projected", an
 * assumed rate of return, "at 4.25% p.a.". Checked in the row's own quote, benefit name, section and column. */
const PROJECTION = /\bnon[\s-]?guaranteed\b|\billustrat(?:ed|ion|ive)\b|\bprojected\b|\b(?:investment\s+)?rate\s+of\s+return\b|\bassumed\s+(?:investment\s+)?(?:rate|return)|\bat\s+\d+(?:\.\d+)?\s*%\s*(?:p\.?\s?a\b|per\s+annum|a\s+year)/i;
export const readsAsProjection = (b: Pick<CheckedBenefit, "benefit" | "section" | "column"> & { source: { excerpt: string } }) =>
  PROJECTION.test([b.source.excerpt, b.benefit, b.section ?? "", b.column ?? ""].join("\n"));
function figureFor(b: CheckedBenefit, cover: PersonCover, fromIllustration: boolean, today: number): Figure {
  const f = baseFigure(b, cover, today);
  const basis = b.basis === "non_guaranteed" || b.basis === "illustrated" ? b.basis : fromIllustration ? "illustrated" : readsAsProjection(b) ? "non_guaranteed" : null;
  if (basis && f.kind !== "none") return { kind: "projected", amount: f.amount, currency: f.currency, basis, asOf: b.asOf };
  return f;
}
/** A percentage printed as a share of the basic (main) plan's or policy's sum. */
const BASIC_PLAN_SHARE = /%[^\n%]{0,60}\b(?:basic|base|main)\s+(?:plan|policy|contract|benefit)\b|%[^\n%]{0,60}\bof\s+the\s+(?:basic|base|main)\b/i;
/** Whether a row's printed child share is the person's (lib/benefit-table/child-limit.ts): "child" or "not_child" from the
 * cover's own line on every day it could matter (today and the printed period of insurance), or null when not settled. */
export { householdLife };
export function childStatusOf(b: Pick<CheckedBenefit, "childLimit">, cover: Pick<PersonCover, "life" | "documentPeriodFrom" | "documentPeriodTo">, today: number) {
  return b.childLimit ? personStatus(cover.life, b.childLimit, statusDays(today, cover.documentPeriodFrom, cover.documentPeriodTo)) : null;
}
/** Why a row's child share is not settled for the person (personStatusWhy), or null when it is. */
const childWhyOf = (b: Pick<CheckedBenefit, "childLimit">, cover: Pick<PersonCover, "life" | "documentPeriodFrom" | "documentPeriodTo">, today: number) => {
  if (!b.childLimit) return null;
  const r = personStatusWhy(cover.life, b.childLimit, statusDays(today, cover.documentPeriodFrom, cover.documentPeriodTo));
  return r.status ? null : r.why;
};
/** "Up to" and its like, ending where the figure starts. */
const MOST = /\b(?:up\s+to|(?:a\s+)?maximum(?:\s+of)?|max\.?(?:\s+of)?|not\s+(?:exceeding|more\s+than)|no\s+more\s+than|limited\s+to|capped\s+at)\s*:?\s*(?:(?:[A-Z]{1,3})?\p{Sc}|[A-Z]{2,3})?\s*$/iu;
/** A line that prints the figure as a limit everywhere it prints it: "Room and board: up to S$500 a day" pays up to S$500 a
 * day, never S$500 a day (TE2 round 157). */
export function printedAsMost(line: string | null | undefined, amount: number): boolean {
  const at = [...(line ?? "").matchAll(/\d[\d,]*(?:\.\d+)?/g)].filter((m) => Number(m[0].replace(/,/g, "")) === amount);
  return at.length > 0 && at.every((m) => MOST.test(line!.slice(0, m.index)));
}
/** The maximum a share's own line prints right after it, "75% of your average monthly income, up to S$6,000 a month", where the reading
 * left it out. Coverage said "a maximum applies, but it was not captured" beside those very words (TE2 round 202). Only words, and only
 * where the line prints one amount and one share. */
export function printedMost(line: string | null | undefined, percent: number): string | null {
  const t = (line ?? "").replace(/\s+/g, " ").trim(), shares = [...t.matchAll(/(\d+(?:\.\d+)?)\s*%/g)];
  if (shares.length !== 1 || Number(shares[0][1]) !== percent || (t.match(/\p{Sc}\s?\d/gu) ?? []).length !== 1) return null;
  const m = /%\s+of\s+([\p{L}\s'\u2019-]+?)(?:\s*[,(]\s*|\s+)((?:up\s+to|(?:to\s+)?(?:a\s+)?maximum\s+of|not\s+(?:exceeding|more\s+than)|limited\s+to|capped\s+at)\s+(?:(?:a\s+)?maximum\s+of\s+)?(?:[A-Z]{1,3})?\p{Sc}\s?\d[\d,]*(?:\.\d{1,2})?(?:\s+(?:a|per|each|every)\s+(?:day|week|month|year|visit|claim|trip|policy\s+year))?)\)?[.]?$/iu.exec(t);
  return m && !/\b(?:plus|not|no|pays?|spouse|child(?:ren)?|and|or|less|minus)\b/iu.test(m[1]) ? m[2] : null;
}
function baseFigure(b: CheckedBenefit, cover: PersonCover, today: number): Figure {
  if (b.pays === "amount" || b.pays === "up_to" || b.pays === "per_day" || b.pays === "per_period")
    return { kind: "printed", amount: b.value!, currency: b.currency, unit: b.pays === "amount" ? "lump_sum" : b.pays, period: b.period, ...((b.pays === "per_day" || b.pays === "per_period") && printedAsMost(b.source.excerpt, b.value!) ? { most: true as const } : {}) };
  if (b.pays === "value") return { kind: "value", amount: b.value!, currency: b.currency, asOf: b.asOf };
  // A child's share read two ways (check.ts foldChildColumns): no amount for anyone.
  if (b.pays === "percent" && b.childLimitConflict) return { kind: "none", why: "the row's share for an insured child was read two ways: see the document" };
  // A figure the page-image check has not confirmed (guards.ts applyGuards: its row is left in words): says so, never an
  // explanation of how the row pays (Live site tester, 19 Nov: every row of a reading still being checked said "paid as a
  // share printed in the row's words").
  const withheld = heldBy(b, "value");
  if (withheld) return { kind: "none", why: heldWords(withheld) };
  if (b.pays !== "percent") return { kind: "none", why: b.pays === "not_covered" ? "printed as not covered" : b.pays === "as_charged" ? "paid as charged, no limit printed on this row"
    : b.pays === "words" && b.paymentSchedule ? "payment schedule, not a cover amount"
    : b.pays === "words" && b.range ? "printed as a range"
    : b.pays === "words" && b.inThousands ? "printed in thousands or millions"
    : b.pays === "words" && b.startingSum ? "the starting sum, not today's amount"
    : b.pays === "words" && /\d\s*%/.test(b.source.excerpt) ? WORDS_SHARE_WHY : "no figure printed" };
  // A row whose words say it is capped, with no cap read and checked (or a reading from before caps were read), is never
  // worked out: the uncapped figure could be more than it pays.
  if (b.cap == null && (b.capUnread || CAP_WORDS.test(b.ownShareNamed ? withoutOwnShareCap(b.source.excerpt, b.value) : withoutChildLimit(b.source.excerpt, b.childLimit)))) {
    const of = shareWords(b);
    // The maximum was read, but the page-image check has held it back (guards.ts applyGuards): it is printed, only not
    // confirmed yet (test engineer on #555, F2).
    const capHeld = heldBy(b, "cap");
    const held: Held | undefined = capHeld ? { what: "cap", status: capHeld } : undefined;
    return { kind: "none", why: capHeld ? `${b.value}% of ${of ?? "a printed amount"}, up to a maximum printed with it on p${b.source.page} that is ${heldWords(capHeld)}`
      : `${b.value}% of ${of ?? "a printed amount"}, up to a maximum printed with it on p${b.source.page} that was not captured: see the document`,
      ...(of ? { share: { percent: b.value!, of, capWords: null, capPage: null, capMissing: true, ...(held ? { held } : {}) } } : {}) };
  }
  // A cap printed in another currency than the amount it limits ("10% of US$100,000, up to S$15,000") cannot be compared
  // with it: no amount, the row keeps its share and its cap as printed (Critic audit of 5c1075d7, A2).
  const otherCurrencyCap = (currency: string | null) => b.cap != null && !!b.capCurrency && b.capCurrency !== currency;
  if (b.percentOf === "sum_insured" && cover.sumInsured != null && otherCurrencyCap(cover.currency)
    || b.percentOf === "fixed_amount" && b.baseAmount != null && otherCurrencyCap(b.currency))
    return withShare(b, { kind: "none", why: `${b.value}% of ${shareWords(b) ?? "a printed amount"}, with a maximum printed in another currency on p${b.capSource?.page ?? b.source.page}: see the document` });
  const capped = (amount: number, currency: string | null, how: string): Figure =>
    b.cap != null && amount > b.cap
      ? { kind: "worked_out", amount: b.cap, currency, how: `${how} is more than the most it pays, so up to ${money(b.cap, currency)} (printed with it on p${b.capSource?.page ?? b.source.page})`, capped: true }
      : { kind: "worked_out", amount, currency, how: b.cap != null ? `${how}, within its limit of ${money(b.cap, currency)}` : how };
  if (b.percentOf === "fixed_amount" && b.baseAmount != null)
    return capped(cents(b.value! * b.baseAmount / 100), b.currency, `${b.value}% of ${money(b.baseAmount, b.currency)}, printed on the same page`);
  if (b.percentOf === "sum_insured") {
    // A rider's row that is a share of the basic plan's sum ("20% of the Basic Plan Sum Assured") is not a share of the
    // rider's own sum (Critic, #415): no amount, the share stays as printed.
    if (cover.riderOf && BASIC_PLAN_SHARE.test(b.source.excerpt)) return withShare(b, { kind: "none", why: `${b.value}% of the basic plan's sum, which is not this rider's own sum insured` });
    if (cover.sumInsured == null) {
      // The sum insured was read, but the page-image check has held it back: it is printed, only not confirmed yet (test
      // engineer on #555, F1).
      const sumHeld = heldBy(cover, "sum_insured");
      if (sumHeld) { const f = withShare(b, { kind: "none", why: `${b.value}% of the sum insured of ${cover.cover}, which is ${heldWords(sumHeld)}` });
        return f.kind === "none" && f.share ? { ...f, share: { ...f.share, held: { what: "sum_insured", status: sumHeld } } } : f; }
      return withShare(b, { kind: "none", why: `${b.value}% of the sum insured, but no sum insured is printed for ${cover.cover}` });
    }
    // A child's share printed in the row's cell ("For an insured child under 18, limited to 25% of the Sum Insured"): the
    // child's share for a person the schedule's own line proves is that child, the row's own share for one it proves is
    // not, and no amount otherwise (never one of the two by guess).
    // The page prints other words about an insured child (a note or footnote, gate R4-H3): the row's share only for a person
    // the schedule's own line proves is not a child; no amount for anyone else.
    if (b.childNote && !b.childLimit) {
      const r = provenAdult(cover.life, b.childNote.age, statusDays(today, cover.documentPeriodFrom, cover.documentPeriodTo));
      if (!r.adult) return withShare(b, { kind: "none", why: `${b.value}% of the sum insured, and the document also limits what is paid for an insured child${b.childNote.age != null ? ` (under ${b.childNote.age})` : ""}; ${cover.person}'s own line of the schedule ${r.why}: see the document` });
    }
    const child = b.childLimit ? childStatusOf(b, cover, today) : null;
    if (b.childLimit && !child) return { kind: "none", why: `${b.value}% of the sum insured, or ${b.childLimit.percent}% for ${childCase(b.childLimit)}; ${cover.person}'s own line of the schedule ${childWhyOf(b, cover, today) ?? "does not settle which"}: see the document` };
    const percent = child === "child" ? b.childLimit!.percent : b.value!;
    const life = cover.life?.birth ? `date of birth ${cover.life.birth}, p${cover.source.page}` : cover.life?.relationship ? `relationship "${cover.life.relationship}", p${cover.source.page}`
      : cover.life?.household === "self" || cover.life?.household === "spouse" ? `recorded in your family as ${cover.life.household === "self" ? "you" : "your spouse"}`
      : cover.life?.householdBirth ? `date of birth ${cover.life.householdBirth}, in your family details` : `p${cover.source.page}`;
    const childWords = !b.childLimit ? "" : child === "child" ? ` for ${childCase(b.childLimit)} (${life})`
      : `; its ${b.childLimit.percent}% for ${childCase(b.childLimit)} is not for this person (${life})`;
    return capped(cents(percent * cover.sumInsured / 100), cover.currency,
      `${percent}% of ${money(cover.sumInsured, cover.currency)} (${cover.cover}, ${cover.confirmation?.status === "corrected" ? "the figure you gave" : `${cover.source.document} p${cover.source.page}${cover.asOf ? `, as of ${cover.asOf}` : ""}`})${childWords}`);
  }
  return withShare(b, { kind: "none", why: `${b.value}% of a base the page does not state` });
}

/** The names of the policy's own headline sum on a cover's line (check.ts HEADLINE_SUM). */
const HEADLINE_LABEL = /\b(?:sum\s+(?:insured|assured|covered)|face\s+amount|jumlah\s+(?:diinsuranskan|dilindungi))\b/i;
/** Why a share the reading left unsettled, and its row's words name as of the policy's own headline sum (check.ts
 * baseFromWords), is not worked out on this cover's sum; null when it may be. It may only when this person's covers of the
 * same product and policy on the cover's own document print one such sum: the covers whose lines name the headline sum
 * ("Sum covered (critical illness)  RM 150,000"), or, when none does, every cover there that prints a sum. Two different
 * sums (a basic plan's and a rider's, two plans) or one in another currency are doubt, so no amount. A rider's row naming
 * the basic plan's sum is never worked out on the rider's own sum. */
function headlineSumProblem(b: CheckedBenefit, cover: PersonCover, personCovers: PersonCover[]): string | null {
  if (!b.baseFromWords || b.percentOf !== "sum_insured" || cover.sumInsured == null) return null;
  // "Basic"/"base" names the basic plan's sum: only on a cover that is the basic plan (no riderOf, no rider words).
  if (/\b(?:basic|base)\b/i.test(`${b.source.excerpt}\n${b.rowText ?? ""}`) && (cover.riderOf || /\b(?:riders?|add-?ons?|supplementary|optional|tambahan)\b/i.test(`${cover.cover ?? ""} ${cover.product ?? ""}`)))
    return `${b.value}% of the basic plan's sum, which is not this rider's own sum insured`;
  const samePolicy = (x: PersonCover) => !x.policyNumber && !cover.policyNumber || !!x.policyNumber && !!cover.policyNumber && samePolicyNumber(x.policyNumber, cover.policyNumber);
  const policy = personCovers.filter((x) => x.personId === cover.personId && x.source.documentId === cover.source.documentId && norm(x.product) === norm(cover.product)
    && samePolicy(x) && x.sumInsured != null);
  const labelled = policy.filter((x) => HEADLINE_LABEL.test(`${x.cover ?? ""}\n${x.source.excerpt}`));
  const key = (x: PersonCover) => `${x.sumInsured}|${x.currency ?? ""}`;
  const sumsOf = (xs: PersonCover[]) => new Set(xs.map(key));
  const one = (xs: PersonCover[]) => { const s = sumsOf(xs); return s.size === 1 && s.has(key(cover)); };
  // No line names the headline sum and the policy's lines print different sums ("Comprehensive Critical Illness Benefit
  // 300,000" and "Death Benefit 5,000"): the share is of the sum of the line the row's own name names, when that is this
  // cover's line and every line whose name has all the row's words prints that one sum ("3.1 Critical Illness Benefit":
  // critical, illness). A name two lines with different sums share, or one this cover's line does not carry, stays doubt.
  const rowWords = new Set([...benefitWords(rowHead(b.benefit))].filter((w) => !/^\d+$/.test(w)));
  // The name match stands only for a share of "the Sum Assured" or "the Sum Assured of this (Basic) Benefit". Words naming
  // another owner of the sum ("the Basic Sum Assured", "of the Policy", "under the Plan", "of the Certificate") may mean
  // the policy's or basic plan's sum, not the named line's own: no name match. An allow-list: any such word anywhere in the
  // row's own words, other than "this (Basic) Benefit", stops it (Critic S1, S8 to S12). Nor when another of the policy's
  // lines is named basic or base, which is the basic plan "this Basic Benefit" may mean.
  const said = `${b.source.excerpt}\n${b.rowText ?? ""}`;
  const basicPlanWords = /\b(?:basic|base|policy|policies|plans?|certificates?|contracts?)\b/i.test(`${b.source.excerpt}\n${b.shareSentence ?? ""}`.replace(/\bthis\s+(?:(?:basic|base)\s+)?benefit\b/gi, " "));
  const basicLine = /\b(?:basic|base)\b/i.test(said) && policy.some((x) => x.coverKey !== cover.coverKey && /\b(?:basic|base)\b/i.test(x.cover ?? ""));
  // A line whose figure is paid per day, week, month or year ("Hospital Income S$200 per day") is not a sum to take a share
  // of (TE on the share-sum fix).
  const periodic = /\b(?:per|a|each|every)\s+(?:day|week|month|year|annum)\b|\b(?:daily|weekly|monthly|yearly|annually|p\.?a\.?)\b/i.test(`${cover.cover ?? ""}\n${cover.source.excerpt}`);
  const byName = rowWords.size && !basicPlanWords && !basicLine && !periodic ? policy.filter((x) => { const w = benefitWords(x.cover ?? ""); return [...rowWords].every((r) => w.has(r)); }) : [];
  const settled = labelled.length ? one(labelled) : one(policy) || byName.some((x) => x.coverKey === cover.coverKey) && one(byName);
  if (!settled)
    return `${b.value}% of the policy's sum, but ${cover.cover ?? "this policy"} prints more than one sum for this person, so which one is not settled`;
  return null;
}

/** The cover whose sum a percentage row is a share of when the row names it ("Total and permanent disability: 100% of the
 * death sum assured"): another cover of the same person, printed on the same document, of the same product and policy
 * number, whose own name is exactly the words before "sum assured" / "sum insured" / "sum covered" (filler words and
 * short forms such as TPD read as in cover-rows), and which prints its sum. Exactly one such cover, or none: a name two
 * covers share, another person's cover, another policy's (a shared number never joins products or people) or a cover
 * that prints no sum gives null, and the row keeps its share with no amount. */
const SUM_WORDS = /\s+(?:sum\s+(?:assured|insured|covered)|insured\s+(?:amount|sum)|coverage\s+amount)$/i;
export function shareBaseCover(b: CheckedBenefit, cover: PersonCover, personCovers: PersonCover[]): PersonCover | null {
  if (b.pays !== "percent" || b.value == null || b.percentOf === "fixed_amount") return null;
  const printed = readShare(b.source.excerpt, { name: [b.benefit, b.section].filter(Boolean).join(" ") });
  if (!printed || printed.percent !== b.value || !SUM_WORDS.test(printed.of)) return null;
  const words = benefitWords(printed.of.replace(SUM_WORDS, "").replace(/^\s*(?:the|your|its)\s+/i, ""));
  if (!words.size) return null;
  const same = (a: Set<string>) => a.size === words.size && [...a].every((w) => words.has(w));
  if (same(benefitWords(cover.cover))) return null;
  const samePolicy = (x: PersonCover) => !x.policyNumber && !cover.policyNumber || !!x.policyNumber && !!cover.policyNumber && samePolicyNumber(x.policyNumber, cover.policyNumber);
  const found = personCovers.filter((x) => x.personId === cover.personId && x.coverKey !== cover.coverKey && x.source.documentId === cover.source.documentId
    && norm(x.product) === norm(cover.product) && samePolicy(x) && same(benefitWords(x.cover)));
  if (new Set(found.map((x) => x.coverKey)).size !== 1 || new Set(found.map((x) => `${x.sumInsured}|${x.currency}`)).size !== 1) return null;
  return found[0].sumInsured != null ? found[0] : null;
}

/** The words a percentage row says it is a share of, as printed (lib/format/share-of): "10% of Prevailing Insured
 * Amount, up to maximum of S$25,000" gives "Prevailing Insured Amount". When the row prints none, "the sum insured" if the
 * reading says that is the base, otherwise null (and the row keeps "See the page"). */
function shareWords(b: Pick<CheckedBenefit, "value" | "percentOf" | "benefit" | "section"> & { source: { excerpt: string } }): string | null {
  // Only the row's own name and heading may come before its share; anything else printed first may be a condition.
  const printed = readShare(b.source.excerpt, { name: [b.benefit, b.section].filter(Boolean).join(" ") });
  if (printed && printed.percent === b.value) return printed.of;
  return b.percentOf === "sum_insured" ? "the sum insured" : null;
}
/** A row with no amount keeps its share when the row prints what it is a share of, with any maximum exactly as printed. */
/** A figure of this row or cover that the page-image check holds back (guards.ts applyGuards), and why. */
function heldBy(x: object, field: "value" | "cap" | "sum_insured"): Held["status"] | null {
  return (x as { figureCheck?: { status: Held["status"]; field: string }[] }).figureCheck?.find((n) => n.field === field)?.status ?? null;
}
const heldWords = (s: Held["status"]) => s === "checking" ? "still being checked against the document's page" : "not confirmed against the document's page";
function withShare(b: CheckedBenefit, f: Extract<Figure, { kind: "none" }>): Figure {
  const of = shareWords(b);
  if (!of || b.value == null) return f;
  // The maximum only in the words that print it (checked against the row); never re-worded with a guessed currency.
  const capWords = b.cap == null ? null : b.capQuote?.trim() || null;
  return { ...f, share: { percent: b.value, of, capWords, capPage: capWords ? b.capSource?.page ?? b.source.page : null, capMissing: false } };
}

/** Plan columns, one rule. A heading keeps every word except a closed list of currency and unit tokens (S$, SGD, $, "per
 * visit", "per policy year", adult, child) and the filler words "plan"/"option", wherever they stand, brackets or not.
 * What is left is a plan column only if it equals, contains, or is part of a name in that document's plan list: the
 * plans printed on the household's covers, the plan the document itself names, and, when the document prints two or
 * more different columns, those columns (they are its plans side by side). A plan column links only to a cover whose plan
 * is the same words; so does a heading that says "Plan" or "Option". Anything else is neutral, except that for a cover
 * that prints a plan every column other than its own plan is refused (a lone column cannot be told apart from a neutral
 * heading, and another plan's figure is the worst mistake this page can make). When in doubt the link is refused, so no figure is shown rather than
 * another plan's. */
const UNIT_TOKENS = new Set(["s", "sgd", "usd", "us", "rm", "hk", "hkd", "myr", "adult", "adults", "child", "children", "plan", "plans", "option", "options"]);
const PER = /\bper\s+(?:policy\s+|calendar\s+)?(?:visit|day|week|month|year|annum|trip|journey|incident|event|claim|accident|disability|person|insured|family)\b/gi;
export const headingWords = (s: string | null) => norm((s ?? "").replace(/\$/g, " ").replace(PER, " ")).split(" ").filter((t) => t && !UNIT_TOKENS.has(t)).join(" ");
const QUALIFIER = /\b(?:adults?|child(?:ren)?|per\s+(?:person|insured|family))\b/gi;
/** The qualifier words of a column heading, in its own spelling ("Child", "per family"), or null. */
export const qualifierOf = (column: string | null) => {
  const found = [...new Set((column ?? "").match(QUALIFIER)?.map((q) => q.toLowerCase().replace(/\s+/g, " ")) ?? [])];
  return found.length ? found.join(", ") : null;
};
const within = (a: string, b: string) => ` ${b} `.includes(` ${a} `);

/** Each document's plan list (see above), as heading words. */
function planLists(readings: CheckedReading[], types: CoverType[]): Map<string, Set<string>> {
  const household = types.map((t) => headingWords(t.plan)).filter(Boolean);
  return new Map(readings.map((r) => {
    // A column headed with the full name of someone the document prints a cover for is that person's, never a plan
    // (a joint schedule's "Jane Doe" and "John Roe" columns; whoseRows tells them apart).
    const lives = [...new Set([...r.covers.map((c) => c.person), ...r.namedPeople])];
    const names = lives.map((n) => headingWords(n)).filter((n) => n.includes(" "));
    // A column headed with one named life's given name alone is that person's too (givenNameLife; TE2 round 65 #1).
    const sectionColumns = (section: string | null) => r.benefits.filter((x) => norm(x.section) === norm(section)).map((x) => x.column);
    const columns = [...new Set(r.benefits.filter((b) => !givenNameLife(b.column, lives, sectionColumns(b.section))).map((b) => headingWords(b.column)).filter((c) => c && !names.some((n) => within(n, c))))];
    return [r.documentId, new Set([...household, headingWords(r.plan), ...(columns.length >= 2 ? columns : [])].filter(Boolean))];
  }));
}
/** Words that only say what a column's figure is ("Limit per insured person", "Sum assured / amount", "Amount payable"),
 * never which plan it is for. A closed list. */
const FIGURE_HEADING_WORDS = new Set(["limit", "limits", "amount", "amounts", "sum", "sums", "insured", "assured", "covered", "benefit",
  "benefits", "maximum", "payable", "person", "persons", "each", "cover", "coverage", "value", "values", "what", "is", "paid", "of", "the"]);
/** A column heading made only of figure words, on the person's own schedule or certificate (the personal document their
 * cover with that plan is printed on), when it is the only column heading that document prints: the document's one column
 * of figures, for the plan it prints for them (a certificate's "Limit per insured person" for a couple plan). With a second
 * column on the document ("Limit per family" beside it), or in a wording, summary or scheme terms that may list one plan's
 * column of many, it is not told apart from a plan's, and stays refused (Critic R85-1, R88-2). */
export const figureOnlyHeading = (column: string | null, soleColumn: boolean) => {
  const words = headingWords(column).split(" ").filter(Boolean);
  return soleColumn && words.length > 0 && words.every((w) => FIGURE_HEADING_WORDS.has(w));
};
/** Sections of an illustration (a quotation for one plan) whose columns are series of figures for that one plan, never other
 * plans side by side: a table of values by policy year or age (guaranteed, illustrated at a rate, total premiums paid), or a
 * premium printed for each payment frequency (monthly, quarterly, semi-annually, annually). A column of such a section is not
 * "another plan", whatever its heading, so the plan-column refusal does not apply to it (READYBUILDER 10, 22 Nov: a re-read
 * that gave these columns a heading hid every premium frequency and total-premiums-paid row, where a reading that left the
 * heading out showed them). A heading that says "plan" or "option" or names a plan is still refused (columnProblem). */
const FREQUENCY_WORDS = new Set(["monthly", "quarterly", "semi", "annually", "annual", "yearly", "half", "weekly"]);
/** Words that only say what a series of figures is. A heading of these (and numbers, such as a rate) alone is a series; any
 * other word ("Standard", "Enhanced", "Term", "Rider", "Sum assured") may name an alternative, and stays refused. A closed
 * list of generic figure words: no insurer, product or plan names. */
const SERIES_WORDS = new Set([...FREQUENCY_WORDS, "guaranteed", "non", "illustrated", "projected", "at", "investment", "return", "returns", "rate", "p", "a",
  "total", "basic", "premium", "premiums", "paid", "to", "date", "benefit", "benefits", "value", "values", "surrender", "cash", "death", "maturity", "net", "gross",
  "distribution", "cost", "costs"]);
/** At least one of these must be in the heading, so a lone tier word ("Basic") is not taken for a series. */
const SERIES_ANCHORS = new Set([...FREQUENCY_WORDS, "guaranteed", "non", "illustrated", "projected", "paid", "premium", "premiums", "total", "return", "returns"]);
/** A number in a heading is a rate only as "4.25%", "4.25" or after "at", "rate" or "return": any other number ("Premium 20",
 * "Death Benefit 200000") names a term or a sum, so an alternative. */
const rateOnly = (raw: string) => !/\d/.test(raw.replace(/(?<![\d.])\d{1,2}(?:\.\d{1,2})?\s*%/g, " ").replace(/\b(?:at|rate|return)\s+\d{1,2}(?:\.\d{1,2})?(?![\d.,]*\d)/gi, " "));
/** Words of a section's title that only say what is printed (and the series words): "Policy Illustration", "Death Benefit",
 * "Premium Summary". "Enhanced Illustration", "Spouse Illustration" or "Option A" are not. */
const SECTION_WORDS = new Set([...SERIES_WORDS, "illustration", "illustrations", "summary", "table", "policy", "page", "of", "the", "deductions", "schedule", "and"]);
const wordsOf = (text: string | null | undefined) => norm(text).split(" ").filter(Boolean);
const seriesHeading = (column: string | null) => {
  const w = headingWords(column).split(" ").filter(Boolean);
  return w.length > 0 && rateOnly(column ?? "") && w.every((t) => SERIES_WORDS.has(t) || /^\d+(?:\.\d+)?$/.test(t)) && w.some((t) => SERIES_ANCHORS.has(t));
};
/** Everything printed with a row says only what the figure is: its column, its section's title, and its own benefit words. */
const seriesRow = (b: { column: string | null; section: string | null; benefit: string }) =>
  seriesHeading(b.column) && wordsOf(b.section).every((t) => SECTION_WORDS.has(t)) && wordsOf(b.benefit).every((t) => SECTION_WORDS.has(t));
/** The kinds of document whose generic, by-year or per-frequency figure sections are a series of the one plan. A pack (a
 * policy file with its schedule, wording and illustration pages) is read as one document of kind "other" or by its first
 * part, so the illustration pages inside it count too (READYBUILDER 10: 58 pages, kind "other", 23 Nov). Not a personal
 * proof (its own rows are placed by its own lines) nor a group scheme's terms. */
const SERIES_KINDS = new Set<string>(["illustration", "other", "policy_wording", "product_summary"]);
export function illustrationSeries(readings: CheckedReading[]): Set<string> {
  const out = new Set<string>();
  for (const r of readings) {
    if (!SERIES_KINDS.has(r.kind)) continue;
    const groups = new Map<string, CheckedBenefit[]>();
    for (const b of r.benefits) { const k = sectionKeyOf(r.documentId, b); groups.set(k, [...(groups.get(k) ?? []), b]); }
    const candidates = [...groups].filter(([, rows]) => rows.every((b) => (b.pays === "value" && (b.atAge != null || b.atPolicyYear != null))
      || (headingWords(b.column).split(" ").filter(Boolean).every((t) => FREQUENCY_WORDS.has(t)) && !!headingWords(b.column))));
    // Two by-year tables under the same section and heading (the same year with two different amounts) are two tables, not
    // one series: a pack or summary that prints several plans' tables the same way. None of them is taken for a series.
    const seen = new Map<string, number | null>();
    let twoTables = false;
    for (const [k, rows] of groups) for (const b of rows) {
      if (b.atAge == null && b.atPolicyYear == null) continue;
      // Under its own section and, without the section, anywhere in the document: the same heading, benefit, year and rate
      // printed twice with two amounts is two tables (two plans under two generic titles), never one series (Critic #577).
      for (const id of [`${k}|${norm(b.benefit)}|${b.atAge ?? ""}|${b.atPolicyYear ?? ""}|${b.rate ?? ""}`,
        `*|${norm(b.column)}|${norm(b.benefit)}|${b.atAge ?? ""}|${b.atPolicyYear ?? ""}|${b.rate ?? ""}`]) {
        if (seen.has(id) && seen.get(id) !== b.value) twoTables = true;
        seen.set(id, b.value);
      }
    }
    if (twoTables) continue;
    // Two different headings that are not series words side by side in one section are alternatives (tiers, terms, sums,
    // riders): none of that section's columns is taken for a series. Scoped to the section's title, not the whole file: a
    // pack also prints by-year tables of its own ("Guaranteed Cash Value (GCV)", "Total Cash Value (TCV)") in other sections,
    // and those must not hide the premium frequencies and totals of the illustration (READYBUILDER 10, 22 Nov, after #576).
    const sectionOf = (rows: CheckedBenefit[]) => norm(rows[0]?.section);
    const alternatives = new Set(candidates.filter(([, rows]) => rows.some((b) => b.column && !seriesRow(b))).map(([, rows]) => sectionOf(rows)));
    for (const [k, rows] of candidates) if (!alternatives.has(sectionOf(rows)) && rows.every((b) => !b.column || seriesRow(b))) out.add(k);
  }
  return out;
}
/** A column heading that says where or how a figure is paid, never which plan: a room or ward type ("Private room", "Shared
 * room", "Ward class A", "Class B1"), a network ("In-network", "Out-of-network") or a kind of hospital ("Public hospital").
 * A closed list in English; the whole heading must be one of these. TE2 round 65 #2: ward tiers were refused as plans. */
const KIND_COLUMN = /^(?:(?:private|shared|single|semi[\s-]?private|standard|twin|multi[\s-]?bed(?:ded)?|\d[\s-]?bed(?:ded)?)\s+(?:rooms?|wards?)|(?:ward\s+)?class\s+[a-c]\d?(?:\s+wards?)?|wards?\s+[a-c]\d?|(?:in|out[\s-]of)[\s-]network|(?:public|private)\s+hospitals?)$/i;
export const kindColumn = (column: string | null) => KIND_COLUMN.test((column ?? "").trim().replace(/\s+/g, " "));
/** Whether a section of a document prints only such kind columns, at least two side by side: its rows are each a kind of
 * stay or provider for the same plan, never another plan's (kindColumn). */
function kindColumnsOnly(r: CheckedReading | undefined, section: string | null): boolean {
  if (!r) return false;
  const columns = [...new Set(r.benefits.filter((b) => norm(b.section) === norm(section)).map((b) => norm(b.column)))];
  return columns.length >= 2 && columns.every((c) => kindColumn(c));
}
function columnProblem(column: string | null, cover: CoverType, plans: Set<string>, soleColumn = false): string | null {
  const words = headingWords(column);
  if (!words) return null;
  if (figureOnlyHeading(column, soleColumn)) return null;
  // For a cover that prints a plan, any other column is refused: a lone "Classic" column cannot be told apart from a
  // neutral heading, and showing another plan's figure is worse than showing none.
  if (cover.plan) return words === headingWords(cover.plan) ? null : `column "${column}" is not the plan "${cover.plan}" on the person's cover`;
  // A heading that says "Plan" or "Option" names a plan, whatever follows.
  const saysPlan = /\b(?:plans?|options?)\b/i.test(column ?? "");
  if (!saysPlan && ![...plans].some((p) => within(p, words) || within(words, p))) return null;
  return `column "${column}" names a plan, but the person's cover prints no plan`;
}

/** Rows printed for one kind of insured person or plan, by the words of the row's own label (or its column): a family plan
 * ("Overall limit for family plan", "per family"), a child ("Child covered under a family plan", "each child"), or an
 * age group ("Adult below 70 years of age", "70 years old or older", "aged 65 and above"). Such a row is the person's only
 * when their own cover's document prints the same: "family" for a family row, "child" for a child row, the same age
 * group for an age row. When it cannot be told, the row is not the person's figure (never another tier's amount: 10 Nov,
 * a family plan's S$12,500 baggage limit was shown on a single traveller's plan). A label that only names a child as the
 * subject of the benefit ("Child companion", "child care") is not a tier. */
const FAMILY_TIER = /\b(?:family\s+(?:plan|cover|policy|limit|option)s?|per\s+family|for\s+(?:a|the|each)\s+family|family\s+overall)\b/i;
const CHILD_TIER = /\b(?:child(?:ren)?\s+(?:covered|insured|below|under|aged|up\s+to)|(?:each|per|every|insured)\s+child|for\s+(?:a|each|every)\s+child|dependent\s+child(?:ren)?)\b/i;
/** An age group as "<n" / ">=n" / "a-b", the same for every wording of it. A number counts as an age only with "years",
 * "yrs" or "age(d)" beside it, so "over 3 days" or "S$500 and above" is never an age group. */
const YEARS = String.raw`\s*(?:years?|yrs?)(?:\s+old)?(?:\s+of\s+age)?`;
const AGE_PATTERNS: [RegExp, (m: RegExpExecArray) => string][] = [
  [new RegExp(String.raw`\b(below|under|less\s+than|younger\s+than)\s+(?:the\s+age\s+of\s+)?(\d{1,3})${YEARS}`, "i"), (m) => `<${m[2]}`],
  [new RegExp(String.raw`\baged?\s+(below|under|less\s+than|younger\s+than)\s+(\d{1,3})\b`, "i"), (m) => `<${m[2]}`],
  [new RegExp(String.raw`\b(over|above|more\s+than|older\s+than)\s+(?:the\s+age\s+of\s+)?(\d{1,3})${YEARS}`, "i"), (m) => `>${m[2]}`],
  [new RegExp(String.raw`\baged?\s+(over|above|more\s+than|older\s+than)\s+(\d{1,3})\b`, "i"), (m) => `>${m[2]}`],
  [new RegExp(String.raw`\b(\d{1,3})${YEARS}\s+(?:or|and)\s+(older|above|over)\b`, "i"), (m) => `>=${m[1]}`],
  [new RegExp(String.raw`\baged?\s+(\d{1,3})\s+(?:or|and)\s+(older|above|over)\b`, "i"), (m) => `>=${m[1]}`],
  [new RegExp(String.raw`\b(\d{1,3})${YEARS}\s+(?:or|and)\s+(below|under|younger)\b`, "i"), (m) => `<=${m[1]}`],
  [new RegExp(String.raw`\b(?:aged?\s+)?(\d{1,3})\s*(?:-|to)\s*(\d{1,3})\s*(?:years|yrs)\b`, "i"), (m) => `${m[1]}-${m[2]}`],
];
function ageBand(text: string): string | null {
  for (const [re, band] of AGE_PATTERNS) { const m = re.exec(text); if (m) return band(m); }
  return null;
}
/** Whether an age is in a band ageBand gives. */
function inBand(age: number, band: string): boolean {
  const m = /^(<=|>=|<|>)(\d+)$/.exec(band);
  if (m) { const n = Number(m[2]); return m[1] === "<" ? age < n : m[1] === ">" ? age > n : m[1] === "<=" ? age <= n : age >= n; }
  const [a, b] = band.split("-").map(Number);
  return age >= a && age <= b;
}
/** Whole years from a YYYY-MM-DD birth date to `today` (a Singapore day number, as singaporeDay), or null. */
export function ageOn(dateOfBirth: string | null | undefined, today: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth ?? "");
  if (!m) return null;
  const now = new Date(today * 86_400_000);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const age = now.getUTCFullYear() - y - (now.getUTCMonth() + 1 < mo || (now.getUTCMonth() + 1 === mo && now.getUTCDate() < d) ? 1 : 0);
  return age >= 0 && age < 130 ? age : null;
}
/** The benefit a row is for, without its age group: "Personal accident: Adult below 70 years of age" and "Personal
 * accident: Adult 70 years old or older" are the same benefit printed for two age groups. */
function ageStem(label: string): string {
  const head = label.includes(":") ? label.split(":")[0] : AGE_PATTERNS.reduce((t, [re]) => t.replace(new RegExp(re.source, "gi"), " "), label);
  return norm(head);
}
/** Per document, section and column: each benefit's age groups. An age group is a tier only where the same benefit is
 * printed for two or more of them side by side; one alone ("TPD for insured persons under 65 years of age") is a condition
 * of the benefit, and the row stays the person's. */
function ageAlternatives(readings: CheckedReading[]): (r: CheckedReading, b: CheckedBenefit) => boolean {
  const bands = new Map<string, Set<string>>();
  const key = (r: CheckedReading, b: CheckedBenefit) => [r.documentId, norm(b.section), norm(b.column), ageStem(`${b.benefit}`)].join("|");
  for (const r of readings) for (const b of r.benefits) {
    const band = ageBand(`${b.benefit} ${b.column ?? ""}`);
    if (!band) continue;
    const k = key(r, b);
    bands.set(k, (bands.get(k) ?? new Set()).add(band));
  }
  return (r, b) => (bands.get(key(r, b))?.size ?? 0) >= 2;
}
/** `age`: the person's age from the date of birth the household entered, or null when it entered none. `ageTier`: the row's
 * benefit is printed for two or more age groups side by side (ageAlternatives); otherwise an age in it is a condition. */
/** A column or a condition that only says the row is for an adult ("Adult", "for each adult", "an adult"), or only for a
 * child ("for each child", "a child"): its whole words, never a benefit's name ("Accompanying adult's accommodation" is paid
 * for a child's stay). TE2 round 65 #3: a product summary's "Accidental death up to $250,000 (an adult)" was shown to a
 * child of 7 beside her own $50,000. */
// "Adult", "an adult", "for each adult", "per adult", "adult only": never a count ("for one adult", "two adults"). A benefit paid
// for a parent or companion staying with the person is theirs whatever its words say (WITH_THE_PERSON; Critic on PR 1130).
const ONLY_ADULT = /^(?:(?:for|per)\s+)?(?:(?:each|an?|every)\s+)?adults?(?:\s+(?:only|insured|insured\s+persons?|members?))?\.?$/i;
/** A benefit paid for someone with the insured person: an accompanying parent's stay is the child's benefit. */
const WITH_THE_PERSON = /\b(?:accompany\w*|parents?|guardians?|companions?|escorts?|visitors?|carers?|caregivers?|family\s+member)\b/i;
const ONLY_CHILD = /^(?:(?:for|per)\s+)?(?:(?:each|a|every|one)\s+)?child(?:ren)?(?:\s+(?:only|insured|insured\s+persons?|members?))?\.?$/i;
export function tierProblem(b: Pick<CheckedBenefit, "benefit" | "column"> & { conditions?: string[] }, ownWords: string, age: number | null = null, ageTier = true): string | null {
  const tiers = [b.column ?? "", ...(b.conditions ?? [])].map((x) => x.trim().replace(/^\(|\)$/g, "").trim());
  // A row only for adults is not a child's, by the date of birth on the Family page (under 18 is a child under every plan).
  if (age != null && age < 18 && !WITH_THE_PERSON.test(b.benefit) && tiers.some((x) => ONLY_ADULT.test(x))) return "printed for an adult; the person is a child (by the date of birth on the Family page)";
  // A condition only saying "for each child" is a child tier like the row's own words; a "Child" column is left as on main.
  // A person under 18 by the Family page is a child: such a condition is theirs (TE2 on PR 1130).
  // With no date of birth, such a condition is left to the row as on main (TE2 on PR 1130): only an adult by age loses it.
  const adultByAge = age != null && age >= 18;
  const label = `${b.benefit} ${b.column ?? ""} ${!adultByAge ? "" : tiers.slice(1).filter((x) => ONLY_CHILD.test(x)).map(() => "for each child").join(" ")}`;
  if (FAMILY_TIER.test(label) && !/\bfamily\b/i.test(ownWords)) return "printed for a family plan; the person's own documents do not say their plan is a family plan";
  if (CHILD_TIER.test(label) && !/\bchild(?:ren)?\b/i.test(ownWords)) return "printed for a child; the person's own documents do not say they are insured as a child";
  const band = ageTier ? ageBand(label) : null;
  if (band && ageBand(ownWords) !== band) {
    if (age == null) return "printed for one age group of several; add this person's date of birth on the Family page to see whether it is theirs";
    if (!inBand(age, band)) return "printed for an age group the person is not in (by the date of birth on the Family page)";
  }
  return null;
}
/** What the person's own cover prints about who and what it covers: its plan, cover, product and line, and its document's
 * product and plan. */
function ownTierWords(c: PersonCover, readings: CheckedReading[]): string {
  const own = readings.find((r) => r.documentId === c.source.documentId);
  return [c.plan, c.cover, c.product, c.source.excerpt, own?.product, own?.plan, own?.tierLines].filter(Boolean).join(" \n ");
}
/** The covers the person's own document prints as not covered (its "not covered" rows), as label words: a wording's row
 * for one of them shows no amount for that person. */
const NOT_COVER_WORDS = new Set(["cover", "covers", "coverage", "rider", "riders", "benefit", "benefits", "add", "on", "optional", "option"]);
const coverHead = (label: string) => norm(label.replace(/\([^)]*\)/g, " ").split(":")[0]);
const notCoverKey = (label: string) => coverHead(label).split(" ").filter((w) => w && !NOT_COVER_WORDS.has(w)).join(" ");
/** Only a "not covered" row with no column, or in the person's own plan's column, counts; and never one whose label the
 * same schedule also prints with a covered value (an Adult column's S$100,000 beside a Child column's "Not covered"). */
function notCoveredOn(c: PersonCover, readings: CheckedReading[]): string[] {
  const own = readings.find((r) => r.documentId === c.source.documentId);
  if (!own) return [];
  const covered = new Set(own.benefits.filter((b) => b.pays !== "not_covered").map((b) => notCoverKey(b.benefit)));
  return own.benefits.filter((b) => b.pays === "not_covered" && (!headingWords(b.column) || headingWords(b.column) === headingWords(c.plan)))
    .map((b) => notCoverKey(b.benefit)).filter((k) => k && !covered.has(k));
}
const printedNotCovered = (b: CheckedBenefit, keys: string[]) => { const head = coverHead(b.benefit); return keys.some((k) => head === k || head.startsWith(`${k} `)); };

/** The covers a linked section's rows are built for. Where the person holds several policies of the cover type
 * (holdings), a section printed on one policy's own document belongs to that policy only, never to the other; a section
 * on a document that holds none of them (a wording, a product summary) belongs to each. */
function ownCovers(list: PersonCover[], documentId: string): PersonCover[] {
  // A person's own document's rows are worked out on the cover read from that document, never on another copy of the
  // cover type from another document (TE #454 3a: a renewal's two certificates, each worked out on both years' sums).
  if (list.some((c) => c.holding)) {
    const read = list.filter((c) => c.source.documentId === documentId);
    return read.length ? read : list;
  }
  const own = list.filter((c) => c.source.documentId === documentId || (c.copyDocuments ?? []).some((d) => d.documentId === documentId));
  return own.length ? own : list;
}

/** A column heading that says its figures are each insured person's ("Limit per insured person", "Maximum amount payable
 * each insured person", "Benefit limit per person"). */
const PER_PERSON_HEADING = /\b(?:per|each|every)\s+(?:insured\s+)?(?:persons?|insured)\b/i;
/** Words that name a kind of insured life. They only ever withhold a row from the per-person rule, never give one: a
 * backstop under the reader's own mark for a row such as "Child hospital cash" or a "SENIOR CITIZENS" section, should the
 * reader mark it for every named person (TE on #464). */
const KIND_OF_LIFE = /\b(?:child(?:ren)?(?:'s)?|kids?|infants?|bab(?:y|ies)|juvenile|junior|minors?|adults?|seniors?|elderly|aged|students?|spouses?|wife|husband|partner|policy\s*holder|parents?|principal|dependants?|dependents?)\b/i;
/** Words that tell one insured life from another in a row's own name ("Hospital cash Mum", "Medical expenses - Insured 1",
 * "Hospital cash Joint Life", "Accident Dad", "Hospital cash Mrs"). A role word counts only with a role before it or a tag
 * after it ("Joint Life", "Insured 1"), so "Sum insured" is not a life. A document any of whose row names holds one prints its rows per life, so none
 * of its rows is every named person's: withhold-only, like KIND_OF_LIFE, and checked after the "per insured person" phrase
 * is taken out of the name. */
const LIFE_TAG = /\b(?:mum|mom|mummy|mommy|mother|dad|daddy|father|grand(?:ma|pa|mother|father|parent|child)|granny|nana|son|daughter|brother|sister|sibling|toddler|teen(?:ager)?|youth|pensioner|retiree|mr|mrs|ms|miss|male|female|man|woman|men|women)s?\b|\b(?:main|joint|first|second|third|primary|secondary|other|co|additional|named|account|life)\s+(?:insured|assured|lives?|holder|applicant|proposer)\b|\b(?:insured|assured|lives?|holder|applicant|proposer)\s+(?:[a-z]|\d+|[ivx]+)\b/i;
/** A row of a certificate's one column of per-person limits that is for every insured person the certificate names. All
 * must hold, and any doubt gives no one (a figure for one life is never shown for another):
 * - the reader says the row is for each insured person the document names and nothing on it limits the row to some of
 *   them (forWhom "each_named_insured"; left out, it is no one's but on a plain family table, plainTable): a child's, adult's or senior's row, or "half for
 *   children" in a note, is said only in words;
 * - its column heading is made only of figure words and says "per (insured) person", and it is the only heading and
 *   column the person's own certificate or schedule prints (figureOnlyHeading): the whole table is per person;
 * - it prints a money figure, not a share of each person's sum;
 * - its section, column, name, own printed line, and the next line unless that line starts another row, print no number
 *   but its own figures (amount, cap, days): an age ("aged 65 and over", "under 18"), a child's rate beside it or another
 *   amount for someone else makes it no one's;
 * - no other row of the document prints its benefit name, or a different figure under a name sharing a word with it (one
 *   row per life, whatever words tell the lives apart);
 * - a row printed right above or below it is also marked for each named insured person: a neighbour the reader says is
 *   for some of them ("Child rate S$25 per day") may change this row for those people.
 * Each number is matched once: a child's "S$30 per day" beside a 30-day limit is a number the row does not own.
 * The row is then checked against each person's kind of life (tierProblem), and never given to anyone the certificate does
 * not name (whoseRows, documentLives). */
/** The words of a row name, possessives and the "per (insured) person" phrase taken out. */
const labelWords = (s: string) => norm(s.replace(/['’]s\b/gi, "").replace(/\b(?:per|each|every|for\s+(?:each|every))\s+(?:insured\s+)?(?:persons?|insured|lives?|members?)\b/gi, " ")).split(" ").filter(Boolean);
/** The plan or tier markers in a row's own name: a tier word ("Gold", "Basic") or the word on either side of plan, tier,
 * option, package or class ("Plan 1", "Option B", "Class A"), never a travel class ("economy class"). */
const TIER_WORD = /^(?:gold|silver|platinum|bronze|basic|standard|premier|classic|deluxe|elite|superior|executive|essential|essentials)$/;
const TIER_HEAD = /^(?:plan|plans|tier|tiers|option|options|package|packages|class)$/;
const TRAVEL_CLASS = /^(?:economy|business|first|premium|coach|travel)$/;
function tierMarkers(benefit: string): string[] {
  const ws = labelWords(benefit), out: string[] = [];
  ws.forEach((w, k) => {
    if (TIER_WORD.test(w)) out.push(w);
    if (!TIER_HEAD.test(w)) return;
    for (const n of [ws[k - 1], ws[k + 1]]) if (n && !TIER_HEAD.test(n) && !(w === "class" && TRAVEL_CLASS.test(n))) out.push(`${w.replace(/s$/, "")}:${n}`);
  });
  return out;
}
/** Whether a document's row names contrast plans or tiers: two or more different markers across them ("Gold" and "Silver",
 * "Option A" and "Option B"). Then its rows are for whoever holds each plan, never every named person's (Critic 1 on #466).
 * One "Basic" or "Standard" alone is part of a benefit's name. Withhold-only. */
function contrastsTiers(benefits: CheckedBenefit[]): boolean {
  // Two rows, each with markers, that differ: one row's own words ("Cancellation option cover") are no contrast.
  const sets = benefits.map((b) => tierMarkers(b.benefit).sort().join("|")).filter(Boolean);
  return new Set(sets).size >= 2;
}
/** Whether a row's name names an insured life: a role or relation word (LIFE_TAG), a word of a person the
 * document names, or their initials ("AR" for Asha Rao). */
function namesALife(benefit: string, people: string[]): boolean {
  const ws = labelWords(benefit), text = ws.join(" ");
  if (LIFE_TAG.test(text)) return true;
  const own = new Set<string>();
  for (const p of people) {
    const pw = norm(p).split(" ").filter(Boolean);
    pw.forEach((w) => own.add(w));
    if (pw.length > 1) own.add(pw.map((w) => w[0]).join(""));
  }
  return ws.some((w) => own.has(w));
}
/** Words that name a kind of benefit, event or thing insured. An allow-list: two rows whose names share the rest and differ
 * only in these ("Travel delay" / "Baggage delay", "Loss of baggage" / "Loss of passport") are two benefits; a word not here
 * keeps them one benefit, withheld when the figures differ (Critic 1 on #466: "Gold" / "Silver", "Mr" / "Mrs", "male" /
 * "female", "individual" / "couple"). Only ever lets a row be shown that the rest of the rule already allows. */
const BENEFIT_KIND = new Set(("travel trip journey flight flights baggage luggage belongings personal effects passport passports document documents money " +
  "delay delayed cancellation curtailment interruption postponement abandonment missed connection departure diversion overbooking " +
  "accident accidental death disablement disability dismemberment injury liability legal expenses costs cost medical dental optical " +
  "hospital hospitalisation hospitalization inpatient outpatient surgical surgery ambulance emergency evacuation repatriation rescue search " +
  "burial funeral cremation remains mortal compassionate visit follow up treatment care nursing assistance overseas domestic abroad home " +
  "loss lost theft stolen damage damaged property contents vehicle car rental excess golf ski winter sports equipment gadget mobile phone " +
  "hijack hijacking kidnap terrorism riot strike weather natural disaster fraud card credit booking hotel accommodation refund deposit " +
  "illness sickness critical cancer maternity mental health recovery convalescence quarantine pet").split(" "));
/** Whether two row names are one benefit printed once per life, by the whole name: equal before a separator ("Medical
 * expenses - X", "Medical expenses (X)"), one name the whole start or end of the other ("Hospital cash" / "Hospital cash
 * Grandma"), or equal but for words not all naming a kind of benefit (BENEFIT_KIND: a tag, a tier, a kind of life).
 * Two names that share part and differ only in benefit words ("Travel delay" / "Baggage delay", "Personal accident" /
 * "Personal liability") are two benefits, as are names that share no start or end. */
function sameBenefitPerLife(a: string, b: string): boolean {
  const head = (s: string) => norm(s.split(/\s[-–—:\/]\s?|[(\[,;]/)[0]);
  if (head(a) && head(a) === head(b) && (head(a) !== norm(a) || head(b) !== norm(b))) return true;
  const x = labelWords(a), y = labelWords(b);
  if (!x.length || !y.length) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const dx = x.slice(i, x.length - j), dy = y.slice(i, y.length - j);
  if (!dx.length || !dy.length) return true;
  if (!i && !j) return false;
  // With the rest of the name shared, they are two benefits only when what tells them apart is, on both sides, words that
  // name a kind of benefit ("Travel" / "Baggage" delay). Anything else, a plan tier ("Gold" / "Silver"), a sex, a title, a
  // plan size ("individual" / "couple"), a letter or number, may be one benefit at two figures for different people.
  return !(dx.every((w) => BENEFIT_KIND.has(w)) && dy.every((w) => BENEFIT_KIND.has(w)));
}
/** Words in a plain table's section headings or a row's own words that tell a plan, tier, family or premium apart (plainTable). */
const PLAIN_TABLE_STOP = /\b(?:plans?|tiers?|options?|packages?|class(?:es)?|famil(?:y|ies)|premiums?|individual|couple|single|per\s+(?:person|insured)|contributions?|cost\s+of\s+cover|waiv\w*|instal?l?ments?|direct\s+debit|payable\s+by)\b/i;
/** A row whose own words print a share of a sum, or name a sum insured or assured: what it pays may be each person's own. */
const NAMES_SUM = /\bsum\s+(?:insured|assured|covered)\b|%|\bper\s*cent\b/i;
/** A family schedule's one plain table of benefits, with one figure per row for every life it names (TE-ACC-20261113 family
 * PA schedule: "5  Hospital cash  GBP 50 per day ..." and "6  Medical expenses  Up to GBP 2,500 ..." under "Section |
 * Benefit | Amount payable", below an insured persons table). The row is each named insured person's only when, with
 * the reader's own "each_named_insured" (reading.ts) or with no forWhom at all (never "some_insured"), all of these hold:
 * - the document is a personal schedule or certificate with two or more lives, each holding the one cover the row is
 *   linked to (no other cover, plan or product printed for any of them on it);
 * - every line it prints outside its benefit rows and cover lines is one of the closed set of structural lines (check.ts
 *   plainBlockers: title, insurer, policy number and period, insured persons lines, the premium, column headings, page
 *   furniture, admin lines with no money, share, person, kind of life or amount-scope word, a row's own footnotes); the
 *   row's label is no payment and its figure no premium-line figure; its cell, conditions and footnotes print nothing but
 *   its label, its figures and the known shapes of a condition (onlyRowShapes); and whoseRows never gives a person more than
 *   their own printed sum insured (TE gate round 2: an allow-list, after word lists leaked in round 1);
 * - no row of the document has a column (no plan, tier, life or person columns: one figure for everyone), and no section
 *   heading names a kind of life, a person, an age, a plan, tier or family;
 * - the document prints no line making a figure one limit shared by all the lives (sharedNotes: "Limits are per family",
 *   "Aggregate limit for all insured persons", "in total under this policy");
 * - the row's own words, line and conditions name no kind of life, person, age, plan, tier, family, premium or contribution
 *   (PREMIUM too), no shared limit, no sum insured or share of one, and no words giving some lives another figure ("half",
 *   "reduced", "second and subsequent", "for those ..."; FIGURE_CHANGE); every figure in its conditions and footnotes is
 *   one of its own; each footnote mark it prints ("*", "(note b)") points to a note found on the document that is clean
 *   by the same tests (TE gate on 4a8af1a5, H1-H3);
 * - the document prints no note, anywhere outside a row's own line, that names a kind of life or an age (lifeNotes: "all
 *   benefits for a child are halved"); a note on another row's own line (row 1's "For an insured child under 18, limited to
 *   25% of the Sum Insured") is that row's (checked in perPersonRows, for a per-person column too).
 * The rest of perPersonRows then applies as for a per-person column, and whoseRows still gives a figure equal to one
 * person's own sum to that person alone. */
function plainTable(r: CheckedReading, b: CheckedBenefit, coverKey: string): boolean {
  if (r.kind !== "personal_proof" || b.column != null && norm(b.column)) return false;
  // A line anywhere that makes a figure one limit for all the lives ("Limits are per family unless stated otherwise").
  if ((r.sharedNotes ?? []).length) return false;
  // Every line outside the rows and cover lines is one of the closed set a plain schedule prints (check.ts plainBlockers).
  if (!r.plainBlockers || r.plainBlockers.length) return false;
  // A payment, never a benefit: a payment label, or a figure the premium line prints (TE gate round 2, R2-H3).
  if (PAYMENT_LABEL.test(b.benefit) || (r.premiumFigures ?? []).some((v) => b.value != null && Math.abs(v - b.value) < 0.005)) return false;
  const lives = new Set(r.covers.map((c) => norm(c.person)));
  if (lives.size < 2 || r.covers.some((c) => coverKeyOf(c) !== coverKey) || r.covers.length !== lives.size) return false;
  if (r.benefits.some((x) => norm(x.column))) return false;
  const people = [...r.namedPeople, ...r.covers.map((c) => c.person)];
  for (const x of r.benefits) {
    const h = x.section ?? "";
    if (h && (KIND_OF_LIFE.test(h) || PLAIN_TABLE_STOP.test(h) || SHARED_LIMIT.test(h) || ageBand(h) || tierMarkers(h).length || namesALife(h, people))) return false;
  }
  const own = [b.benefit, b.rowText ?? b.source.excerpt, anotherRowsNote(r, b, b.nextLine) ? "" : b.nextLine ?? "", ...b.conditions].join("\n");
  if (KIND_OF_LIFE.test(own) || PLAIN_TABLE_STOP.test(own) || SHARED_LIMIT.test(own) || FIGURE_CHANGE.test(own) || NAMES_SUM.test(own) || PREMIUM.test(own)
    || ageBand(own) || tierMarkers(b.benefit).length || namesALife(own, people)) return false;
  // A footnote mark the row prints ("GBP 50*", "(note b)") is read with its note: a mark with no note found, or a note that
  // names a life, gives another figure or a shared limit, keeps the row from each person (its figures: perPersonRows).
  for (const mark of marksIn(b.rowText ?? b.source.excerpt)) {
    const notes = plainFootnotes(r, mark);
    if (!notes.length || notes.some((t) => KIND_OF_LIFE.test(t) || FIGURE_CHANGE.test(t) || SHARED_LIMIT.test(t) || NAMES_SUM.test(t) || ageBand(t) || namesALife(t, people))) return false;
    // A note prints nothing beyond the shapes a row's own cell may print.
    if (notes.some((t) => !onlyRowShapes(t.replace(/^\s*(?:notes?\s*)?(?:\(\s*\w{1,2}\s*\)|\w{1,2}[.):]|\*{1,3}|†|‡)\s*:?/i, " ")))) return false;
  }
  // The row's own cell and its conditions print nothing but its label, its figure and the known shapes of a condition
  // (per day, in hospital, from the third day, up to 30 days, per accident, after an excess of ...): any other words may make
  // it a limit shared by all the lives or another life's figure (TE gate round 2, R2-H2). An allow-list, not words to refuse.
  const line = (b.rowText ?? b.source.excerpt).replace(/^\s*(?:section\s+)?\d{1,3}[.)]?\s*\t/i, " ");
  const label = b.benefit.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const cell = line.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${label}(?![\p{L}\p{N}])`, "iu"), " ");
  if (!onlyRowShapes(cell, true) || b.conditions.some((c) => !onlyRowShapes(c))) return false;
  return true;
}
/** A row label that names a payment, never a benefit (TE gate round 2, R2-H3). */
const PAYMENT_LABEL = /\b(?:price|fees?|premiums?|due|payable|total|quotes?|quotation|charges?|tax(?:es)?|contributions?|instal\w*|cost|debit|renewal)\b/i;
/** { perUnit } for a printed lump sum or "up to" figure whose own line prints its unit after it, unless a condition says it. */
/** A deductible, co-payment or excess (an own-share row, ownShareName) the reader stored as a plain amount keeps the period printed
 * for that very figure ("Deductible: HK$2,000 per policy year" shows "a year"): per year and per claim change what the person
 * pays (TE2 round 42 #2). A payout read as one sum keeps only the period printed straight after it (printedHowOften): "S$1,400 weekly"
 * is no S$1,400. */
export function perUnitOf(text: string | null | undefined, figure: Figure, conditions: string[], benefit = "", next?: string): { perUnit?: string } {
  if (figure.kind !== "printed" || (figure.unit !== "lump_sum" && figure.unit !== "up_to")) return {};
  const unit = printedPerUnit(text, figure.amount, next) ?? printedPerPerson(text, figure.amount, next) ?? (figure.period ? null : printedPerDay(text, figure.amount))
    ?? (!figure.period && ownShareName(benefit) ? ((p) => p ? periodWords(p) : null)(OWN_SHARE_PERIODS.find((p) => limitPeriodPrinted(p, text, figure.amount))) : null)
    ?? (figure.period || figure.unit !== "lump_sum" || ownShareName(benefit) ? null : printedHowOften(text, figure.amount));
  return unit && !conditions.some((c) => c.toLowerCase().includes(unit.toLowerCase())) ? { perUnit: unit } : {};
}
/** The shapes a plain row's cell and conditions may print besides its money figures. */
const ROW_SHAPES = [
  /\bup\s+to\s+\d{1,3}\s+(?:consecutive\s+)?(?:days?|nights?|weeks?)\b/g,
  /\b(?:payable\s+)?(?:from|after)\s+the\s+(?:\d{1,3}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+(?:consecutive\s+)?(?:day|night)\b/g,
  /\b(?:after\s+)?an?\s+excess\s+of\b/g,
  /\b(?:per|a|each)\s+(?:day|night|accident|claim|event|injury|fracture|week|month|year|period\s+of\s+insurance)\b/g,
  /\bin\s+hospital\b/g, /\bup\s+to\b/g, /\b(?:a\s+)?maximum(?:\s+of)?\b/g,
  /\b(?:and|or|the|of|a|an)\b/g,
];
function onlyRowShapes(text: string, own = false): boolean {
  let t = text;
  for (const f of [...anyMoneyFigures(t)].reverse()) t = t.slice(0, f.index) + " " + t.slice(f.index + f.length);
  t = ` ${t.toLowerCase()} `;
  if (own) t = t.replace(/\(\s*(?:note\s+)?[a-z0-9]{1,2}\s*\)|\*{1,3}|†|‡/g, " ");
  for (const re of ROW_SHAPES) t = t.replace(re, " ");
  return !/[a-z0-9]/.test(t);
}
/** The notes a footnote mark points to on the document. */
const plainFootnotes = (r: CheckedReading, mark: string) => (r.footnotes ?? []).filter((f) => f.mark === mark).map((f) => f.text);
/** The number a row's section heading gives it ("5", "Section 5", "SECTION 2 - MEDICAL BENEFITS", "5 Hospital cash" on the
 * Hospital cash row), or null. The row's own number (section-id.ts rowSectionCode) when it has one, else as before. */
function sectionNumber(b: CheckedBenefit): number | null {
  const line = b.rowText ?? b.source.excerpt;
  if (rowSectionCode(b.section, b.benefit, line) != null) return rowSectionNumber(b.section, b.benefit, line);
  const section = b.section;
  const m = /^\s*(\d{1,3})[.)]?\s*$/.exec(section ?? "") ?? /^\s*(?:section|part|item|benefit)\s+(\d{1,3})\b(?!\s*(?:years?|yrs?|%|[.,]\d))/i.exec(section ?? "");
  return m ? Number(m[1]) : null;
}
/** Whether the line after a row is another row's own note: it starts with a note mark ("Note (a):", "(a)", "*") that another
 * row of the document prints on its own line ("... maximum GBP 1,500 per accident (note a)") and this row does not. */
function anotherRowsNote(r: CheckedReading, b: CheckedBenefit, line: string | undefined): boolean {
  const m = /^\s*(?:notes?\s*)?(?:\(([a-z]|\d{1,2})\)|([a-z]|\d{1,2})[.):]|(\*{1,3}))/i.exec(line ?? "");
  if (!m) return false;
  const mark = (m[1] ?? m[2] ?? m[3]).toLowerCase();
  const marks = (t: string) => mark.startsWith("*") ? t.trimEnd().endsWith(mark) || t.includes(`${mark} `) || t.includes(`${mark}\t`)
    : new RegExp(String.raw`\(\s*(?:note\s+)?${mark}\s*\)|\bnote\s+${mark}\b`, "i").test(t);
  return !marks(b.rowText ?? b.source.excerpt) && r.benefits.some((x) => x !== b && marks(x.rowText ?? x.source.excerpt));
}
/** A word's stem for matching a label to a note: plural and singular alike ("liabilities", "delays", "expense"). */
const stemOf = (w: string) => w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 4 && /(?:sses|xes|ches|shes)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w;
const stems = (t: string) => norm(t.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")).replace(/\bmedical costs?\b/g, "medical expenses").split(" ").filter(Boolean).map(stemOf);
const LABEL_STOP = new Set(["and", "or", "of", "the", "for", "to", "in", "on", "with", "a", "an", "by", "per", "your", "you"]);
/** A benefit or limit a sharing note may name: with the lives named too, a note naming none of the rows still shares one. */
const BENEFIT_NOUN = /\b(?:limits?|maximum|amounts?|benefits?|sums?|cover|expenses?|costs?|bills?|charges?|fees?|liabilit(?:y|ies)|delays?|evacuations?|repatriations?|treatments?|baggage|luggage|belongings|cancellations?|curtailments?|hospital\w*|medical|accidents?|death|disablement|disabilit(?:y|ies)|excess(?:es)?|deductibles?|payments?|compensation|allowances?|indemnit(?:y|ies))\b/i;
/** Which per-person rows the document's sharing notes (tieLines) take from each person, worked out once per reading:
 * - a note names a row by its label (bracketed part aside) or the label's last two or more words, or its last word when
 *   that is no generic word, plural and singular alike ("Liabilities are shared ..." for "Personal liability");
 * - failing that, a note that also names the lives together names a row by any of its label's content words that is no
 *   generic word
 *   ("Evacuation is shared by all insured persons" for "Emergency medical evacuation and repatriation");
 * - a note that names the lives together and a benefit or limit, but no row, withholds every row ("Expenses are shared by
 *   the family."; "Hospital expenses ..."): when unsure, show none (gate round 10). A note naming no lives together
 *   ("Hotel rooms shared with a travel companion", "rescue costs are shared with other rescued parties") or about the
 *   premium names no row by a content word and withholds nothing on its own. */
const tiedCache = new WeakMap<CheckedReading, { all: boolean; rows: Set<CheckedBenefit> }>();
function tiedRowsOf(r: CheckedReading): { all: boolean; rows: Set<CheckedBenefit> } {
  const hit = tiedCache.get(r);
  if (hit) return hit;
  const out = { all: false, rows: new Set<CheckedBenefit>() };
  const labels = r.benefits.map((b) => {
    const w = stems(b.benefit), last = w.at(-1) ?? "";
    const phrases = w.slice(0, -1).map((_, i) => w.slice(i).join(" "));
    // Every content word of the label, its bracketed part too ("third party"), and whether its last word names it alone.
    const words = norm(b.benefit).split(" ").filter(Boolean).map(stemOf).filter((x) => x.length >= 4 && !LABEL_STOP.has(x) && !GENERIC_LAST_WORD.has(x));
    return { b, phrases, words, last: last.length >= 4 && !GENERIC_LAST_WORD.has(last) ? last : "" };
  });
  // Every label phrase of two or more words, longest first: a phrase found is taken out of the note before single words are
  // looked for, so "baggage delay" names Baggage delay and leaves no "baggage" to name Loss of baggage (gate round 15).
  const byPhrase = new Map<string, CheckedBenefit[]>();
  for (const x of labels) for (const p of x.phrases) byPhrase.set(p, [...(byPhrase.get(p) ?? []), x.b]);
  const phrases = [...byPhrase.keys()].sort((a, b) => b.split(" ").length - a.split(" ").length || b.length - a.length);
  // A single word names every row whose label prints it, wherever ("Baggage limits ..." names Loss of baggage and Baggage
  // delay; gate round 17); without a group named, only a word that is some label's last word names rows.
  const byWord = new Map<string, CheckedBenefit[]>();
  for (const x of labels) for (const w of new Set(x.words)) byWord.set(w, [...(byWord.get(w) ?? []), x.b]);
  const lastWords = new Set(labels.map((x) => x.last).filter(Boolean));
  /** The rows a note's words name, and the words left over. */
  const rowsNamed = (text: string, group: boolean) => {
    // Never a row named from inside "travelling together", "on the same trip", "submitted together" (gate round 11), nor from
    // inside a unit of time or event ("per trip", "each journey", "any one event"): no benefit's name.
    let n = ` ${stems(withoutTravelTogether(text).replace(/\b(?:per|each|every|any\s+one)\s+(?:trip|journey|event|day|claim|accident|occurrence|period|year)s?\b/gi, " ")).join(" ")} `;
    const named = new Set<CheckedBenefit>();
    for (const p of phrases) if (n.includes(` ${p} `)) { for (const b of byPhrase.get(p)!) named.add(b); n = n.split(` ${p} `).join(" | "); }
    const rest = n.split(" ").map((w) => {
      const rows = byWord.get(w);
      if (!rows || !(group || lastWords.has(w))) return w;
      for (const b of rows) named.add(b);
      return "|";
    }).join(" ");
    return Object.assign(named, { rest });
  };
  /** One rule for a note saying something is shared, pooled or joint (gate rounds 18, 19), over the whole note: with its
   * group phrase ("by the family", "with your spouse"), the closed neutral extras ("the cost of", "abroad", "in Asia", "for
   * children", "p.p.", "O/S", "item no. 1") and the neutral sentences joined to it ("It is the most we pay.") taken out,
   * - tier 1, every row: any word left that is no row's (a label word naming no row on its own: "Travel limits", "Overseas
   *   cover"), no distinctive benefit word, no listed benefit that is no row and no filler ("as", "along", "same", "related",
   *   "any", "whole", "policy", "more", ...), or no row named at all;
   * - tier 2, the rows named anywhere in it, before or after "is shared" ("Medical expenses are shared, and personal
   *   liability."): label phrases of two or more words, longest first, then single words that are some label's last word or
   *   a distinctive benefit word, each naming every row whose label prints it; "hospital" (not "hospital cash") names the
   *   medical rows; benefits that are no row ("dental", "hospital cash", "personal money", "missed connection") stay out;
   * - tier 0, none: only benefits that are no row, with no group named ("Loss and damage are shared."), as main. */
  const noteTier = (text: string, group: boolean): { tier: 0 | 1 | 2; rows: Set<CheckedBenefit> } => {
    // Each "is / are shared, pooled or joint", comma, colon, semicolon and full stop ends an item (gate round 20).
    // Brackets left empty once a neutral extra is out ("(item no. 3)") are no word.
    const raw = withoutTravelTogether(text).replace(SHARED_GROUP, " ").replace(NEUTRAL_SENTENCE, " ").replace(NEUTRAL_EXTRA, " ").replace(/\(\s*\)|\[\s*\]/g, " ");
    // Only letters, digits, spaces, apostrophes, hyphens inside words and , : ; . may be left: any other character ("&", "/",
    // "+", "|", brackets, dashes) may join a word of its own, so every row (gate round 21).
    if (/[^A-Za-z0-9\s'’,:;.-]/.test(raw) || /(?<![A-Za-z0-9])-|-(?![A-Za-z0-9])/.test(raw)) return { tier: 1, rows: new Set() };
    const plain = raw.replace(ITEM_END, " qqsep ");
    let n = ` ${stems(plain).join(" ")} `;
    const named = new Set<CheckedBenefit>();
    for (const p of phrases) if (n.includes(` ${p} `)) { for (const b of byPhrase.get(p)!) named.add(b); n = n.split(` ${p} `).join(" | "); }
    // Benefits that are no row, once the labels' own phrases are out ("personal money", "loss of passport").
    const before = n;
    n = n.replace(NON_ROW_NOUN, " | ");
    let nonRow = n !== before;
    n = n.split(" ").map((w) => {
      const rows = byWord.get(w);
      if (rows && (lastWords.has(w) || DISTINCTIVE.has(w))) { for (const b of rows) named.add(b); return "|"; }
      // "Hospital limits / treatment / expenses": the medical rows (gate round 19).
      if (w === "hospital") { for (const b of byWord.get("medical") ?? []) named.add(b); if (!byWord.get("medical")) nonRow = true; return "|"; }
      if (!rows && DISTINCTIVE.has(w)) { nonRow = true; return "|"; }
      return w;
    }).join(" ");
    // An item of filler alone ("Medical expenses and benefits", "the cover", "limits are pooled"): the whole cover, every row.
    // Items are split at "and" / "or" once the labels' own phrases are out ("evacuation and repatriation").
    const items = n.split(/\s(?:qqsep|and|or)(?=\s)/).map((x) => x.split(" ").filter((w) => w && !ITEM_NEUTRAL.has(w)));
    if (items.some((x) => x.length && x.every((w) => SHARED_FILLER.has(w)))) return { tier: 1, rows: named };
    const left = n.split(" ").filter((w) => w && w !== "|" && w !== "qqsep");
    // A word left over that is no named row's label word and no filler: about more than the rows named.
    if (left.some((w) => !SHARED_FILLER.has(w) && !(byWord.get(w)?.every((b) => named.has(b)) ?? false))) return { tier: 1, rows: named };
    if (named.size) return { tier: 2, rows: named };
    if (nonRow && !group) return { tier: 0, rows: named };
    return { tier: 1, rows: named };
  };
  /** A shared / pooled / joint note's rows: every row for whole-table words ("all", "the rest", "everything", "so are",
   * "too"; group phrases such as "all insured persons" aside) or a figure or multiple, else by the note's tier. */
  const sharedRows = (text: string): { all: boolean; rows: Set<CheckedBenefit> } => {
    if (WHOLE_TABLE.test(text.replace(GROUP_PHRASE, " ")) || CAP_LIKE.test(text.replace(NEUTRAL_EXTRA, " "))) return { all: true, rows: new Set() };
    const t = noteTier(text, bindsToGroup(text) || PEOPLE_AFTER.test(text));
    return { all: t.tier === 1, rows: t.tier === 2 ? t.rows : new Set() };
  };
  /** "Each person has their own limits [for all benefits] except X, which are shared [by <group>]." / "Limits apply per
   * person except X, ..." (or, after a kept family-cap note, "Except X, which is shared by the family."): X by the same rule
   * (gate rounds 17, 18). Any other except form: every row. */
  const exceptShared = (text: string): { all: boolean; rows: Set<CheckedBenefit> } => {
    const m = EXCEPT_SHARED_SHAPE.exec(text);
    const lead = m?.[1].trim() ?? "";
    if (!m || (lead ? !EACH_OWN_LEAD.test(lead) : !(r.capNotes ?? []).length)) return { all: true, rows: new Set() };
    return sharedRows(`${m[2]} are shared${m[3] ? ` by ${m[3]}` : ""}.`);
  };
  /** Words of a row label list ("Medical expenses", "medical, baggage and liability", "Hospital limits"): row words,
   * distinctive benefit words and filler only, one at least no filler (gate rounds 21, 22). */
  const isRowLabel = (t: string) => {
    const w = stems(t).filter((x) => x !== "and" && x !== "or" && x !== "of");
    return w.length > 0 && w.every((x) => byWord.has(x) || DISTINCTIVE.has(x) || SHARED_FILLER.has(x) || x === "hospital")
      && w.some((x) => byWord.has(x) || DISTINCTIVE.has(x) || x === "hospital");
  };
  /** "<label>: shared / pooled / joint [by <group>]." with a row label ("Medical expenses: shared."; never "Accommodation:
   * shared.", "Data: shared with partners.", "Cover type: joint.", "Liability: joint and several."): "ok" when nothing but a
   * group or "with" a non-outsider follows, "rejected" when more does (judged as a shared note, so every row; gate round 22). */
  const colonForm = (text: string): "ok" | "rejected" | null => {
    let got: "ok" | "rejected" | null = null;
    for (const m of text.matchAll(/(?:^|[.;]\s*)([^.;:]+?)\s*:\s*(shared|pooled|joint)\b(?!\s+and\s+several)([^.;]*)/gi)) {
      // "Everything else: shared.", "Medical, liability and the rest: shared.": every row.
      if (!isRowLabel(m[1])) { if (WHOLE_TABLE.test(m[1].replace(GROUP_PHRASE, " "))) return "rejected"; continue; }
      if (m[2].toLowerCase() !== "shared" && stems(m[1]).every((x) => /^(?:cover|type|basi|basis|of|the)$/.test(x))) continue;
      const ok = !m[3].replace(SHARED_GROUP, " ").trim() || (/^\s*with\b/i.test(m[3]) && !(OUTSIDER.test(m[3]) && !GROUPISH.test(m[3])));
      if (!ok) return "rejected";
      got = "ok";
    }
    return got;
  };
  /** A ";" part that is only each person's own limit, a closed shape over its whole text ("Baggage: per person.", "per
   * insured person for baggage", "each person has their own limits for baggage", "baggage limits apply per person", "baggage is per person"); any
   * other part is kept and judged (gate round 22). */
  const eachOwnPart = (part: string, own?: { except: string[]; labels: string[] }) => {
    const t = part.trim().replace(/\.$/, "").trim();
    const PP = String.raw`per\s+(?:insured\s+)?person`;
    const L = String.raw`([A-Za-z][A-Za-z ,'-]*?)`;
    const label = (x: string) => { const ok = isRowLabel(x); if (ok) own?.labels.push(x); return ok; };
    let m: RegExpExecArray | null;
    if ((m = new RegExp(`^${L}\\s*:\\s*${PP}$`, "i").exec(t))) return label(m[1]);
    if ((m = new RegExp(`^${PP}\\s+for\\s+${L}$`, "i").exec(t))) return label(m[1]);
    // The rest as each person's own: "all other limits are per person", "the rest per person", "the others are not
    // shared", "each person has their own limits for the rest", with an "except X (, which is shared)" or "but not X" tail
    // that shares X (gate rounds 23, 24).
    // The tail "except X, which ..." judged like a ";" part (gate round 25): shared / pooled / joint (by a group) shares X;
    // "also per person", "per person too", "has its own limit" or "not covered" adds nothing; anything else: every row.
    // ": X" and "(except X)" are the same tail.
    const EXC = String.raw`(?:,?\s*\(?\s*(?:except(?:\s+for)?|but\s+not)\s*:?\s*([A-Za-z][A-Za-z ,'-]*?)(?:,?\s*which\s+([^.;()]*?))?\s*\)?)?`;
    const rest = (x: RegExpExecArray | null) => {
      if (!x) return false;
      if (x[1]) { const kind = exceptClause(x[2] ?? ""); if (kind === "shared") own?.except.push(x[1]); else if (kind === "all") own?.except.push("*"); else own?.labels.push(x[1]); }
      return true;
    };
    if (rest(new RegExp(String.raw`^${REST_WORDS}\s+(?:(?:is|are|apply)\s+)?(?:${PP}|not\s+shared)${EXC}$`, "i").exec(t))) return true;
    if (rest(new RegExp(String.raw`^each\s+(?:insured\s+)?person\s+has\s+(?:their|his\s+or\s+her|his|her)\s+own\s+limits?\s+for\s+${REST_WORDS}${EXC}$`, "i").exec(t))) return true;
    if ((m = new RegExp(String.raw`^each\s+(?:insured\s+)?person\s+has\s+(?:their|his\s+or\s+her|his|her)\s+own\s+limits?(?:\s+for\s+${L})?$`, "i").exec(t))) return !m[1] || label(m[1]);
    if ((m = new RegExp(String.raw`^${L}\s+(?:limits?\s+)?apply\s+${PP}$`, "i").exec(t))) return label(m[1]);
    if ((m = new RegExp(String.raw`^${L}\s+(?:is|are)\s+${PP}$`, "i").exec(t))) return label(m[1]);
    return false;
  };
  /** What an "except X, which ..." clause says of X (gate round 25). */
  const exceptClause = (c: string): "shared" | "own" | "all" => {
    const t = c.trim().replace(/[,.\s]+$/, "");
    if (!t) return "shared";
    if (/^(?:is|are)\s+(?:also\s+)?(?:shared|pooled|joint)$/i.test(t.replace(SHARED_GROUP, " ").replace(/\s+/g, " ").trim())) return "shared";
    if (/^(?:(?:is|are)\s+(?:also\s+)?per\s+(?:insured\s+)?person(?:\s+(?:too|as\s+well))?|(?:has|have)\s+(?:its|their)\s+own\s+limits?|(?:is|are)\s+not\s+covered)$/i.test(t)) return "own";
    return "all";
  };
  /** The rows "X are shared" names: tier 2's rows, or null for every row. */
  const namedShared = (x: string): Set<CheckedBenefit> | null => { const t = noteTier(`${x} are shared.`, true); return t.tier === 2 ? t.rows : null; };
  /** A ";" part that says something of its own subject: row labels or whole-table words, then ":" or is / are / apply
   * ("Medical expenses are shared", "everything else: shared"), or each person's own limit. A part with no subject ("up to
   * S$3,000 for the family", "but no more than ...", "together the family can claim ...") qualifies the part before it
   * (gate round 23). */
  const ownSubject = (part: string) => {
    if (eachOwnPart(part)) return true;
    const m = /^\s*([A-Za-z][A-Za-z ,'-]*?)\s*(?::|\b(?:is|are|apply)\b)/i.exec(part);
    if (!m) return false;
    const label = m[1].replace(/^(?:the|your|our)\s+/i, "");
    return isRowLabel(label) || WHOLE_TABLE.test(label) || /^(?:all\s+)?(?:the\s+)?(?:other\s+)?(?:limits?|benefits?|cover|sections?)$/i.test(label);
  };
  /** One note, or one ";" part of a note, judged. */
  const judge = (text: string, tied: boolean) => {
    // A group of people named, or the certificate as the unit ("Under one certificate the limit shown is paid once."; gate round 13).
    const lives = bindsToGroup(text) && !PREMIUM.test(text);
    // "except / other than / apart from X, which ...": every row, unless it is each person's own limit except X, which is
    // shared (gate rounds 16, 17).
    if (EXCEPT.test(text)) {
      const got = exceptShared(text);
      if (got.all) out.all = true;
      for (const b of got.rows) out.rows.add(b);
      return;
    }
    // A note tying a limit to the lives together, or saying in so many words that something is shared, pooled or joint
    // (gate round 17), withholds every row, unless the whole note is only "<row label(s)> are shared by <group>." ("Liability
    // cover is shared by the family." withholds Personal liability only; gate rounds 15-17). Never a premium's.
    const colon = colonForm(text);
    const predicate = (SHARED_PREDICATE.test(text) && !outsiderWith(text)) || colon !== null;
    if (tied || (predicate && !/\b(?:premiums?|contributions?)\b/i.test(text))) {
      if (!predicate) { out.all = true; return; }
      const got = sharedRows(text);
      if (got.all) out.all = true;
      for (const b of got.rows) out.rows.add(b);
      return;
    }
    // "Medical expenses are shared with baggage.": shared with a benefit, never an outsider ("with the rental company"):
    // every row (gate round 19).
    // "The family shares the rest / everything else / all other limits": every row (gate round 23).
    if (/\bshar(?:e|es|ing)\s+(?:the\s+rest|the\s+remainder|everything(?:\s+else)?|(?:all\s+)?(?:the\s+)?others?\b|all\s+(?:the\s+)?(?:other|remaining)\b|the\s+remaining\b)/i.test(text) && !PREMIUM.test(text)) { out.all = true; return; }
    const withWhat = /\b(?:is|are)\s+(?:shared|pooled)\s+with\s+(.+)$/i.exec(text)?.[1];
    if (withWhat && !PREMIUM.test(text) && (rowsNamed(withWhat, false).size || stems(withWhat).some((w) => DISTINCTIVE.has(w)))) { out.all = true; return; }
    const named = rowsNamed(text, lives);
    for (const b of named) out.rows.add(b);
    // A note naming no row withholds every row when it names a group and a benefit or limit, shares a limit in a strong word,
    // or shares benefits or sections in a strong word among a group of people (gate rounds 10, 14, 15; never "the policy may
    // be jointly held by spouses"); never a premium's.
    if (!named.size && !PREMIUM.test(text) && ((lives && BENEFIT_NOUN.test(text)) || sharesLimitStrongly(text) || (sharesStronglyAmong(text) && (BENEFIT_NOUN.test(text) || /\b(?:sections?|parts?)\b/i.test(text))))) out.all = true;
  };
  for (const t of [...(r.tieLines ?? []), ...(r.tiedNotes ?? []).map((x) => ({ note: x }))]) {
    const tied = typeof t !== "string", raw = typeof t === "string" ? t : t.note, text = cleanNote(raw);
    // "The following (limits) are shared [by <group>]: (a) X (b) Y (c) Z.": the rows listed, each item a row label list;
    // else every row (gate round 24).
    // Markers "(a)", "a)", "(i)", "1.", "(1)", "\u2022", "-" (gate round 25).
    const listItems = (x: string) => x.split(/\(\s*(?:[a-z]|i{1,3}|iv|vi{0,3}|ix|x|\d{1,2})\s*\)|(?:^|\s)(?:[a-z]|i{1,3}|iv|vi{0,3}|ix|x|\d{1,2})[).](?=\s)|[\u2022;,]|(?:^|\s)[-\u2013](?=\s)|\band\b/i)
      .map((y) => y.trim().replace(/\.$/, "").trim()).filter(Boolean);
    // "The following are not shared / are per person: (a) X (b) Y": each person's own, nothing more (gate round 25).
    const notList = /^\s*the\s+following\s+(?:limits\s+|benefits\s+)?(?:is|are)\s+(?:not\s+shared|per\s+(?:insured\s+)?person)\s*:\s*(.+?)\s*\.?\s*$/i.exec(raw);
    if (notList && listItems(notList[1]).length && listItems(notList[1]).every(isRowLabel)) continue;
    const list = /^\s*the\s+following\s+(?:limits\s+|benefits\s+)?(?:is|are)\s+(?:shared|pooled|joint)\b([^:]*):\s*(.+?)\s*\.?\s*$/i.exec(raw);
    if (list) {
      const items = listItems(list[2]);
      const rows = list[1].replace(SHARED_GROUP, " ").trim() || !items.length || !items.every(isRowLabel) ? null : items.map(namedShared);
      if (!rows || rows.some((x) => !x)) out.all = true;
      else for (const x of rows) for (const b of x!) out.rows.add(b);
      continue;
    }
    // A ";" part that is only each person's own limit ("Medical expenses: shared; baggage: per person.") withholds nothing:
    // the note is judged without it (gate rounds 21, 22).
    const parts = text.split(";");
    // "Baggage is per person; the rest apply per family.": every row but the ones each person has (gate round 24).
    const restShared = parts.filter((x) => REST_SHARED.test(x.trim().replace(/\.$/, "").trim()));
    if (parts.length > 1 && restShared.length) {
      const own = { except: [] as string[], labels: [] as string[] };
      // "the rest apply per family, except medical, which is per person": medical is each person's too (gate round 25).
      for (const x of restShared) { const m = REST_SHARED.exec(x.trim().replace(/\.$/, "").trim()); if (m?.[1]) { if (isRowLabel(m[1])) own.labels.push(m[1]); else own.except.push("*"); } }
      const others = parts.filter((x) => !restShared.includes(x));
      if (others.length && others.every((x) => eachOwnPart(x, own)) && own.labels.length && !own.except.length) {
        const mine = own.labels.map(namedShared);
        if (mine.some((x) => !x)) out.all = true;
        else for (const b of r.benefits) if (!mine.some((x) => x!.has(b))) out.rows.add(b);
        continue;
      }
    }
    const own = { except: [] as string[], labels: [] as string[] };
    const kept = parts.filter((x) => !eachOwnPart(x, own));
    // Only when every other part has its own subject: else the each-own part is qualified by what follows it (gate round 23).
    if (parts.length < 2 || kept.length === parts.length || !kept.every(ownSubject)) { judge(text, tied); continue; }
    // "the rest are per person except baggage (, which is shared)": baggage's rows, or every row for no row label.
    for (const x of own.except) {
      const got = x !== "*" && isRowLabel(x) ? namedShared(x) : null;
      if (!got) out.all = true; else for (const b of got) out.rows.add(b);
    }
    if (kept.join("").trim()) judge(`${kept.join(";").trim().replace(/[;,.\s]*$/, "")}.`, tied);
  }
  tiedCache.set(r, out);
  return out;
}
const EXCEPT = /\b(?:except|other\s+than|apart\s+from)\b/i;
const EXCEPT_SHARED_SHAPE = /^\s*(.*?)\s*,?\s*\bexcept\s+(?:for\s+)?(.+?)\s*,?\s+which\s+(?:is|are)\s+(?:shared|pooled|joint)(?:\s+(?:by|between|among(?:st)?|for|with)\s+(.+?))?\s*\.?\s*$/i;
/** The lead of an except form that says each person has their own limits (never "for all benefits"). */
const EACH_OWN_LEAD = /^(?:(?:the\s+rest|everything\s+else|(?:all\s+)?(?:the\s+)?other\s+(?:limits|benefits)|the\s+remaining\s+limits|the\s+others)\s+(?:(?:is|are|apply)\s+)?per\s+(?:insured\s+)?(?:person|traveller|traveler)|each\s+(?:insured\s+)?(?:person|traveller|traveler|of\s+you)\s+(?:(?:usually|generally|normally)\s+)?has\s+(?:their|his\s+or\s+her|his|her|your)\s+own\s+(?:limits?|cover)(?:\s+for\s+(?:all|each|every)\s+benefits?)?|(?:the\s+)?limits?\s+(?:shown\s+)?(?:(?:usually|generally|normally)\s+)?apply\s+(?:per|to\s+each|for\s+each)\s+(?:insured\s+)?(?:person|traveller|traveler))$/i;
/** Words about every row of the table: a shared note with them shares them all (gate round 18). */
const WHOLE_TABLE = /\b(?:all|every|each\s+other|others?|the\s+rest|remainder|everything|remaining|likewise|too|as\s+well|so\s+(?:is|are)|limits\s+shown|the\s+limits|etc|e\.\s?g|such\s+as|for\s+example|including)\b/i;
/** Group phrases taken out before WHOLE_TABLE is looked for ("by all insured persons", "every insured person", "all of you"). */
const GROUP_PHRASE = /\b(?:the\s+rest\s+of\s+(?:your|the)\s+famil(?:y|ies)|the\s+rest\s+of\s+the\s+insured\s+(?:persons|people)|(?:all|every|each)\s+(?:of\s+)?(?:the\s+|your\s+)?(?:insured\s+|named\s+)?(?:persons?|people|travell?ers?|members?|famil(?:y|ies)|insured|you|them)|(?:you|them)\s+(?:all|both))\b/gi;
/** People named after a shared word ("shared with your spouse", "by you and your partner"). */
const PEOPLE_AFTER = /\b(?:shared|pooled|joint)\s+(?:by|between|among(?:st)?|with)\s+(?:you\b|your\s|the\s+(?:family|insured|household)|all\s|both\s|them\b|insured|famil|spouse|partner|child|adult|member|dependant|parent|companion|travell?er)/i;
const CAP_LIKE = /\d|%|\b(?:twice|double|treble|triple|thrice|times|per\s*cent)\b/i;
/** The group phrase after a shared word, a closed list ("by the family (members) (only)", "between you", "with your spouse",
 * "for all travellers"). */
const SHARED_GROUP = /\b(?:by|between|among(?:st)?|with|for)\s+(?:the\s+rest\s+of\s+(?:your|the)\s+famil(?:y|ies)|the\s+rest\s+of\s+the\s+insured\s+(?:persons|people)|you\s+and\s+your\s+(?:spouse|partner|children|family|companions?)|(?:(?:the|your|all(?:\s+the)?|both)\s+)?(?:whole\s+)?(?:famil(?:y|ies)(?:\s+members)?|households?|couples?|insured\s+(?:persons|people)|insured|travell?ers|members|named\s+persons|persons\s+named|group|party|of\s+you|you(?:\s+(?:all|both|two))?|everyone|everybody|them(?:\s+all)?|each\s+other|spouses?|partners?|children|companions?))(?:\s+on\s+(?:this|the)\s+(?:certificate|policy))?(?:\s+only)?\b/gi;
/** Neutral sentences that may be joined to a shared note (gate round 18). */
const NEUTRAL_SENTENCE = /\b(?:(?:or\s+)?see\s+the\s+(?:policy\s+)?wording|it\s+is\s+the\s+most\s+we\s+(?:will\s+)?pay|they\s+apply\s+per\s+(?:trip|journey|event))\s*\.?/gi;
/** Neutral extra words, a closed list: "the cost of", "abroad", "in <place>" (a closed list of places; never "in Section
 * Two", "in Total"; gate round 20), "for children", "p.p.", "O/S", "item no. 1",
 * "up to the limit shown". */
const NEUTRAL_EXTRA = /\b(?:the\s+cost\s+of|abroad|in\s+(?:abroad|overseas|locally|singapore|malaysia|indonesia|thailand|vietnam|the\s+philippines|philippines|japan|china|hong\s+kong|taiwan|(?:south\s+)?korea|india|australia|new\s+zealand|(?:south[\s-]?east\s+|east\s+|south\s+)?asia|europe|africa|(?:north\s+|south\s+|latin\s+)?america|the\s+americas|the\s+usa?|usa?|the\s+united\s+(?:states|kingdom)|united\s+(?:states|kingdom)|the\s+uk|uk|canada|the\s+middle\s+east|middle\s+east|the\s+schengen\s+area|asean)|for\s+(?:children|kids)|p\.\s?p\.?|O\/S|item\s+no\.?\s*\d+|up\s+to\s+the\s+limit\s+shown)(?=\W|$)/gi;
/** Where an item of a shared note ends (gate round 20). */
const ITEM_END = /\b(?:is|are)(?=\s+(?:(?:also|likewise|similarly|equally|still|then)\s+)?(?:shared|pooled|joint)\b)|[,;:.]/gi;
/** Words an item may print that are no noun of its own (stems). */
const ITEM_NEUTRAL = new Set(["the", "your", "our", "is", "are", "shared", "pooled", "joint"]);
/** Words a shared note may print besides rows, benefits that are no row and its group (stems). */
const SHARED_FILLER = new Set(["the", "your", "our", "limit", "cover", "benefit", "expens", "expense", "cost", "bill", "treatment", "charge", "fee", "amount", "sum", "maximum", "is", "are", "shared", "pooled", "joint", "and", "or"]);
/** Distinctive benefit words: one names every row whose label prints it (gate round 18). Stems. */
const DISTINCTIVE = new Set(["medical", "evacuation", "repatriation", "cancellation", "curtailment", "delay", "baggage", "liability", "death", "disablement", "dental", "hospital", "passport", "money"]);
/** Benefits that are no row of the usual table, after stemming ("personal money", "loss of passport", "missed connection"). */
const NON_ROW_NOUN = /\s(?:personal\s+(?:money|belonging|effect)|(?:loss\s+of\s+)?passport|missed\s+(?:connection|departure)|hospital\s+cash|legal\s+(?:expens\w*|cost\w*)|dental(?:\s+(?:expens\w*|treatment|cost\w*))?|theft|damage|loss(?=\s+(?:and|or)\s+(?:damage|theft)\s)|(?<=(?:damage|theft)\s+(?:and|or)\s+)loss)(?=\s)/g;
/** Saying something is shared, pooled or joint, never with an outsider: a person or company ("Rental car excess is shared
 * with the rental company", "with another insurer"); "pooled with the other limits" is a shared note (gate round 20). */
const SHARED_PREDICATE = /\b(?:is|are)\s+(?:(?:also|likewise|similarly|equally|still|then)\s+)?(?:shared|pooled|joint)\b(?!\s+and\s+several)/i;
/** Outsider words after "shared with": a person or company that is no insured (gate rounds 20, 21). */
const OUTSIDER = /\b(?:compan(?:y|ies)|(?:re)?insurers?|underwriters?|employers?|(?:service\s+)?providers?|operators?|firms?|agen(?:cy|cies|ts?)|landlords?|owners?|hirers?|lessors?|carriers?|airlines?|hotels?|third\s+part(?:y|ies)|parties|passengers|patients|administrators?|(?<=\b(?:our|business)\s+)partners?|us)\b/i;
/** Words making an outsider word the insured group ("other passengers on this certificate", "us and your spouse"). */
const GROUPISH = /\b(?:insured|named|on\s+(?:this|the|your)\s+(?:policy|certificate|plan|schedule)|spouses?|famil(?:y|ies)|children|companions?|households?|you)\b/i;
/** "... is shared with <an outsider>" ("Rental car excess is shared with the rental company"): no sharing among the insured. */
const outsiderWith = (text: string) => {
  const obj = /\b(?:is|are)\s+(?:(?:also|likewise|similarly|equally|still|then)\s+)?(?:shared|pooled|joint)\s+with\s+([^.;]*)/i.exec(text)?.[1];
  return !!obj && OUTSIDER.test(obj) && !GROUPISH.test(obj);
};
/** Whole-table words for "the rest" (gate rounds 23, 24). */
const REST_WORDS = String.raw`(?:(?:all\s+)?(?:the\s+)?other\s+(?:limits|benefits|sections|cover)|(?:all\s+)?(?:the\s+)?others|everything\s+else|the\s+rest|the\s+remainder|the\s+remaining(?:\s+(?:limits|benefits|sections|cover))?)`;
/** "The rest apply per family / per policy / are for the family": the rest shared (gate round 24). */
const REST_SHARED = new RegExp(String.raw`^${REST_WORDS}\s+(?:(?:is|are|apply)\s+)?(?:per\s+(?:family|policy|certificate|household)|for\s+the\s+(?:whole\s+)?family)(?:,?\s*except(?:\s+for)?\s+([A-Za-z][A-Za-z ,'-]*?),?\s*which\s+(?:is|are)\s+(?:also\s+)?per\s+(?:insured\s+)?person)?$`, "i");
/** A note with footnote markers ("*", "†", "¹", "(1)", "[2]", "(see note 3)"), invisible characters and curly quotes
 * made plain, before any word or character of it is read (gate round 22). */
const cleanNote = (t: string) => t.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "").replace(/[\u201C\u201D\u201E"]/g, "").replace(/[\u2018\u2019\u201A]/g, "'")
  .replace(/\(\s*(?:see\s+)?(?:foot)?notes?\s+\w{1,3}(?:\s+(?:overleaf|below|above|on\s+page\s+\d{1,3}))?\s*\)|,?\s*see\s+(?:foot)?notes?\s+\w{1,3}\b(?:\s+(?:overleaf|below|above))?|\(\s*\d{1,3}\s*\)|\[\s*\d{1,3}\s*\]|\(\s*[a-z]\s*\)|\(\s*(?:i{1,3}|iv|vi{0,3}|ix|x)\s*\)|\u207D[\u2070\u00B9\u00B2\u00B3\u2074-\u2079]+\u207E|\^\s*\d{1,3}|\u00A7\s*\d{1,3}/gi, " ").replace(/[*\u2020\u2021\u00A7#\u00B6\u00B9\u00B2\u00B3\u2070-\u2079]+/g, "");
/** Last words of a benefit label too general to name it alone ("Overseas medical expenses" is not named by "expenses"). */
const GENERIC_LAST_WORD = new Set(["expenses", "expense", "costs", "cost", "benefit", "benefits", "cover", "limit", "limits", "amount", "amounts", "allowance", "payment", "charges", "charge", "fees", "fee"]);
/** A row label that is a family's or household's own benefit ("Family personal liability", "Household contents"), never
 * one that names who does something ("Compassionate visit by a family member"). */
const HOUSEHOLD_LABEL = /^\s*(?:famil(?:y|ies)|households?)\b(?!\s+members?\b)/i;
/** What a column heading's note may print besides a row's own shapes: per insured person, per trip, journey or period, and
 * the currency the limits are in (per-person-shared gate round 1: "* per insured person, per trip", "* Per trip.",
 * "* Limits apply per trip and are in Singapore dollars."). */
const HEADING_NOTE_SHAPES = [
  /\b(?:per|for\s+each|each)\s+(?:insured\s+)?(?:persons?|travell?ers?|insured|members?)\b/gi,
  /\bper\s+(?:trip|journey|holiday|period(?:\s+of\s+(?:insurance|cover))?)\b/gi,
  /\b(?:shown\s+|stated\s+|expressed\s+|are\s+)?in\s+(?:[a-z]+\s+)?(?:dollars?|pounds?(?:\s+sterling)?|euros?|ringgit|yen|francs?|rupees?|sgd|gbp|usd|eur|hkd|aud|myr|nzd|chf|jpy|inr)\b/gi,
  /\b(?:all\s+)?(?:limits?|amounts?|figures?|benefits?)\b/gi, /\b(?:apply|applies|are|is|shown|stated)\b/gi,
];
/** A row under a per-person column ("Limit per insured person") is each named person's only when nothing ties it to the lives
 * together (plain-table gate round 5, R5-H2; scoped by whose words they are in per-person-shared gate round 1):
 * - no line on the document off every row's own line ties a limit to the lives together (check.ts tiedNotes: "Limits are
 *   per family", "One limit for everyone on this certificate", "... jointly"); an aggregate per event or conveyance, "all
 *   persons named above" or "total liability ... the limits shown" leave each person's own limit standing;
 * - the row's own words (label, section, column, line, the note below it, conditions) tie nothing to the lives together and
 *   name no premium or contribution; its own "in total" or "combined with travel delay" is that row's own condition, and a
 *   family names the limit's owner only as one ("per family", "family limit", a "Family personal liability" row), never "by
 *   a family member"; a row's own words withhold that row alone;
 * - the row's label is no payment and its figure no premium-line figure;
 * - each footnote mark its line or its column heading prints points to a note found on the document that names no life, no
 *   other figure, no shared limit or sum insured, and prints nothing beyond a row's own shapes, per insured person, per trip
 *   or period, and the currency (an allow-list, as for a plain row's note). */
function perPersonColumnRow(r: CheckedReading, b: CheckedBenefit, next: string): boolean {
  // A note sentence that names this row's benefit and ties it to the lives together ("Personal liability is shared by the
  // family."), even with no limit word: this row is no one's own.
  // The row is named by its label without a bracketed part ("Personal liability (third party)") or by the label's last two
  // or more words ("Overseas medical expenses" is named by "Medical expenses are shared ..."; gate round 8).
  // A note sentence that ties a benefit to the lives together withholds the rows it names; one that names the lives and a
  // benefit or limit but no row the matcher can place withholds every per-person row of the document (gate round 10).
  // A note tying a limit to the lives together (check.ts tiedNotes) withholds every row, or only the rows it names when it
  // names rows and nothing more (gate round 15).
  if ((r.tieLines ?? []).length || (r.tiedNotes ?? []).length) {
    const tied = tiedRowsOf(r);
    if (tied.all || tied.rows.has(b)) return false;
  }
  if (PAYMENT_LABEL.test(b.benefit) || (r.premiumFigures ?? []).some((v) => b.value != null && Math.abs(v - b.value) < 0.005)) return false;
  // The line below is the row's own words only when it carries on the row's cell (starts in lower case); a note line
  // printed under the table is read by the note-line rule (check.ts tiedNotes; per-person-shared gate round 3).
  const words = [b.benefit, b.section ?? "", b.column ?? "", b.rowText ?? b.source.excerpt, /^\s*[a-z]/.test(next) ? next : "", ...b.conditions].join("\n");
  if (TIED_TO_LIVES.test(words) || livesTogether(words) || HOUSEHOLD_LABEL.test(b.benefit) || HOUSEHOLD_LABEL.test(b.section ?? "") || PREMIUM.test(words) || PAYMENT_LABEL.test(b.section ?? "")) return false;
  const people = [...r.namedPeople, ...r.covers.map((c) => c.person)];
  for (const mark of new Set([...marksIn(b.rowText ?? b.source.excerpt), ...(b.columnMarks ?? [])])) {
    const notes = plainFootnotes(r, mark);
    if (!notes.length || notes.some((t) => KIND_OF_LIFE.test(t) || FIGURE_CHANGE.test(t) || SHARED_LIMIT.test(t) || TIED_TO_LIVES.test(t) || NAMES_SUM.test(t) || PREMIUM.test(t) || ageBand(t) || namesALife(t, people)
      || !onlyRowShapes(HEADING_NOTE_SHAPES.reduce((x, re) => x.replace(re, " "), ` ${t.replace(/^\s*(?:notes?\s*)?(?:\(\s*\w{1,2}\s*\)|\w{1,2}[.):]|\*{1,3}|†|‡)\s*:?/i, " ")} `)))) return false;
  }
  return true;
}
/** The words a row's label may print, all of them, for an unmarked row to be each named person's (each-person gate round 1,
 * EP-H1): a closed set of per-life benefit kinds and connector words. Any other word ("Maternity", "Orphan", "Funeral",
 * "Household", "Weekly income", "Employee", "for her") may limit the row to some lives or to the family, so the row stays
 * no one's without the reader's mark. An allow-list, never a list of words to refuse. */
const PER_LIFE_KIND = new Set(("hospital hospitalisation hospitalization daily cash medical expenses expense treatment reimbursement ambulance " +
  "fracture fractures burns dental physiotherapy outpatient inpatient surgical room board icu and of for per day in the a an").split(" "));
/** Whether every word of a row's label, and of its section heading (its number and the word "section" aside), is a
 * per-life benefit kind (PER_LIFE_KIND). */
function perLifeKindLabel(b: CheckedBenefit): boolean {
  const words = (t: string) => norm(t.replace(/&/g, " and ")).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(Boolean);
  const label = words(b.benefit);
  const section = words(b.section ?? "").filter((w) => !/^\d+[a-z]?$/.test(w) && w !== "section");
  return label.length > 0 && [...label, ...section].every((w) => PER_LIFE_KIND.has(w));
}
/** The words a line printed over or inside a plain table (its title, column headings, a sub-heading) may print, all of
 * them ("max" and "sterling" are no words of it: "Maximum", and "pound sterling" read as a currency; EP-L1), for an unmarked row to be each named person's (each-person gate round 2, EP-H2): "table / schedule / summary of
 * benefits", section, benefit, amount, payable, limit, maximum, "per / each insured person", an "all amounts in <currency>"
 * note and connector words. Any other word ("BENEFITS FOR THE POLICYHOLDER", "Amount payable for her", "... to the Life
 * Assured", "Employee") may make the table one life's, so its rows stay no one's without the reader's mark. */
const PLAIN_HEAD = new Set(("table schedule summary of benefit benefits section sections no amount amounts payable limit limits maximum " +
  "per each insured person persons all are shown stated in for the a an and " +
  "currency cur gbp sgd usd myr eur hkd aud rm dollar dollars pound pounds ringgit euro euros").split(" "));
/** Words after which an article starts no plain phrase: "insured person A", "Section A" name one life or part. */
const NOT_BEFORE_ARTICLE = new Set(["person", "persons", "insured", "section", "sections"]);
/** A heading line's words, with each currency sign or name read as one token first ("S$", "US$", "U.S.$", "U.S.", "US
 * dollars", "Singapore dollars"), so no single letter is left to stand for a currency (each-person gate round 3, EP-H3). */
function headWords(line: string): string[] {
  const t = ` ${line.toLowerCase()} `
    .replace(/\b(?:u\.?\s?s\.?|united\s+states|singapore|hong\s+kong|australian)\s+dollars?\b/g, " cur ")
    // "Pound sterling": "sterling" only right after "pound", never alone (a nickname: each-person gate EP-L1).
    .replace(/\bpounds?\s+sterling\b/g, " cur ")
    .replace(/(?<![a-z0-9])(?:u\.?\s?s\.?\s?\$|s\s?\$|hk\s?\$|a\s?\$|\u00a3|\u20ac)/g, " cur ")
    .replace(/(?<![a-z0-9])u\.s\.(?![a-z0-9])/g, " cur ");
  return norm(t).split(" ").filter(Boolean);
}
/** Whether every table head line the document prints (check.ts tableHeads), and the row's own column heading, is plain:
 * each line prints at least one word (the cap's sentinel and a line of marks alone fail; EP-M1), every word is in
 * PLAIN_HEAD, and "a" or "an" is followed by another plain word and never follows person, insured or section ("Benefits
 * for insured person A", "Section A benefits"; EP-H3); no letter or number outside ASCII, and no currency sign right after
 * person, insured or section (EP-H5); no word of a name the document or the household holds (EP-H6). */
function plainHeads(r: CheckedReading, b: CheckedBenefit, householdNames: string[] = []): boolean {
  if (!r.tableHeads) return false;
  // A word of any name the document names or the household holds ("Max", "Sterling") is a person, even where it is also
  // a plain heading word ("Amount payable for Max", "Amount payable (Sterling)"; each-person gate round 5, EP-H6).
  const nameWords = new Set([...r.namedPeople, ...r.covers.map((c) => c.person), ...householdNames].flatMap((n) => norm(n).split(" ")).filter(Boolean));
  const plain = (line: string) => {
    if (line.includes("\u0000")) return false;
    // A letter or number outside ASCII ("Benefits for 陈伟明", "insured person Ａ / Α / Ⓐ / 一") is one no word list here can
    // read: not plain (each-person gate round 4, EP-H5). The currency signs £ and € are read as tokens first.
    if (/[^\x00-\x7f]/u.test(line.replace(/[\u00a3\u20ac]/g, "$"))) return false;
    const ws = headWords(line);
    // A currency sign right after person, insured or section ("insured person A$", "insured person £") may be a life's tag.
    if (norm(line).split(" ").some((w) => nameWords.has(w))) return false;
    return ws.length > 0 && ws.every((w, i) => PLAIN_HEAD.has(w) && !(w === "cur" && i > 0 && NOT_BEFORE_ARTICLE.has(ws[i - 1])) && (!(w === "a" || w === "an")
      || (i + 1 < ws.length && PLAIN_HEAD.has(ws[i + 1]) && ws[i + 1] !== "a" && ws[i + 1] !== "an" && !(i > 0 && NOT_BEFORE_ARTICLE.has(ws[i - 1])))));
  };
  return r.tableHeads.every(plain) && (!(b.column ?? "").trim() || plain(b.column!));
}
/** When a child's cover ends, which says nothing of what a child is paid: "A child is covered until age 21." */
const CHILD_UNTIL = /^(?:a|each|every|any)\s+(?:insured\s+)?child\s+is\s+(?:covered|insured)\s+(?:until|up\s+to)\s+(?:the\s+)?(?:age\s+(?:of\s+)?)?\d{1,2}(?:\s+years?(?:\s+old)?)?\.?$/i;
function perPersonRows(readings: CheckedReading[], columnsOn: Map<string, Set<string>>, ownProof: (documentId: string, coverKey: string) => boolean, householdNames: string[] = []) {
  const figure = (x: CheckedBenefit) => `${x.pays}|${x.value}|${x.currency ?? ""}|${x.period ?? ""}`;
  const firstLine = (t: string) => norm(t.split("\n")[0]);
  return (r: CheckedReading, b: CheckedBenefit, coverKey: string): false | "column" | "plain" | "line" => {
    /** With no forWhom from the reader, what the document prints must show its one plain table is read for each insured
     * person, beyond plainTable's closed set of lines (TE-ACC-20261115-R4 H1-C). All must hold:
     * - one policy: one policy number on every life's cover line, or none printed (no two policies printed together);
     * - no benefit printed twice, by one name or one name and the same name with words after it ("Hospital cash" and
     *   "Hospital cash for a child under 18"): such a document prints its rows per life, even with no word saying whose;
     * - each life prints its own sum insured on the document, and they are not all the same (one sum shared by the lives,
     *   as on a joint-life schedule, is no sign);
     * - another row of the table pays a share of "the Sum Insured" and names no kind of life: a figure only each person's
     *   own sum can give, so the table is read per person. */
    const tableIsEachPersons = () => {
      if (new Set(r.covers.map((c) => norm(c.policyNumber ?? ""))).size > 1) return false;
      const twice = (a: string, c: string) => { const x = labelWords(a).join(" "), y = labelWords(c).join(" ");
        return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `)); };
      if (r.benefits.some((x, i) => r.benefits.some((y, j) => j > i && twice(x.benefit, y.benefit)))) return false;
      const sums = r.covers.map((c) => c.sumInsured);
      if (sums.some((v) => v == null) || new Set(sums).size < 2) return false;
      return r.benefits.some((x) => x.pays === "percent" && x.percentOf === "sum_insured" && x.forWhom !== "some_insured"
        && !KIND_OF_LIFE.test(`${x.benefit} ${x.section ?? ""} ${x.rowText ?? x.source.excerpt} ${x.conditions.join(" ")}`));
    };
    // The reader, which sees the whole document, says the row is each named insured person's and nothing limits it to some
    // (a child's, an adult's, a senior's row; "half for children"): words no layout rule can read (Critic and TE on this rule).
    // A row the reader says is for some of them is no one's. A row the reader leaves unmarked is each named person's only
    // by what the document itself prints: a family schedule's one plain table, where every line off the rows is one of the
    // closed set of structural lines and nothing names a life, a share, a tier or a shared limit (plainTable), with the
    // rest of this rule as for a marked row (TE-ACC-20261115-R4 H1-C: the reader left forWhom out on "5 Hospital cash"
    // and "6 Medical expenses", which R3's reader had marked; the figures must not depend on that field).
    if (b.forWhom != null && b.forWhom !== "each_named_insured") return false;
    const marked = b.forWhom === "each_named_insured";
    if (b.value == null || b.pays === "percent" || b.pays === "not_covered") return false;
    // Its own whole line says "each insured person": what the other rows say of one person ("Accidental death, Ann Lee: ...")
    // doesn't change it, and no other line of the document leaves anyone out (each-person-line.ts). A row for some lives, a note about a kind of life or a shared limit still does, and so does the
    // same benefit printed again.
    if (marked && !(b.column ?? "").trim() && b.eachPersonOwnLine && (b.pays === "amount" || b.pays === "up_to" || b.pays === "per_day"))
      return ownProof(r.documentId, coverKey) && !(r.lifeNotes ?? []).length && !contrastsTiers(r.benefits)
        && !KIND_OF_LIFE.test([b.benefit, b.section ?? "", b.rowText ?? b.source.excerpt, CHILD_UNTIL.test((b.nextLine ?? "").trim()) ? "" : b.nextLine ?? "", ...b.conditions].join(" "))
        && !r.benefits.some((x) => x !== b && (norm(x.benefit) === norm(b.benefit) || (x.value != null && figure(x) !== figure(b) && sameBenefitPerLife(x.benefit, b.benefit))))
        && perPersonColumnRow(r, b, "") ? "line" : false;
    // A column that says "per (insured) person", or a family schedule's one plain table (plainTable).
    const plain = !PER_PERSON_HEADING.test(b.column ?? "") && plainTable(r, b, coverKey);
    if (!plain && (!marked || !PER_PERSON_HEADING.test(b.column ?? ""))) return false;
    // With no mark, the document itself must show its one table is read for each insured person (tableIsEachPersons), and
    // the row's label and section print only per-life benefit kinds (perLifeKindLabel), and every title and heading over or
    // inside the table prints only plain table words (plainHeads).
    if (!marked && (!tableIsEachPersons() || !perLifeKindLabel(b) || !plainHeads(r, b, householdNames))) return false;
    // A note anywhere on the document, off every row's own line, that names a kind of life or an age ("Note: for insured
    // children the limits are 50% of those shown") may change any row for some of the lives (check.ts lifeNotes).
    if ((r.lifeNotes ?? []).length) return false;
    if (KIND_OF_LIFE.test(`${b.benefit} ${b.section ?? ""} ${b.column ?? ""} ${b.rowText ?? b.source.excerpt} ${b.nextLine ?? ""}`)) return false;
    if ((!plain && !figureOnlyHeading(b.column, (columnsOn.get(r.documentId)?.size ?? 0) === 1)) || !ownProof(r.documentId, coverKey)) return false;
    const others = r.benefits.filter((x) => x !== b);
    // A document that tells its lives apart in its row names prints its rows per life: none of them is every person's.
    if (r.benefits.some((x) => namesALife(x.benefit, [...r.namedPeople, ...r.covers.map((c) => c.person)])) || contrastsTiers(r.benefits)) return false;
    // The same benefit printed again, or printed once per life with a tag ("Medical expenses - Insured 1"), is no one's;
    // distinct benefits whose names share a word ("Travel delay", "Baggage delay") are each their own row.
    if (others.some((x) => norm(x.benefit) === norm(b.benefit) || (x.value != null && figure(x) !== figure(b) && sameBenefitPerLife(x.benefit, b.benefit)))) return false;
    // The rows whose own printed line is the line right below or above this row's.
    const rowAt = (line: string | undefined) => line && norm(line) ? others.filter((x) => { const f = firstLine(x.rowText ?? x.source.excerpt), l = norm((x.rowText ?? x.source.excerpt).split("\n").at(-1) ?? "");
      return (f && norm(line).startsWith(f)) || l === norm(line); }) : [];
    // A row read from another row's footnote ("Note (a): a compound fracture ..." under row 6, its mark printed on row 3) is
    // that row's note, not this row's neighbour (TE gate round 3, MEDIUM); the note itself is held to check.ts ownNote.
    const footnoteRow = (x: CheckedBenefit) => { const m = noteMarkOf((x.rowText ?? x.source.excerpt).split("\n")[0]);
      return !!m && r.benefits.some((y) => y !== x && y !== b && marksIn(y.rowText ?? y.source.excerpt).includes(m)); };
    const below = rowAt(b.nextLine).filter((x) => !footnoteRow(x)), above = rowAt(b.prevLine).filter((x) => !footnoteRow(x));
    // In a plain table, a neighbour that is a share of each person's own sum insured, unmarked and naming no kind of life,
    // is no other life's figure for this row (a family PA schedule's "4  Fracture of skull ...  5% of the Sum Insured").
    const shareOfOwnSum = (x: CheckedBenefit) => plain && x.forWhom == null && x.pays === "percent" && x.percentOf === "sum_insured"
      && !KIND_OF_LIFE.test(`${x.benefit} ${x.rowText ?? x.source.excerpt} ${x.conditions.join(" ")}`);
    // In a plain table, an unmarked neighbour that is itself a plain row by the document's own print (plainTable: no life,
    // age, share, tier, shared limit or other figure in its words; tableIsEachPersons) changes nothing for some of the lives either.
    const plainNeighbour = (x: CheckedBenefit) => plain && x.forWhom == null && perLifeKindLabel(x) && plainHeads(r, x, householdNames) && tableIsEachPersons() && plainTable(r, x, coverKey);
    if ([...below, ...above].some((x) => x.forWhom !== "each_named_insured" && !shareOfOwnSum(x) && !plainNeighbour(x))) return false;
    const next = below.length || (plain && anotherRowsNote(r, b, b.nextLine)) ? "" : b.nextLine ?? "";
    if (!plain && !perPersonColumnRow(r, b, next)) return false;
    // Each number printed may be one of the row's own figures once (amount, cap, days), never twice. The row's own section
    // number, printed in its heading and as the first cell of its line ("5  Hospital cash ..."), is its number, not a figure.
    const own = [b.value, b.cap, b.maxDays, b.fromDay].filter((n): n is number => n != null);
    const num = sectionNumber(b);
    if (num != null) {
      own.push(num);
      if (new RegExp(String.raw`^\s*${num}[.)]?\t`).test(b.rowText ?? b.source.excerpt)) own.push(num);
    }
    // In a plain table, the excess the row prints for itself ("after an excess of GBP 100 per claim") is its own too.
    if (plain) for (const m of [b.rowText ?? b.source.excerpt, next, ...b.conditions].join("\n").matchAll(/\b(?:an?\s+)?(?:excess|deductible)\s+(?:of\s+)?(?:\p{Lu}{1,3}\s?)?\p{Sc}?\s?(\d[\d,]*(?:\.\d+)?)/giu)) own.push(Number(m[1].replace(/,/g, "")));
    const owned = new Set(own);
    for (const n of numbersIn([b.section, b.column, b.benefit, b.rowText ?? b.source.excerpt, next].filter(Boolean).join("\n"))) {
      const i = own.indexOf(n);
      if (i < 0) return false;
      own.splice(i, 1);
    }
    // In a plain table the row's conditions and footnotes are its words too: a figure in them that is none of the row's own
    // ("* GBP 25 per day for those in full-time education") is another life's (TE gate H2). A condition that repeats the
    // row's own line was counted with it.
    if (plain) {
      const line = norm(b.rowText ?? b.source.excerpt);
      const more = [...b.conditions.filter((c) => !line.includes(norm(c))), ...marksIn(b.rowText ?? b.source.excerpt).flatMap((m) => plainFootnotes(r, m))];
      if (numbersIn(more.join("\n")).some((n) => !owned.has(n))) return false;
    }
    return plain ? "plain" : "column";
  };
}
/** Words that may make a figure some people's only, or one amount for several, on a plan column's row or a line beside its
 * table (planColumnHolders): with any of them the row is shown for no one. */
const PLAN_ROW_RISK = /\b(?:only|limited|reduc\w*|appl(?:y|ies|ied|icable)|class(?:es)?|principal|main|primary|employed|employment|working|occupations?|except\w*|exclud\w*|subject\s+to|famil(?:y|ies)|household|policy\s*holders?|policy\s*owners?|proposers?|first|second|third|named|dependa?nts?|spouses?|child(?:ren)?|adults?|once|shar\w*|aggregate|combined|together|half|per\s*cent|percent|endorsements?|see|refer|unless|other\s+than|instead)\b|%/i;
/** A line of particulars fields alone ("Policy number: X | Policyholder: Ann Lee | Period of insurance: ..."): each cell is
 * one field of a closed list. */
const PARTICULARS_FIELD = /^(?:(?:policy|certificate|schedule|contract|reference|member(?:ship)?)\s*(?:number|no\.?|#)|policy\s*holder|policy\s*owner|insurer|insured\s+by|period(?:\s+of\s+(?:insurance|cover))?|issue\s+date|date\s+of\s+issue|issued(?:\s+on)?|effective\s+date|start\s+date|commencement\s+date|expiry\s+date|end\s+date|renewal\s+date|currency|area|territory|agent|adviser|intermediary|branch)\s*:\s*\S[^:]*$/i;
const particularsLine = (line: string) => { const cells = line.split(/\t|\s{3,}/).map((c) => c.trim()).filter(Boolean); return cells.length > 0 && cells.every((c) => PARTICULARS_FIELD.test(c)); };
/** Whole lines a schedule prints that say nothing about any amount or person. A closed list of shapes. */
const CURRENCY_NAME = String.raw`(?:(?:singapore|us|u\.s\.|united\s+states|hong\s+kong|australian|new\s+zealand|canadian)\s+dollars?|dollars|ringgit(?:\s+malaysia)?|pounds?(?:\s+sterling)?|sterling|euros?|rupees|yen|baht|[A-Z]{3}|[A-Z]{0,2}\$|RM)`;
const PRINTED_DATE = String.raw`(?:\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})`;
const CLOSED_LINE = new RegExp("^(?:" + [
  String.raw`page\s+\d{1,3}(?:\s+of\s+\d{1,3})?`, String.raw`e\.?\s*&\s*o\.?\s*e\.?`, String.raw`authori[sz]ed\s+signat(?:ure|ory)`, String.raw`stamp\s+duty\s+paid\.?`,
  String.raw`(?:[a-z]{1,12}\.\s+)?(?:all\s+)?(?:amounts|benefits|figures)\s+(?:are\s+)?(?:shown\s+)?in\s+${CURRENCY_NAME}(?:\s*\(${CURRENCY_NAME}\))?\.?`, String.raw`(?:policy\s+)?currency\s*:\s*${CURRENCY_NAME}`,
  String.raw`please\s+read\s+(?:this\s+schedule\s+)?(?:together\s+)?with\s+(?:the|your)\s+policy(?:\s+wording)?\.?`, String.raw`this\s+schedule\s+forms\s+part\s+of\s+(?:the|your)\s+policy\.?`,
  String.raw`thank\s+you\s+for\s+(?:insuring|choosing)\s+(?:with\s+)?us\.?`, String.raw`cover\s+(?:is|applies)\s+worldwide(?:,\s+24\s+hours\s+a\s+day)?\.?`,
  String.raw`issued\s+(?:(?:in|at)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}(?:\s+on\s+${PRINTED_DATE})?|on\s+${PRINTED_DATE}(?:\s+(?:in|at)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})?)\.?`,
  String.raw`area(?:\s+of\s+cover)?\s*:\s*(?:worldwide|[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})`,
  String.raw`(?:for\s+claims\s+call|(?:claims\s+|customer\s+service\s+)?(?:hotline|helpline|tel(?:ephone)?|phone|fax|call)\s*:?)\s*\+?[\d ()-]{6,}\.?`,
].join("|") + ")$", "i");
/** Why a section's rows are shown for no one when its document prints the cover for two or more people and the rows do
 * not say whose they are (whoseRows). */
export const NOT_TOLD_WHY = "printed for more than one person on this document, and these rows do not say whose they are: not shown for anyone";
/** Whose a linked section's row is, by what its own document prints (joint schedule fix, 10 Nov: a section linked by cover
 * type was shown for every holder of that type, so one life's amounts showed for the other life on a joint schedule).
 * `undefined`: every holder of the cover type, as before (a wording or product summary, a document that prints no one's
 * cover of that type). A heading that is one holder's life gives the row to that holder alone, wherever. Otherwise the people the row may be shown for: when the document prints the cover for exactly one
 * holder, only that holder (never another holder whose own cover is printed elsewhere); when it prints it for two or more,
 * only the one whose life the row's column or section heading is (headingIsLife; never its own line, which may name a payee);
 * when no one life is the heading, those whose own sum printed on that document is the row's figure; otherwise no one (an empty set). Never by page or position. A row that prints
 * no figure of its own, or one worked out on each person's own sum insured, is every holder's. */
function whoseRows(documentId: string, b: CheckedBenefit, coverKey: string, covers: PersonCover[], family: FamilyMember[], perPerson: false | "column" | "plain" | "line" = false, roleHolders: Set<string> | null = null, sectionColumns: (string | null)[] = []): Set<string> | undefined {
  // A block or column heading that is a holder's life (Critic #406 X1, J1): only that holder, wherever the document prints
  // covers or none (a benefit summary with one column per person).
  const holders = [...new Set(covers.filter((c) => c.coverKey === coverKey).map((c) => c.personId))];
  const namesOf = (id: string) => [...covers.filter((c) => c.personId === id).map((c) => c.person), family.find((m) => m.id === id)?.display_name ?? ""];
  // "Hospital cash: Arlo Renner S$150 a day, Mabel Renner S$100 a day": the amount beside each name is that person's alone.
  if (b.lineLife) { const named = holders.filter((id) => headingIsLife(b.lineLife!, namesOf(id))); return new Set(named.length === 1 ? named : []); }
  const headed = holders.filter((id) => [b.column, b.section].some((h) => headingIsLife(h, namesOf(id))));
  if (headed.length === 1) return new Set(headed);
  // A column headed with one named life's given name alone ("Benefit | Thanh | Olivia | Mai"; givenNameLife): only the holder
  // that life is, when exactly one is (TE2 round 65 #1).
  if (!headed.length && b.column) {
    const lives = [...new Set(covers.filter((c) => c.source.documentId === documentId || (c.copyDocuments ?? []).some((d) => d.documentId === documentId)).map((c) => c.person))];
    const life = givenNameLife(b.column, lives, sectionColumns);
    const given = life ? holders.filter((id) => covers.some((c) => c.personId === id && norm(c.person) === life)) : [];
    if (given.length === 1) return new Set(given);
  }
  // A row in a role column its own table sets against another role column ("Employee" beside "Spouse"), on a document that
  // prints which class each person is (roleColumnHolders): only the people printed with that column's role, also when the
  // document prints one person only (their own column is not the other class's).
  if (roleHolders) return roleHolders;
  // A row whose figure is worked out on each person's own sum insured, or that prints none, is right for every holder (a
  // scheme summary's "Death Benefit" for each member): only a row that prints its own figure can be one life's.
  if (b.value == null || (b.pays === "percent" && b.percentOf === "sum_insured")) return undefined;
  const onDoc = (c: PersonCover) => c.source.documentId === documentId || (c.copyDocuments ?? []).some((d) => d.documentId === documentId);
  let printed = covers.filter((c) => c.coverKey === coverKey && onDoc(c));
  // The cover type is not printed on this document, but its holders' other covers are (a personal schedule whose rider is
  // printed only as a benefit section): those holders only.
  if (!printed.length) printed = covers.filter((c) => holders.includes(c.personId) && onDoc(c));
  const ids = new Set(printed.map((c) => c.personId));
  if (!ids.size) return undefined;
  if (ids.size === 1) return ids;
  // No one life is the heading: the people whose own sum printed on this document is the row's figure (DC, 10 Nov). Never
  // anyone else: no one is shown an amount that is not theirs.
  const own = (c: PersonCover) => c.confirmation ? c.confirmation.printed : c.sumInsured;
  const bySum = new Set([...ids].filter((id) => printed.some((c) => c.personId === id && own(c) != null && own(c) === b.value
    && (!c.currency || !b.currency || c.currency === b.currency))));
  // A certificate's one column of per-person limits (perPersonRow): every insured person it names, unless the row's
  // label names one of them. Each is still checked against the row's kind of life (tierProblem in assembleTable).
  if ((!bySum.size && perPerson) || perPerson === "line") {
    const label = `${b.benefit} ${b.section ?? ""}`;
    const names = [...covers.filter(onDoc).map((c) => c.person), ...family.flatMap((m) => [m.display_name, m.preferred_name ?? ""])];
    if (!names.some((n) => norm(n).split(" ").some((w) => w && ` ${norm(label)} `.includes(` ${w} `)))) {
      // A family schedule's plain row never gives a person more than their own printed sum insured (TE gate round 2, R2-M2:
      // a fixed GBP 40,000 row on a child insured for GBP 25,000): only those whose own sum on this document is printed and
      // at least the row's figure, in the row's currency.
      if (perPerson === "plain") return new Set([...ids].filter((id) => { const own = printed.filter((c) => c.personId === id).map((c) => ({ v: c.confirmation ? c.confirmation.printed : c.sumInsured, cur: c.currency }));
        return own.length > 0 && own.every((x) => x.v != null && x.v >= b.value! && (!x.cur || !b.currency || x.cur === b.currency)); }));
      return ids;
    }
  }
  // Otherwise no one's own sum: no one, whatever the row says. A family schedule's shared table cannot show whose a figure is: an
  // age group's, a child's or another life's figure can sit in its section, its line or its name (#449, and the Critic on
  // the #447 merge: "per insured person" rows in an "aged 65 and over" section, or with a child's rate beside them).
  return bySum;
}
/** A column heading's name words for otherLifeColumn: brackets ("Ann Lee (Policyholder)"), a title before the name ("Mr",
 * "Ms", "Dr") and an id after it (a word with a digit: "S1234567A") are not part of the name. */
const headingName = (column: string) => norm(column.replace(/\([^()]*\)|\[[^\[\]]*\]/g, " ")).split(" ").filter((w, i, all) => w && !(/\d/.test(w) && i > 0)
  && !(/^(?:mr|mrs|ms|miss|mdm|madam|mdme|dr|master|encik|puan|cik)$/.test(w) && all.length > 2));
const lifeWords = (name: string) => norm(name).split(" ").filter(Boolean);
const sameWords = (a: string[], b: string[]) => a.length === b.length && a.every((w) => b.includes(w));
/** Two spellings that may be one person: every word of the shorter is a word of the longer, an initial standing for a word
 * that starts with it ("Ann Lee" / "Ann Mei Lee", "A. Lee" / "Ann Lee"). */
const alikeNames = (a: string[], b: string[]) => { const [few, many] = a.length <= b.length ? [a, b] : [b, a];
  return few.length > 0 && few.every((w) => many.some((m) => m === w || (w.length === 1 && m.startsWith(w)) || (m.length === 1 && w.startsWith(m)))); };
/** The one named life of a document whose given name a column heading is ("Benefit | Thanh | Olivia | Mai": TE2 round 65 #1),
 * or null. The heading's words must be the first words of that life's full name, or its last words (a name printed family
 * name first: "Mei Ling" for "Tan Mei Ling"), never the whole name (otherLifeColumn reads full names), and fit no other
 * life the document names: a family name shared by two lives ("Lee") or a given name two lives share is nobody's. Only a
 * heading of letters and spaces: no figure, plan word or bracket. */
export function givenNameLife(column: string | null, names: string[], sectionColumns: (string | null)[] = []): string | null {
  // Every column heading of its table must be such a heading, each of a different life: a plan column beside a person who
  // happens to share its word ("Gold | Silver" with a life named Gold Tan) is never reassigned (Critic on PR 1127). Two or
  // more headings: a table's one column headed with a word some person's name shares is not told apart from a plan's (Critic
  // LOW on PR 1127). With no columns given, nothing is read as a life (fails closed).
  const heads = [...new Set(sectionColumns.filter((c): c is string => !!c && !!c.trim()).map((c) => c.trim()))];
  const lifeOf = heads.map((h) => givenNameHead(h, names));
  if (heads.length < 2 || lifeOf.some((x) => !x) || new Set(lifeOf).size !== lifeOf.length) return null;
  return givenNameHead(column, names);
}
/** Titles printed before a given name in a heading ("Mr Thanh", "Miss Mai"). A closed list. */
const NAME_TITLE = /^(?:mr|mrs|ms|miss|mdm|madam|mdme|dr|master|encik|puan|cik|mx)\.?\s+/i;
/** One heading's life (see givenNameLife): a bracketed note after the name ("Thanh (Policyholder)", "Mai (Child)") and a
 * title before it ("Mr Thanh") are not part of it (TE2 on PR 1127). */
function givenNameHead(column: string | null, names: string[]): string | null {
  // A bracket that names a plan, option, tier or class is never stripped (Critic LOW: "Gold (Plan A)").
  if (/[(\[][^)\]]*\b(?:plans?|options?|tiers?|class|levels?|packages?)\b/i.test(column ?? "")) return null;
  const bare = (column ?? "").replace(/\([^()]*\)|\[[^\[\]]*\]/g, " ").replace(/\s+/g, " ").trim().replace(NAME_TITLE, "").trim();
  if (!bare || !/^[\p{L}' .-]+$/u.test(bare) || /\b(?:plans?|options?|tiers?|class|room|ward|adults?|child(?:ren)?|employee|spouse|member)\b/i.test(bare)) return null;
  const head = lifeWords(bare);
  if (!head.length || head.length > 2) return null;
  const lives = [...new Map(names.map((n) => [lifeWords(n).join(" "), lifeWords(n)] as const)).values()].filter((w) => w.length >= 2);
  const fits = (w: string[]) => head.length < w.length && (head.every((x, i) => w[i] === x) || head.every((x, i) => w[w.length - head.length + i] === x));
  const fitting = lives.filter(fits);
  return fitting.length === 1 ? fitting[0].join(" ") : null;
}
/** Why a row in a column headed with a person's life is not this person's, or null. The heading is one of the document's
 * named lives: the full name or a life label before it (headingIsLife), also with a title, a bracket or an id around the
 * name or its words in another order ("Mr Ann Lee", "Ann Lee (Policyholder)", "LEE, ANN"; Test engineer on #674). It is not
 * this person's own name, and this person's name is a full name too (a given name alone tells no two people apart, so
 * nothing is withheld on it). A heading that may be this person's own name spelt another way ("Ann Mei Lee" for Ann Lee,
 * "A. Lee") withholds nothing, unless the document also names this person exactly: then the other spelling is someone
 * else's (Critic on #674: a person's own column must never be left off for its spelling). */
export function otherLifeColumn(column: string | null, person: string, names: string[], sectionColumns?: (string | null)[]): string | null {
  if (!column) return null;
  const own = lifeWords(person);
  if (own.length < 2) return null;
  const head = headingName(column), cleaned = head.join(" ");
  const isHead = (name: string) => { const w = lifeWords(name); return w.length >= 2 && (headingIsLife(column, [name]) || headingIsLife(cleaned, [name]) || sameWords(head, w)); };
  const headed = names.filter(isHead);
  // A column headed with a named life's given name alone: that life's, never anyone else's (TE2 round 65 #1).
  if (!headed.length) {
    const life = givenNameLife(column, names, sectionColumns);
    if (!life || alikeNames(lifeWords(life), own)) return null;
    return `printed in the column headed "${column.trim()}", another person on this document`;
  }
  if (isHead(person)) return null;
  const namedExactly = names.some((n) => sameWords(lifeWords(n), own));
  if (!namedExactly && headed.some((n) => alikeNames(lifeWords(n), own))) return null;
  return `printed in the column headed "${column.trim()}", another person on this document`;
}
/** Why a row whose own label names another insured person of its document is not this person's, or null (new-household
 * score round 25: after the household said a certificate's second name is not its family, that person's row "Critical
 * Illness (<name>) S$70,000" was shown under the one person left on the certificate; also when that person was never added).
 * Only the row's own label (never its section: a shared table's "Member: <name>" heading holds the dependants' rows too),
 * only a full name (two or more words) the document prints a cover for, every word of it in the label. Never when the label
 * also names this person in their own right (a joint row), never on a payor, waiver, policyholder, owner, nominee or beneficiary row, or one
 * "payable to" someone (it names the payer or payee, not whose cover it is; Test engineer D1 on #916), and never for another spelling of this person's own name (alikeNames), unless the
 * document prints this person's name exactly too: then the longer name is someone else (Critic LOW on #916: "Kai Ren" is
 * never shown "(Kai Ren Lo)"'s row). Withhold-only: the row is left off this person's table with the reason
 * (notForPerson); the other person's line stays under "Also in your documents". */
const PAYER_WORDS = /\b(?:payor|payer|waiver|waive[sd]?|policy\s*holder|policyholder|proposer|owner|nominee|nominated|beneficiar(?:y|ies)|trustee|assignee|(?:payable|paid|pays?)\s+to)\b/i;
export function otherLifeLabel(b: { benefit: string }, person: string, ownName: string, lives: string[]): string | null {
  if (PAYER_WORDS.test(b.benefit)) return null;
  const label = lifeWords(b.benefit);
  const inLabel = (w: string[]) => w.length >= 2 && w.every((x) => label.includes(x));
  const own = [lifeWords(person), lifeWords(ownName)].filter((w) => w.length);
  const ownExact = lives.some((n) => own.some((o) => sameWords(lifeWords(n), o)));
  const hits = lives.filter((n) => { const w = lifeWords(n);
    return inLabel(w) && !own.some((o) => sameWords(w, o)) && (ownExact || !own.some((o) => alikeNames(w, o))); });
  if (!hits.length) return null;
  // This person named in their own right, not only as part of the other name ("Kai Ren" inside "Kai Ren Lo").
  if (own.some((o) => inLabel(o) && !hits.some((h) => o.every((x) => lifeWords(h).includes(x))))) return null;
  return `its label names ${hits[0].trim()}, another person on this document`;
}
/** The role the document that prints this person's cover gives them (check.ts roles), by their name as printed there. */
function printedRoleOf(readings: CheckedReading[], c: PersonCover): Role | null {
  const roles = readings.find((x) => x.documentId === c.source.documentId)?.roles;
  if (!roles) return null;
  const key = Object.keys(roles).find((n) => norm(n) === norm(c.person));
  return key ? roles[key] : null;
}
/** `now` decides which short-term covers have ended (coverEnded), in Singapore time like the chat's date checks. */
/** Why a row of an earlier schedule of a renewed policy is not shown (coversOf, round 27). */
export const EARLIER_SCHEDULE_WHY = "printed on an earlier schedule of this policy, replaced by a later one";
/** Why a schedule's row printing the sum or premium a later endorsement changed is not shown (coversOf, round 43). */
export const AMENDED_SUM_WHY = "the sum insured or premium printed here was changed by a later endorsement";
/** Why a row of such a schedule, with no link of its own, is placed under the endorsed cover. */
export const AMENDED_PLACE_WHY = "the policy's schedule; a later endorsement set its sum insured";
/** Why another amount of that schedule shows no figure: it was printed before the sum changed (Critic #1000). */
export const AMENDED_AMOUNT_WHY = "printed before a later endorsement changed the sum insured: see the page";
/** Why a row is under the cover whose own printed line it is (ownLineCovers). */
export const OWN_LINE_WHY = "printed on this cover's own line";
/** A benefit row whose printed line is the very line a cover of the same document was read from (the same page and the
 * same words, spacing aside) belongs to that cover, whatever section the reading put it in: a rider's line in a schedule's
 * "Component" or "Policy Schedule" block is the rider's own line, not a benefit of the section's base cover (live test
 * 10 Nov: rider amounts shown under the base cover, or under no cover at all). Only when exactly one cover type of that
 * document prints that line, and only for cover types someone in the family holds. The row is then shown only for the
 * people whose own cover was read from that very line (Critic #405 F1: on a joint schedule, Jane's S$50,000 rider line is
 * never shown for John, whose own line prints S$30,000). A cover's quote counts as its own line only when it is one printed
 * line that holds no other cover's quote (Critic #405 F2: a basic plan quoted as a block that includes its rider's line
 * never takes the rider's row). Fixed for any document: it compares the reading's own quotes, never a product or benefit
 * name. */
export function ownLineCovers(readings: CheckedReading[], held: ReadonlySet<string>): Map<CheckedBenefit, { cover: string; line: string }> {
  const out = new Map<CheckedBenefit, { cover: string; line: string }>();
  for (const r of readings) {
    if (r.kind === "illustration") continue;
    const own = r.covers.filter((c) => c.source.documentId === r.documentId && !!c.source.excerpt.trim());
    const flat = (s: Source) => s.excerpt.toLowerCase().replace(/\s+/g, " ").trim();
    // Where each row the reading quotes starts: the first line of every cover's and benefit row's quote, by page.
    const starts = new Set([...r.covers, ...r.benefits].filter((x) => x.source.documentId === r.documentId)
      .map((x) => `${x.source.page}\u0000${firstLine(x.source.excerpt)}`));
    const byLine = new Map<string, Set<string>>();
    for (const c of own) {
      if (!oneRow(c.source, starts)) continue;
      if (own.some((o) => o !== c && o.source.page === c.source.page && flat(o.source) !== flat(c.source) && flat(c.source).includes(flat(o.source)))) continue;
      const k = ownLineKey(c.source);
      byLine.set(k, new Set([...(byLine.get(k) ?? []), coverKeyOf(c)]));
    }
    // A cover quoted by its label cell alone ("Hospital income rider", its figure in the next cell): the label's place.
    const labels = new Map<string, CheckedCover[]>();
    for (const c of own) {
      if (c.source.excerpt.includes("\n") || numbersIn(c.source.excerpt).length) continue;
      const k = ownLineKey(c.source);
      labels.set(k, [...(labels.get(k) ?? []), c]);
    }
    const spaced = (t: string) => t.replace(/\s+/g, " ").trim();
    const labelOf = (b: CheckedBenefit) => {
      const first = spaced(b.source.excerpt.trim().split("\n")[0]);
      for (const [k, cs] of labels) {
        const label = spaced(cs[0].source.excerpt);
        if (cs[0].source.page !== b.source.page || !first.toLowerCase().startsWith(label.toLowerCase())) continue;
        if (figureAt(first.slice(label.length))) return { k, cs };
      }
      return null;
    };
    const byLabel = new Map<string, CheckedBenefit[]>();
    for (const b of r.benefits) {
      if (b.source.documentId !== r.documentId || !b.source.excerpt.trim()) continue;
      const line = ownLineKey(b.source), keys = byLine.get(line);
      if (keys?.size === 1) { const key = [...keys][0]; if (held.has(key)) out.set(b, { cover: key, line }); continue; }
      if (keys) continue;
      const hit = labelOf(b);
      if (hit) byLabel.set(hit.k, [...(byLabel.get(hit.k) ?? []), b]);
    }
    // Only when the label is one person's one cover line, and exactly one row of the page starts with it: a label two
    // people's covers share, or two rows print, never places a row (a joint schedule's "Hospital income rider" for each life).
    for (const [k, rows] of byLabel) {
      const cs = labels.get(k)!;
      const keys = new Set(cs.map(coverKeyOf)), people = new Set(cs.map((c) => nameKey(c.person)));
      if (rows.length !== 1 || keys.size !== 1 || people.size !== 1 || cs.length !== 1) continue;
      const key = [...keys][0];
      if (held.has(key)) out.set(rows[0], { cover: key, line: k });
    }
  }
  return out;
}
const firstLine = (excerpt: string) => excerpt.trim().split("\n")[0].toLowerCase().replace(/\s+/g, " ").trim();
/** A quote is one printed row when it is one line, or a row whose last cell wrapped onto the next line(s): none of its
 * later lines starts another row the same reading quotes on that page ("Hospital income rider S$100 per day, up to 365
 * days per" / "policy year"). A block of several rows ("Death S$300,000" / "Total and permanent disability ...") is not. */
function oneRow(s: Source, starts: ReadonlySet<string>): boolean {
  const lines = s.excerpt.trim().split("\n").map((l) => l.toLowerCase().replace(/\s+/g, " ").trim()).filter(Boolean);
  // A later line that is words and then a figure ("Ben Rao Critical illness S$250,000", "ICU benefit S$300 a day") is a
  // row of its own, quoted elsewhere or not; a wrap is words only ("policy year") or starts with its figure ("$1,000",
  // "RM 50,000, once per lifetime") (Critic 4 on #447).
  return lines.slice(1).every((l) => !starts.has(`${s.page}\u0000${l}`) && (!numbersIn(l).length || startsWithFigure(l)));
}
const startsWithFigure = (line: string) => figureAt(` ${line.trim()}`);
/** What follows a label cell in its row: a figure cell, with an optional currency code or sign before it ("S$100", "RM 250",
 * "$5,000", "GBP 50", "100%"). */
const FIGURE_CELL = /^\s+(?:(\p{Lu}{1,3})\s?)?(\p{Sc})?\s?\d/u;
const CURRENCY_CODES = new Set([...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : []), "RM", "RP"]);
/** A figure at the start (after the leading space): a digit, a currency sign, or a currency code; "TPD 50,000" is not. */
function figureAt(text: string): boolean {
  const m = FIGURE_CELL.exec(text);
  if (!m) return false;
  return !m[1] || !!m[2] || CURRENCY_CODES.has(m[1].toUpperCase());
}
/** Why a section's rows are shown for no one (documentLives). */
export const NOT_THEIR_DOCUMENT_WHY = "printed on the own document of people who hold no cover this part is linked to: not shown for anyone else";
/** Why a holder is not shown a row printed on another person's own document (documentLives). */
export const OTHER_PERSONS_DOCUMENT_WHY = "printed on another person's own document, not on one of this person's";
/** Kinds of document that are for every holder of a cover type (a wording, a summary, a scheme's terms, an illustration). */
const FOR_EVERY_HOLDER = new Set(["policy_wording", "product_summary", "scheme_terms", "illustration"]);
/** The lives a person's own document (a schedule, a certificate, a pack: any kind but a wording, a summary, a scheme's
 * terms or an illustration) is about. A row printed on it is shown only for these lives, never for another holder of the
 * cover type (#449 repro, 13 Nov: a certificate whose own cover was not read gave its "1% of the Sum Insured" row to another
 * member holding a cover of the same name, worked out on that member's own sum; Critic/TE #454: the same row is not that
 * member's even when both covers were read, as their own document may print other terms). The lives are the people whose
 * cover was read from it, the people the reading gave a cover to whose name the document prints (checkReading coverPeople;
 * a name outside the family counts too, as a life that is no one here), and the people the household linked to it; never
 * one the household took off it. A document with no such life (an attachment naming no one) is shared as before. Fixed
 * for any document: it reads who the document is about, never a product, cover or benefit name. */
function documentLives(r: CheckedReading, covers: PersonCover[], family: FamilyMember[]): Set<string> | null {
  if (FOR_EVERY_HOLDER.has(r.kind)) return null;
  const onDoc = (c: PersonCover) => c.source.documentId === r.documentId || (c.copyDocuments ?? []).some((d) => d.documentId === r.documentId);
  const lives = new Set<string>();
  let outsider = false;
  for (const c of covers) if (onDoc(c)) lives.add(c.personId);
  // A household link makes a life only of a document that prints none, or one the household chose by hand on it: an upload
  // to a parent's profile of a child's certificate never makes the parent a life of it (Critic #454 round 2).
  const printsLives = (r.coverPeople ?? []).length > 0;
  for (const m of family) if ((m.documents ?? []).includes(r.documentId)
    && (!printsLives || (m.chosenAs ?? []).some((p) => p.documentId === r.documentId))) lives.add(m.id);
  for (const name of r.coverPeople ?? []) {
    const record = householdRecord(name, r.documentId, family);
    if (record === "nobody") { outsider = true; continue; }
    const shared = record ? null : sharedNameMatch(name, r.documentId, family);
    const member = record?.member ?? findFamilyMatchWithKind(name, family)?.member ?? (shared && "member" in shared ? shared.member : null);
    if (member) lives.add(member.id); else if (!shared) outsider = true;
  }
  for (const id of [...lives]) if ((family.find((m) => m.id === id)?.excludedFrom ?? []).includes(r.documentId)) lives.delete(id);
  return lives.size || outsider ? lives : null;
}
/** A printed line's place: its page and words, spacing aside. */
export const ownLineKey = (s: Source) => `${s.page}\u0000${s.excerpt.toLowerCase().replace(/\s+/g, " ").trim()}`;
/** For a section of a personal document (schedule, certificate) linked by the model to a cover this document does not
 * print, where that cover is printed by another personal document sharing a policy number with this one: the key of this
 * document's own copy of that same cover. A renewal schedule's benefits were linked to the expired schedule's cover of the
 * same policy (the two readings named the cover a little differently, so they were two covers), and its percentages were
 * worked out on last year's sums insured (TE-ACC-20261113, Okafor: fracture GBP 1,200 for 1,500; PTD GBP 60,000 for 80,000).
 * "Its own copy of that same cover" means, on this document: a cover for the same family member(s) as the linked cover
 * (as each was matched, whatever name is printed), printing a sum insured, the same rider-of and plan, and a cover name
 * that is the other's name with words added or left out ("Family Personal Accident" and "Family Personal Accident
 * Policy"), by at least two words when this document prints more than one cover for them (never a basic plan for a
 * rider, or a rider for the plan: Critic #445 F1, F2, round 2). Exactly one such cover moves the link; none or several leave it as it was (never guessed, and
 * never refused, so nothing is hidden and nothing is asked again on every upload: Critic #445 F4). A link the household
 * chose is never moved (Critic #445 F3). Policy numbers only say which documents are copies of one policy; nothing is
 * merged or added across them. */
function ownVersionOf(readings: CheckedReading[], covers: PersonCover[]) {
  const byDoc = new Map(readings.map((r) => [r.documentId, r]));
  const numbers = (r: CheckedReading) => r.covers.map((c) => c.policyNumber?.trim()).filter((n): n is string => !!n);
  const nameWords = (c: { cover: string }) => new Set(norm(c.cover).split(" ").filter(Boolean));
  const within = (a: Set<string>, b: Set<string>) => a.size > 0 && [...a].every((w) => b.has(w));
  /** The words both names share, when one name is the other with words added or left out; 0 otherwise. */
  const shared = (a: { cover: string }, b: { cover: string }) => {
    const x = nameWords(a), y = nameWords(b);
    return within(x, y) || within(y, x) ? Math.min(x.size, y.size) : 0;
  };
  return (docId: string | undefined, coverKey: string): string | null => {
    const r = docId ? byDoc.get(docId) : undefined;
    if (!r || r.kind !== "personal_proof" || r.covers.some((c) => coverKeyOf(c) === coverKey)) return null;
    const mineNumbers = numbers(r);
    if (!mineNumbers.length) return null;
    // The linked cover as the other copies of this policy hold it, for the family members it was matched to.
    const copies = new Set(readings.filter((o) => o !== r && o.kind === "personal_proof" && numbers(o).some((n) => mineNumbers.some((m) => samePolicyNumber(n, m)))).map((o) => o.documentId));
    const linked = covers.filter((c) => c.coverKey === coverKey && copies.has(c.source.documentId));
    if (!linked.length) return null;
    const people = new Set(linked.map((c) => c.personId));
    // This document's covers for the same family members (whatever name it prints for them), with a sum insured.
    const theirs = covers.filter((c) => c.source.documentId === r.documentId && people.has(c.personId) && c.sumInsured != null);
    // The same cover: same rider-of and plan, and a name that is the other's with words added or left out. Where this
    // document prints more than one cover for them, a one-word match ("Plan", "Accident") is no evidence of which
    // (Critic #445 round 2: a basic plan's benefits moved onto "Waiver Plan").
    const need = new Set(theirs.map((c) => c.coverKey)).size > 1 ? 2 : 1;
    const keys = [...new Set(theirs.filter((c) => linked.some((l) => norm(c.riderOf) === norm(l.riderOf) && (!c.plan || !l.plan || norm(c.plan) === norm(l.plan))
      && shared(c, l) >= need)).map((c) => c.coverKey))];
    return keys.length === 1 ? keys[0] : null;
  };
}
export function assembleTable(readings: CheckedReading[], family: FamilyMember[], links: SectionLink[], confirmations: Confirmation[] = [], now: Date = new Date()): BenefitTable {
  const { covers, unmatched, illustration, ambiguous, types, earlier, amended } = coversOf(readings, family, singaporeDay(now));
  // The household's word on a headline amount: a correction replaces the printed sum insured for every row worked out on
  // it; the printed figure stays on the cover, so the page can show both.
  const staleConfirmations: Confirmation[] = [];
  for (const k of confirmations) {
    // Every copy of the cover for that person (two documents can print it with different figures) takes the household's word.
    const held = covers.filter((x) => x.personId === k.personId && x.coverKey === k.coverKey);
    if (!held.length) { staleConfirmations.push(k); continue; }
    for (const c of held) {
      c.confirmation = { ...k, printed: c.sumInsured };
      if (k.status === "corrected") c.sumInsured = k.sumInsured;
    }
  }
  const sections = sectionsOf(readings);
  const plansOf = planLists(readings, types);
  const docOf = new Map(readings.flatMap((r) => r.benefits.map((b) => [sectionKeyOf(r.documentId, b), r.documentId] as const)));
  // The different column headings each document prints (figureOnlyHeading).
  // Counted per heading and column, so one column printed under two headings ("ADULT", "CHILD") is not the sole one.
  const columnsOn = new Map(readings.map((r) => [r.documentId, new Set(r.benefits.filter((b) => norm(b.column)).map((b) => `${norm(b.section)}|${norm(b.column)}`))] as const));
  const proofs = new Set(readings.filter((r) => r.kind === "personal_proof").map((r) => r.documentId));
  const ownProof = (documentId: string, coverKey: string) => proofs.has(documentId) && covers.some((c) => c.coverKey === coverKey && c.source.documentId === documentId);
  const perPersonRow = perPersonRows(readings, columnsOn, ownProof, family.flatMap((m) => [m.display_name, m.preferred_name ?? ""]));
  const refusedLinks: BenefitTable["refusedLinks"] = [];
  const series = illustrationSeries(readings);
  // The plan an illustration is for must be the cover's: a quote or illustration of another named plan is never the person's.
  const illustrationOf = new Map(readings.filter((r) => SERIES_KINDS.has(r.kind)).map((r) => [r.documentId, r] as const));
  const illustratesCover = (documentId: string, t: CoverType) => {
    const r = illustrationOf.get(documentId);
    if (!r) return true;
    // Only an illustration is one plan's. A pack, wording or summary of another kind is taken for the person's own plan only
    // when it holds the person's own cover (its schedule page): then its illustration pages are theirs.
    if (r.kind !== "illustration" && !covers.some((c) => c.coverKey === t.key && c.source.documentId === documentId)) return false;
    // ...and prints no other plan's cover: a pack of several plans has more than one plan's tables under the same headings.
    const planOf = (x: { plan: string | null; product: string }) => headingWords((x.plan ?? x.product).replace(/\+/g, " plus "));
    // Any cover of another plan counts, or another product when it names no plan and is no rider (a rider with no plan is a line
    // of the same plan), whoever holds it: a
    // family pack printing Ann's plan and Bob's plan prints both plans' tables under the same headings.
    if (r.kind !== "illustration" && r.covers.some((c) => c.plan ? planOf({ plan: c.plan, product: c.product }) !== planOf(t) : !c.riderOf && planOf({ plan: null, product: c.product }) !== planOf({ plan: null, product: t.product }))) return false;
    // The illustration must be for one of this cover's holders (a quote for someone else is not the person's figure).
    const named = [...r.namedPeople, ...r.covers.map((c) => c.person)].map((n) => headingWords(n)).filter(Boolean);
    if (named.length && !t.holders.some((h) => { const hw = headingWords(h); return named.some((n) => within(n, hw) || within(hw, n)); })) return false;
    const planWords = (x: string | null | undefined) => headingWords((x ?? "").replace(/\+/g, " plus "));
    const ip = planWords(r.plan), ipr = planWords(r.product);
    // A cover that prints a plan is never matched by an illustration that prints none of its own (it could be another tier).
    if (!ip && !ipr) return !t.plan;
    if (!ip && t.plan) return planWords(t.plan) === planWords(t.product) && ipr === planWords(t.plan);
    // Like with like, and equal words (a "PLUS" or "Max" added to the same name is another tier). A plan against a plan; only
    // when either side has no plan, the product (or cover) names.
    if (ip && t.plan) return ip === planWords(t.plan) && (!ipr || !planWords(t.product) || ipr === planWords(t.product));
    const mine = [t.product, t.cover].map((x) => planWords(x)).filter(Boolean);
    return [ip, ipr].filter(Boolean).every((n) => mine.includes(n));
  };
  // A role column ("Employee" beside "Spouse") on a document that prints which class each person is (roles.ts) is no plan:
  // its link stands, and whoseRows gives each of its rows only to the people printed with that role (round r44, 17 Dec: a
  // group certificate's "Employee | Spouse" table was refused as plan columns, so its rows showed for no one).
  const readingOf = new Map(readings.map((r) => [r.documentId, r] as const));
  const tableColumnsOf = (r: CheckedReading, section: string | null) => r.benefits.filter((x) => norm(x.section) === norm(section)).map((x) => x.column);
  // Only on a document that prints someone's cover of the linked cover type: a page that prints roles and the table but no
  // cover line of its own keeps the old refusal, so its rows stay named as not placed (Critic on #1009).
  const roleColumnOn = (documentId: string, s: { section: string | null; column: string | null }, coverKey: string) => {
    const r = readingOf.get(documentId);
    return !!r && Object.keys(r.roles ?? {}).length > 0 && !!s.column && classTable(tableColumnsOf(r, s.section))
      && covers.some((c) => c.coverKey === coverKey && c.source.documentId === documentId);
  };
  /** The people a role column's row is for: those whose cover this very document prints, with a printed role that this
   * column is for and that no other column of the same table is for (two columns that both fit would give two figures).
   * Null when the row is in no such column. */
  const roleColumnHolders = (r: CheckedReading, b: CheckedBenefit, coverKey: string): Set<string> | null => {
    if (!roleColumnOn(r.documentId, b, coverKey)) return null;
    const columns = [...new Map(tableColumnsOf(r, b.section).filter(Boolean).map((c) => [headingWords(c), c] as const)).values()];
    return new Set(covers.filter((c) => c.coverKey === coverKey && c.source.documentId === r.documentId).filter((c) => {
      const role = printedRoleOf(readings, c);
      return roleFitsColumn(b.column, role) && columns.filter((x) => roleFitsColumn(x, role)).length === 1;
    }).map((c) => c.personId));
  };
  /** The people a plan column's row is for, on a family schedule whose own lines print each person's plan and whose table
   * has one column per plan ("Ana | Plan B", "Chidi | Plan B", "Leo | Child Plan" over "Benefit | Plan A | Plan B | Child
   * Plan"): everyone this document prints with that plan, so two people on one plan are each shown their plan's figures
   * (they were shown for no one: chat loop, 24 Dec). Null (the older rules decide) unless all of these hold:
   * - the linked cover prints a plan, the row's column heading is exactly that plan, and no other column of its table is;
   *   the table has two or more columns and every row of it is in one;
   * - this document prints that cover for two or more people, each on a line of their own that prints the plan, under one
   *   policy number;
   * - the reader does not say the row is for some of them only, and the row prints a figure;
   * - nothing may change a figure for some of the lives: no kind of life, age or figure-change word in the row's name,
   *   section, conditions or footnote lines; no row of the table names a kind of life, and no row of the column names a person or is printed twice; no note off the rows
   *   names a kind of life (a head line made only of the table's own column headings is no note); no line makes a figure
   *   one limit shared by the lives (a premium line is no limit). */
  const planColumnHolders = (r: CheckedReading, b: CheckedBenefit, coverKey: string): Set<string> | null => {
    const type = types.find((t) => t.key === coverKey);
    // The headings as printed, word for word: "Child Plan" and "Plan B" keep every word (headingWords drops unit words).
    const pw = (x: string | null | undefined) => norm((x ?? "").replace(/\+/g, " plus "));
    const plan = pw(type?.plan);
    if (!plan || r.kind !== "personal_proof" || !b.column || pw(b.column) !== plan) return null;
    if ((b.forWhom != null && b.forWhom !== "each_named_insured") || b.value == null || b.pays === "not_covered") return null;
    const table = r.benefits.filter((x) => norm(x.section) === norm(b.section));
    if (table.some((x) => !pw(x.column))) return null;
    const columns = [...new Set(table.map((x) => pw(x.column)))];
    if (columns.length < 2) return null;
    const on = covers.filter((c) => c.coverKey === coverKey && c.source.documentId === r.documentId);
    if (new Set(on.map((c) => c.personId)).size < 2 || new Set(r.covers.map((c) => norm(c.policyNumber ?? ""))).size > 1) return null;
    // Each holder's own printed line: it names them and the plan, and no two holders share one line.
    const lines = on.map((c) => norm(c.quote ?? ""));
    // The plan is a whole cell of the line when the line prints cells; and no other column's longer heading that holds
    // this plan's words ("Plan B Plus" beside "Plan B") is on the line: that person's plan is the longer one, whatever the
    // reader gave (Critic on #1376).
    const longer = columns.filter((c) => c !== plan && within(plan, c));
    const planOnLine = (quote: string) => { const cells = quote.split(/\t|\||\s{2,}/).map((x) => pw(x)).filter(Boolean);
      return (cells.length > 1 ? cells.includes(plan) : within(plan, pw(quote))) && !longer.some((c) => within(c, pw(quote))); };
    if (new Set(lines).size !== lines.length || !on.every((c, i) => planOnLine(c.quote ?? "") && norm(c.person).split(" ").filter(Boolean).every((w) => within(w, lines[i])))) return null;
    const column = table.filter((x) => pw(x.column) === plan);
    const people = [...r.namedPeople, ...r.covers.map((c) => c.person)];
    const wordsOf = (x: CheckedBenefit) => `${x.benefit} ${x.section ?? ""} ${x.conditions.join(" ")}`;
    // Any row of the table, in any column: a table that tells lives apart in one row may do so for the rows around it.
    if (table.some((x) => KIND_OF_LIFE.test(wordsOf(x)) || FIGURE_CHANGE.test(wordsOf(x)) || SHARED_LIMIT.test(wordsOf(x)) || /\b(?:age[ds]?|years?\s+old|under\s+\d|over\s+\d)\b/i.test(wordsOf(x)))) return null;
    // A line the reading attached to one row as its condition may be the whole table's ("Paid once for the family."
    // under the last row): a risk word in any row's condition gives no one any row (TE2 on #1376).
    if (table.some((x) => x.conditions.some((c) => PLAN_ROW_RISK.test(c)))) return null;
    if (column.some((x) => namesALife(x.benefit, people)) || contrastsTiers(column)) return null;
    // One name twice, or one name and the same name with words after it ("Hospital cash", "Hospital cash for a child"),
    // is a column printed per life.
    const twice = (x: string, y: string) => { const p = labelWords(x).join(" "), q = labelWords(y).join(" "); return !!p && !!q && (p === q || p.startsWith(`${q} `) || q.startsWith(`${p} `)); };
    if (column.some((x, i) => column.some((y, j) => j > i && twice(x.benefit, y.benefit)))) return null;
    const headLine = (line: string) => { const cells = line.split("\t").map((c) => pw(c)).filter(Boolean); return cells.length > columns.length && columns.every((c) => cells.includes(c)) && cells.filter((c) => !columns.includes(c)).length === 1; };
    if (r.lifeNotes == null || r.sharedNotes == null || r.plainBlockers == null || r.adminProse == null || r.adminProse.includes("\u0000")) return null;
    // A row that carries a condition of its own, or whose name or section prints a risk word, is held back: this rule
    // gives only rows that print a figure and nothing about who or when (TE2 on #1376: "Paid to the earner alone").
    if (b.conditions.some((c) => !norm(b.rowText ?? b.source.excerpt).includes(norm(c))) || PLAN_ROW_RISK.test(wordsOf(b))) return null;
    // Every other line the document prints must be one this rule can read as about every insured person alike. Two
    // lists hold them: check.ts plainBlockers (lines outside the closed set of structural lines) and adminProse (lines
    // passed as structural only by a word list). Each line must be: the table's own head or title, a line of
    // particulars fields, a row's own condition (its row is held back above), the document's title or insurer line, the
    // tail of a wrapped line, or a closed whole-line shape (CLOSED_LINE). Any other line, an exclusion or a claims
    // sentence included, may change a figure for some of the lives and no word list can tell: no one (an allow-list;
    // Critic and TE2 on #1376: "Death benefit nil for retirees", "We do not cover retirees", "Life assured: Ana Reyes").
    const conditionOf = (line: string) => table.some((x) => x.conditions.some((c) => { const a = norm(c), l = norm(line); return !!l && (a.includes(l) || l.includes(a)); }));
    const titleWords = new Set([...norm(r.product ?? "").split(" "), ..."policy schedule certificate of insurance cover note the and limited ltd pte plc berhad bhd company inc co".split(" ")].filter(Boolean));
    const tableTitle = (line: string) => (r.tableHeads ?? []).includes(line.trim()) && !/\d/.test(line) && !PLAN_ROW_RISK.test(line.replace(/\bfor\s+each\s+insured(?:\s+person)?\b|\bper\s+insured\s+person\b/gi, " "));
    // The document's title (its product's words and paper words), or a company's name alone on its line.
    const title = (line: string) => !/\d/.test(line) && (norm(line).split(" ").filter(Boolean).every((w) => titleWords.has(w))
      || /^[A-Z][\p{L}&'.-]*(?:\s+[A-Z&][\p{L}&'.-]*){0,5}\s+(?:Limited|Ltd\.?|Berhad|Bhd\.?|Company|Co\.?|Inc\.?|PLC|Insurance|Assurance|Takaful|Mutual|International)$/u.test(line.trim()));
    const tail = (line: string) => (/^[a-z]{1,12}[.)]{1,2}$/.test(line.trim()) && !PLAN_ROW_RISK.test(line)) || /^(?:to|until|from|and)?\s*(?:\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})\.?$/.test(line.trim());
    const readable = (line: string) => headLine(line) || tableTitle(line) || particularsLine(line) || conditionOf(line) || title(line) || tail(line) || CLOSED_LINE.test(line.trim());
    if ([...r.plainBlockers, ...r.adminProse].some((line) => !readable(line))) return null;

    if (r.lifeNotes.some((line) => !headLine(line)) || r.sharedNotes.some((line) => !PREMIUM.test(line))) return null;
    return new Set(on.map((c) => c.personId));
  };
  const linkOf = new Map<string, SectionLink>();
  const amendedDocInto = new Map<string, string>();
  for (const [k, v] of amended) { const d = k.split("\u0001")[2]; amendedDocInto.set(d, amendedDocInto.has(d) && amendedDocInto.get(d) !== v.into ? "" : v.into); }
  // Only a schedule that now shows no cover of its own (its every cover was the one endorsed): a joint schedule's other
  // person's or rider's rows are never placed under the endorsed cover (TE2 #1000).
  for (const [d, v] of [...amendedDocInto]) if (!v || covers.some((c) => c.source.documentId === d || (c.copyDocuments ?? []).some((x) => x.documentId === d))
    || new Set(readings.find((r) => r.documentId === d)?.covers.map((c) => norm(c.person)) ?? []).size > 1) amendedDocInto.delete(d);
  const amendedInto = new Map([...amended].map(([k, v]) => { const [, rk, d] = k.split("\u0001"); return [[rk, d].join("\u0001"), v.into] as const; }));
  const ownVersion = ownVersionOf(readings, covers);
  for (const linked of links) {
    // A personal document's own sections are paid under its own copy of the cover, never another document's copy of the
    // same policy (an earlier or later schedule of the same policy number), unless the household chose that link.
    const chosenByHousehold = (linked as { chosenBy?: string }).chosenBy === "household";
    const own = linked.cover && !chosenByHousehold ? ownVersion(docOf.get(linked.section), linked.cover) : null;
    const l0 = own ? { ...linked, cover: own } : linked;
    // A link to the cover of a schedule whose sum an endorsement set anew, named otherwise (coversOf): it is the endorsed cover.
    const into = l0.cover && !types.some((t) => t.key === l0.cover) ? amendedInto.get([renewalKeyOf(l0.cover), docOf.get(l0.section) ?? ""].join("\u0001")) : undefined;
    const l = into ? { ...l0, cover: into } : l0;
    const type = l.cover ? types.find((t) => t.key === l.cover) : null;
    const section = sections.find((s) => s.key === l.section);
    if (!section) { refusedLinks.push({ link: l, why: "no such section" }); continue; }
    if (linkOf.has(l.section)) { refusedLinks.push({ link: l, why: "section linked twice" }); continue; }
    if (l.cover && !type) { refusedLinks.push({ link: l, why: "no such cover" }); continue; }
    // A series column of an illustration is not another plan (illustrationSeries), unless its heading says or names a plan.
    const seriesColumn = !!type && series.has(l.section) && illustratesCover(docOf.get(l.section) ?? "", type) && !/\b(?:plans?|options?)\b/i.test(section.column ?? "")
      && !types.some((t) => t.plan && within(headingWords(t.plan), headingWords(section.column)));
    // A column headed with one named life's given name is that person's (givenNameLife), never a plan: whose it is is told
    // apart when rows are placed (otherLifeColumn).
    const docReading = readings.find((r) => r.documentId === docOf.get(section.key));
    const lifeColumn = !!docReading && !!givenNameLife(section.column, [...docReading.covers.map((c) => c.person), ...docReading.namedPeople],
      docReading.benefits.filter((x) => norm(x.section) === norm(section.section)).map((x) => x.column));
    // A section whose columns are all kinds of room, ward, network or hospital (kindColumn) is one plan's, each row kept with
    // its column as a condition (TE2 round 65 #2).
    // Not when the cover's plan is itself a ward, room or network, or one of the columns names it ("Class B1" against "Class A
    // | Class B1"): then the columns are plans' entitlements, and the plan check applies as before (Critic and TE2 on PR 1129).
    const kindReading = readings.find((r) => r.documentId === docOf.get(section.key));
    const kindOnly = kindColumn(section.column) && kindColumnsOnly(kindReading, section.section)
      && !(type?.plan && (kindColumn(type.plan) || kindReading!.benefits.some((x) => norm(x.section) === norm(section.section) && headingWords(x.column)
        && (within(headingWords(type!.plan), headingWords(x.column)) || within(headingWords(x.column), headingWords(type!.plan))))));
    const problem = type && !seriesColumn && !lifeColumn && !kindOnly && !(type && roleColumnOn(docOf.get(section.key) ?? "", section, type.key)) ? columnProblem(section.column, type, plansOf.get(docOf.get(section.key) ?? "") ?? new Set(), (columnsOn.get(docOf.get(section.key) ?? "")?.size ?? 0) === 1
      && ownProof(docOf.get(section.key) ?? "", type.key)) : null;
    if (problem) { refusedLinks.push({ link: l, why: problem }); continue; }
    linkOf.set(l.section, l);
  }
  const people = family.map((m) => ({ id: m.id, name: m.display_name, covers: covers.filter((c) => c.personId === m.id), rows: [] as TableRow[] }));
  const ownLine = ownLineCovers(readings, new Set(types.map((t) => t.key)));
  // Placed by its line only when someone's cover shown here was read from that line (a person's cover kept from another
  // copy of the document is not): otherwise the row keeps the section's link, so it is never placed for no one.
  const readFrom = new Set(covers.map((c) => `${c.coverKey}\u0001${c.source.documentId}\u0001${ownLineKey(c.source)}`));
  for (const [b, o] of ownLine) if (!readFrom.has(`${o.cover}\u0001${b.source.documentId}\u0001${o.line}`)) ownLine.delete(b);
  // A link the household chose is theirs: the own line never overrides it.
  const householdChose = (l: SectionLink | undefined) => (l as { chosenBy?: string } | undefined)?.chosenBy === "household";
  const placedOf = (sectionKey: string, b: CheckedBenefit): { cover: string; why: string; line?: string } | null => {
    const l = linkOf.get(sectionKey);
    const own = householdChose(l) && !b.coverLine ? undefined : ownLine.get(b);
    if (own) return { cover: own.cover, why: OWN_LINE_WHY, line: own.line };
    if (b.coverLine) return null;
    if (l?.cover) return { cover: l.cover, why: l.why };
    // A row of a schedule whose sum an endorsement set anew, placed by the schedule's own line before the fold: under the
    // endorsed cover (TE2 #1000: the withheld old-sum row was listed as a part not placed).
    const into = !l || (!l.cover && !householdChose(l)) ? amendedDocInto.get(b.source.documentId) : undefined;
    return into ? { cover: into, why: AMENDED_PLACE_WHY } : null;
  };
  // A section is said to be unlinked only for the rows its own line did not place.
  const unplaced = new Set(readings.flatMap((r) => r.benefits.filter((b) => !b.coverLine && !placedOf(sectionKeyOf(r.documentId, b), b)).map((b) => sectionKeyOf(r.documentId, b))));
  const unlinkedSections: BenefitTable["unlinkedSections"] = [];
  // Where each section starts, so a part that is not on anyone's table can still be opened at its page.
  const firstSource = new Map<string, Source>();
  for (const r of readings) for (const b of r.benefits) if (!b.coverLine && !firstSource.has(sectionKeyOf(r.documentId, b))) firstSource.set(sectionKeyOf(r.documentId, b), b.source);
  for (const s of sections) {
    const l = linkOf.get(s.key);
    const refused = refusedLinks.find((x) => x.link.section === s.key);
    if (!l?.cover && unplaced.has(s.key)) unlinkedSections.push({ section: s, why: l ? l.why : refused ? `not shown: ${refused.why}` : "not linked to any cover", source: firstSource.get(s.key) ?? null });
  }
  const notForPerson: NonNullable<BenefitTable["notForPerson"]> = [];
  const isAgeTier = ageAlternatives(readings);
  const notTold = new Set<string>();
  const notToldRows: NonNullable<BenefitTable["notToldRows"]> = [];
  const notTheirs = new Set<string>();
  const ambiguousDocuments = new Set(ambiguous.map((a) => a.documentId));
  const livesOf = new Map(readings.map((r) => [r.documentId, documentLives(r, covers, family)] as const));
  for (const r of readings) for (const b of r.benefits) {
    const l = placedOf(sectionKeyOf(r.documentId, b), b);
    if (!l) continue;
    // A row placed by its section's link is shown only for the people its own document says it is for (whoseRows).
    // A role column's row left off a holder whose own cover this document prints: kept with the reason, never dropped silently.
    const byRole = l.line ? null : roleColumnHolders(r, b, l.cover);
    if (byRole) for (const c of covers.filter((x) => x.coverKey === l.cover && x.source.documentId === r.documentId && !byRole.has(x.personId))) {
      const role = printedRoleOf(readings, c);
      notForPerson.push({ personId: c.personId, benefit: b.benefit, section: b.section, column: b.column, source: b.source,
        why: (role && roleColumnProblem(b.column, tableColumnsOf(r, b.section), role)) || `printed in the "${(b.column ?? "").trim()}" column, for one class of insured person; this document does not say ${role ? "which one column is" : "which class"} this person's` });
    }
    // No holder fits: each was given the reason above, and the row is counted as told to no one, like whoseRows' empty set.
    if (byRole && !byRole.size) { notTold.add(sectionKeyOf(r.documentId, b)); notToldRows.push({ benefit: b.benefit, section: b.section, column: b.column, value: b.value, currency: b.currency, source: b.source }); continue; }
    // What covers a home, a car or a pet is for the thing, and so for everyone who holds the cover (thing-insured.ts).
    const thing = b.thing ?? null;
    const who = l.line || (thing && !byRole) ? undefined : whoseRows(r.documentId, b, l.cover, covers, family, perPersonRow(r, b, l.cover), byRole ?? planColumnHolders(r, b, l.cover), r.benefits.filter((x) => norm(x.section) === norm(b.section)).map((x) => x.column));
    if (who && !who.size) { notTold.add(sectionKeyOf(r.documentId, b)); notToldRows.push({ benefit: b.benefit, section: b.section, column: b.column, value: b.value, currency: b.currency, source: b.source, coverKey: l.cover }); continue; }
    // A row on a person's own document is only for that document's own lives (documentLives).
    const about = livesOf.get(r.documentId) ?? null;
    const holders = people.filter((x) => (!who || who.has(x.id)) && x.covers.some((c) => c.coverKey === l.cover));
    // An illustration's series rows (illustrationSeries) are for the people the illustration is for: the person its own cover
    // is printed for, else the people it names.
    const illFor = SERIES_KINDS.has(r.kind) && series.has(sectionKeyOf(r.documentId, b)) ? (() => {
      const ns = (r.covers.length ? r.covers.map((c) => c.person) : r.namedPeople).map((n) => headingWords(n)).filter(Boolean);
      return ns.length ? (x: { name: string }) => ns.some((n) => within(n, headingWords(x.name)) || within(headingWords(x.name), n)) : null;
    })() : null;
    const shownFor = people.filter((x) => (!who || who.has(x.id)) && (!about || about.has(x.id)) && (!illFor || illFor(x)));
    if (about) {
      for (const p of holders) if (!about.has(p.id)) notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: OTHER_PERSONS_DOCUMENT_WHY, source: b.source });
      if (holders.length && !holders.some((p) => about.has(p.id))) notTheirs.add(sectionKeyOf(r.documentId, b));
    }
    // A row placed by its own line is shown only for the people whose cover was read from that line.
    // An earlier schedule of a renewed policy (coversOf): its rows are the policy as it was, never shown under the policy now.
    for (const p of shownFor) if (earlier.has(earlierKey(p.id, l.cover, r.documentId))) notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: EARLIER_SCHEDULE_WHY, source: b.source });
    // A schedule whose sum a later endorsement set anew (coversOf): its row printing the old sum or premium is not shown; its
    // other rows are placed under the endorsed cover, whatever line of the schedule placed them.
    const amend = (pid: string) => amended.get(earlierKey(pid, l.cover, r.documentId));
    // Where only the death benefit changed, a row of another benefit is as its schedule prints it: the same figure on it is
    // that benefit's own, and stays. A share of the sum insured is worked out on neither sum.
    const otherBenefit = (pid: string) => !!amend(pid)?.deathOnly && !PREMIUM.test(b.benefit) && !/^(?:basic\s+)?sum\s+(?:insured|assured)$/i.test(b.benefit.trim()) && categoryOfBenefit(b.benefit, b.section) !== "Death";
    const oldFigure = (pid: string) => { const a = amend(pid); return !!a && !otherBenefit(pid) && b.pays === "amount" && b.value != null && (b.value === a.sum || b.value === a.premium); };
    for (const p of shownFor) if (!earlier.has(earlierKey(p.id, l.cover, r.documentId)) && oldFigure(p.id)) notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: AMENDED_SUM_WHY, source: b.source });
    for (const p of shownFor.filter((x) => !earlier.has(earlierKey(x.id, l.cover, r.documentId)) && !oldFigure(x.id))) for (const c of ownCovers(p.covers.filter((x) => amend(p.id) ? x.coverKey === amend(p.id)!.into : x.coverKey === l.cover && (!l.line || (x.source.documentId === r.documentId && ownLineKey(x.source) === l.line))), r.documentId)) {
      // A stored section link identifies a cover type, not the owner of a personal certificate.
      // Keep unresolved lives in ambiguousCovers. Never borrow another document's cover for their rows.
      if (r.kind === "personal_proof" && c.source.documentId !== r.documentId && ambiguousDocuments.has(r.documentId)) continue;
      // A row on the person's own schedule or certificate is theirs as printed ("Total Permanent Disability (below 65 years
      // of age)" is a condition of their own cover, not another tier's row): the rule is for wordings, summaries and terms.
      // A share of another of the person's covers' sum, named in the row's own words (shareBaseCover): worked out on that sum.
      // A row in a role column ("Employee" beside "Dependants") is only for people of that role: where the document that
      // prints this person's cover names their role and the column is for another, the row is not theirs (roles.ts). It is
      // left off their table, with the reason kept (notForPerson), on their own certificate too: a shared certificate's
      // column for another class of life was never printed for them. Only for a table of the document that prints the
      // person's cover: a role printed on one document says nothing about another document's columns (Critic #666).
      // A row in a column headed with another named life of the same document ("Benefit | Ann Lee | Cy Lee") is that
      // life's: never shown under this person, whatever placed the row (a cover's own line is printed once for every
      // column; second review round, 12 Dec: one person's accidental death sum showed under the other person too).
      const lifeWhy = r.documentId !== c.source.documentId ? null : otherLifeColumn(b.column, c.person, [...r.namedPeople, ...(r.coverPeople ?? [])], r.benefits.filter((x) => norm(x.section) === norm(b.section)).map((x) => x.column));
      if (lifeWhy) { notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: lifeWhy, source: b.source }); continue; }
      // A row whose own label names another insured person of its document is that person's, whoever the household matched
      // (or did not match) them to: never shown under someone else (round 25).
      const labelWhy = otherLifeLabel(b, c.person, p.name, [...r.covers.map((x) => x.person), ...(r.coverPeople ?? [])]);
      if (labelWhy) { notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: labelWhy, source: b.source }); continue; }
      const roleWhy = r.documentId !== c.source.documentId ? null : roleColumnProblem(b.column, r.benefits.filter((x) => norm(x.section) === norm(b.section)).map((x) => x.column), printedRoleOf(readings, c));
      if (roleWhy) { notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: roleWhy, source: b.source }); continue; }
      // checkReading records the printed lives before checking cover quotes.
      // A rejected personal cover is not a shared attachment. Keep its own
      // wording separate from the holder's other certificates, in either order.
      if (r.kind === "personal_proof" && c.source.documentId !== r.documentId
          && ((b.pays === "percent" && b.percentOf === "sum_insured")
            || (b.pays === "words" && r.benefits.some(row => row.pays === "percent" && row.percentOf === "sum_insured")))
          && r.coverPeople?.some(name => !r.covers.some(x => x.person === name))
          && !r.covers.some(x => x.person === p.name)) {
        const why = "This certificate's cover could not be verified. Its wording is shown for review.";
        if (about?.size !== 1 || r.coverPeople.length !== 1 || r.coverPeople[0] !== p.name || b.column || b.coverLine) {
          if (!notForPerson.some(x => x.personId === p.id && x.source === b.source))
            notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why, source: b.source });
          continue;
        }
        if (p.rows.some(x => x.source === b.source)) continue;
        const held = { kind: "none", why } as const;
        const share = b.pays === "percent" && !b.capUnread && !heldBy(b, "value") && !heldBy(b, "cap");
        p.rows.push({ personId: p.id, person: p.name, coverKey: "", cover: "", product: "", plan: null,
          source: b.source, benefit: b.benefit, section: b.section, column: b.column, qualifier: null,
          pays: b.pays, figure: share ? withShare(b, held) : held, linkWhy: why,
          ...(b.notInForce ? { notInForce: b.notInForce } : {}),
          fromDay: b.fromDay, maxDays: b.maxDays, conditions: b.conditions,
          percent: share ? b.value : null, percentOf: b.percentOf, base: null, baseSource: null,
          baseCorrected: false, capSource: b.capSource ?? null });
        continue;
      }
      const sibling = r.documentId === c.source.documentId ? shareBaseCover(b, c, p.covers) : null;
      const named = sibling ? { b: { ...b, percentOf: "sum_insured" as const }, cover: sibling } : null;
      // A per-person limit given to every named insured (perPersonRow) is checked against each one's kind of life even on
      // their own certificate: it was not printed on their own line.
      const everyNamed = who != null && r.documentId === c.source.documentId && !!perPersonRow(r, b, l.cover);
      // A family plan's cap set as a multiple of each person's own limit stays with each person's row as its condition.
      const capNotes = everyNamed ? (r.capNotes ?? []).filter((n) => !b.conditions.includes(n)) : [];
      const tier = r.documentId === c.source.documentId && !everyNamed ? null
        : tierProblem(everyNamed ? { benefit: `${b.benefit} ${b.section ?? ""}`, column: b.column, conditions: b.conditions } : b, ownTierWords(c, readings), ageOn(family.find((m) => m.id === p.id)?.date_of_birth, singaporeDay(now)), everyNamed || isAgeTier(r, b));
      // A row for another tier stays on the table with no amount and the reason, so nothing is lost without a word.
      if (tier) notForPerson.push({ personId: p.id, benefit: b.benefit, section: b.section, column: b.column, why: tier, source: b.source });
      // A cover the person's own schedule prints as not covered shows no amount from another document (a wording's figure
      // for an optional cover they did not buy).
      const headline = named ? null : headlineSumProblem(b, c, p.covers);
      // A schedule's amount whose sum a later endorsement set anew may be a share of the old sum (an early-stage benefit at
      // a quarter of it): never shown as an amount under the new sum. The benefit stays listed; a percentage is worked out
      // on the new sum (Critic #1000).
      const printedFigure: Figure = tier ? { kind: "none", why: tier } : amend(p.id) && b.value != null && (otherBenefit(p.id) ? b.pays === "percent" && b.percentOf === "sum_insured" : b.pays !== "percent") ? { kind: "none", why: AMENDED_AMOUNT_WHY } : headline ? withShare(b, { kind: "none", why: headline })
        : r.documentId !== c.source.documentId && b.pays !== "not_covered" && printedNotCovered(b, notCoveredOn(c, readings))
          ? { kind: "none", why: "the person's own schedule prints this cover as not covered" } : named ? figureFor(named.b, named.cover, r.kind === "illustration", singaporeDay(now)) : figureFor(b, c, r.kind === "illustration", singaporeDay(now));
      const at = { ...(b.atAge != null ? { age: b.atAge } : {}), ...(b.atPolicyYear != null ? { policyYear: b.atPolicyYear } : {}), ...(b.rate ? { rate: b.rate } : {}) };
      // A figure printed for an age or a policy year (a table of values by year) is never a current amount (Critic MED-5):
      // it is a value as of that year whatever the reader called it, so no card, headline or answer takes it as cover now.
      const dated: Figure = atYearFigure(printedFigure, at);
      // Every benefit of the page pays a share of its printed amount from an age this person has reached: the amount is
      // printed, never theirs (Critic on #1480: the row still gave S$100,000 beside a cover that did not).
      // With no date of birth on file the amount stands, with the document's sentence beside it.
      const stepped = b.ageStep && !PREMIUM.test(b.benefit) && (dated.kind === "printed" || dated.kind === "worked_out") ? b.ageStep : null, age = stepped ? ageOn(family.find((m) => m.id === p.id)?.date_of_birth, singaporeDay(now)) : null;
      const step = stepped && (age ?? 0) >= stepped.age ? stepped : null, says = step ?? (age == null ? stepped : null);
      // The words of this row's own line, never of another person's that begins the same (own-words.ts).
      const ownLine = b.ownWords ? b.ownWords.line : b.rowText ?? b.source.excerpt, ownNext = b.ownWords ? b.ownWords.next : b.nextLine;
      const most = dated.kind === "none" && dated.share?.capMissing && !dated.share.held ? printedMost(ownLine, dated.share.percent) : null;
      const figure: Figure = most && dated.kind === "none" ? { ...dated, why: `${dated.share!.percent}% of ${dated.share!.of}, ${most}`, share: { ...dated.share!, capWords: most, capPage: b.source.page, capMissing: false } } : step ? { kind: "none", why: `${dated.kind === "printed" ? `${money(dated.amount, dated.currency)} printed, but it` : "its printed amount"} pays ${step.percent}% from age ${step.age}` }
        // The schedule's whole sum, of which a claim has already paid part (lib/documents/paid-part).
        : c.paidPart && dated.kind === "printed" && r.documentId === c.source.documentId && Math.abs(dated.amount - (c.notionalSum ?? NaN)) < 0.005
          ? { kind: "none", why: `${money(dated.amount, dated.currency)} printed, but ${c.paidPart.other ? "part of it has been paid on a claim" : `${money(c.paidPart.remaining, c.paidPart.currency)} is left after a paid claim`}, as the insurer's letter of ${c.paidPart.on} says` } : dated;
      const shareWords = figure.kind === "printed" && (figure.unit === "up_to" || figure.unit === "lump_sum") && !PREMIUM.test(b.benefit) ? shareBeforeCap(ownLine, figure.amount, [b.benefit, ...b.conditions], ownNext) : null;
      // What the line itself prints beside the amount, where the reading left it out ("... or 75% of salary, whichever is lower").
      const besideWhat = b.pays === "as_charged" ? "as_charged" as const : b.pays === "percent" && b.value != null ? { percent: b.value } : figure.kind === "printed" && (b.pays === "amount" || b.pays === "per_day" || b.pays === "per_period" || b.pays === "up_to") ? figure.amount : null;
      const beside = b.range && figure.kind === "none" ? b.range : !shareWords && besideWhat != null && !PREMIUM.test(b.benefit)
        ? lineQualifier(ownLine, b.benefit, besideWhat, [...(figure.kind === "none" && figure.share?.capWords ? [figure.share.capWords] : []), b.benefit, b.section ?? "", b.column ?? "", ...b.conditions, ...capNotes, ...(says ? [says.words] : []), ...(b.fromDay ? [`from day ${b.fromDay} from the ${b.fromDay}`, `from the ${b.fromDay}${/1[1-3]$/.test(String(b.fromDay)) ? "th" : ["th", "st", "nd", "rd"][b.fromDay % 10] ?? "th"} day`] : []), ...(b.maxDays ? [`up to ${b.maxDays} days for ${b.maxDays} days maximum ${b.maxDays} days max ${b.maxDays} days maximum of ${b.maxDays} days max of ${b.maxDays} days limited to ${b.maxDays} days`] : [])], ownNext) : null;
      const youPay = figure.kind !== "printed" || PREMIUM.test(b.benefit) || ownShareName(b.benefit) ? null : youPayThis(ownLine ?? "", b.benefit, figure.amount);
      p.rows.push({ ...(Object.keys(at).length ? { valueAt: at } : {}), ...(youPay ? { youPay: true as const } : {}), personId: p.id, person: p.name, coverKey: c.coverKey, coverSource: c.source, product: c.product, cover: c.cover, plan: c.plan, benefit: b.benefit,
        section: b.section, column: b.column, pays: b.pays, figure, fromDay: b.fromDay, maxDays: b.maxDays,
        conditions: [...(kindColumn(b.column) && !b.conditions.some((x) => norm(x).includes(norm(b.column))) ? [b.column!.trim()] : []), ...(b.limitsHeading && belowSumInsured(figure, c) && !b.conditions.includes(b.source.excerpt) ? [...b.conditions, b.source.excerpt] : b.conditions), ...capNotes, ...(says && !b.conditions.some((x) => norm(x) === norm(says.words)) ? [says.words] : []), ...(shareWords ? [shareWords] : [])], ...(beside ? { besideAmount: beside } : youPay && !b.conditions.some((x) => norm(x).includes(norm(youPay))) ? { besideAmount: youPay } : {}), source: b.source, baseSource: named ? named.cover.source : b.percentOf === "sum_insured" ? c.source : b.baseSource, linkWhy: l.why, qualifier: qualifierOf(b.column), ...(b.fromSettings ? { fromSettings: true as const } : {}),
        ...(figure.kind === "none" && carriesOn(b.nextLine) ? { moreBelow: true as const } : {}),
        ...perUnitOf(b.rowText ?? b.source.excerpt, figure, b.conditions, b.benefit, b.nextLine),
        percent: b.pays !== "percent" ? null : b.childLimit && figure.kind === "worked_out" && childStatusOf(b, named ? named.cover : c, singaporeDay(now)) === "child" ? b.childLimit.percent : b.value,
        ...(b.childLimit && b.pays === "percent" ? { childLimit: { ...b.childLimit, own: b.value!, status: childStatusOf(b, named ? named.cover : c, singaporeDay(now)),
          days: statusDays(singaporeDay(now), (named ? named.cover : c).documentPeriodFrom, (named ? named.cover : c).documentPeriodTo),
          why: childWhyOf(b, named ? named.cover : c, singaporeDay(now)) } } : {}),
        ...(b.childNote && !b.childLimit && b.pays === "percent" ? { childNote: { adult: provenAdult((named ? named.cover : c).life, b.childNote.age,
          statusDays(singaporeDay(now), (named ? named.cover : c).documentPeriodFrom, (named ? named.cover : c).documentPeriodTo)).adult, age: b.childNote.age,
          days: statusDays(singaporeDay(now), (named ? named.cover : c).documentPeriodFrom, (named ? named.cover : c).documentPeriodTo) } } : {}), percentOf: named ? "sum_insured" : b.pays === "percent" ? b.percentOf : null,
        base: named ? named.cover.sumInsured : b.pays !== "percent" ? null : b.percentOf === "sum_insured" ? c.sumInsured : b.percentOf === "fixed_amount" ? b.baseAmount : null,
        baseCorrected: named ? named.cover.confirmation?.status === "corrected" : b.pays === "percent" && b.percentOf === "sum_insured" && c.confirmation?.status === "corrected", capSource: b.capSource ?? null,
        combinedLimit: (b.combinedLimit ?? false) || (!!b.limitsHeading && limitUnderHeading(figure, c)), ...(c.holding ? { holding: c.holding } : {}), coverEnded: c.ended ?? null, ...(c.notInForce || b.notInForce ? { notInForce: (c.notInForce || b.notInForce)! } : {}), ...(b.coverLine ? { coverLine: true } : {}), ...(b.quoted?.length ? { quoted: b.quoted } : {}),
        // A row that is its covers' own line (l.line) is theirs already; whether its amount is each person's is asked the same way (TE2 round 203).
        ...((b.eachPersonOwnLine && r.documentId === c.source.documentId && (everyNamed || (l.line && !!perPersonRow(r, b, l.cover)))) || (b.lineLife && r.documentId === c.source.documentId) ? { eachPerson: true as const } : {}), ...(thing && r.documentId === c.source.documentId ? { thing } : {}) });
    }
  }
  // A cover's own schedule line is its row only while nothing else says what that very cover pays for the person: a wording
  // read later (or another document's rows) takes its place, never sits beside it. Another cover's rows (a base plan's
  // wording) never hide a rider's line (Critic and TE #469 F2).
  for (const p of people) {
    const listed = new Set(p.rows.filter((r) => !r.coverLine).map((r) => r.coverKey));
    if (listed.size) p.rows = p.rows.filter((r) => !r.coverLine || !listed.has(r.coverKey));
    // The same running total or table printed again on other pages or years is one row (collapseRepeats).
    p.rows = collapseRepeats(p.rows);
    // One benefit printed again, word for word, in another document of the same cover is one row (foldCopiedRows).
    p.rows = foldCopiedRows(p.rows);
  }
  for (const s of sections) if (notTold.has(s.key) && !unlinkedSections.some((u) => u.section.key === s.key)) unlinkedSections.push({ section: s, why: NOT_TOLD_WHY, source: firstSource.get(s.key) ?? null });
  for (const s of sections) if (notTheirs.has(s.key) && !unlinkedSections.some((u) => u.section.key === s.key)) unlinkedSections.push({ section: s, why: NOT_THEIR_DOCUMENT_WHY, source: firstSource.get(s.key) ?? null });
  // Named on the first card of each person's cover from that document, with no amount (also-printed.ts).
  for (const p of people) { const done = new Set<string>(); for (const c of p.covers) {
    const key = `${c.source.documentId}\u0000${c.coverKey}`; if (done.has(key)) continue; done.add(key);
    const said = alsoPrinted(notToldRows, c, p.rows, covers.filter((x) => x.source.documentId === c.source.documentId).map((x) => x.person));
    if (said) c.alsoPrinted = said;
    // What the household pays itself, where the document prints one cover, so it can be no other one's (pay-part.ts).
    const doc = readings.find((r) => r.documentId === c.source.documentId);
    if (doc?.payPart && !c.notInForce && new Set(doc.covers.map((x) => norm([x.product, x.cover, x.plan].join(" ")))).size === 1) {
      const lines = payPartUnsaid(doc.payPart, p.rows.filter((r) => r.source.documentId === doc.documentId));
      if (lines.length) c.payPart = payPartWords(lines);
    }
  } }
  const table: BenefitTable = { people, unmatchedCovers: unmatched, ambiguousCovers: ambiguous, illustrationCovers: illustration, unlinkedSections, staleConfirmations, refusedLinks, notForPerson, notToldRows };
  // Every benefit each document's reading names, also rows no person's table shows (a family schedule's fixed amounts):
  // kept beside the table, never in it, so what the table shows and sends is unchanged (benefitNamesRead).
  const names = new Map<string, string[]>();
  for (const r of readings) names.set(r.documentId, [...new Set([...(names.get(r.documentId) ?? []), ...r.benefits.map((b) => b.benefit).filter(Boolean)])]);
  NAMES_READ.set(table, names);
  return table;
}
const NAMES_READ = new WeakMap<BenefitTable, Map<string, string[]>>();
/** The benefit names a document's reading named, for a table assembleTable made (lib/benefit-table/multiplier.ts: a row
 * multiple's case naming another benefit of the same document is that benefit's, PR #472 round 11). Empty for a table made
 * any other way. */
export const benefitNamesRead = (table: BenefitTable, documentId: string): string[] => NAMES_READ.get(table)?.get(documentId) ?? [];

import { collapseRepeats } from "./repeats";
import { foldCopiedRows } from "./copied-rows";
// In headline.ts, which runs in the browser and must not import this file's database code (main 999048d: no build).
import { periodWords } from "./headline";
export { periodWords };

/** A row's figure when its page prints it for an age or policy year (TableRow.valueAt): a printed or worked-out amount
 * becomes a value as of that year, and a value or projection with no date of its own is dated by it. Unchanged otherwise. */
export function atYearFigure(f: Figure, at: { age?: number; policyYear?: number }): Figure {
  if (at.age == null && at.policyYear == null) return f;
  const words = [at.policyYear != null ? `policy year ${at.policyYear}` : null, at.age != null ? `age ${at.age}` : null].filter(Boolean).join(", ");
  if (f.kind === "printed" || f.kind === "worked_out") return { kind: "value", amount: f.amount, currency: f.currency, asOf: words };
  if (f.kind === "value" || f.kind === "projected") return f.asOf ? f : { ...f, asOf: words };
  return f;
}

export function figureText(f: Figure): string {
  if (f.kind === "none") return f.share
    ? `${f.share.percent}% of ${f.share.of}, no amount worked out (${f.share.held ? `${f.why}${f.share.held.what === "sum_insured" && f.share.capWords ? `; ${f.share.capWords}, printed with it on p${f.share.capPage}` : ""}` : f.share.capMissing ? "a maximum applies, but it was not captured from the page" : f.share.capWords ? `${f.share.capWords}, printed with it on p${f.share.capPage}` : f.why})`
    : `no amount (${f.why})`;
  const m = money(f.amount, f.currency) + (f.currency ? "" : " (currency not stated)");
  if (f.kind === "value") return `${m} value${f.asOf ? ` as of ${f.asOf}` : " (date not stated)"}`;
  if (f.kind === "projected") return `${m} projected, ${f.basis === "non_guaranteed" ? "not guaranteed" : "an illustration"}${f.asOf ? ` (${f.asOf})` : ""}: not an amount held or payable`;
  if (f.kind === "worked_out") return `${m}, worked out: ${f.how}`;
  return f.unit === "up_to" ? `up to ${m}${f.period ? " " + periodWords(f.period) : ""}` : f.unit === "per_day" ? `${f.most ? "up to " : ""}${m} a day` : f.unit === "per_period" ? `${f.most ? "up to " : ""}${m} ${periodWords(f.period)}` : m;
}
