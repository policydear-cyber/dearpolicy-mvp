/**
 * Role columns on a document shared by several insured lives (fresh-household review, 12 Dec 2026).
 *
 * A group or family certificate often prints one table with a column per class of insured life: "Employee" beside
 * "Dependants", or "Member | Spouse | Child". Each cell is the figure for people of that class only. The document also
 * says which class each person is: "Employee: Ann Lee", "Dependants covered: Ben Lee (spouse), Cy Lee (child)", or a people
 * table with a relationship cell. Without this rule every person on the certificate was shown every column's row, so the
 * employee's card carried the dependants' "Not covered" and a dependant's card led with the employee's daily amount.
 *
 * The rule only ever withholds. A row in a role column is kept from a person only when all of these hold:
 * - the row's column heading is made only of role words (roleColumn), and the same table prints another role column whose
 *   roles differ (a contrast: one lone column says nothing);
 * - the document that prints the person's own cover says what that person's role is, in one of the closed shapes read by
 *   printedRoles, and says it one way only;
 * - the person's role is not one the column is for.
 * A person whose role the document does not print, or prints two ways, keeps every row as before. Nothing here gives a row
 * to anyone, works out an amount, or reads a product or insurer name.
 */

/** One class of insured life. "dependant" is a dependant whose kind (spouse or child) the document does not say. */
export type Role = "member" | "spouse" | "child" | "dependant";

const MEMBER_WORDS = new Set(["employee", "employees", "member", "members", "staff", "principal"]);
const SPOUSE_WORDS = new Set(["spouse", "spouses", "wife", "husband"]);
const CHILD_WORDS = new Set(["child", "children", "son", "sons", "daughter", "daughters"]);
const DEPENDANT_WORDS = new Set(["dependant", "dependants", "dependent", "dependents"]);
/** Words a role heading or label may print besides its role words. A closed list. */
const NEUTRAL_WORDS = new Set(["insured", "covered", "eligible", "enrolled", "the", "and", "or", "only", "each", "per", "for", "of", "s", "name", "names"]);

const wordsOf = (text: string) => text.toLowerCase().replace(/['’]s\b/g, "").match(/[a-z]+/g) ?? [];

/** The roles a heading or label names, or null when it prints any word that is neither a role word nor a neutral word
 * ("Employee" is the member; "Dependants covered" is spouse, child and dependant; "Plan A" and "Employee Plus" are null). */
export function rolesNamed(text: string | null | undefined): Set<Role> | null {
  const out = new Set<Role>();
  for (const w of wordsOf(text ?? "")) {
    if (MEMBER_WORDS.has(w)) out.add("member");
    else if (SPOUSE_WORDS.has(w)) out.add("spouse");
    else if (CHILD_WORDS.has(w)) out.add("child");
    else if (DEPENDANT_WORDS.has(w)) { out.add("dependant"); out.add("spouse"); out.add("child"); }
    else if (!NEUTRAL_WORDS.has(w)) return null;
  }
  return out.size ? out : null;
}

/** The one role a label or bracket beside a person's name gives that person, or null ("Employee" is member, "spouse" is
 * spouse, "Dependants covered" is dependant; "spouse and children" names no one role). */
function roleOfLabel(text: string): Role | null {
  const named = rolesNamed(text);
  if (!named) return null;
  if (named.has("dependant")) return [...named].every((r) => r === "dependant" || r === "spouse" || r === "child") && !wordsOf(text).some((w) => SPOUSE_WORDS.has(w) || CHILD_WORDS.has(w)) ? "dependant" : null;
  return named.size === 1 ? [...named][0] : null;
}

const OTHER_PARTY = /\b(?:nominees?|beneficiar(?:y|ies)|trustees?|payees?|assignees?|guardians?|next\s+of\s+kin|emergency\s+contact)\b/i;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nameRe = (name: string) => new RegExp(String.raw`(?<![\p{L}\p{N}])${name.trim().split(/\s+/).map(escape).join(String.raw`[ \t\n]+`)}(?![\p{L}\p{N}])`, "giu");

/** The role each named person is printed with, by the document's own pages. Three closed shapes, each read right beside
 * the person's own name:
 * - a bracket straight after the name: "Ben Lee (spouse)", also when the bracket wraps onto the next line;
 * - a field label before the name, with nothing between the label's colon and the name but other names of the document,
 *   their brackets, commas and "and": "Employee: Ann Lee", "Dependants covered: Ben Lee (spouse), Cy Lee (child)". The
 *   label is the words after the last tab, line break, full stop, semicolon or colon before that colon;
 * - a tab cell on a line that names this person and no one else, the whole cell a role label: "Ben Lee	Spouse	21/09/1984".
 * A bracket wins over a label for the same printing (the bracket is the finer word: "Dependants covered: Ben Lee (spouse)"
 * is a spouse). A person printed with two different roles in different places gets none. `names`: every person the
 * document names; each is looked up by the name as printed. */
export function printedRoles(pages: { text: string }[], names: string[]): Map<string, Role> {
  const people = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))];
  const found = new Map<string, Set<Role>>();
  const add = (name: string, role: Role) => found.set(name, (found.get(name) ?? new Set<Role>()).add(role));
  for (const page of pages) {
    const text = page.text ?? "";
    for (const name of people) {
      for (const m of text.matchAll(nameRe(name))) {
        const at = m.index!, end = at + m[0].length;
        // A longer name of the document that holds this one ("Ann Lee" inside "Mary Ann Lee") is that person's printing.
        if (people.some((o) => o !== name && o.toLowerCase().includes(name.toLowerCase()) && [...text.matchAll(nameRe(o))].some((x) => x.index! <= at && x.index! + x[0].length >= end))) continue;
        // A printing on a line that names someone to be paid or to act ("Nominee: Ann Lee (spouse)") says who that person is
        // to the insured, not their class on the certificate: not read (Critic #666).
        if (OTHER_PARTY.test(text.slice(text.lastIndexOf("\n", at - 1) + 1, at))) continue;
        const bracket = /^[ \t]*\n?[ \t]*\(([^()\n]{2,30})\)/.exec(text.slice(end));
        const fromBracket = bracket ? roleOfLabel(bracket[1]) : null;
        if (fromBracket) { add(name, fromBracket); continue; }
        // A field label before the name.
        const back = text.slice(Math.max(0, at - 240), at), colon = back.lastIndexOf(":");
        if (colon >= 0) {
          let between = back.slice(colon + 1);
          for (const o of people) between = between.replace(nameRe(o), " ");
          const onlyList = !/[\p{L}\p{N}]/u.test(between.replace(/\([^()\n]{2,30}\)/g, " ").replace(/\band\b/gi, " "));
          const label = back.slice(0, colon).split(/[\t\n.;:]/).pop() ?? "";
          const fromLabel = onlyList && label.trim() ? roleOfLabel(label) : null;
          if (fromLabel) { add(name, fromLabel); continue; }
        }
        // A relationship cell on the person's own table line.
        const from = text.lastIndexOf("\n", at - 1) + 1, to = text.indexOf("\n", end), line = text.slice(from, to < 0 ? text.length : to);
        if (line.includes("\t") && !people.some((o) => o !== name && !name.toLowerCase().includes(o.toLowerCase()) && nameRe(o).test(line))) {
          const cells = line.split("\t").map((c) => c.trim()).filter((c) => c && !nameRe(name).test(c));
          const roles = new Set(cells.map((c) => (/^[A-Za-z][A-Za-z ]{2,30}$/.test(c) ? roleOfLabel(c) : null)).filter((r): r is Role => !!r));
          if (roles.size === 1) add(name, [...roles][0]);
        }
      }
    }
  }
  const out = new Map<string, Role>();
  for (const [name, roles] of found) {
    // "dependant" and a finer word for the same person agree: the finer one is kept.
    const fine = [...roles].filter((r) => r !== "dependant");
    if (roles.size === 1) out.set(name, [...roles][0]);
    else if (fine.length === 1 && fine[0] !== "member") out.set(name, fine[0]);
  }
  return out;
}

/** Why a row in a role column is not this person's, or null. `column`: the row's column heading; `tableColumns`: every
 * column heading the same table prints (the row's own included); `role`: the person's printed role, if any. */
export function roleColumnProblem(column: string | null, tableColumns: (string | null)[], role: Role | null | undefined): string | null {
  if (!role) return null;
  const own = rolesNamed(column);
  if (!own) return null;
  const key = (s: Set<Role>) => [...s].sort().join("|");
  // Another role column beside it whose roles differ: only then does the heading tell the lives apart.
  if (!tableColumns.some((c) => { const other = rolesNamed(c); return !!other && key(other) !== key(own); })) return null;
  const fits = role === "dependant" ? own.has("dependant") || own.has("spouse") || own.has("child") : own.has(role);
  if (fits) return null;
  return `printed in the "${(column ?? "").trim()}" column; this document names the person as ${role === "member" ? "the employee or member" : role === "dependant" ? "a dependant" : `a ${role}`}`;
}

/** Whether a role column is for a person with this printed role, to give its row to them. A person with no printed role fits
 * no column (which class of life they are is not known, so no class's figure is theirs), and a dependant whose kind the
 * document does not say fits only a column for dependants, never a "Spouse" or a "Child" column alone. */
export function roleFitsColumn(column: string | null, role: Role | null | undefined): boolean {
  const own = rolesNamed(column);
  if (!own || !role) return false;
  return own.has(role);
}

/** Whether a column heading names one class of insured life: role words only, and never the member together with a
 * dependant ("Employee & Spouse", "Employee + Children" are tiers of cover, not classes of life). */
const classColumn = (column: string | null) => { const r = rolesNamed(column); return !!r && !(r.has("member") && r.size > 1); };

/** Whether a table's columns are all classes of insured life, set against each other: every column heading the table
 * prints names one class (classColumn), and at least two differ. One column of any other kind ("Child (under 19)", "Plan A",
 * "Employee & Spouse") makes it a table of tiers or plans, whose figures are given to no class (TE2 on #1009). */
export function classTable(tableColumns: (string | null)[]): boolean {
  const heads = tableColumns.filter((c): c is string => !!c && !!c.trim());
  if (!heads.length || !heads.every(classColumn)) return false;
  return new Set(heads.map((c) => [...rolesNamed(c)!].sort().join("|"))).size >= 2;
}
