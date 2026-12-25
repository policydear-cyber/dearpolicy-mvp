// Pure (no database): imported by client pages too.
import { normalizePersonName } from "@/lib/insurance";

type Named = { id?: string; display_name: string; preferred_name?: string | null };

/** Words that join a name or address a person and say nothing about who it is ("binte", "Mr"; "s/o", "d/o", "a/l", "a/p"
 * are taken out whole first, so a single letter is otherwise always a word of the name). */
export const NAME_FILLERS = new Set(["bin", "binte", "bte", "bt", "binti", "mr", "mrs", "ms", "miss", "mdm", "madam", "dr"]);
export const nameWords = (n: string | null | undefined) => normalizePersonName((n ?? "").replace(/(?<![\p{L}])(?:[sd]\s*\/\s*o|a\s*\/\s*[lp])(?![\p{L}])/giu, " "))
  .split(" ").filter((w) => w && !NAME_FILLERS.has(w));

/** The words of a name in the order they are printed (titles and joining words left out). */
const printedOrderWords = (n: string | null | undefined) => (n ?? "").split(/[^\p{L}\p{M}\p{N}]+/u).map((w) => normalizePersonName(w)).filter((w) => w && !NAME_FILLERS.has(w));

/** The same name with a given name written as one word or as its syllables: "Tan Weiling" is "Tan Wei Ling", and
 * "Maryann Lee" is "Mary Ann Lee". Every word of the shorter printing is a word of the longer one, or two or more of its
 * words that stand next to each other, written together; every word of the longer one is used once; and at least one
 * word is the same on both sides. Names with the same number of words are compared word for word elsewhere. */
export function sameWhenJoined(a: string | null | undefined, b: string | null | undefined): boolean {
  let long = printedOrderWords(a), short = printedOrderWords(b);
  if (long.length < short.length) [long, short] = [short, long];
  // No person's name runs to more than eight words; past that the search below grows without bound on a repetitive
  // printing (Test engineer on #1372: a 67-character name took over a minute).
  if (!short.length || long.length === short.length || long.length > 8 || long.some((w) => w.length < 2)) return false;
  if (!short.some((w) => long.includes(w))) return false;
  const used = new Array<boolean>(long.length).fill(false);
  const place = (at: number): boolean => {
    if (at === short.length) return used.every(Boolean);
    for (let from = 0; from < long.length; from++) {
      let joined = "";
      for (let to = from; to < long.length && !used[to] && joined.length < short[at].length; to++) {
        joined += long[to];
        if (joined === short[at]) {
          for (let i = from; i <= to; i++) used[i] = true;
          if (place(at + 1)) return true;
          for (let i = from; i <= to; i++) used[i] = false;
        }
      }
    }
    return false;
  };
  return place(0);
}

/** Every word of a printed name is one of this person's own: a word of their full or preferred name, or the initial of a
 * word of their full name the printed name leaves out. "Alex Chen" is not Alex Tan who goes by Alex; "Kevin Tan W J" is
 * Tan Wei Jie who goes by Kevin. */
export function onlyTheirWords(printedName: string, member: Named): boolean {
  const printed = nameWords(printedName), full = nameWords(member.display_name);
  const mine = new Set([...full, ...nameWords(member.preferred_name)]);
  return printed.length > 0 && printed.every((w) => mine.has(w) || (w.length === 1 && full.some((f) => f.length > 1 && f[0] === w && !printed.includes(f))));
}

const MALE_TITLES = new Set(["mr", "encik", "en"]), FEMALE_TITLES = new Set(["mrs", "ms", "miss", "mdm", "madam", "puan", "pn", "cik"]);
const titleGroup = (n: string) => {
  const first = (n ?? "").trim().toLowerCase().replace(/^[^a-z]+/, "").split(/[^a-z]+/)[0] ?? "";
  return MALE_TITLES.has(first) ? "m" : FEMALE_TITLES.has(first) ? "f" : null;
};

/** The one family member a printed name with initials may be, offered as a suggestion and never linked on its own (TE2
 * round 71 #4: "Mr S. Nkosi" beside "Policyholder: Mr Sipho Nkosi"). Only someone this same document already names in full
 * and has matched: an initial and a surname is how a relative outside the household is usually printed ("Mr S. Nkosi",
 * the father, in a household with only the son Sibusiso; Critic #1159). The printed name has at least one initial and at
 * least one whole word, every word is that person's own or the initial of a word of theirs it leaves out, nobody else in
 * the family fits, and its title is not the other group's from the one the document prints for them ("Mrs S. Nkosi" is
 * never "Mr Sipho Nkosi"). Otherwise null: two who fit, or a name of initials only ("S. N."), is never guessed. */
export function initialSuggestion<T extends Named & { id: string }>(printedName: string, family: T[], named: { name: string; memberId: string | null }[]): T | null {
  const words = nameWords(printedName);
  if (!words.some((w) => w.length === 1) || !words.some((w) => w.length > 1)) return null;
  const others = named.filter((n) => n.name !== printedName && !!n.memberId);
  // The only one in the whole family it fits (a father and a son both fit "S. Nkosi"; Critic #1159), and named on the document.
  const fit = family.filter((m) => onlyTheirWords(printedName, m));
  if (fit.length !== 1 || !others.some((n) => n.memberId === fit[0].id)) return null;
  const member = fit[0];
  const onDocument = others.filter((n) => n.memberId === member.id);
  const mine = titleGroup(printedName);
  if (mine && onDocument.some((n) => { const theirs = titleGroup(n.name); return !!theirs && theirs !== mine; })) return null;
  return member;
}

/** The marks, as groups: Jr, Sr, a numeral. Written out, "Senior" and "Junior" are as often the age group a travel or group
 * paper prints beside a name: never with a bare age after them ("Mary Tan Senior 68"; "John Smith Junior, aged 12" is the son) nor in a column of their own, and "Senior"
 * not in brackets or after a comma either ("Mary Tan (Senior)"; Test engineer on #1485). Nor a numeral in a column of its own. */
const OWN_COLUMN = String.raw`(?<!\t[ ]*|[ ]{2})`, NO_AGE = String.raw`(?![\s(]*(?:age\s+group(?!\p{L})|\d{1,3}(?:\s*(?:years?|yrs?|y\/?o)(?!\p{L})|[+)]|\s*(?:$|[\t\n,;|]|[ ]{2}))))`;
export const GENERATION_MARK = String.raw`(?:(jr|jnr|${OWN_COLUMN}junior${NO_AGE})|(sr|snr|${OWN_COLUMN}(?<![,(][ ]*)senior${NO_AGE})|${OWN_COLUMN}(iii|ii|iv|(?<![(][ ]*)(?:(?:the\s+)?(?:second|third)|2nd|3rd)))`;
/** The mark that tells a parent and child of one name apart ("John Smith Jr", "Smith Sr, John", "John Smith III"), and the
 * name without it; null when there is none. Only after a name word and at the end of the name, before a comma, a dash,
 * an ID or something in brackets: "Junior Tan" and "Tan Junior Wei" are given names. */
const GENERATION = new RegExp(String.raw`(?<=\p{L}[\p{M}.'\u2019]*[\s,(]+)${GENERATION_MARK}(?![\p{L}\p{M}\p{N}'\u2019])\.?(?=\s*(?:$|[,();/|&]|\d)|\s+(?:[-\u2013\u2014]\s|[a-z]{1,2}[\d*]))`, "iu");
/** "Jr" is no given name, so it marks the son wherever it stands ("Jr. John Smith", "John Jr Smith"). "JR Tan" may be a
 * person's initials, so in capitals only "JR." and "JNR" count. */
const JR_ANYWHERE = /(?<![\p{L}\p{M}\p{N}'\u2019.])(?:Jr|Jnr|JNR|JR(?=\.))(?![\p{L}\p{M}\p{N}'\u2019])\.?/u;
const ORDINAL = /third|3rd|iii/i;
export function generationOf(name: string | null | undefined): { mark: string; without: string } | null {
  const text = name ?? "", m = GENERATION.exec(text);
  if (!m) return JR_ANYWHERE.test(text) ? { mark: "jr", without: text.replace(JR_ANYWHERE, " ") } : null;
  const mark = m[1] ? "jr" : m[2] ? "sr" : ORDINAL.test(m[3]) ? "iii" : /iv/i.test(m[3]) ? "iv" : "ii";
  return { mark, without: text.replace(GENERATION, " ") };
}

/** What a person can be to the one named after "of": "Child of Mei Tan" is not Mei Tan (closed list). */
const RELATION = String.raw`(?:(?:new[-\s]?born|infant|baby)(?:\s+(?:girl|boy|son|daughter|child))?|(?:step|grand|unborn\s+)?(?:child(?:ren)?|sons?(?![-\s]in[-\s]law)|daughters?(?![-\s]in[-\s]law))|spouse|wife|husband|(?:domestic\s+)?partner|depend[ae]nts?|(?:parents?|mother|father|brother|sister|son|daughter)(?:[-\s]in[-\s]law)?|siblings?|nephew|niece|cousin|grand(?:father|mother|parents?)|fianc(?:\u00e9|e)e?|(?:legal\s+)?guardian|nominee|beneficiar(?:y|ies)|estate|family|(?:domestic\s+|foreign\s+)?(?:helper|worker|maid)|driver|nanny|employees?|staff)`;
/** From here on the printing names someone else: "wife of ...", "B/O ..." (baby of), "c/o ...", "employed by ...". */
const SOMEONE_ELSE = new RegExp(String.raw`(?<![\p{L}\p{M}])(?:(?:the\s+)?${RELATION}\s+of|[bc]\s*\/\s*o|care\s+of|employed\s+by)(?![\p{L}\p{M}])`, "iu");
/** "Mei Tan's child": the person is only known through the one named. */
const THEIRS = new RegExp(String.raw`^.*\p{L}['\u2019]s?\s+${RELATION}(?![\p{L}\p{M}])`, "iu");
/** A hospital's name for a child not named yet, "Baby Girl Mei Tan" after the mother; with a colon it is a label. */
const UNNAMED_CHILD = /^\s*(?:new[-\s]?born|infant|baby)(?:\s+(?:girl|boy|son|daughter))?\s+(?=\p{L})/iu;
/** "B.O. Mei Tan" is "B/O", before a name of two words or more. Never "BO" alone, which is also a given name.
 * "Mei Tan Baby Boy" is the same child with the mark after the mother's name. */
const BABY_OF = /^\s*B\.\s?O\.\s*(?=\p{L}[\p{L}\p{M}'\u2019-]+\s+\p{L})/u, BABY_AFTER = /\p{L}[\s,(-]+(?:new[-\s]?born\s+)?baby\s+(?:boy|girl)\s*\)?\s*$/iu;

/** A company or a trust carrying a person's name: a legal form, "Trading" or "Trust" at the end of the one name printed,
 * none of it set off. */
const COMPANY = /^(?:[^,(/\u2013\u2014-]|(?<=\p{L})-(?=\p{L}))*\s(?:pte\.?\s*ltd|pty\.?\s*ltd|ltd|limited|llp|llc|inc|incorporated|plc|sdn\.?\s*bhd|bhd|corp|corporation|trading|enterprises?|holdings|trust)\.?\s*$/iu;
/** What stands before the name is a label for it: "Child of policyholder - Tom Tan", "Employee of Acme Ltd: Ben Tan". */
const LABELLED = new RegExp(String.raw`^\s*(?:the\s+)?${RELATION}\s+of\s[^:\u2013\u2014]*?(?::|\s[-\u2013\u2014])\s*(?=\p{L})`, "iu");

/** The part of a printed name that is the insured person's own name: "Ada Tan, wife of Ben Tan" is Ada Tan. Empty when the
 * printing names them only through somebody else ("Child of Ben Tan", "B/O Ada Tan", "Ada Tan's helper") or is a company
 * ("Ben Tan Pte Ltd"): that cover is not Ben Tan's, however much of his name is in it. */
export function ownNamePart(printed: string): string {
  const labelled = printed.replace(LABELLED, "");
  if (labelled !== printed) return ownNamePart(labelled);
  if (COMPANY.test(printed) || BABY_OF.test(printed) || BABY_AFTER.test(printed)) return "";
  const else_ = SOMEONE_ELSE.exec(printed);
  const own = (else_ ? printed.slice(0, else_.index) : printed).replace(THEIRS, " ");
  return UNNAMED_CHILD.test(own) || !nameWords(own).length ? "" : own;
}
