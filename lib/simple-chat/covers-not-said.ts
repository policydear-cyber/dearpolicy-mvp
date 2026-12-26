/** Covers a person holds for the very thing asked, that the answer never names (live check, 26 Dec: "How much is my death
 * cover?" left out a life plan of S$100,000 whose name says nothing of death, and "My A&E bill was $800" got "No cover in
 * your documents pays this A&E bill" beside a medical reimbursement cover of S$2,000). The older note (alsoInDocuments)
 * names only covers of the same kind as a card in the answer. Here the household's own question says what is asked.
 * Names only, never an amount and never a promise that a cover pays. Pure: any household, any insurer. */
import { bareSum, baseName, coverDisplayName, namedIn, rowKind, type ChatRow } from "@/lib/benefit-table/chat";

export type Unsaid = { cover: string; people: string[] };
type Said = { text: string; fullText?: string; amount?: unknown; personName?: string | null; kind: string; id: string };

const DEATH = /\b(?:death|die[sd]?|dying|pass(?:es|ed)?\s+away|life\s+(?:cover|insurance|assurance))\b/i;
const MEDICAL = /\b(?:A\s*&\s*E|emergency|clinics?|doctors?|GPs?|hospitals?|medical|specialists?|treatment)\b/i;
const BILL = /\b(?:bills?|billed|charged|receipts?|invoices?)\b/i;
/** Words for what a visit cost, a bill only beside a figure: "My A&E visit cost $800", "I paid $90 at the clinic". */
const COST = /\b(?:costs?|paid|spent|charges|fees?)\b/i, FIGURE = /\$\s?\d|\b\d{2,}\b/;
/** What the household pays for a policy, or does with it: no cover is asked about ("Why was I charged S$300 for my hospital
 * plan?", "What is the surrender value of my life insurance?"). */
const OWN_POLICY = /\bpremiums?\b|\bsurrender\w*|\bcash[\s-]*(?:in\b|value)|\bnominat\w*|\b(?:charged|pay(?:ing)?|paid|costs?)\b[^.!?]*\b(?:plans?|polic(?:y|ies)|insurance|assurance)\b/i;
/** A thing or an animal that dies is not a life insured. */
const NOT_A_LIFE = /\b(?:pet|dog|cat|phone|battery|car|laptop|fridge)\b/i;
/** Care with limits of its own: a medical expense cover does not answer for it. */
const OTHER_CARE = /\b(?:dental|dentist|physio\w*|optical|spectacles|vet|pet|car|motor)\b/i;
const ABROAD = /\b(?:overseas|abroad|travel\w*|trips?|holiday|flight)\b|\boutside\s+(?!(?:the\s+|a\s+)?(?:hospitals?|clinics?|panel|network|office|normal|work\w*)\b)/i;
/** A cover that repays medical bills, by its own name. */
const REPAYS_BILLS = /\bmedical\s+(?:expenses?|reimbursements?|bills?|costs?)\b/i;

/** Words a question about a bill may be made of when it tells of nothing but the bill, the household and an accident. A cover that
 * pays after an accident is not named for a fever, a birth, a tooth, a jab or a dog, and a list of those never ends: a question with
 * any other word in it is left to the answer as it is (Test engineer, PR 1566). */
const BILL_WORDS = new Set(("a an the my our your his her their this that it its i we you he she they me us him them is are was were be been do does did can could will would should may have has had am if of for from at in on to by with and or so but not any all some there here what which how much many when why who "
  + "s t m ve re ll d hi hello hey please thanks thank ok okay today yesterday tonight last this week weekend night morning month year ago day days monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december just only about around total "
  + "e ae emergency room clinic clinics doctor doctors gp gps hospital hospitals medical specialist specialists treatment visit visited go went seen saw bill bills billed charge charged charges receipt receipts invoice invoices cost costs paid pay pays spent fee fees came got get gets gave amount sgd usd rm "
  + "claim claims claimed claiming cover covers covered coverage insurance insurer policy policies plan plans reimburse reimburses reimbursed back money return repay repaid use anything something help know tell show documents document "
  + "accident accidents accidental accidentally injury injuries injured hurt fall fell fallen falling after slipped tripped broke broken fracture fractured sprain sprained cut burn burnt burned knocked hit arm leg wrist ankle foot hand finger knee shoulder elbow overseas abroad trip travel travelling holiday outside").split(" "));
/** Does the question tell only of a bill, and at most of an accident? `names`: the words of the household's names. */
export function onlyTheBill(message: string, names: string[] = []): boolean {
  const own = new Set(names.flatMap(wordsOf));
  return (message.toLowerCase().match(/\p{L}+/gu) ?? []).every((w) => BILL_WORDS.has(w) || own.has(w));
}
/** Words an earlier message may add without telling anything of the bill: "How much is my death cover?" */
const PLAIN_ASK = /^\s*(?:how\s+much\s+is|what\s+is|what['\u2019]s|show\s+me)\s+(?:my|our)\s+(?:death|life)\s+(?:cover|insurance|benefit)\s*\??\s*$/i;
/** Has the chat told of anything besides the bill and an accident? "Illness", "Food poisoning" and "Is food poisoning covered?"
 * before "Can I claim the A&E bill?" all may be its cause (Test engineer, PR 1566). */
export const toldOfMore = (earlier: string[], names: string[]): boolean => earlier.some((m) => !onlyTheBill(m, names) && !PLAIN_ASK.test(m));
const ACCIDENT_SAID = /\b(?:accident\w*|injur\w*|hurt|fall|fell|fallen|falling|slipped|tripped|broke|broken|fracture[ds]?|sprain(?:ed)?|cut|burn(?:t|ed)?|knocked)\b/i;
const SOMEONE = /\b(?:he|she|they|him|her|his|hers|their|theirs|them|husband|wife|spouse|partner|son|daughter|child|children|kids?|baby|boy|girl|mother|mum|mom|father|dad|parents?|brother|sister|grand\w+|uncle|aunt|cousin|nephew|niece|friend|neighbou?r|colleague|helper|maid|in-law)\b/i;
const OWN_DEATH = /\b(?:i|we)\s+(?:were\s+to\s+|should\s+|suddenly\s+)?(?:die[ds]?|pass(?:ed)?\s+away)\b|\b(?:my|our)\s+(?:own\s+)?(?:death|life\s+(?:cover|insurance|assurance))\b/i;
/** Whom the message is about: whom it names; else, for "his bill" or "the bill", whom an earlier message named last; and nobody
 * where it speaks of someone it does not name ("my son's death cover"). Null: it speaks of no one in particular. `earlier`: oldest first. */
export function whoIsMeant(message: string, earlier: string[], named: (text: string) => string[]): string[] | null {
  // Whose life it is about, never who is paid: "If I die, what will my wife get?" (Critic).
  if (OWN_DEATH.test(message)) return null;
  const now = named(message);
  if (now.length) return now;
  const other = SOMEONE.test(message), own = /\b(?:i|my|me|we|our|us)\b/i.test(message);
  if (!other && own) return null;
  const before = [...earlier].reverse().map(named).find((n) => n.length);
  return before && !(other && own) ? before : other ? [] : null;
}
/** Did the household say it was an accident? Else the note says that the cause decides. */
export const saidAccident = (messages: string[]): boolean => messages.some((m) => ACCIDENT_SAID.test(m) && !/\b(?:not|no|never)\b|n['\u2019]t\b/i.test(m));
/** The answer gives a reason of its own: a date or a status ("runs from 1 March 2027", "is not in force yet", "was cancelled"), what
 * the bill is for, or an illness that it does not leave open ("nothing says whether this was an accident or an illness"). */
const DATE_OR_STATUS = /\b(?:19|20)\d\d\b|\b\d{1,2}\/\d{1,2}\b|\b(?:starts?|started|begins?|began|ends?|ended|expired?|expires|lapsed?|in\s+force|cancel\w*|terminat\w*|renew\w*|effect|effective|inactive|stopped|ceased|not\s+yet|no\s+longer|waiting\s+period)\b/i;
const BILL_IS_FOR = /\bbills?\b[^.!?]*\b(?:is|was|are|were)\s+for\b|\bbills?\s+(?:you\s+\w+\s+)?(?:shows?|says?|lists?|prints?|states?|gives?|names?|mentions?)\b|\b(?:diagnos\w*|treated\s+for|treatment\s+(?:of|for))\b/i;
const ILLNESS = /\b(?:illness\w*|sick\w*|diseases?|infections?|poisoning|fever|not\s+an\s+accident)\b/i, LEFT_OPEN = /\bwhether\b|\bfor\s+illness(?:es)?\s+only\b/i;
const reasoned = (text: string) => DATE_OR_STATUS.test(text) || text.split(/(?<=[.!?;])\s+/).some((x) => BILL_IS_FOR.test(x) || (ILLNESS.test(x) && !LEFT_OPEN.test(x)));
/** A row whose page says the household does not have it: "Medical reimbursement (not taken)", "Rider | Declined | S$2,000". */
const NOT_HELD = /\b(?:not\s+(?:taken|selected|purchased|bought|chosen|included|covered|applicable|insured|elected|opted|available|in\s+force)|declined|rejected|optional|excluded|opted\s+out|waived|removed|deleted|cancelled|terminated|n\/a)\b/i;
/** A plan known only by its sum insured is named for a death where its own name is a life plan's: a fire, maid, pet or gadget
 * policy prints a sum insured too (Test engineer, PR 1566). */
const LIFE_NAME = /\b(?:life\w*|term|endowment|legacy|assurance)\b/i;
const THING_NAME = /\b(?:short[\s-]+term|fire|home\w*|house\w*|property|contents|maid|helper|pets?|dogs?|cats?|gadgets?|mobile|phones?|devices?|cyber|legal|liability|dental|travel|trip|motor\w*|cars?|vehicle|bicycle|golf\w*|rental|rent|mortgagee|income|retirement|deposit|bag|education|savings?|annuity|health|hospital\w*|medical|critical|cancer|disability|accident\w*|purchase|wallet|card|event|wedding|business|lifestyle|appliances?)\b/i;
/** A death said to come from an illness or another cause that is no accident: an accident cover is not named for it. */
const DEATH_CAUSE = /\b(?:die[sd]?|dying|death|pass(?:es|ed)?\s+away)\s+(?:of|from|by|due|because|caused|in|during)\b|\b(?:illness|sick\w*|ill|disease|cancer|heart|stroke|natural|suicide|covid|infection)\b/i;
const ACCIDENT = /\baccident\w*/i;

/** What the question asks about, or null. */
export function askedFor(message: string): "death" | "medical_bill" | null {
  if (MEDICAL.test(message) && !OTHER_CARE.test(message) && !(OWN_POLICY.test(message) && !/\b(?:bills?|billed|receipts?|invoices?)\b/i.test(message))
    && (BILL.test(message) || (COST.test(message) && FIGURE.test(message)))) return "medical_bill";
  return DEATH.test(message) && !OWN_POLICY.test(message) && !NOT_A_LIFE.test(message) ? "death" : null;
}

/** `cards`: the ids of the rows the answer shows a card for. `people`: whom the turn is about. `members`: the whole household. `earlier`: the household's earlier messages in this chat. */
export function coversNotSaid(message: string, rows: ChatRow[], cards: string[], statements: Said[], bottomLine: string, people: string[], members: string[] = people, earlier: string[] = []): Unsaid[] {
  const asked = askedFor(message);
  if (!asked || (asked === "medical_bill" && (!onlyTheBill(message, members) || toldOfMore(earlier, members) || reasoned([bottomLine, ...statements.map((s) => s.text)].join(" "))))) return [];
  const about = new Set(people.map(baseName)), key = (r: ChatRow) => `${baseName(r.person)}|${r.coverKey}`;
  const shown = new Set(rows.filter((r) => cards.includes(r.id) && !r.premium).map(key));
  const out = new Map<string, string[]>();
  // Covers named for what is asked come before those known only by their sum insured: a long list is cut short at its end.
  for (const r of [...rows].sort((a, b) => Number(bareSum(a)) - Number(bareSum(b)))) {
    const who = baseName(r.person);
    if (!about.has(who) || shown.has(key(r)) || r.premium || r.notInForce || r.coverEnded) continue;
    if (r.figure.kind !== "printed" && r.figure.kind !== "worked_out") continue;
    const names = `${r.cover ?? ""} ${r.benefit}`;
    // A waiver pays the premiums, never the household.
    if (/\bwaiv/i.test(names) || NOT_HELD.test(`${names} ${r.product ?? ""} ${r.qualifier ?? ""} ${r.source?.excerpt ?? ""}`)) continue;
    const plan = `${names} ${r.product ?? ""}`;
    if (asked === "death" && ((bareSum(r) && !(LIFE_NAME.test(plan) && !THING_NAME.test(plan))) || (ACCIDENT.test(plan) && DEATH_CAUSE.test(message) && !ACCIDENT.test(message)))) continue;
    if (asked === "death" ? !(bareSum(r) || rowKind(r) === "death")
      : !REPAYS_BILLS.test(names) || OTHER_CARE.test(`${names} ${r.product ?? ""} ${r.section ?? ""}`) || (ABROAD.test(`${names} ${r.product ?? ""} ${r.section ?? ""}`) && !ABROAD.test(message))) continue;
    // A cover named by nothing but the bill's own words is named with its plan, so it can be asked for.
    const raw = (r.cover || r.product || "").trim(), name = coverDisplayName(raw);
    if (!name) continue;
    // Named for this person, or for no one: one person's cover named is not the other's.
    const text = [bottomLine, ...statements.filter((s) => !s.personName || baseName(s.personName) === who).map((s) => `${s.text} ${s.fullText ?? ""}`)].join(" ").toLowerCase();
    if (namedIn(raw, text, true) || (r.product && asked === "death" && namedIn(r.product, text, true))) continue;
    const had = out.get(name) ?? [];
    if (!had.includes(who)) out.set(name, [...had, who]);
  }
  return [...out.entries()].map(([cover, who]) => ({ cover, people: who }));
}

/** The covers to be named, those held for the very thing asked first (a long list is cut short at its end), each once. */
export function withUnsaid(named: Unsaid[] | undefined, more: Unsaid[]): Unsaid[] {
  const out = more.map((x) => ({ ...x, people: [...x.people] }));
  for (const m of named ?? []) {
    const had = out.find((x) => x.cover.toLowerCase() === m.cover.toLowerCase());
    if (!had) out.push(m);
    else had.people.push(...m.people.filter((p) => !had.people.includes(p)));
  }
  return out;
}

const and = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
export const mayPayBillNote = (covers: Unsaid[], accident = true) =>
  `Your documents list ${and(covers.slice(0, 5).map((c) => `${c.cover} (${and(c.people)})`))}, which may repay a medical bill if ${covers.length > 1 ? "their" : "its"} conditions are met. Ask about ${covers.length > 1 ? "them" : "it"} by name to see the limit and what must have happened.${accident ? "" : " Say whether it was an accident or an illness: some covers pay for only one of them."}`;
export const MAY_PAY_LINE = "A cover in your documents may pay this bill, if its conditions are met.";
/** Where the household has not said what the bill was for. */
export const MAY_PAY_BY_CAUSE = "Whether a cover in your documents pays this bill depends on whether it was an accident or an illness.";

/** A sentence that says no cover pays the bill. */
const NO_COVER_PAYS = /\b(?:no|none|neither|nothing)\b[^.!?]*\b(?:cover\w*|benefits?|polic(?:y|ies)|documents?|plans?)\b[^.!?]*\b(?:pays?|covers?|repays?|reimburses?)\b[^.!?]*\bbills?\b|^\W*not\s+(?:shown\s+to\s+be\s+)?covered\b[^.!?]*\bbills?\b|\bno\s+cover\s+for\s+(?:this|that|the|your)\b[^.!?]*\bbills?\b|\bbills?\b[^.!?]*\b(?:is|are|was)(?:\s+not|n[\u2019']t)\s+(?:shown\s+(?:to\s+be|as)\s+)?(?:covered|paid)\b/i;
/** Such a sentence goes only when it says that and nothing more. Any other word may be its reason or its reach, and true whatever
 * other covers there are: "because it was for an illness", "by your hospital plan", "in full", "the first S$100", "Otto's". Hiding
 * those would promise too much, and a list of them never ends (Critic; Test engineer, PR 1566). */
const BARE_WORDS = new Set(("no none neither nor nothing not shown show shows to be is are was isn aren wasn t a an the this that your my our any as of for in on from here there both or and it s "
  + "cover covers covered covering benefit benefits policy policies plan plans document documents pay pays paid repay repays reimburse reimburses would will can d "
  + "e emergency clinic doctor hospital medical bill bills after fall accident injury").split(" "));
const saysOnlyThat = (text: string, members: string[]) => { const own = new Set(members.flatMap(wordsOf)); return (text.replace(/(?:\bS\$|\$|\bSGD)\s?[\d,.]*\d(?=\s+(?:(?:A\s*&\s*E|clinic|hospital|doctor|medical)\s+)?bills?\b)/gi, "").toLowerCase().match(/[\p{L}\d]+/gu) ?? []).every((w) => BARE_WORDS.has(w) || own.has(w)) && !/\b(?:by|under)\b/i.test(text); };
/** A cover of some other kind, or one plan alone, is not every cover: "No hospital cover pays this bill", "your hospital plan". */
const ONE_COVER = /\b(?:no|your|the|my|any)\s+(?:emergency|clinic|doctor|hospital|medical|accident|injury|A\s*&\s*E)\s+(?:cover|benefit|polic|plan)/i;
const wordsOf = (name: string) => baseName(name).toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1);
/** Is the sentence about someone who holds none of the covers? "No cover in Ben's documents pays this bill" stays true beside
 * Ann's cover. A sentence that names a holder too, or nobody, is about them all. Shared family names tell nobody apart. */
function onlyOthers(text: string, holders: string[], members: string[]): boolean {
  const said = new Set(wordsOf(text.replace(/[\u2019']s\b/g, ""))), held = new Set(holders.flatMap(wordsOf));
  const others = members.filter((m) => !holders.some((h) => baseName(h) === baseName(m))), theirs = new Set(others.flatMap(wordsOf));
  return [...theirs].some((w) => said.has(w) && !held.has(w)) && ![...held].some((w) => said.has(w) && !theirs.has(w));
}
const sentences = (text: string) => text.split(/(?<=[.!?])\s+/);

/** The answer with the covers it left out named, and without the words that said no cover pays the bill. `members`: everyone
 * in the household, so that words about someone without such a cover stay. */
export function sayMedicalCovers<T extends Said>(answer: { statements?: T[]; bottomLine?: string | null; summary?: string }, covers: Unsaid[], make: (id: string, text: string) => T, members: string[] = [], accident = true): void {
  if (!covers.length) return;
  const holders = [...new Set(covers.flatMap((c) => c.people))];
  const wrong = (text: string) => NO_COVER_PAYS.test(text) && saysOnlyThat(text, members.length ? members : holders) && !ONE_COVER.test(text) && !onlyOthers(text, holders, members);
  const without = (text: string) => sentences(text).filter((s) => !wrong(s)).join(" ").trim();
  const line = answer.bottomLine ?? answer.summary ?? "", kept = without(line);
  const may = accident ? MAY_PAY_LINE : MAY_PAY_BY_CAUSE;
  if (kept !== line.trim()) { answer.bottomLine = kept ? `${may} ${kept}` : may; answer.summary = answer.bottomLine; }
  // Only the words that no cover pays go: what the same point says of another cover ("its A&E benefit is for illness only") stays.
  answer.statements = [make("medical-cover-not-said", mayPayBillNote(covers, accident)), ...(answer.statements ?? []).flatMap((s) => {
    if (s.kind !== "not_found" || (s.personName && !holders.some((h) => baseName(h) === baseName(s.personName!))) || !sentences(s.text).some(wrong)) return [s];
    const left = without(s.text);
    return left ? [{ ...make(s.id, left), ...(s.personName ? { personName: s.personName } : {}) }] : [];
  })];
}
