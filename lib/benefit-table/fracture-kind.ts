/** Kinds of fracture, as a benefit's name prints them: shared by the rag2 statement renderer and the benefit-table chat. */

/** The words that name a kind of fracture (medicine's own closed vocabulary, not a policy's wording): never a body site ("Hip") or
 * a joining word ("or"; Critic on #516, M1, M3). */
export const KIND_WORDS = "simple|compound|open|closed|complicated|uncomplicated|other|major|minor|multiple|comminuted|displaced|undisplaced|non-displaced|stress|hairline|greenstick|complete|incomplete|pathological";
const KIND = new RegExp(String.raw`^(?:${KIND_WORDS})$`, "i");

/** The kinds of fracture a benefit's own name prints: "Simple Fracture or Compound Fracture due to Accident", "Simple and Compound
 * Fractures" -> simple, compound. */
export function namedKinds(benefit: string): Set<string> {
  const out = new Set<string>();
  for (const m of benefit.matchAll(new RegExp(String.raw`\b((?:(?:${KIND_WORDS})\s*(?:,|\/|\band\b|\bor\b)\s*)*(?:${KIND_WORDS}))\s+Fractures?\b`, "gi")))
    for (const k of m[1].toLowerCase().split(/\s*(?:,|\/|\band\b|\bor\b)\s*/)) if (k) out.add(k);
  return out;
}

/** The one kind of fracture a benefit-table row pays for, from its own name, or null when it names none or several:
 * - a closing bracket that names the kind: "Arm, Elbow, Wrist or Ribs (Other Fracture)", "Wrist (Compound)" under a name that
 *   prints two kinds or more;
 * - otherwise the name prints exactly one kind: "Simple Fracture due to Accident: Arm, Elbow, Wrist or Ribs".
 * "Simple Fracture or Other Fracture: Arm" with no bracket names two, so no one kind. */
export function rowFractureKind(benefit: string): string | null {
  if (!/\bfractures?\b/i.test(benefit)) return null;
  const b = /\(\s*([A-Za-z-]+)(?:\s+fractures?)?\s*\)\s*$/i.exec(benefit.trim());
  if (b && KIND.test(b[1]) && (/\bfractures?\s*\)\s*$/i.test(benefit.trim()) || namedKinds(benefit).size >= 2)) return b[1].toLowerCase();
  const kinds = namedKinds(benefit);
  return kinds.size === 1 ? [...kinds][0] : null;
}

/** The kinds of fracture said in the household's words ("a simple fracture", "it was compound", "closed break", or a
 * reply that is only the kind: "Simple", "It was simple."). Words that deny it or leave it open never say it. */
export function kindsSaid(text: string): Set<string> {
  const out = new Set<string>();
  // Words before the kind that deny it or leave it open ("not a simple fracture", "I don't know if it was simple",
  // "whether it was a compound break"): that kind is not said (Critic on #518, NEW-HIGH 2, 3).
  // So do words that put it in another time or on someone else ("last year he had a simple fracture", "his sister had a
  // simple fracture"): a kind said only counts for the injury asked about.
  const open = /(?:\b(?:not|never|no|unsure|whether|if|maybe|perhaps|might|could|possibly|probably|hardly|ruled|suspects?|suspected|thought|or|than|unless|last|previous(?:ly)?|before|earlier|ago|once|used\s+to|history|(?:his|her|their)\s+\w+)\b|n't\b)[^.?!]{0,30}$/i;
  const add = (kind: string, before: string, after: string) => { if (!open.test(before) && !/^\s*(?:fractures?|breaks?|broken)?\s*(?:,\s*)?or\b/i.test(after)) out.add(kind.toLowerCase()); };
  // Only a kind word said of the fracture itself: "other" or "simple" alone ("any other benefits?") says nothing.
  for (const m of text.matchAll(new RegExp(String.raw`\b(${KIND_WORDS})\s+(?:fractures?|breaks?|broken)\b`, "gi")))
    add(m[1], text.slice(Math.max(0, m.index! - 40), m.index!), text.slice(m.index! + m[1].length));
  for (const m of text.matchAll(new RegExp(String.raw`\b(?:fracture|break)\s+(?:was|is|is\s+a|was\s+a)\s+(${KIND_WORDS})\b`, "gi")))
    add(m[1], text.slice(Math.max(0, m.index! - 40), m.index!) + m[0].slice(0, m[0].length - m[1].length), text.slice(m.index! + m[0].length));
  const only = KIND_ANSWER.exec(text);
  if (only) out.add(only[1].toLowerCase());
  return out;
}

/** Words that tell of an injury: a new one, or the same one told again ("broke his arm", "also hurt his wrist"). */
const INJURY = /\b(?:broke|broken|break(?:s|ing)?|fractur(?:e|es|ed|ing)|cracked|hurt|injur\w*|sprain\w*|dislocat\w*|wound\w*|burn(?:s|ed|t)?|bruis\w*)\b/i;
/** The messages about the injury the conversation is on now, oldest first: from the latest one that tells of an injury
 * without saying a kind ("Desmond broke his arm", "Desmond broke his arm too", "He also hurt his wrist"). A message that
 * only moves the injury to another person ("actually it was Charmaine") tells of none, so what was said before stays. */
function sinceInjury(messages: string[]): string[] {
  let from = 0;
  messages.forEach((m, i) => { if (INJURY.test(m) && kindsSaid(m).size === 0) from = i; });
  return messages.slice(from);
}
/** The kinds said about the injury the conversation is on now (kindsSaid, from sinceInjury). They only put that kind's
 * card first: words around a kind can be misread ("my sister had a simple fracture", "how much for a simple fracture?"). */
export function kindsForInjury(messages: string[]): Set<string> {
  const out = new Set<string>();
  for (const m of sinceInjury(messages)) for (const k of kindsSaid(m)) out.add(k);
  return out;
}
/** A message that is only an answer giving the kind: "Simple", "It was a simple fracture.", "Just a simple one". No
 * question, denial, doubt or person can be in it, since nothing else is. */
const KIND_ANSWER = new RegExp(String.raw`^\s*(?:(?:it|that|this)\s+(?:was|is)\s+|it's\s+|its\s+|was\s+)?(?:(?:just|only)\s+)?(?:an?\s+)?(${KIND_WORDS})(?:\s+(?:one|fracture|break))?\s*[.!]?\s*$`, "i");
/** The household members a message names: by a word of their name that no other member's name has. */
function namedIn(text: string, members: string[]): Set<string> {
  const words = (n: string) => n.toLowerCase().replace(/\([^)]*\)/g, " ").split(/[^\p{L}]+/u).filter((w) => w.length > 2);
  const owners = new Map<string, Set<string>>();
  for (const m of members) for (const w of words(m)) owners.set(w, (owners.get(w) ?? new Set()).add(m));
  const said = new Set(words(text)), out = new Set<string>();
  for (const [w, ms] of owners) if (ms.size === 1 && said.has(w)) out.add([...ms][0]);
  return out;
}
/** Whether a message takes a member back by name: "not Desmond", "instead of Desmond", "rather than Desmond", the
 * negation right before a word of their name that no other member's has ("not just Rowan" adds Amy; Critic on #520). */
function takesBack(text: string, member: string, members: string[]): boolean {
  const words = (n: string) => n.toLowerCase().replace(/\([^)]*\)/g, " ").split(/[^\p{L}]+/u).filter((w) => w.length > 2);
  const others = new Set(members.filter((m) => m !== member).flatMap(words));
  const own = words(member).filter((w) => !others.has(w));
  return own.some((w) => new RegExp(String.raw`\b(?:not|instead\s+of|rather\s+than)\s+${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`, "iu").test(text));
}
/** Words that take back or doubt what was said ("Sorry, I meant other", "Wait, no", "not sure actually"). */
const TAKE_BACK = /\b(?:no|not|nope|meant|mean|actually|wait|sorry|instead|correction|unsure|sure|maybe|perhaps|possibly|probably|could|might|think|thought|seems?|said)\b|n't\b|\?/i;
/** A message that only moves the injury from one person to another: "it was Charmaine, not Desmond", "I meant Amy". */
const SWAP = /\b(?:it\s+was|it's|i\s+meant|meant|actually)\b/i;
/** The one kind the household settled for the injury the conversation is on now, and whose injury it is:
 * - settled only by a message that is the kind alone (KIND_ANSWER), after the injury was told;
 * - taken back by any later message about it that names a kind or a kind word, takes back or doubts ("Sorry, I meant
 *   other", "Wait, no", "could be other"), unless that message only moves the injury to another person ("Sorry, actually
 *   it was Charmaine, not Desmond"), which carries the kind to them;
 * - kept only for the person the injury was told of: a person added later ("And Rowan? Same accident.") is not settled.
 * `whose` is null when no member is named (the injury is the one person's the chat is about) (Critic on #520). */
export function kindSettled(messages: string[], members: string[] = []): { kind: string; whose: Set<string> | null } | null {
  const told = sinceInjury(messages);
  let whose: Set<string> | null = told.length ? namedIn(told[0], members) : null;
  if (whose && !whose.size) whose = null;
  let kind: string | null = null;
  // The people a message moves the injury to, when it only does that, else null. A swap names the new person and takes the
  // old one back ("not Desmond", "instead of Desmond"), or is only "I meant Amy"; "too", "as well", "also", "both", "and"
  // add a person, whose kind is not told (Critic on #520).
  const swappedTo = (m: string): Set<string> | null => {
    const named = namedIn(m, members);
    const fresh = [...named].filter((n) => !whose?.has(n));
    const oldNamed = [...named].filter((n) => whose?.has(n));
    const kindWord = new RegExp(String.raw`\b(?:${KIND_WORDS})\b`, "i").test(m);
    const swap = fresh.length && !kindWord && !/\b(?:unsure|sure|maybe|perhaps|possibly|probably|could|might|think|thought|too|also|both|and|as\s+well|plus|with)\b|\?/i.test(m)
      && !/\bnot\s+(?:just|only|merely|simply)\b/i.test(m)
      && (oldNamed.some((n) => takesBack(m, n, members)) || /^\s*(?:sorry,?\s*)?(?:i\s+)?meant\s+[\p{L}' -]+[.!]?\s*$/iu.test(m)
        || (!whose && SWAP.test(m)));
    return swap ? new Set(fresh) : null;
  };
  for (const m of told) {
    const a = KIND_ANSWER.exec(m);
    if (a) { kind = a[1].toLowerCase(); continue; }
    // A swap and then the kind alone, in one message: "Sorry, actually it was Charmaine, not Desmond. It was a simple
    // fracture." The injury moves, then the kind is settled for the new person (live recheck 23 Dec: the kind was asked
    // again). Only when the message is exactly those two parts, each passing its own test alone.
    const parts = m.split(/(?<=[.!])\s+/).filter((x) => x.trim());
    const last = parts.length > 1 ? KIND_ANSWER.exec(parts[parts.length - 1]) : null;
    const lead = last ? swappedTo(parts.slice(0, -1).join(" ")) : null;
    if (last && lead) { whose = lead; kind = last[1].toLowerCase(); continue; }
    if (!kind) continue;
    const named = namedIn(m, members);
    const kindWord = new RegExp(String.raw`\b(?:${KIND_WORDS})\b`, "i").test(m);
    const to = swappedTo(m);
    if (to) {
      whose = to; continue;
    }
    if (kindWord || TAKE_BACK.test(m)) { kind = null; continue; }
    // A person named only now, when the injury was told of no one by name, may be someone added: whose kind it was is
    // not told.
    if (!whose && named.size) kind = null;
  }
  return kind ? { kind, whose } : null;
}

/** The one kind of fracture the row's own page prints as the heading of its table, when the row's name prints none: a
 * Product Summary's "• Simple Fracture due to Accident" / "Simple Fracture Benefit Limit: S$5,000" above "Arm , Elbow, Wrist
 * or Ribs 25%" (launch pass 22 Dec: that row was shown beside the Benefit Summary's "(Other Fracture)" S$120,000 as the same
 * benefit, unnamed, and stayed after the household said "It was a simple fracture"). Read from the nearest line above the
 * row, within a few lines, that names a kind: exactly one kind there, else none (a definition naming two kinds, "Other
 * Fracture means a fracture that is not a Simple Fracture", settles nothing). Another table's row that names its own kind
 * in brackets ("Hip (Other Fracture) 30%") is not a heading and is passed over; a line naming fractures with no kind
 * ends the search. Any insurer's wording; pure. */
export function kindAbove(pageText: string, excerpt: string): string | null {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/\s+([,.;:])/g, "$1").trim();
  const first = excerpt.split("\n").map(norm).find((l) => l && !/^[#*^\u2020\s]*$/.test(l));
  if (!first) return null;
  const lines = pageText.split("\n");
  // Every line the excerpt could be: the same bone line printed under two tables ("Arm 25%" under Simple and under Other)
  // gives a kind only when every copy sits under the same one (Critic and TE2 on #1110).
  const at = lines.flatMap((l, i) => (norm(l).includes(first) ? [i] : []));
  if (!at.length) return null;
  const kinds = new Set(at.map((i) => headingKind(lines, i)));
  return kinds.size === 1 ? [...kinds][0] : null;
}
/** The kind the nearest heading above line `at` names (kindAbove). A line naming another benefit or limit ("Dislocation
 * Benefit Limit: S$3,000") ends the search; so does a kind printed with its own figure and no heading word ("Simple
 * Fracture 5,000", a list of kinds, not a heading). */
const TREATMENT = /\b(?:outpatient|inpatient|treatments?|physiotherap\w*|dental|hospital\w*|surg\w*|ambulance|burns?|dislocat\w*|death|disab\w*|disablement|medical|expenses?|cash|allowance|reimburse\w*|recuperat\w*|rehabilitat\w*|funeral|education|transport\w*|therap\w*|consultation|clinic)\b/i;
function headingKind(lines: string[], at: number): string | null {
  for (let i = at - 1; i >= Math.max(0, at - 12); i--) {
    const l = lines[i];
    if (/\(\s*[A-Za-z-]+(?:\s+fractures?)?\s*\)/i.test(l) && rowFractureKind(l.replace(/\t.*$/, ""))) continue;
    const kinds = namedKinds(l);
    const figure = /\d/.test(l.replace(/^\s*[\p{L}]?\d{0,2}[.)]\s+/u, ""));
    const headingWord = /\b(?:benefits?|limits?|due\s+to|sustains?|compensation|schedule|table)\b/i.test(l) || !figure;
    if (kinds.size) return kinds.size === 1 && headingWord ? [...kinds][0] : null;
    if (/\bfractures?\b/i.test(l)) return null;
    if (/\b(?:benefits?|limits?)\b/i.test(l)) return null;
    // A figure-less heading naming another treatment or benefit ("Outpatient Treatment", "Burns") starts another table
    // (TE2 on #1110); a grouping of body parts ("Upper limbs") does not.
    if (!/\d/.test(l) && TREATMENT.test(l)) return null;
  }
  return null;
}
