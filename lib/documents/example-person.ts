import type { PolicyExtraction } from "@/lib/ai/extract-policy";

/** A person a policy only tells a story about: "Example: Tan Ah Kow is insured for S$250,000 and dies in year 3". The reading
 * is shown whole pages of wording beside the schedule, and a name and a sum copied from such a story are printed in the
 * document, so the checks for printed facts let them through (Critic, 25 Dec). Pure.
 *
 * Fails toward keeping: a person is left out only where, on every page that prints the name, it is first printed in or right
 * under an example, never beside a label ("Life assured: ..."), and someone else the reading names is printed outside one. */
const OPENS = /^\W*(?:\d{1,2}[.)]\s*)?(?:(?:for\s+)?example|for\s+instance|case\s+stud(?:y|ies)|(?:sample\s+)?scenario|illustration|illustrative\s+example|worked\s+example)s?\b\s*(?:\d{1,2}|[a-z])?\s*(?:$|[:.,\u2013\u2014-])/i;
const LABEL = /\b(?:insured|assured|policy\s?(?:holder|owner)|proposer|owner|member|employee|spouse|child|name|applicant)s?\b[^:\t]{0,30}(?::|\t)/i;
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function onlyInExamples(name: string, pages: readonly { text: string }[]): boolean {
  const wanted = " " + plain(name) + " ";
  if (wanted.trim().length < 4) return false;
  let printed = false;
  for (const page of pages) {
    const lines = page.text.split("\n").filter((l) => l.trim());
    const at = lines.findIndex((l) => (" " + plain(l) + " ").includes(wanted));
    if (at < 0) continue;
    printed = true;
    if (LABEL.test(lines[at]) || !lines.slice(Math.max(0, at - 3), at + 1).some((l) => OPENS.test(l))) return false;
  }
  return printed;
}

/** The reading without the people of its examples. */
export function withoutExamplePeople(e: PolicyExtraction, pages: readonly { text: string }[]): PolicyExtraction {
  if (e.documentRole === "policy_illustration" || e.insuredPeople.length < 2) return e;
  const real = e.insuredPeople.filter((p) => !onlyInExamples(p.name, pages));
  return real.length && real.length < e.insuredPeople.length ? { ...e, insuredPeople: real } : e;
}
