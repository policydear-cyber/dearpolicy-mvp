/**
 * The covers whose schedule stops short of its own page count ("Page 1 of 4" with only page 1 uploaded). Home and Documents
 * said so; Coverage listed the cover as if that were all of it (TE2 round 170). Pages of the same policy uploaded as separate
 * files are counted together. Only what the pages print about themselves is read, never what the others may hold.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { OF_SEP, PAGE_END, PAGE_WORD } from "@/lib/documents/page-of";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer } from "@/lib/policies/lapse-warning";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import { onlyPagesOnFile, partialCopy } from "@/lib/policies/premium-page-missing";

/** Papers about a policy that count their own pages: a statement's "Page 2 of 2" is no page of the schedule. */
const NOT_ITS_PAGES = [...NO_COVER_READING_ROLES, "claim_receipt", "claim_form", "insurer_letter", "policy_wording", "product_summary", "scheme_terms"];
type Cover = { coverKey: string; riderOf?: string | null; source: { documentId: string } };
type Mark = { policy_id: string; policy_number: string | null; insurer: string | null; person: string | null; page_number: number; text: string };

/** The pages that say they are "Page x of" this many. */
const PAGE_OF = new RegExp(String.raw`\b${PAGE_WORD}\s+(\d{1,3})${OF_SEP}(\d{1,3})\b${PAGE_END}`, "gi");
const pagesCounted = (pages: readonly Mark[], total: number) => pages.flatMap((p) => [...p.text.matchAll(PAGE_OF)].filter((m) => Number(m[2]) === total && Number(m[1]) >= 1 && Number(m[1]) <= total).map((m) => Number(m[1])));

/** One line for each cover's document that stops short, by document. Pure. */
export function shortDocuments(ids: readonly string[], marks: readonly Mark[]): Map<string, string> {
  const out = new Map<string, string>(), pagesOf = new Map<string, Mark[]>();
  for (const m of marks) pagesOf.set(m.policy_id, [...(pagesOf.get(m.policy_id) ?? []), m]);
  for (const id of new Set(ids)) {
    const own = pagesOf.get(id), part = own ? partialCopy(own) : null;
    if (!own || !part) continue;
    const number = normalizedIdentifier(own[0].policy_number);
    // Other files of the same policy, insurer and person that count the same number of pages may be the rest of it, or all of it.
    const others = !number ? [] : [...pagesOf].filter(([o, [first]]) => o !== id && normalizedIdentifier(first.policy_number) === number && maybeSameInsurer(own[0].insurer, first.insurer)
      && (!own[0].person || !first.person || own[0].person === first.person)).flatMap(([, pages]) => pagesCounted(pages, part.total));
    const have = [...new Set([...part.have, ...others])].sort((a, b) => a - b);
    if (have.length >= part.total) continue;
    const said = onlyPagesOnFile({ have, total: part.total });
    out.set(id, `${said[0].toUpperCase()}${said.slice(1)}. The rest may print more cover or conditions.`);
  }
  return out;
}

/** Every page's own "Page x of N" words, for these documents or, with `others`, for the household's other numbered ones. */
async function pageMarks(accountId: string, ids: readonly string[], others: boolean): Promise<Mark[]> {
  return (await query<Mark>(
    `SELECT g.policy_id::text AS policy_id,p.policy_number,p.insurer,p.family_member_id::text AS person,g.page_number,
            array_to_string(ARRAY(SELECT 'Page '||m[1]||' of '||m[2] FROM regexp_matches(g.text,'\\m${PAGE_WORD}\\s+(\\d{1,3})${OF_SEP}(\\d{1,3})${PAGE_END}','gi') AS m),E'\\n') AS text
       FROM policy_pages g JOIN policies p ON p.id=g.policy_id AND p.account_id=g.account_id
      WHERE g.account_id=$1 AND ${activePredicate("p")} AND ${others ? "p.id <> ALL($2::uuid[]) AND p.policy_number IS NOT NULL AND COALESCE(p.document_role,'') <> ALL($3::text[])" : "p.id = ANY($2::uuid[])"}
      ORDER BY g.policy_id,g.page_number`, others ? [accountId, ids, NOT_ITS_PAGES] : [accountId, ids])).rows;
}

/** The line for each person's covers, by person and cover key: once for each document, on its own card first. */
export async function pagesOnFileNotes(accountId: string, people: readonly { id: string; covers: readonly Cover[] }[]): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>(), ids = [...new Set(people.flatMap((p) => p.covers.map((c) => c.source.documentId)))];
  if (!ids.length) return out;
  const own = await pageMarks(accountId, ids, false);
  if (!shortDocuments(ids, own).size) return out;
  const short = shortDocuments(ids, [...own, ...await pageMarks(accountId, ids, true)]);
  for (const p of people) {
    const notes = new Map<string, string>(), said = new Set<string>();
    // On the policy's own card where the document has one, not a rider's.
    for (const c of [...p.covers].sort((a, b) => Number(!!a.riderOf) - Number(!!b.riderOf))) {
      const id = c.source.documentId;
      if (said.has(id) || !short.has(id)) continue;
      said.add(id); notes.set(c.coverKey, short.get(id)!);
    }
    if (notes.size) out.set(p.id, notes);
  }
  return out;
}
