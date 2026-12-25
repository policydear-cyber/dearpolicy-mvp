/** An insurer's paper that says a policy's name was changed: "We have changed the name on your policy from Clara Pereira to
 * Clara Nair." DearPolicy asked who "Clara Pereira" was with that letter on file (TE2 round 177 #1). The sentence is quoted
 * beside the question; nobody is linked by it, the owner still chooses. Pure.
 *
 * Both names must be known already: the first is the printed name being asked about, the second one family member's whole
 * name. A change of who holds, pays for or is paid by the policy names two people, so it says nothing. */
import { nameWords } from "@/lib/family/name-words";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { letterSentences } from "@/lib/policies/letter-body";

export type NameChange = { name: string; memberId: string; memberName: string; sentence: string };

/** The day it counts from may follow: "... to Clara Nair with effect from 01/12/2026." */
const FROM_TO = new RegExp(String.raw`\bnames?\b.*?\bfrom\s+(.{2,80}?)\s+to\s+(.{2,80}?)(?:,?\s+(?:(?:with\s+effect|effective)(?:\s+(?:from|on))?|from|as\s+(?:from|of)|on)\s+(?:the\s+)?${PRINTED_DATE})?\s*[.,;]?$`, "iu");
/** "Clara Pereira is now known as Clara Nair." The whole sentence, so nothing else is said of either name. */
const KNOWN_AS = /^(?:please\s+note\s+that\s+|our\s+records\s+(?:now\s+)?show\s+that\s+)?(.{2,80}?)\s+(?:is\s+now\s+known\s+as|has\s+changed\s+(?:her|his|their)\s+name\s+to)\s+(.{2,80}?)\s*[.,;]?$/iu;
const CHANGED = /\b(?:changed|updated|amended|corrected)\b/iu;
const NOT_THIS = /\b(?:not|cannot|can['’]t|if|unless|until|once|request\w*|ask(?:ed)?|proposed|beneficiar\w*|nominees?|(?:policy\s?)?(?:owner|holder)\w*|trustees?|payers?|payors?|assign\w*|transfer\w*|error|mistake|child|spouse|employer|company|plan\s+name|name\s+of\s+(?:your|the|this)\s+(?:plan|policy))\b/iu;
/** Whose name it is: only words that say it is the name of the person the policy is on. A driver's, a payee's, an adviser's, a
 * contact's, a dependant's or a second life's name names somebody else, and there is no end of such words, so any word not
 * listed here says nothing (Critic). */
const ITS_OWN = new Set(("we have has had been was is were are changed updated amended corrected now today the your this our name names surname last full first family married maiden legal "
  + "spelling of on in under for policy plan certificate schedule records record system files number no insured insured's insureds person person's life assured assured's following after marriage deed poll and").split(" "));
const ownName = (lead: string) => (lead.toLowerCase().replace(/\u2019/g, "'").match(/[\p{L}\d'-]+/gu) ?? []).every((w) => ITS_OWN.has(w) || /\d/.test(w));
/** "As you asked, we have changed ...": done, not a request. */
const AS_ASKED = /^as\s+(?:you\s+)?(?:asked|requested|agreed)(?:\s+by\s+you)?,?\s+/iu;
const key = (name: string) => nameWords(name.replace(/["“”]/g, "")).sort().join(" ");

/** The change this paper prints for one of `asked`, to one member of `family`, or null. */
export function nameChangeIn(pages: { text: string }[], asked: string, family: readonly { id: string; display_name: string }[]): NameChange | null {
  const old = key(asked); if (!old) return null;
  for (const sentence of letterSentences(pages.map((p) => p.text).join("\n\n"))) {
    if (sentence.length > 240 || NOT_THIS.test(sentence.replace(AS_ASKED, ""))) continue;
    const known = KNOWN_AS.exec(sentence), m = known ?? (CHANGED.test(sentence) ? FROM_TO.exec(sentence) : null); if (!m || key(m[1]) !== old || (!known && !ownName(sentence.slice(0, sentence.length - m[0].length + m[0].search(/\sfrom\s/iu)).replace(AS_ASKED, "")))) continue;
    // A changed name keeps a part of the old one; two names with nothing in common may be two people.
    if (!key(m[2]).split(" ").some((w) => w.length > 1 && old.split(" ").includes(w))) continue;
    const now = family.filter((f) => key(f.display_name) === key(m[2]));
    if (now.length === 1 && key(now[0].display_name) !== old) return { name: asked, memberId: now[0].id, memberName: now[0].display_name, sentence };
  }
  return null;
}
