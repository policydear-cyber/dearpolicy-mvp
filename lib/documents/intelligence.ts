import type { PdfPage } from "@/lib/documents/pdf";
import { printsParticulars, wordingTitled, withoutSchedulePointers } from "@/lib/documents/wording-heading";
import type { PolicyExtraction } from "@/lib/ai/extract-policy";
import { OWN_FIGURE_CHECKS, specimenPage } from "@/lib/documents/own-figure";
import { NON_COVER_ROLES, correspondenceRole, patientsNamed, schedulePage, statusNotice, statusNoticeRole } from "@/lib/documents/messy";

export const PERSONAL_AUTHORITY_ROLES = new Set([
  "personal_schedule",
  "certificate",
  "endorsement",
  "renewal_statement",
  "premium_receipt",
  "annual_statement",
]);

export const REFERENCE_ROLES = new Set([
  "policy_wording",
  "product_summary",
  "benefit_guide",
  "brochure",
  "policy_illustration",
  "claim_form",
  "welcome_letter",
]);

const GENERIC_PERSON_TERMS = [
  /^insured\s+(member|person|spouse|child(?:ren)?|dependant)$/i,
  /^member$/i,
  /^affiliate member$/i,
  /^policy ?holder$/i,
  /^applicant$/i,
  /^spouse$/i,
  /^child(?:ren)?$/i,
  /^dependant$/i,
  /^life assured$/i,
  /^insured$/i,
  /^you$/i,
  /^your$/i,
];

export function looksLikeActualPersonName(value: string) {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length < 4 || name.length > 90) return false;
  if (GENERIC_PERSON_TERMS.some((pattern) => pattern.test(name))) return false;
  if (/\b(insured|member|spouse|child|children|dependant|policyholder|applicant|affiliate|coverage|benefit|scheme|policy)\b/i.test(name)) return false;
  if (/\d{3,}/.test(name)) return false;
  const words = name.split(/[ ,]+/).filter(Boolean);
  if (words.length < 2) return false;
  // A word of letters in any script, accents and marks included ("José Hernández García", "Nguyễn Văn Đức", "Søren
  // Østergård", "Иван Петров"; TE2 round 77 #1: a man was dropped from his own car and health plans as "not a person").
  return words.some((w) => /^\p{L}[\p{L}\p{M}.'’-]{1,}$/u.test(w));
}

function fullText(pages: PdfPage[], maxPages = 8) {
  return pages.slice(0, maxPages).map((p) => p.text).join("\n");
}

/** A personal document by its own title: a renewal certificate or a policy
 * contract / information page that names a policy number and the person it
 * covers. Such a document is never reference material, whatever else it
 * quotes (an extract of the provisions, "LIA 2019 definitions"). Returns the
 * role, or null. */
export function personalDocumentTitle(text: string): "certificate" | "personal_schedule" | null {
  const t = text.toLowerCase();
  // A personal summary ("Your travel insurance summary", "Summary of cover", "Benefits at a glance") prints the policy's
  // own number (not a group scheme's) and the person it is for ("Your name : Lim Wei Jie"), not just the words.
  if (SUMMARY_TITLE.test(t) && personalParticulars(t)) return "personal_schedule";
  // A statement of one person's cover by its own title line ("Statement of Coverage", "Coverage Summary"), with the
  // policy's own number and the person it is for, on a page that is not a sample (a scheme's statement to its member).
  if (OWN_FIGURE_CHECKS.on && titleLine(t.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 8).join("\n"), COVER_STATEMENT_TITLE) && personalParticulars(t) && !specimenPage(t) && !PLACEHOLDER_PERSON.test(t)) return "personal_schedule";
  const personal = /\bpolicy\s+(?:number|no\.?)\b/.test(t)
    && /\b(?:life\s+assured|insured\s+person|name\s+of\s+(?:the\s+)?insured|policyholder|policy\s+owner|particulars\s+of\s+insured|sum\s+assured|sum\s+insured)\b/.test(t);
  if (!personal) return null;
  if (/\bcertificate\s+of\s+renewal\b|\brenewal\s+certificate\b/.test(t)) return "certificate";
  if (/\bpolicy\s+contract\b|\bpolicy\s+information\s+page\b/.test(t)) return "personal_schedule";
  return null;
}

/** The title of a statement of one person's cover. Lower-case text; a closed list. */
const COVER_STATEMENT_TITLE = /^(?:your\s+)?(?:statement\s+of\s+(?:coverage|cover|benefits)|(?:coverage|cover)\s+(?:statement|summary|certificate)|summary\s+of\s+coverage|certificate\s+of\s+coverage|benefits?\s+statement)$/;
/** A template's stand-in for a person ("Your Name Here", "John Doe", "XXXXX"): no one's statement (Critic r377 D3, D5). */
const PLACEHOLDER_PERSON = /\b(?:your\s+name|name\s+here|full\s+name|first\s+name|last\s+name|john\s+doe|jane\s+doe|joe\s+bloggs)\b|:\s*x{3,}/;
/** Every title a summary prints about itself. Lower-case text. */
const SUMMARY_TITLE = /\b(?:insurance|policy|product|cover|travel|plan)\s+summary\b|^\s*summary of (?:cover|benefits|your (?:cover|policy|plan))\b|^\s*benefits at a glance\b/m;

/** The policy's own number (not a group or master scheme's) and a labelled person's name ("Insured person: Ana Rivera"),
 * on a page that is not a specimen. Lower-case text. */
function personalParticulars(t: string) {
  return /(?<!(?:group|master)\s)\bpolicy\s+(?:number|no\.?)\s*[:#-]?\s*[a-z0-9-]*\d[a-z0-9-]{3,}/.test(t)
    && (new RegExp(String.raw`\b(?:` + ROLE_LABEL + String.raw`)\b[^\n:]{0,20}:[ \t]*(?!(?:` + ROLE_LABEL + "|" + FORM_FIELD + String.raw`)\b[^\n:]{0,20}:)` + PERSON_VALUE).test(t)
      || formNamed(t))
    // A specimen or sample prints a made-up person (Critic #561 MED-2).
    && !specimenPage(t);
}

/** The person's role before their name, as schedules print it (unchanged since before #561). */
const ROLE_LABEL = String.raw`policy ?holder|policy owner|insured person|life assured|your name|name of (?:the )?insured`;
/** Other fields a form prints beside a name: a blank name field is followed by the next label, never by a name ("Family
 * Name: Given Name:"), so a value that is itself a label is no one (Critic #561 MED-1). */
const FORM_FIELD = String.raw`date of birth|nric|fin|passport|nationality|gender|sex|address|email|e-mail|mobile|phone|contact|occupation|relationship|policy|family name|surname|last name|given names?|first name|full name`;

/** A person named on an application or quote form, for any insurer (#561): a Singlife travel "Quote and Summary of Cover"
 * printed its traveller only as "Family Name: <surname> <tab> Given Name: <given names>", so it was taken for generic
 * wording and Home showed no travel cover. Counts, read cell by cell (cells split by tabs or wide gaps):
 *  - a whole name after a whole-name label ("Full name", "Traveller's name", "Name of applicant"): two words or more;
 *  - a family name AND a given name, both filled in, on ONE line (a lone given name may be another household member's).
 * A value is a name only when it is the whole cell, holds no colon (a blank field runs into the next label), is no
 * instruction ("please print", "must match") and no stand-in ("John Doe", "sample"). Lower-case text; closed lists. */
function formNamed(t: string): boolean {
  return formNames(t).length > 0;
}

/** The names a form prints, line by line (formNamed's rule): each whole name, and each line's family name joined to its
 * given name. Lower-case. One family and one given name per line, else that line's parts name no one. */
export function formNames(text: string): string[] {
  const out: string[] = [];
  for (const line of text.toLowerCase().split("\n")) {
    const cells = line.split(/\t+| {2,}/).map((c) => c.trim()).filter(Boolean);
    const family: string[] = [], given: string[] = [], owners = new Set<string>();
    for (let i = 0; i < cells.length; i++) {
      const m = /^(.*?)\s*:\s*(.*)$/.exec(cells[i]);
      if (!m) continue;
      // A note on the label ("Full Name (as in passport)") is not part of it.
      const label = m[1].replace(/\s*\([^)]*\)$/, ""), value = m[2] || (cells[i + 1] && !cells[i + 1].includes(":") ? cells[i + 1] : "");
      if (!FORM_NAME_VALUE.test(value) || STAND_IN.test(value)) continue;
      if (WHOLE_NAME_LABEL.test(label) && value.split(/[\s,]+/).filter(Boolean).length >= 2) out.push(value);
      if (FAMILY_LABEL.test(label)) { family.push(value); owners.add(nameOwner(label)); }
      if (GIVEN_LABEL.test(label)) { given.push(value); owners.add(nameOwner(label)); }
    }
    if (family.length === 1 && given.length === 1 && sameOwner([...owners])) out.push(`${given[0]} ${family[0]}`);
  }
  return out;
}

/** Whose name a field is ("Proposer's surname"): two fields with different owners are two people's, never one name (Critic). */
const nameOwner = (label: string) => new RegExp(`^${NAME_OF}`).exec(label)?.[0].replace(/['\u2019]s? *$| *$/, "") ?? "";
/** The words of a heading, or null for a field with its value, a table's row, or a sentence ("Call your agent with any
 * question."). Its own number says nothing: "Insured person 1", "Section B: Traveller 2", "Beneficiary 2" (Critic). */
const headingWords = (line: string) => {
  const h = line.replace(/^(?:(?:section|part) [a-z\d]{1,3}\s*[:.)\u2013-]?|\d{1,2}[.)])\s*/, "").replace(/\s*(?:no\.? ?|#)?\d{1,2}\s*:?$/, "");
  return h.split(" ").length > 8 || /:\s*\S|\t| {2,}|\d|[.?!]$/.test(h) || /^(?:please|call|contact (?:us|your)|ask|speak|if|for)\b/.test(h) ? null : h;
};
/** A field that doesn't say whose it is goes with the one beside it. */
const sameOwner = (owners: string[]) => new Set(owners.filter(Boolean)).size <= 1;
/** A block headed as somebody the policy does not cover says nothing about who it is for. A heading only: "Broker: Cedar
 * Partners" is a field of its own. */
const OTHER_ROLE_HEADING = /\b(?:emergency contact|contact person|next of kin|agent|advis[eo]r|broker|intermediary|beneficiar(?:y|ies)|nominees?|trustees?|guardian|witness|doctor|physician|employer|representative|prepared by|signed by)\b/;

const PAYER_HEADING = /\b(?:payers?|payors?)\b/;
const INSURED_HEADING = /\b(?:policy owners?|(?:persons?|people|lives|family members?) covered|main (?:life|person)|spouse|child(?:ren)?|dependants?|dependents?|insured|assured|travell?ers?|applicants?|proposers?|policy ?holders?|members?|about you|your details|personal (?:details|particulars|information))\b/;
/** A family name and a given name printed as two fields one under the other ("Surname: Lim" over "Given name: Ada", either way
 * round, a title, a middle name, a birth date or an ID between them): the person, and their cover, was dropped as "not printed". The fields must be
 * whole lines and stand together. A run of them counts only when it splits evenly into pairs, each a family and a given name
 * in the same order, so one person's given name is never joined to the next one's surname. It says who a paper names, and nothing more: a type or a
 * figure still needs the name on one line (TE #561). Lower-case. */
export function stackedNames(text: string): string[] {
  const lines = text.toLowerCase().split("\n").map((l) => l.trim()).filter(Boolean), out: string[] = [];
  const kindOf = (label: string) => { const l = label.replace(/\s*\([^)]*\)$/, "").trim(); return FAMILY_LABEL.test(l) ? "family" : GIVEN_LABEL.test(l) ? "given" : /^middle names?$/.test(l) ? "middle" : /^(?:title|salutation|date of birth|birth date|d\.?o\.?b\.?|gender|sex|nationality|(?:nric|fin|passport|id|identity card|ic)(?:[ /]+(?:nric|fin|passport|id))*(?: (?:no\.?|number))?)$/.test(l) ? "between" : null; };
  let run: { kind: string; value: string; owner: string }[] = [], someoneElse = false;
  const close = () => {
    const parts = run.filter((f) => f.kind !== "between" && f.kind !== "middle");
    if (parts.length >= 2 && parts.length % 2 === 0 && parts.every((f, i) => f.kind === parts[i % 2].kind && !!f.value) && parts[0].kind !== parts[1].kind
      && (!someoneElse || parts.some((f) => f.owner)) && parts.every((f, i) => sameOwner([f.owner, parts[i - (i % 2)].owner]))) {
      for (let i = 0; i < parts.length; i += 2) {
        const [a, b] = [parts[i], parts[i + 1]], given = a.kind === "given" ? a : b, family = a.kind === "given" ? b : a;
        const middle = (parts.length === 2 ? run : run.slice(run.indexOf(a), run.indexOf(b))).find((f) => f.kind === "middle")?.value;
        out.push([given.value, middle, family.value].filter(Boolean).join(" "));
      }
    }
    run = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const cells = lines[i].split(/\t+| {2,}/).map((c) => c.trim()).filter(Boolean);
    const m = cells.length <= 2 ? /^([^:]*?)\s*:\s*([^:]*)$/.exec(cells.join(" ")) : null;
    // "Surname<tab>Lim", and a label alone on its line over its value.
    const label = m ? m[1] : cells[0], kind = kindOf(label);
    // Two people side by side ("Given name | Ada | Ben"), maybe with one's box left empty: the columns can't be told apart.
    if (!kind || cells.length > 2) {
      close();
      // The block's heading holds until another names the insured ("Emergency contact", "Relationship: Husband", then the
      // fields; Test engineer).
      const h = kind || /^relationship\b[^:]*:?$/.test(lines[i - 1] ?? "") ? null : headingWords(lines[i]);
      // "Policyholder / payer" is the policy's own person; "Payer" alone may not be.
      if (h) someoneElse = OTHER_ROLE_HEADING.test(h) || (!INSURED_HEADING.test(h) && (someoneElse || PAYER_HEADING.test(h)));
      continue;
    }
    let value = m ? m[2] : cells[1] ?? "";
    if (!value && lines[i + 1] && !lines[i + 1].includes(":") && !/\t| {2,}/.test(lines[i + 1]) && !kindOf(lines[i + 1])) value = lines[++i];
    // A heading row ("Surname | Given name") names no one.
    if (kindOf(value)) { close(); continue; }
    run.push({ kind, owner: nameOwner(label), value: FORM_NAME_VALUE.test(value) && !STAND_IN.test(value) ? value : "" });
  }
  close();
  return out;
}

/** Is this person's name printed in ONE of the form's names (formNames): every word of it in that one name, in any order.
 * A household often keeps a shorter name than the form prints (the given name and surname only, for "Family Name:
 * <surname>  Given Name: <given names>"), so a part of one printed name counts, as it does on main; words gathered from other fields or other people on
 * the line never do (a surname field, a given-name field and another person's field never make a name from words of each; TE #561).
 * Who the person is stays the household matcher's decision (lib/policies/linking). */
export function formNamePrinted(text: string, name: string): boolean {
  return namesHold(formNames(text), name);
}
/** The same for a name printed as two fields one under the other (stackedNames). */
export const stackedNamePrinted = (text: string, name: string) => namesHold(stackedNames(text), name);
function namesHold(names: string[], name: string): boolean {
  const wanted = formWords(name);
  return wanted.length > 0 && names.some((n) => { const w = formWords(n); return wanted.every((x) => w.includes(x)); });
}
/** Is this person's name EXACTLY one of the form's names (formNames): the same words, in any order (surname and given
 * names from one line's two fields). What verifies a figure for a person: a part of a longer printed name never
 * does (two of three printed words may be another person or a short form; words alone cannot tell, so no figure; TE #561 W1). */
export function formNameExact(text: string, name: string): boolean {
  const wanted = formWords(name).sort().join(" ");
  return !!wanted && formNames(text).some((n) => formWords(n).sort().join(" ") === wanted);
}
/** A name's words, without the words that only join a name ("bin", "binte", "s/o"). */
const formWords = (n: string) => n.normalize("NFKC").toLowerCase().replace(/(?<![\p{L}])(?:[sd]\s*\/\s*o|a\s*\/\s*[lp])(?![\p{L}])/gu, " ")
  .split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !["bin", "binte", "binti", "bte", "bt"].includes(w));

const WHOLE_NAME_LABEL = /^(?:full name|life assured|insured person|policy ?holder|policy owner|(?:insured|traveller|traveler|applicant|proposer|policy ?holder)(?:'s)? (?:full )?name|name of (?:the )?(?:insured|policy ?holder|policy owner|proposer|applicant|traveller|traveler|life assured))$/;
const NAME_OF = String.raw`(?:(?:insured|insured person|life assured|traveller|traveler|applicant|proposer|policy ?holder|member|your)(?:['\u2019]s)? )?`;
const FAMILY_WORD = String.raw`(?:family name|surname|last name)`, GIVEN_WORD = String.raw`(?:given names?|first names?|forenames?|first (?:and|&) middle names?)`;
const FAMILY_LABEL = new RegExp(`^${NAME_OF}${FAMILY_WORD}(?: ?/ ?${FAMILY_WORD})?$`);
const GIVEN_LABEL = new RegExp(`^${NAME_OF}${GIVEN_WORD}(?: ?/ ?${GIVEN_WORD})?$`);
const FORM_NAME_VALUE = /^(?!(?:any|the|a|an|all|each|every|eligible|means|refers|see|as|please|must|should|enter|write|print|block|same|refer|to|in|on|your|n\/?a|nil)\b)[a-z][a-z.'/-]*(?:[ ,]+[a-z][a-z.'/-]*)*$/;
const STAND_IN = /\b(?:john doe|jane doe|joe bloggs|name here|sample|specimen|example|test|dummy|xxx+|not applicable|insured|traveller|traveler|applicant|policy ?holder|proposer)\b/;

/** A printed person's name after a label ("Life Assured: Lim Wei Jie"), not a definition ("any eligible employee",
 * "the person named in Part 1"). Lower-case text. */
const PERSON_VALUE = String.raw`(?!(?:any|the|a|an|all|each|every|eligible|means|refers|see|as)\b)[a-z][a-z.'-]+[ \t,]+[a-z]`;
const NAMED_PERSON = new RegExp(String.raw`\b(?:life assured|insured member|insured person)\s*:[ \t]*` + PERSON_VALUE);

/** Part 1 of a certificate: who is insured and for how much, in any of the ways a certificate prints it. */
function partOneParticulars(text: string) {
  if (/particulars of insured|insured person'?s? name|name of (?:the )?insured/.test(text)) return true;
  // A sum assured counts only beside a named person: a plan table in Part 2 prints sums too.
  if (NAMED_PERSON.test(text)) return true;
  // A name line with an amount and the date it took effect ("Lim Wei Jie  S$500,000  As of 01/02/2023").
  return text.split("\n").some((line) => /(?:s\$|sgd)\s?\d[\d,]{3,}/.test(line) && /\bas of \d|effective date\s*:?\s*\d/.test(line));
}

/** A summary's own title in the first lines of page 1 ("Your travel insurance summary", "Policy summary", "Summary of
 * cover", "Benefits at a glance"), on a page that does not also call itself a schedule or certificate. */
function summaryTitle(pages: PdfPage[]): "product_summary" | null {
  const head = fullText(pages, 1).toLowerCase().split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 4).join("\n");
  if (/\b(?:schedule|certificate)\b/.test(head)) return null;
  // A summary that prints the policy's own number and the person it is for is that person's schedule (Critic R362 B2).
  if (personalParticulars(fullText(pages, 2).toLowerCase())) return null;
  return titleLine(head, SUMMARY_TITLE) ? "product_summary" : null;
}

/** The type a document's pages print about themselves in a title or a fixed layout, and nothing weaker: a letter or
 * notice, Part 2 of a certificate alone, a certificate or schedule with its particulars, an endorsement or alteration
 * title, a summary title, a "Policy wording" title line, a schedule page. Keyword hints ("the policy schedule",
 * "definitions") are not used, since a wording's glossary mentions all of them. Null when the pages print no such type. */
/** What follows a defined term in a glossary ("Endorsement means ...", "Certificate of insurance: the document ..."). */
const DEFINITION_AFTER = /^["'\u201d\u2019]?\s*(?:means\b|refers\b|is\b|:\s*(?:the|a|an|this|any|our|your)\b)/;
/** Whether one of these lines (lower-case) is a title the pattern names: a short line (at most 8 words, unless `longOk`
 * matches it, as "Endorsement no. 2 to policy ..." may run on) that does not go on to define the term (Critic R362). */
function titleLine(lines: string, title: RegExp, longOk?: RegExp) {
  return lines.split("\n").map((l) => l.trim()).some((line) => {
    const m = title.exec(line);
    if (!m) return false;
    if (DEFINITION_AFTER.test(line.slice(m.index + m[0].length))) return false;
    return line.split(/\s+/).length <= 8 || !!longOk?.test(line);
  });
}
const CERTIFICATE_TITLE = /certificate of (?:group )?insurance\b/;
const ENDORSEMENT_NUMBER = /\bendorsement\s+(?:no\.?|number)\s*\d/;
const ENDORSEMENT_TITLE = /\bendorsement\s+(?:no\.?|number)\s*\d|^(?:policy\s+)?endorsement\b|\bpolicy alteration\b|\balteration (?:of|to) (?:the )?policy\b|\bpolicy amendment\b|\bamendment to (?:the )?policy\b/;

/** The line that titles a page as a brochure, and the plan it names: "Product Brochure - Bloom Maternity Plan",
 * "Bloom Maternity Plan Brochure", "BLOOM MATERNITY PLAN | PRODUCT BROCHURE" (TE2 round 140 #1). Only a short line among the
 * first three that IS the title: "brochure" opens it (alone or before a dash, colon or bar) or ends it; a sentence that
 * mentions one ("see the product brochure", "read with the Product Brochure", "Product Brochure and Policy Wording") never
 * titles the page (Critic on PR 1343). */
export function brochureTitle(text: string): { name: string | null } | null {
  const lines = String(text ?? "").split("\n").map((l) => l.trim().replace(/\s+/g, " ")).filter(Boolean).slice(0, 3);
  for (const line of lines) {
    if (line.split(" ").length > 8 || /^(?:see|read|refer|please|attach|our|this|the|for|a)\b/i.test(line)) continue;
    const lead = line.match(/^(?:product\s+|sales\s+)?brochure(?:\s*[-–—:|]\s*(.+))?$/i);
    const tail = lead ? null : line.match(/^(.+?)\s*(?:[-–—:|]\s*)?(?:product\s+|sales\s+)?brochure$/i);
    if (!lead && !tail) continue;
    return { name: plausiblePlanName((lead?.[1] ?? tail?.[1] ?? "").trim().replace(/[.:;,|]+$/, "")) };
  }
  return null;
}
/** A plan name only when it has a word of its own: not only generic words, a year or a sentence (Critic on PR 1343:
 * "Product", "Plan", "Terms and Conditions", "Premium Rates", "Singapore 2026" are no plan's name). Doubt gives null. */
const GENERIC_NAME_WORD = /^(?:product|products|sales|plan|plans|terms|and|&|conditions|premium|premiums|rates?|benefits?|please|see|read|this|policy|wording|insurance|the|of|for|our|your|a|an|singapore|malaysia|hong|kong|guide|information|info|summary|overview|edition|version|update[sd]?)$/i;
function plausiblePlanName(name: string): string | null {
  // A title's words are capitalised; a sentence ("see the policy wording for full terms") is no name.
  if (!name || !/^[\p{Lu}\d]/u.test(name) || /^(?:see|please|read|refer|for|the|this|our|your)\b/i.test(name) || /\bbrochure\b/i.test(name) || name.split(" ").length > 8) return null;
  const own = name.split(/[\s\-–—/]+/).filter((w) => /^\p{L}[\p{L}'’.]{2,}$/u.test(w) && !GENERIC_NAME_WORD.test(w));
  return own.length ? name : null;
}
/** A brochure titled as one is a brochure, though it points to "the policy wording for the full terms and conditions"
 * (TE2 round 140 #1: filed as the wording). Never a page that prints a schedule, a certificate, a numbered policy or
 * certificate, an insured person with a value, or a wording's definitions and general exclusions; a field printed with no
 * value ("Policy Number: None", "Life assured: N/A") is no one's particulars. Lower-cased text. */
const BROCHURE_NEVER_OVER = new Set<string>(["personal_schedule", "certificate", "endorsement", "policy_wording", "premium_receipt", "renewal_statement", "annual_statement", "claim_form", "benefit_guide", "product_summary", "policy_illustration", "welcome_letter"]);
export function brochureTitled(text: string): boolean {
  return brochureTitle(text) != null && !BROCHURE_VETO.test(String(text ?? "").toLowerCase());
}
const BROCHURE_VETO = /policy schedule|certificate of (?:group )?insurance|particulars of (?:the )?insured|^[ \t]*(?:\d+[.)]?[ \t]*)?(?:definitions|general exclusions)[ \t]*$|(?:life assured|insured person|insured name|name of (?:the )?insured|insured|policyholder|policy owner)[ \t]*:[ \t]*(?!none\b|n\/?a\b|nil\b|tba\b|tbc\b|to be\b|not\b|[-_.]*$)\S|(?:policy|certificate|member(?:ship)?)\s+(?:no\.?|number)\s*[:#]?[ \t]*[a-z]{0,6}[-\/ ]?\d/m;

export function printedDocumentRole(pages: PdfPage[]): PolicyExtraction["documentRole"] | null {
  const correspondence = correspondenceRole(pages);
  if (correspondence) return correspondence;
  if (statusNotice(pages)) return statusNoticeRole(pages);
  const text = fullText(pages).toLowerCase();
  if (/certificate of insurance part 2|part 2:\s*highlights of cover/.test(text) && !partOneParticulars(text)) return "benefit_guide";
  const opening = fullText(pages, 1).toLowerCase().split(/\n/).slice(0, 8).join("\n");
  // A certificate titles itself on page 1; a glossary's entry ("Certificate of insurance means ...", "Certificate of
  // insurance: the document we ...") is not a title (Critic R362 M1).
  if (titleLine(opening, CERTIFICATE_TITLE) && (/(sum assured|effective date|particulars of insured|insured person)/.test(text) || partOneParticulars(text))) return "certificate";
  const titled = personalDocumentTitle(fullText(pages, 2));
  if (titled) return titled;
  if (titleLine(opening, ENDORSEMENT_TITLE, ENDORSEMENT_NUMBER) && /(policy number|effective date|insured|life assured)/.test(text)) return "endorsement";
  const summary = summaryTitle(pages);
  if (summary) return summary;
  if (titleLine(opening, /^policy wording$/) && !/\bthis endorsement\b/.test(opening)) return "policy_wording";
  if (schedulePage(pages) != null) return "personal_schedule";
  return null;
}

export function deterministicDocumentRole(pages: PdfPage[], modelRole: PolicyExtraction["documentRole"]) {
  // Round 10: a letter, claim decision, bill, app screenshot or the family's own
  // notes, by what it prints -- before any keyword it quotes ("policy wording").
  const correspondence = correspondenceRole(pages);
  if (correspondence) return correspondence;
  const text = fullText(pages).toLowerCase();
  // A lapse notice, premium reminder, reinstatement, renewal notice or receipt that says "refer to your policy schedule"
  // or "keep with your certificate of insurance" is that notice, never the schedule or certificate it mentions.
  if (statusNotice(pages)) return statusNoticeRole(pages);
  if (/product summaries|product summary/.test(text) && /refer to your certificate of insurance/.test(text)) return "product_summary" as const;
  // Part 2 of a group certificate ("Highlights of Cover") is the scheme's generic terms for every member: without Part 1's
  // particulars of the insured it is a benefits guide, even though it says "certificate of insurance" and "insured person".
  const partTwoOnly = /certificate of insurance part 2|part 2:\s*highlights of cover/.test(text) && !partOneParticulars(text);
  if (partTwoOnly) return "benefit_guide" as const;
  if (/certificate of (group )?insurance/.test(text) && (/(sum assured|effective date|particulars of insured|insured person)/.test(text) || partOneParticulars(text))) return "certificate" as const;
  const titled = personalDocumentTitle(fullText(pages, 2));
  if (titled) return titled;
  if (/certificate of insurance part 2|part 2:\s*highlights of cover/.test(text)) return "benefit_guide" as const;
  // Round 7: an endorsement says it is one in its title ("ENDORSEMENT NO. 2",
  // "Policy alteration") and usually tells the reader to keep it "with the
  // policy schedule" -- which must not make it the schedule itself.
  const opening = fullText(pages, 1).toLowerCase().split(/\n/).slice(0, 8).join("\n");
  if (/\bendorsement\s+(?:no\.?|number)\s*\d|^\s*endorsement\b|\bpolicy alteration\b|\balteration (?:of|to) (?:the )?policy\b|\bpolicy amendment\b|\bamendment to (?:the )?policy\b/m.test(opening) && /(policy number|effective date|insured|life assured)/.test(text)) return "endorsement" as const;
  // A summary says so in its title ("Your travel insurance summary", "Summary of cover") and often cites the policy
  // wording or schedule it summarises: that does not make it either one (FWD 5 Nov: a one-page travel summary typed as
  // policy wording, so Home listed it as "FWD policy wording"). A personal summary with the policy's own number and the
  // person's name is a schedule (personalDocumentTitle, above).
  const summary = summaryTitle(pages);
  if (summary) return summary;
  // A page titled as a brochure is one, unless the reader took it for a personal paper or a wording: a title never
  // overrides those (Critic on PR 1343).
  if (!(modelRole && BROCHURE_NEVER_OVER.has(modelRole)) && brochureTitled(fullText(pages, 1))) return "brochure" as const;
  // A wording whose own heading says so ("Policy Provisions 保單條款") is the wording, though its clauses name "the person
  // named in the Policy Schedule"; a schedule mentioned only from inside a sentence names another document (TE2 on PR 1107).
  if (wordingTitled(fullText(pages, 1).split(/\n/).slice(0, 8), fullText(pages).split(/\n/)) && !printsParticulars(fullText(pages))) return "policy_wording" as const;
  if (/policy schedule|schedule of insurance/.test(withoutSchedulePointers(text)) && /(policy number|sum assured|premium|insured)/.test(text)) return "personal_schedule" as const;
  // A policy pack (cover letter, then "SCHEDULE PAGE" with the policy number and the life insured, then the contract and
  // its endorsement clauses) is the policy: the word "endorsement" in its wording does not make it one.
  if (schedulePage(pages) != null) return "personal_schedule" as const;
  // A document whose own title line is "Policy wording" is the wording, whatever endorsements it describes; an
  // endorsement that only cites "the policy wording" is not.
  if (/^\s*policy wording\s*$/m.test(opening) && !/\bthis endorsement\b/.test(opening)) return "policy_wording" as const;
  if (/endorsement|policy amendment|amendment to policy/.test(text) && /(policy number|effective date|insured)/.test(text)) return "endorsement" as const;
  if (/renewal notice|renewal statement|renewal premium/.test(text)) return "renewal_statement" as const;
  if (/premium receipt|official receipt|payment receipt/.test(text) && /(premium|policy)/.test(text)) return "premium_receipt" as const;
  if (/annual statement/.test(text) && /(policy|premium|value)/.test(text)) return "annual_statement" as const;
  if (/benefit summary|highlights of cover/.test(text) && !/particulars of insured/.test(text)) return "benefit_guide" as const;
  if (/policy wording|terms and conditions|definitions/.test(text) && !/(certificate of insurance|policy schedule)/.test(text)) return "policy_wording" as const;
  return modelRole;
}


function deriveReferenceCoverages(pages: PdfPage[]) {
  const found: { category: string; productName: string | null; notes: string | null; sourcePage: number | null }[] = [];
  // Detect per page, not on the whole document joined into one string --
  // joining pages loses which page each product's own section is actually
  // on, which is exactly the page number the chat later needs to bind a
  // quoted clause to the right product in a multi-product document. The
  // first page a term appears on is the best available signal without a
  // second AI pass; it is a page number to try, not an assertion, so
  // nothing downstream trusts it without also matching that same page.
  const add = (category: string, productName: string, sourcePage: number) => { if (!found.some((x) => x.category === category && x.productName === productName)) found.push({ category, productName, notes: "Detected in reference document", sourcePage }); };
  for (const page of pages) {
    const text = page.text.toLowerCase();
    if (/group term life|term life/.test(text)) { add("Death", "Group Term Life", page.pageNumber); add("Total Permanent Disability", "Group Term Life", page.pageNumber); if (/daily hospital cash|hospital cash benefit/.test(text)) add("Hospital Cash", "Group Term Life", page.pageNumber); }
    if (/group personal accident|personal accident/.test(text)) add("Personal Accident", "Group Personal Accident", page.pageNumber);
    if (/living care plus/.test(text)) add("Early Critical Illness", "Living Care Plus", page.pageNumber);
    if (/living care(?! plus)/.test(text)) add("Critical Illness", "Living Care", page.pageNumber);
    if (/disability income/.test(text)) add("Disability Income", "Disability Income", page.pageNumber);
    if (/outpatient medicare|outpatient/.test(text)) add("Outpatient", "Outpatient Medicare", page.pageNumber);
    if (/hospitalisation|hospitalization|integrated shield|medishield/.test(text)) add("Hospitalisation", "Hospitalisation", page.pageNumber);
  }
  return found;
}

/** The enrolment statements of a group booklet or benefits guide: the
 * sentences that say who is enrolled, lower-cased with whitespace collapsed.
 * Empty for plain reference wording. */
export function enrolledNames(text: string): string[] {
  const flat = text.replace(/\s+/g, " ");
  const out: string[] = [];
  // Round 7: also "Employee: LIM KOK WEI" and an enrolment table under a
  // heading ("DEPENDANTS ENROLLED UNDER GROUP HOSPITAL & SURGICAL (GHS)").
  const pattern = /\b(?:eligible\s+employee|insured\s+employee|employee(?:\s+name)?|member\s+name|dependants?\s+enrolled|enrolled\s+dependants?|covered\s+(?:members?|dependants?)|insured\s+(?:members?|dependants?))\s*(?:[:\-]|\bunder\b)[^.]{3,400}/gi;
  for (const match of flat.matchAll(pattern)) out.push(match[0].toLowerCase());
  return out;
}

/** `rolePages`: every page of the document, when some of `pages` were left out because they could not be checked.
 * What kind of document it is follows from all of its pages (a schedule whose particulars page could not be checked is
 * still the schedule, never the wording its benefit tables and exclusions look like on their own); which facts are kept
 * follows only from the pages given. */
export function sanitizePolicyExtraction(raw: PolicyExtraction, pages: PdfPage[], rolePages: PdfPage[] = pages): PolicyExtraction {
  const notes = [...raw.documentNotes];
  const joined = pages.slice(0, 8).map((p) => p.text).join("\n");
  let role = deterministicDocumentRole(rolePages, raw.documentRole);
  // Round 10: letters, claim decisions, bills, app screenshots and the family's
  // own notes are never cover: the people they name are kept (so the paper is
  // filed with them), every amount, premium, payment and benefit is not.
  if (role && NON_COVER_ROLES.has(role)) return nonCoverExtraction(raw, role, pages);
  // Keyword rules never downgrade a reading that confirmed personal coverage
  // and named the insured people, when those names are printed in the
  // document itself: a renewal certificate that quotes "definitions" is still
  // the person's certificate.
  const flat = joined.replace(/\s+/g, " ").toLowerCase();
  const namedAndPrinted = raw.insuredPeople.filter((p) => looksLikeActualPersonName(p.name) && flat.includes(p.name.trim().replace(/\s+/g, " ").toLowerCase()));
  if (role && REFERENCE_ROLES.has(role) && raw.documentRole && PERSONAL_AUTHORITY_ROLES.has(raw.documentRole)
      && raw.personalCoverageConfirmed && namedAndPrinted.length > 0) {
    notes.push("Kept the reading of this document as a " + raw.documentRole.replace(/_/g, " ") + ": it names the insured people and confirms their cover, so a keyword match for " + role.replace(/_/g, " ") + " did not override it.");
    role = raw.documentRole;
  }
  const groupPolicyNumber = raw.groupPolicyNumber ?? joined.match(/group\s+policy\s+(?:no\.?|number)\s*[:#-]?\s*([A-Z0-9-]{4,})/i)?.[1] ?? null;
  let people = raw.insuredPeople
    .filter((p) => looksLikeActualPersonName(p.name))
    .map((p) => ({ ...p, name: p.name.trim().replace(/\s+/g, " ") }));

  if (people.length !== raw.insuredPeople.length) {
    notes.push("Generic insurance role labels were removed from detected people.");
  }
  // Round 10: someone printed only as a named driver, a nominee, a beneficiary or the agent is not who the
  // policy covers when the document prints its policyholder or insured person: a reading that says so is not kept.
  {
    const lines = joined.split("\n").map((l) => l.replace(/\s+/g, " ").trim().toLowerCase());
    const SECONDARY = /^(?:named drivers?|additional drivers?|authori[sz]ed drivers?|nominees?|nomination|beneficiar(?:y|ies)|trustees?|(?:servicing |your )?agent|(?:financial )?advis[eo]r|payee|witness)\b/;
    const PRIMARY = /^(?:policy ?holder|policy owner|proposer|(?:the )?insured(?: person| persons| name)?|life assured|name of (?:the )?insured)\b/;
    const onlySecondary = (name: string) => { const n = name.toLowerCase(); const naming = lines.filter((l) => l.includes(n)); return naming.length > 0 && naming.every((l) => SECONDARY.test(l)); };
    if (lines.some((l) => PRIMARY.test(l))) {
      const kept = people.filter((p) => !onlySecondary(p.name));
      if (kept.length !== people.length) {
        notes.push("Not kept as an insured person: " + people.filter((p) => onlySecondary(p.name)).map((p) => p.name).join(", ") + " (printed only as a named driver, nominee, beneficiary or agent, not as the policyholder or insured).");
        people = kept;
      }
    }
  }

  const roleIsReference = role ? REFERENCE_ROLES.has(role) : false;
  const explicitPersonalEvidence = people.length > 0 && PERSONAL_AUTHORITY_ROLES.has(role ?? "");
  const containsReferenceSections = /certificate of insurance\s*part\s*2|part\s*2\s*[:\-]?\s*(?:highlights|benefit)|highlights of cover|product summar(?:y|ies)/i.test(joined);

  // Reference documents explain products; they do not create family members or ownership links.
  // Round 5 exception: a group benefits booklet that prints who is ENROLLED
  // ("Eligible employee: Lim Wei Jie ... Dependants enrolled: spouse Tan Mei
  // Ling; child Lim Kai Ting") links those people by name matching, exactly as
  // a certificate does -- only names printed verbatim in such an enrolment
  // statement, and without confirming any personal cover amount.
  if (roleIsReference) {
    const enrolled = enrolledNames(joined);
    const kept = people.filter((p) => enrolled.some((line) => line.includes(p.name.toLowerCase())));
    if (kept.length) notes.push("Linked the people this booklet names as enrolled: " + kept.map((p) => p.name).join(", ") + ".");
    people = kept.map((p) => ({ ...p, coverages: [] }));
  }

  let personalCoverageConfirmed = Boolean(raw.personalCoverageConfirmed && explicitPersonalEvidence && !roleIsReference);
  if (raw.personalCoverageConfirmed && !personalCoverageConfirmed) {
    notes.push("Personal coverage was not accepted because the document does not provide sufficiently personalised ownership evidence.");
  }

  // A coverage without a source page is useful context but not strong enough for the confirmed dashboard.
  people = people.map((person) => ({
    ...person,
    coverages: person.coverages.map((coverage) => ({
      ...coverage,
      evidenceVerified: Boolean(coverage.sourcePage && coverage.evidenceText),
    })),
  }));

  // A combined certificate can prove ownership in Part 1 and contain generic
  // benefit wording in Part 2. Retain both evidence classes while keeping the
  // generic sections from creating any additional ownership.
  const hasReferenceMaterial = roleIsReference || containsReferenceSections;
  const deterministicRefs = hasReferenceMaterial ? deriveReferenceCoverages(pages) : [];
  const modelRefs = raw.referenceCoverages.length ? raw.referenceCoverages : (hasReferenceMaterial ? raw.productsMentioned.map((productName) => ({ category: productName, productName, notes: "Plan mentioned in reference document", sourcePage: null })) : []);
  const referenceCoverages = [...deterministicRefs];
  for (const item of modelRefs) if (!referenceCoverages.some((x) => x.category.toLowerCase() === item.category.toLowerCase() && (x.productName ?? "").toLowerCase() === (item.productName ?? "").toLowerCase())) referenceCoverages.push(item);

  return {
    ...raw,
    groupPolicyNumber,
    referenceCoverages,
    documentRole: role,
    documentNotes: [...new Set(notes)],
    personalCoverageConfirmed,
    insuredPeople: people,
  };
}

const NON_COVER_NOTES: Record<string, string> = {
  insurer_letter: "This is a letter from the insurer, not a policy: what it says is kept as the letter's own words, never as cover or as the premium being paid now.",
  claim_decision: "This is the insurer's decision on a claim, not a policy: the amounts in it are what was claimed and decided, never cover.",
  medical_bill: "This is a hospital or medical bill, not a policy: its amounts are charges, never cover.",
  app_screenshot: "This is a screenshot of the insurer's app, not a policy document: what it shows is a summary from the app, not confirmed by the policy schedule.",
  personal_notes: "These are the family's own notes, not a document from the insurer: nothing in them is used as a policy fact.",
};
function nonCoverExtraction(raw: PolicyExtraction, role: string, pages: PdfPage[]): PolicyExtraction {
  const text = pages.map((p) => p.text).join("\n").replace(/\s+/g, " ").toLowerCase();
  const named = raw.insuredPeople.filter((p) => looksLikeActualPersonName(p.name) && text.includes(p.name.trim().replace(/\s+/g, " ").toLowerCase()))
    .map((p) => ({ ...p, name: p.name.trim().replace(/\s+/g, " "), coverages: [] }));
  // A bill is the patient's, whoever pays it or read it out; a claim paper that named nobody is its patient's too.
  const patients = role === "medical_bill" || (!named.length && (role === "claim_decision" || role === "insurer_letter")) ? patientsNamed(pages, named.map((p) => p.name)) : [];
  const people = patients.length ? patients.map((name) => named.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? { name, relationshipHint: null, coverages: [] }) : named;
  // A hospital is not an insurer; neither are the family's own notes.
  const insurer = role === "medical_bill" || role === "personal_notes" ? null : raw.insurer;
  return {
    ...raw,
    documentRole: role as PolicyExtraction["documentRole"],
    documentType: raw.documentType,
    documentNotes: [...new Set([...raw.documentNotes.filter((n) => !/^Read from a photo/i.test(n)), NON_COVER_NOTES[role]])],
    insurer,
    productName: role === "personal_notes" || role === "medical_bill" ? null : raw.productName,
    personalCoverageConfirmed: false,
    startDate: null,
    renewalOrExpiryDate: null,
    insuredPeople: people,
    referenceCoverages: [],
    premium: { amount: null, currency: null, frequency: null },
    paymentRecords: [],
    keyExclusions: [],
    waitingPeriods: [],
    deductiblesAndCoinsurance: [],
    riders: role === "insurer_letter" ? raw.riders : [],
  };
}
export { NON_COVER_ROLES };

/** The type a document stores when it is read again (DC 5 Nov; Critic R362 M1; TE pr362). The reader names the type
 * afresh on every read and can name it differently for the same file, so one order of precedence decides, surest first:
 * 1. a type the pages print about themselves (printedDocumentRole: a title or fixed layout, passed as codeRole): that
 *    type is stored, whatever the reader or the earlier reading said (a page titled "Policy wording" is the wording,
 *    an "ENDORSEMENT NO. 2" is an endorsement);
 * 2. a type that holds no cover (a letter, claim decision, bill, app screenshot, the family's own notes): showing less
 *    is the safe side;
 * 3. personal proof of cover (a personal schedule, certificate or endorsement confirming the household's cover);
 * 4. the earlier reading's type;
 * 5. the reader's type (a first read, or an earlier read that named none).
 * A re-read that names no type keeps the earlier one. */
export function roleOnReread(earlier: PolicyExtraction["documentRole"] | string | null | undefined, next: PolicyExtraction["documentRole"], personalCoverageConfirmed: boolean,
  o: { codeRole?: PolicyExtraction["documentRole"] | string | null } = {}): PolicyExtraction["documentRole"] {
  // A summary that is the household's own (the policy's number and a labelled person) is never printed as a summary:
  // summaryTitle hands it to the schedule rules (Critic R362 B2). The reader's "confirmed" alone does not override a
  // printed type: it changed which documents count as cover compared with main (r7 H2, a scheme summary).
  if (o.codeRole) return o.codeRole as PolicyExtraction["documentRole"];
  if (!earlier || earlier === next) return next;
  if (!next) return earlier as PolicyExtraction["documentRole"];
  if (NON_COVER_ROLES.has(next)) return next;
  if (documentAuthority(next, personalCoverageConfirmed).level >= 95) return next;
  return earlier as PolicyExtraction["documentRole"];
}

export function documentAuthority(role: PolicyExtraction["documentRole"], personalCoverageConfirmed: boolean) {
  if (role && NON_COVER_ROLES.has(role)) return { level: 20, label: role === "personal_notes" ? "Your own notes" : role === "app_screenshot" ? "App screenshot" : "Correspondence", kind: "correspondence" };
  if (personalCoverageConfirmed && role === "endorsement") return { level: 100, label: "Personal amendment", kind: "personal" };
  if (personalCoverageConfirmed && (role === "personal_schedule" || role === "certificate")) return { level: 95, label: "Personal proof", kind: "personal" };
  if (role === "renewal_statement" || role === "annual_statement" || role === "premium_receipt") return { level: 80, label: "Current account record", kind: "personal" };
  if (role === "policy_wording" || role === "rider") return { level: 60, label: "Contract wording", kind: "reference" };
  if (role === "product_summary" || role === "benefit_guide" || role === "policy_illustration") return { level: 40, label: "Reference information", kind: "reference" };
  return { level: 30, label: "Supporting document", kind: "reference" };
}
