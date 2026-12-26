/** Covers a person holds for the very thing asked, that the answer never names (live check, 26 Dec: "How much is my death
 * cover?" left out a life plan of S$100,000 whose name says nothing of death; an accident plan with medical reimbursement was
 * left out of an A&E bill). They join the note "Also in your documents, not part of this answer: ... Ask about it by name".
 * That note is all this does: it never changes, removes or replaces a word of the answer, and gives no amount. It speaks only
 * where the question fits one of a few plain forms that say whose cover is meant; anywhere else it says nothing, because a list
 * of the ways a person can tell of an illness, or of whom they mean, never ends (Test engineer, PR 1566).
 * Pure: any household, any insurer. */
import { bareSum, baseName, coverDisplayName, namedIn, rowKind, type ChatRow } from "@/lib/benefit-table/chat";

export type Unsaid = { cover: string; people: string[] };
type Said = { text: string; fullText?: string; personName?: string | null; kind: string };
type Kind = "death" | "ci" | "disability" | "accident_bill";
/** What is asked, and whose cover: the asker's own (null) or the people named. */
export type Asked = { kind: Kind; whose: string[] | null };

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordsOf = (name: string) => baseName(name).toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1);
/** The people a written name may be: "Ben", "Ben Lim". A word two people share names neither. */
function membersCalled(said: string, members: string[]): string[] {
  const words = wordsOf(said), all = members.filter((m) => words.every((w) => wordsOf(m).includes(w)));
  return words.length && all.length === 1 ? all : [];
}
/** What the household pays for a policy, or does with it: no cover is asked about. */
const OWN_POLICY = /\bpremiums?\b|\b(?:I|we)\s+pay\b|\bsurrender\w*|\bcash[\s-]*(?:in\b|value)|\bnominat\w*|\b(?:charged|paying|paid|costs?)\b[^.!?]*\b(?:plans?|polic(?:y|ies)|insurance|assurance)\b/i;
const COVER = "(?:cover(?:age)?|insurance|assurance|benefits?|protection)";
const KIND_NAMED: [string, Kind][] = [["(?:death|life)", "death"], ["critical\\s+illness(?:es)?", "ci"], ["(?:disability|tpd)", "disability"]];
const KIND_HAPPENS: [string, Kind][] = [
  ["(?:die[sd]?|pass(?:es|ed)?\\s+away)", "death"],
  ["(?:get|gets|got|have|has|had|am\\s+diagnosed\\s+with|is\\s+diagnosed\\s+with)\\s+(?:a\\s+)?(?:critical\\s+illness|cancer|heart\\s+attack|stroke)", "ci"],
  ["(?:am|are|is|become|becomes|became)\\s+(?:(?:totally|permanently|and)\\s+)*disabled", "disability"],
];
/** The one kind of cover asked about in one of these forms, and whose: "my death cover", "Ben's critical illness cover", "how much
 * life insurance does Ben have", "if I die", "if Ben gets cancer". Two kinds or two people asked about at once: null. For a death it
 * is the person who dies, whoever is paid: "What does Mira get if Otto dies?" */
function coverAsked(message: string, members: string[]): Asked | null {
  if (OWN_POLICY.test(message)) return null;
  const names = [...new Set(members.flatMap((m) => [baseName(m), ...baseName(m).split(/\s+/)]))].filter((n) => n.length > 1).sort((a, b) => b.length - a.length).map(escape).join("|") || "(?!)";
  const found: Asked[] = [];
  // "Otto and Leo's death cover" asks of two people, and one name alone would pass for both.
  const add = (pattern: string, kind: Kind) => { for (const m of message.matchAll(new RegExp(pattern, "giu"))) found.push({ kind, whose: /(?:\band|\bor|&|,)\s+$/i.test(message.slice(0, m.index)) && !/^(?:if|when|should|do|does)\b/i.test(m[0]) ? [] : /^(?:my|our|i|we)$/i.test(m[1]) ? null : membersCalled(m[1], members) }); };
  for (const [name, kind] of KIND_NAMED) {
    add(`\\b(my|our)\\s+(?:own\\s+|total\\s+)?${name}\\s+${COVER}\\b`, kind);
    add(`(?<!\\p{L})(${names})['\\u2019]s\\s+(?:own\\s+|total\\s+)?${name}\\s+${COVER}\\b`, kind);
    add(`\\b${name}\\s+${COVER}\\s+(?:do|does|would|will)\\s+(I|we|${names})\\s+(?:have|hold|get)\\b`, kind);
    add(`\\b(?:do|does)\\s+(I|we|${names})\\s+have\\s+(?:any\\s+|a\\s+)?${name}\\s+${COVER}\\b`, kind);
  }
  for (const [happens, kind] of KIND_HAPPENS) add(`\\b(?:if|when|should)\\s+(I|we|${names})\\s+(?:(?:were\\s+to|should|suddenly|ever|happen\\s+to|happens\\s+to)\\s+)*${happens}\\b`, kind);
  if (!found.length || found.some((f) => f.kind !== found[0].kind || String(f.whose) !== String(found[0].whose) || f.whose?.length === 0)) return null;
  return found[0];
}

/** Words a chat about a bill may be made of when it tells of nothing but the bill, the household and an accident. */
const BILL_WORDS = new Set(("a an the my our your his her their this that it its i we you he she they me us him them is are was were be been do does did can could will would should may have has had am of for from at in on to by with and or so any all some there here what which how much many when why who "
  + "s t m ve re ll d hi hello hey please thanks thank ok okay today yesterday tonight last this week weekend night morning month ago day days monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december just only about around total "
  + "e ae emergency room clinic clinics doctor doctors gp gps hospital hospitals medical specialist specialists treatment visit visited go went seen saw bill bills billed charge charged charges receipt receipts invoice invoices cost costs paid pay pays spent fee fees came got get gets gave amount sgd usd rm "
  + "claim claims claimed claiming cover covers covered coverage insurance insurer policy policies plan plans reimburse reimburses reimbursed back money return repay repaid use anything something help know tell show documents document "
  + "accident accidents accidental accidentally injury injuries injured hurt fall fell fallen falling after slipped tripped broke broken fracture fractured sprain sprained cut burn burnt burned knocked hit arm leg wrist ankle foot hand finger knee shoulder elbow").split(" "));
const HURT = "(?:fell|slipped|tripped|broke|fractured|sprained|cut|burn(?:t|ed)|hurt|injured|was\\s+(?:hurt|injured)|had\\s+(?:a\\s+(?:bad\\s+)?fall|an\\s+accident))(?!\\s+(?:my|the|our)\\s+(?:\\w+\\s+){0,2}bills?\\b)";
const MEDICAL_BILL = /\b(?:A\s*&\s*E|emergency|clinic|doctor['\u2019]?s?|GP|hospital|medical|specialist|treatment)\b[^.!?]*\b(?:bills?|billed|charged|receipts?|invoices?)\b|\b(?:bills?|receipts?|invoices?)\b[^.!?]*\b(?:A\s*&\s*E|emergency|clinic|doctor|GP|hospital|medical|specialist)\b/i;
/** A medical bill after an accident the household told of in plain words, and whose. Every message of the chat must be made of
 * nothing but the words above, none may deny, doubt or ask whether it was an accident, and all must be of the one person. */
function accidentBill(messages: string[], members: string[]): Asked | null {
  const own = new Set(members.flatMap(wordsOf)), text = messages.map((m) => m.replace(/\baccidents?\s*(?:&|and)\s*emergency\b/gi, "A&E"));
  if (!MEDICAL_BILL.test(text[0]) || text.some((m) => (m.toLowerCase().match(/\p{L}+/gu) ?? []).some((w) => !BILL_WORDS.has(w) && !own.has(w)))) return null;
  const names = [...own].map(escape).join("|") || "(?!)";
  const told = text.some((m) => new RegExp(`(?:^|[.!,]\\s*|\\band\\s+|\\bafter\\s+|\\bwhen\\s+)(?:I|(?:${names})(?:\\s+(?:${names}))*)\\s+${HURT}\\b`, "i").test(m) || /\bafter\s+(?:a|an|my|the)\s+(?:bad\s+)?(?:fall|accident|injury)\b/i.test(m) || /^\s*(?:it\s+was\s+)?(?:an?\s+)?(?:accident|injury|fall)\s*[.!]?\s*$/i.test(m) || /\bit\s+was\s+an\s+accident\s*(?:[.!]|$)/i.test(m));
  // "Was it an accident?" asks; "by accident" is no accident.
  if (!told || text.some((m) => /\bby\s+accident\b|\baccidentally\b/i.test(m) || m.split(/(?<=[.!?])\s+/).some((x) => /\?\s*$/.test(x) && /^\s*(?:is|was|were|are|does|do)\b/i.test(x) && /\b(?:accident|injur|fall)/i.test(x)))) return null;
  const called = members.filter((m) => wordsOf(m).some((w) => text.some((x) => new RegExp(`(?<!\\p{L})${escape(w)}(?!\\p{L})`, "iu").test(x))));
  const mine = text.some((m) => /\b(?:I|my|me|we|our|us)\b/i.test(m)), other = text.some((m) => /\b(?:he|she|they|his|her|him|their|them)\b/i.test(m));
  if (called.length > 1 || (called.length && mine) || (!called.length && (other || !mine))) return null;
  return { kind: "accident_bill", whose: called.length ? called : null };
}
/** What the chat asks about and whose cover is meant. `messages`: the household's own, the latest first. */
export const askedFor = (messages: string[], members: string[]): Asked | null => coverAsked(messages[0] ?? "", members) ?? accidentBill(messages, members);

/** Care a medical expense cover does not answer for at home. */
const OTHER_CARE = /\b(?:dental|dentist|physio\w*|optical|spectacles|vet|pets?|car|motor|overseas|abroad|travel\w*|trips?|holiday|flight|outside)\b/i;
const REPAYS_BILLS = /\bmedical\s+(?:expenses?|reimbursements?|bills?|costs?)\b/i;
/** Cover for something or someone else than the insured person's own life and body, by its plan or its own words: a maid plan's
 * "Death of helper", a pet's, a passenger's (Test engineer, PR 1578). */
const NOT_THE_PERSON = /\b(?:maids?|helpers?|nann(?:y|ies)|cardholders?|tenants?|crew|yachts?|horses?|scooters?|credit|domestic|workers?|employers?|pets?|dogs?|cats?|animals?|motor\w*|cars?|vehicles?|passengers?|drivers?|home\w*|house\w*|fire|property|contents|golf\w*|liability|legal|cyber|gadgets?|mobile|phones?|bicycles?|wedding|event|travel\w*|trips?|holiday|flight|third|parents?|spouse|child(?:ren)?|juvenile|junior|funeral)\b/i;
/** The words a benefit for the insured person's own death may be called by. A row called by any other word may be limited to
 * another person, thing or cause, and is not named. */
const DEATH_WORDS = new Set("death accidental accident natural any all cause causes life lives lifetime term cover coverage benefit benefits insurance assurance insured assured person sum basic amount payable payment lump on of the by due to from and or in per group rider personal total permanent disability disablement tpd terminal illness ti dismemberment main additional capital plan policy up".split(" "));
/** The words a medical expense benefit that answers any accident may be called by. */
const BILL_BENEFIT_WORDS = new Set("medical expense expenses reimbursement reimbursements bill bills cost costs accidental accident accidents injury injuries bodily benefit benefits cover coverage outpatient emergency treatment due to following after arising from by the an a of for and or per each insured person limit up personal".split(" "));
/** What a plan that pays the insured person is called: its name must say it. A name that says nothing of what it is ("Harbour
 * Plan") can't be told from "Paw Protect", so nothing is named (Test engineer, PR 1578). */
const PLAN_KIND: Record<Kind, RegExp> = {
  death: /\b(?:life|lifetime|term|endowment|legacy|assurance|accident\w*|death|critical\s+illness)\b/i,
  ci: /\b(?:critical|crisis|illness(?:es)?|living|life|lifetime|cancer|heart|stroke)\b/i,
  disability: /\b(?:life|lifetime|term|endowment|legacy|assurance|accident\w*|disability|critical\s+illness)\b/i,
  accident_bill: /\b(?:accident\w*|injury|injuries)\b/i,
};
const CI_WORDS = new Set("critical major dread serious severe illness illnesses early stage stages intermediate advanced multi pay multipay multiple benefit benefits cover coverage sum insured assured basic amount plan additional accelerated rider".split(" "));
const DISABILITY_WORDS = new Set("total totally and permanent permanently disability disablement disabled tpd benefit benefits cover coverage sum insured assured basic amount accident accidental due to partial or death terminal illness life accelerated rider".split(" "));
/** The words of a section's heading, and of the rest of a row, that say nothing against the person having the cover. Any other
 * word ("Dependants", "Dengue benefit", "Selected: No") and nothing is named. */
const PLAIN_WORDS = new Set(("section part schedule table benefit benefits cover covers coverage summary policy plan plans main basic rider riders supplementary your you the of and or for in on to by a an insured assured person life lives lifetime accident accidental personal death medical critical illness disability group term sum limit limits amount amounts maximum up per each year yearly annual annually month monthly quarterly half policyholder "
  + "yes included active inforce age years yrs date start end from until maturity expiry premium premiums payable paid s sgd usd rm myr gbp eur aud hkd jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december").split(" "));
const madeOf = (name: string, words: Set<string>) => (name.toLowerCase().match(/\p{L}+/gu) ?? []).every((w) => words.has(w));
/** An illness asked about by its name may be the benefit's own: "Heart attack benefit" for a heart attack. */
const ILLNESSES: [RegExp, string[]][] = [[/\bcancers?\b/i, ["cancer", "cancers"]], [/\bheart\s+attacks?\b/i, ["heart", "attack"]], [/\bstrokes?\b/i, ["stroke"]]];
const ONE_ILLNESS = /\b(?:cancers?|heart|cardiac|strokes?)\b/i;
/** The illness asked about, and beside it the others a benefit lists with it: "Critical illness (cancer, heart attack, stroke)". */
const illnessWords = (asked: string, benefit: string) => new Set([...CI_WORDS, ...(ILLNESSES.some(([x]) => x.test(asked) && x.test(benefit)) ? ILLNESSES.flatMap(([, words]) => words) : [])]);
/** Whether every word of the row, its section and its label belongs to the cover's own name, the person's, or is plain. */
function plainRow(r: ChatRow, more: Set<string>): boolean {
  const own = new Set([r.person, r.cover, r.product, r.plan].flatMap((x) => (x ?? "").toLowerCase().match(/\p{L}+/gu) ?? []));
  return [r.section, r.qualifier, r.source?.excerpt].every((t) => (t ?? "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean).every((w) => PLAIN_WORDS.has(w) || own.has(w) || more.has(w))) && !/[\u2717\u2718\u00d7]/.test(r.source?.excerpt ?? "");
}
/** A cell before the sum that says there is no such cover: "Death | No | S$5,000". An empty last column says nothing. */
const NO_CELL = /(?:^|\t|\|)\s*(?:no|nil|none|n|x|-|\u2013|\u2014)\s*(?:$|\t|\||\n)/i;
/** A row whose page says the household does not have it: "Medical reimbursement (not taken)", "Rider | Declined | S$2,000". */
const NOT_HELD = /\b(?:not\s+(?:taken|selected|purchased|bought|chosen|included|covered|applicable|insured|elected|opted|available|in\s+force)|declined|rejected|optional|excluded|opted\s+out|waived|removed|deleted|cancelled|terminated|n\/a)\b/i;
/** A plan known only by its sum insured is named for a death only where its own name is a life plan's. */
const LIFE_NAME = /\b(?:life|lifetime|term|endowment|legacy|assurance)\b/i;
const THING_NAME = /\b(?:short[\s-]+term|long[\s-]+term|fire|home\w*|house\w*|property|contents|maid|helper|pets?|dogs?|cats?|gadgets?|mobile|phones?|devices?|cyber|legal|liability|dental|travel|trip|motor\w*|cars?|vehicle|bicycle|golf\w*|rental|rent|lease|loan|learning|mortgagee|income|retirement|deposit|bag|education|savings?|annuity|health|hospital\w*|medical|critical|cancer|disability|accident\w*|purchase|wallet|card|event|wedding|business|lifestyle|appliances?)\b/i;
/** A death or a disability said to come from something that is no accident: an accident cover is not named for it. */
const CAUSE = /\b(?:of|from|by|due|because|caused|illness|sick\w*|ill|disease|cancer|heart|stroke|natural|suicide|covid|infection)\b/i, ACCIDENT = /\baccident\w*/i;
/** An answer that says no cover pays the bill, and nothing more: with any other word in it, it gives a reason and is left alone. */
const BARE_WORDS = new Set("no none neither nor nothing not shown show shows to be is are was isn aren wasn t a an the this that your my our any as of for in on from here there both or and it s cover covers covered covering benefit benefits policy policies plan plans document documents pay pays paid repay repays reimburse reimburses would will can d e emergency clinic doctor hospital medical bill bills after fall accident injury".split(" "));
const saysNoMore = (text: string, members: string[]) => { const own = new Set(members.flatMap(wordsOf)); return !/\b(?:by|under)\b/i.test(text) && (text.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).every((w) => BARE_WORDS.has(w) || own.has(w)); };

/** `messages`: the household's own, the latest first. `cards`: the ids of the rows the answer shows a card for. `chatFor`: whom the
 * chat is for, where the question asks of "my" cover (everyone in a whole-family chat). */
export function coversNotSaid(messages: string[], rows: ChatRow[], cards: string[], statements: Said[], bottomLine: string, chatFor: string[], members: string[] = chatFor): Unsaid[] {
  const ask = askedFor(messages, members);
  if (!ask) return [];
  // "No accident cover pays this bill" speaks of the very cover.
  if (ask.kind === "accident_bill" && [bottomLine, ...statements.map((s) => s.text)].some((t) => /\baccident\s+(?:cover\w*|insurance|polic\w*|plans?|benefits?)\b/i.test(t))) return [];
  if (ask.kind === "accident_bill" && ![bottomLine, ...statements.map((s) => s.text)].every((t) => saysNoMore(t, members))) return [];
  const about = new Set((ask.whose ?? chatFor).map(baseName)), key = (r: ChatRow) => `${baseName(r.person)}|${r.coverKey}`;
  const shown = new Set(rows.filter((r) => cards.includes(r.id) && !r.premium).map(key));
  const out = new Map<string, string[]>();
  // Covers named for what is asked come before those known only by their sum insured: a long list is cut short at its end.
  for (const r of [...rows].sort((a, b) => Number(bareSum(a)) - Number(bareSum(b)))) {
    const who = baseName(r.person);
    if (!about.has(who) || shown.has(key(r)) || r.premium || r.notInForce || r.coverEnded) continue;
    if (r.figure.kind !== "printed" && r.figure.kind !== "worked_out") continue;
    const names = `${r.cover ?? ""} ${r.benefit}`, plan = `${names} ${r.product ?? ""}`;
    // A waiver pays the premiums, never the household.
    if (/\bwaiv/i.test(names) || NOT_HELD.test(`${plan} ${r.qualifier ?? ""} ${r.source?.excerpt ?? ""}`)) continue;
    if (r.figure.amount === 0 || NO_CELL.test((r.source?.excerpt ?? "").split(/(?:\$|RM|\b[A-Z]{3})\s?\d|\d{1,3},\d{3}/)[0]) || NOT_THE_PERSON.test(`${plan} ${r.section ?? ""}`)) continue;
    if (!PLAN_KIND[ask.kind].test(`${r.cover ?? ""} ${r.product ?? ""}`)) continue;
    const bare = ask.kind === "death" && bareSum(r), words = ask.kind === "accident_bill" ? BILL_BENEFIT_WORDS : ask.kind === "death" ? DEATH_WORDS : ask.kind === "ci" ? illnessWords(messages[0], r.benefit) : DISABILITY_WORDS;
    // A plan's own sum insured is a row of the plan's name; any other benefit is called by plain words for what is asked.
    if ((!bare && !madeOf(r.benefit, words)) || !plainRow(r, bare ? DEATH_WORDS : words)) continue;
    if (ask.kind === "accident_bill") { if (!REPAYS_BILLS.test(names) || OTHER_CARE.test(plan)) continue; }
    else {
      const plans = `${r.cover ?? ""} ${r.product ?? ""}`;
      if (ask.kind === "ci" && ONE_ILLNESS.test(plans) && !ILLNESSES.some(([x]) => x.test(messages[0]) && x.test(plans))) continue;
      if (ACCIDENT.test(plan) && CAUSE.test(messages[0]) && !ACCIDENT.test(messages[0])) continue;
      const deathToo = ask.kind === "death" && /\bdeath\b/i.test(r.benefit) && !ACCIDENT.test(r.benefit);
      if (rowKind(r) !== ask.kind && !deathToo && !(bare && LIFE_NAME.test(plan) && !THING_NAME.test(plan))) continue;
    }
    // A cover named by nothing but common words is named with its plan, so it can be asked for.
    const raw = (r.cover || r.product || "").trim(), name = coverDisplayName(raw);
    if (!name) continue;
    // Named for this person, or for no one: one person's cover named is not the other's.
    const text = [bottomLine, ...statements.filter((s) => !s.personName || baseName(s.personName) === who).map((s) => `${s.text} ${s.fullText ?? ""}`)].join(" ").toLowerCase();
    if (namedIn(raw, text, true) || (r.product && namedIn(r.product, text, true))) continue;
    const had = out.get(name) ?? [];
    if (!had.includes(who)) out.set(name, [...had, who]);
  }
  return [...out.entries()].map(([cover, who]) => ({ cover, people: who }));
}

/** How many covers the note names before it counts the rest (alsoInNote). */
const NAMED_AT_MOST = 5;
/** The covers the note already names, then these while there is room: a name never gives way to another (Test engineer, PR 1578). */
export function withUnsaid(named: Unsaid[] | undefined, more: Unsaid[]): Unsaid[] {
  const out = (named ?? []).map((x) => ({ ...x, people: [...x.people] }));
  for (const m of more) {
    const had = out.find((x) => x.cover.toLowerCase() === m.cover.toLowerCase());
    if (had) had.people.push(...m.people.filter((p) => !had.people.includes(p)));
    else if (out.length < NAMED_AT_MOST) out.push({ ...m, people: [...m.people] });
  }
  return out;
}
