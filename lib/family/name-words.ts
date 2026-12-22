// Pure (no database): imported by client pages too.
import { normalizePersonName } from "@/lib/insurance";

type Named = { id?: string; display_name: string; preferred_name?: string | null };

/** Words that join a name or address a person and say nothing about who it is ("binte", "Mr"; "s/o", "d/o", "a/l", "a/p"
 * are taken out whole first, so a single letter is otherwise always a word of the name). */
export const NAME_FILLERS = new Set(["bin", "binte", "bte", "bt", "binti", "mr", "mrs", "ms", "miss", "mdm", "madam", "dr"]);
export const nameWords = (n: string | null | undefined) => normalizePersonName((n ?? "").replace(/(?<![\p{L}])(?:[sd]\s*\/\s*o|a\s*\/\s*[lp])(?![\p{L}])/giu, " "))
  .split(" ").filter((w) => w && !NAME_FILLERS.has(w));

/** Every word of a printed name is one of this person's own: a word of their full or preferred name, or the initial of a
 * word of their full name the printed name leaves out. "Alex Chen" is not Alex Tan who goes by Alex; "Kevin Tan W J" is
 * Tan Wei Jie who goes by Kevin. */
export function onlyTheirWords(printedName: string, member: Named): boolean {
  const printed = nameWords(printedName), full = nameWords(member.display_name);
  const mine = new Set([...full, ...nameWords(member.preferred_name)]);
  return printed.length > 0 && printed.every((w) => mine.has(w) || (w.length === 1 && full.some((f) => f.length > 1 && f[0] === w && !printed.includes(f))));
}

/** The one family member a printed name with initials may be, offered as a suggestion and never linked on its own (TE2
 * round 71 #4: "Mr S. Nkosi" beside "Policyholder: Mr Sipho Nkosi"). The printed name has at least one initial and at least
 * one whole word, every word is that person's own or the initial of a word of theirs it leaves out, and nobody else in the
 * family fits. Otherwise null: two who fit, or a name of initials only ("S. N."), is never guessed. */
export function initialSuggestion<T extends Named>(printedName: string, family: T[]): T | null {
  const words = nameWords(printedName);
  if (!words.some((w) => w.length === 1) || !words.some((w) => w.length > 1)) return null;
  const fit = family.filter((m) => onlyTheirWords(printedName, m));
  return fit.length === 1 ? fit[0] : null;
}
