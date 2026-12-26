import type { PolicyExtraction } from "@/lib/ai/extract-policy";
import { opensExample, printedOnlyInExamples } from "@/lib/documents/in-example";

/** A person a policy only tells a story about: "Example: Mr X is insured for S$250,000 and dies in year 3". The reading is
 * shown whole pages of wording beside the schedule, and a name and a sum copied from such a story are printed in the
 * document, so the checks for printed facts let them through (Critic, 25 Dec). Pure.
 *
 * Fails toward keeping: a person is left out only where every line that prints the name is inside an example
 * (lib/documents/in-example: a finished sentence, a heading, a list item or a table row ends it), no line prints it beside a
 * label ("Life assured: ..."), and someone else the reading names stays. A list of real people under a sentence that begins
 * "For example" is a list of real people (Test engineer). */
const LABEL = /\b(?:insured|assured|policy\s?(?:holder|owner)|proposer|owner|member|employee|spouse|child|name|applicant)s?\b[^:\t]{0,30}(?::|\t)/i;
const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

function onlyInExamples(name: string, pages: readonly { text: string }[]): boolean {
  const wanted = " " + plain(name) + " ";
  if (wanted.trim().length < 4) return false;
  const prints = (line: string) => (" " + plain(line) + " ").includes(wanted);
  if (pages.some((page) => page.text.split("\n").some((line) => prints(line) && LABEL.test(line) && !opensExample(line)))) return false;
  return printedOnlyInExamples(pages, prints);
}

/** The reading without the people of its examples. */
export function withoutExamplePeople(e: PolicyExtraction, pages: readonly { text: string }[]): PolicyExtraction {
  if (e.documentRole === "policy_illustration" || e.insuredPeople.length < 2) return e;
  const real = e.insuredPeople.filter((p) => !onlyInExamples(p.name, pages));
  return real.length && real.length < e.insuredPeople.length ? { ...e, insuredPeople: real } : e;
}
