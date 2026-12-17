/** One insurer, however its documents print its name: for matching a policy to its wording, in any market. Letters and
 * digits only, without the words that name only a legal form ("Zurich Insurance Company Ltd" and "Zurich Insurance
 * Company Limited" are one insurer). A rebrand printed under both names is one insurer: "Singapore Life Ltd" is
 * Singlife, while "Aviva" alone is another insurer elsewhere and is left as it is. */
const LEGAL_FORM = new Set(["ltd", "limited", "pte", "pvt", "sdn", "pty", "gmbh", "plc", "inc", "incorporated", "llc", "berhad", "bhd", "co", "company", "corp", "corporation", "sa", "ag", "nv", "the"]);
const REBRANDS: Record<string, string> = { singaporelife: "singlife", singlifewithaviva: "singlife", singaporelifesinglife: "singlife" };

export function canonicalInsurer(value: string | null | undefined): string | null {
  const words = (value ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return null;
  // "Private" is a legal form only before "Limited" ("Example Assurance Private Limited"): "Private Health Mutual" is a name.
  const name = words.filter((w, i) => !LEGAL_FORM.has(w) && !(w === "private" && /^(?:limited|ltd)$/.test(words[i + 1] ?? ""))).join("") || words.join("");
  return REBRANDS[name] ?? name;
}

/** The insurer as a household should see it, or null when the stored value is not a name. A reading can pick up a slogan, a
 * sentence or a placeholder from a cover page ("Protecting what matters most to you!", "N/A"); naming that as the insurer is
 * worse than saying the insurer is not known yet. Only what no company name looks like is dropped: a placeholder, a question
 * mark, a semicolon, a closing exclamation mark after three or more words, two or more sentence ends ("Better Protection. For All."), or thirteen or more words outside brackets and a
 * ", ... Branch" clause. Bracketed clauses ("(formerly ...)", "(Reg. No. ...)"), a branch clause, a one- or two-word brand
 * ending in "!" ("Yahoo!") and a mid-name "!" ("Yahoo! Insurance") are part of real names and stay. */
const PLACEHOLDER = /^(?:n\/?a|none|nil|null|undefined|unknown|not (?:applicable|stated|known|available|provided)|[-–—.?]+)$/i;
const FIELD_LABEL = /^\s*(?:[\w'.-]+\s+){0,3}?(?:period|date|dates|policy|certificate|plan|sum|premium|status|insured|name|effective|expiry|commencement|start|end|term|number|no|ref|reference)\.?\s*[:\uFF1A]/i;
const PRINTED_DATE = /\b\d{1,2}(?:st|nd|rd|th)?[\s\/.-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?[\s\/.,-]+(?:19|20)\d{2}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+(?:19|20)\d{2}\b|\b\d{1,2}[\/.-]\d{1,2}[\/.-](?:19|20)\d{2}\b|\b(?:19|20)\d{2}-\d{2}-\d{2}\b/i;
export function shownInsurer(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  const outside = name.replace(/\([^)]*\)?/g, " ").replace(/,[^,]*\bbranch\b[^,]*$/i, " ").replace(/\s+/g, " ").trim();
  if (!outside || PLACEHOLDER.test(outside) || /[?;]/.test(name) || outside.split(" ").length > 12) return null;
  // Sentences: "Better Protection. For All. For Life." is a slogan. Full stops that end an abbreviation ("Co.", "Ltd.", "S.A.") or an
  // initial ("J. P. Morgan") belong to real names and are not counted; a name that closes a sentence ("... Company Limited.")
  // has one. Two or more sentence ends left is not a name.
  const bare = outside.replace(/\b[a-z]\./gi, " ").replace(/\b(?:co|ltd|pte|pty|pvt|inc|corp|bhd|sdn|plc|llc|ltda|no|reg|ag|sa|nv|ins|assn|assoc|natl|intl|mut|gen|cia|fed|dr|st|mr|mrs|jr|sr|bros|mfg|mgmt|fin|svcs|zrt|kft|gmbh)\./gi, " ").replace(/\s+/g, " ").trim();
  if ((bare.match(/[a-z0-9)]\.(?=\s|$)/gi) ?? []).length >= 2) return null;
  if (/!$/.test(name) && outside.split(" ").length > 2) return null;
  // A page line read as the insurer: a field and its value ("Period of insurance: 1 June 2026 to 31 May 2027") or any
  // printed date. No company name holds a date (TE2 round 46 #3).
  if (FIELD_LABEL.test(name) || PRINTED_DATE.test(name)) return null;
  return name;
}
