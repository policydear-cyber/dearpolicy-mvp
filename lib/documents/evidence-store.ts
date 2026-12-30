/**
 * Writes the evidence columns (see ./evidence.ts) for a document's stored
 * rows, and marks contradictions between rows that should agree.
 *
 * Every function here is a pass over rows that were just written for ONE
 * document; each recomputes from scratch, so running it again (a retried or
 * resumed job) gives the same result and never duplicates anything.
 */
import { differentPeople, insuredOf, insuredPeopleSql, namedOnlyIn } from "@/lib/policies/insured-names";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { benefitRowsFromText } from "@/lib/documents/layout";
import { ensureEvidenceSchema, evidenceFor, locatePassage, type ExtractionMethod, methodFor, verifyPassage } from "@/lib/documents/evidence";
import { inlinePercentageLimit, parseBenefitValue } from "@/lib/policies/benefit-rows";
import { typedBenefitAnnotationGate } from "@/lib/documents/typed-monetary-proof";
import { singleNativeScheduleSpan } from "@/lib/documents/single-native-schedule-evidence";

export type EvidencePage = { page_number: number; text: string; extraction_method?: string | null };

export function evidenceKey(benefitName: string, sourcePage: number | null | undefined, quote: string | null | undefined) {
  return [benefitName.toLowerCase().replace(/[^a-z0-9]/g, ""), sourcePage ?? "", String(quote ?? "").replace(/\s+/g, " ").trim().toLowerCase()].join("|");
}

/** Whether a quote is exactly one of the page's parsed table rows. */
function isTableRow(pageText: string, quote: string) {
  const wanted = quote.replace(/\s+/g, " ").trim().toLowerCase();
  return benefitRowsFromText(pageText).some((row) => row.line.replace(/\s+/g, " ").trim().toLowerCase() === wanted);
}

/** A percentage read from a heading ("Schedule of Indemnities (% of Sum
 * Insured)") is only as good as that heading: it must be printed on the page
 * above the row. */
function basisHeadingAbove(pageText: string, start: number) {
  const above = pageText.slice(0, start);
  return /%\s*of\s*(?:the\s+)?(?:sum\s+(?:insured|assured)|insured\s+amount|principal\s+sum|benefit\s+amount|[A-Z]{0,3}\$\s?[\d,]+|[A-Z]{3}\s?[\d,]+)/i.test(above);
}

/**
 * The generic passage checker may find the percentage or its base amount in
 * a printed formula. A fixed benefit must be the result, not either operand.
 * Check the entire source row, not a quote cut off before the qualifier.
 * null means no inline percentage row was found; callers keep the old check.
 */
export function inlineFixedEvidenceAgrees(pageText:string,quote:string|null,name:string,value:number|null,currency:string|null):boolean|null{
  const span=locatePassage(pageText,quote);
  if(!span)return null;
  const from=pageText.lastIndexOf("\n",span.start-1)+1;
  const after=pageText.indexOf("\n",span.end);
  const full=pageText.slice(from,after<0?pageText.length:after).trim();
  if(!/\d\s*%\s*of\b/i.test(full))return null;
  const key=(s:string)=>s.replace(/\s+/g," ").trim().toLowerCase();
  if(!quote||key(full)!==key(quote)||full.includes("\n")||
     pageText.split(/\r?\n/).filter(line=>key(line)===key(full)).length!==1)return false;
  // A neighbouring qualifier may alter the printed calculation. Only a
  // small, explicit class of independently named benefit rows is sufficient
  // to distinguish a sibling from a cap or an unknown continuation.
  const sibling=(line:string)=>{
    const [label,amount,...rest]=line.split("\t").map(s=>s.trim());
    if(rest.length||!label||!amount)return false;
    const named=/^(?:fracture of (?:the )?(?:arm|leg|wrist|elbow|rib|ribs|hip|skull|spine|ankle|hand|foot)|loss of (?:the )?(?:speech|sight|hearing|arm|leg|hand|foot|limb|eye)|death|accidental death|permanent total disability|permanent partial disability)$/i;
    return named.test(label)&&parseBenefitValue(amount)!=null&&!verifyPassage({passage:label,name});
  };
  const previous=from===0?"":pageText.slice(0,from).split(/\r?\n/).reverse().find(line=>line.trim())?.trim()??"";
  const next=after<0?"":pageText.slice(after+1).split(/\r?\n/).find(line=>line.trim())?.trim()??"";
  const footer=/^Page\s+\d+(?:\s+of\s+\d+)?$/i;
  const heading=/^(?:Schedule of Benefits|Benefits Schedule|Table of Benefits)$/i;
  if(previous&&!heading.test(previous)&&!footer.test(previous)&&!sibling(previous))return false;
  if(next&&!footer.test(next)&&!sibling(next))return false;
  const cells=full.split("\t").map(s=>s.trim());
  if(cells.length!==2||!cells[0]||!cells[1]||!verifyPassage({passage:cells[0],name}))return false;
  const cell=cells[1];
  let rule=inlinePercentageLimit(cell);
  // Both a printed result and its calculation are present: they must agree.
  if(!rule){
    const expression=cell.match(/^(.+?)\s*\((\d[\d,.]*\s*%\s*of\b[^()]*)\)$/i);
    if(!expression)return false;
    const printed=parseBenefitValue(expression[1]),computed=inlinePercentageLimit(expression[2]);
    if(!printed||printed.kind!=="fixed"||printed.period||printed.basis!=="the amount printed in the schedule"||
       !computed||printed.value!==computed.value||printed.currency!==computed.currency)return false;
    rule=computed;
  }
  return value!=null&&Number.isFinite(value)&&rule.value===value&&rule.currency===currency;
}

type BenefitRow = { id: string; benefit_name: string; source_page: number | null; quote: string | null; formula_kind: string;
  formula_value: string | null; currency: string | null; basis_inferred: boolean | null; reviewed_at: string | null;
  row_kind:string|null;tier:string|null;conditions:unknown;offset_days:number|null;maximum_days:number|null;
  document_hash:string|null;stored_page_text:string|null;stored_method:string|null };

/** Span, method and code verification for every benefit row of a document. */
export async function annotateBenefitEvidence(accountId: string, policyId: string, pages: EvidencePage[], methods: Map<string, ExtractionMethod> = new Map()) {
  await ensureEvidenceSchema();
  const byPage = new Map(pages.map((p) => [p.page_number, p]));
  const rows = (await query<BenefitRow>(
    `SELECT b.id,b.benefit_name,b.source_page,b.quote,b.formula_kind,b.formula_value::text,b.currency,b.basis_inferred,b.reviewed_at::text,
      to_jsonb(b)->>'row_kind' AS row_kind,to_jsonb(b)->>'tier' AS tier,b.conditions,b.offset_days,b.maximum_days,
      p.file_hash AS document_hash,pg.text AS stored_page_text,to_jsonb(pg)->>'extraction_method' AS stored_method
      FROM policy_benefits b LEFT JOIN policies p ON p.id=b.policy_id AND p.account_id=b.account_id AND ${activePredicate("p")} AND p.superseded_at IS NULL
      LEFT JOIN policy_pages pg ON pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number=b.source_page
      WHERE b.account_id=$1 AND b.policy_id=$2`,
    [accountId, policyId])).rows;
  for (const row of rows) {
    const page = row.source_page != null ? byPage.get(row.source_page) : undefined;
    const text = page?.text ?? "";
    const value = row.formula_value == null ? null : Number(row.formula_value);
    const money = ["fixed", "expense_cap", "daily"].includes(row.formula_kind);
    const evidence = evidenceFor({ pageText: text, quote: row.quote, name: row.benefit_name,
      amount: row.formula_kind === "none" ? null : value, amountKind: row.formula_kind === "sum_insured" ? "fraction" : money ? "money" : null,
      currency: row.currency });
    const inlineAgrees = row.formula_kind === "fixed" ? inlineFixedEvidenceAgrees(text,row.quote,row.benefit_name,value,row.currency) : null;
    const verified = evidence.verified && inlineAgrees !== false && (!row.basis_inferred || (evidence.start != null && basisHeadingAbove(text, evidence.start)));
    const typedInput={name:row.benefit_name,quote:row.quote,kind:row.formula_kind,value,currency:row.currency,
      basisInferred:row.basis_inferred===true,rowKind:row.row_kind,tier:row.tier,reviewed:!!row.reviewed_at,
      conditions:row.conditions,offsetDays:row.offset_days,maximumDays:row.maximum_days};
    const typed=page?.extraction_method==="native"||row.stored_method==="native"
      ? typedBenefitAnnotationGate(text,typedInput)??typedBenefitAnnotationGate(row.stored_page_text??"",typedInput)
      : null;
    const method: ExtractionMethod = row.reviewed_at ? "manual"
      : methods.get(evidenceKey(row.benefit_name, row.source_page, row.quote))
        ?? methodFor(row.quote && text && isTableRow(text, row.quote) ? "table" : "model", page?.extraction_method);
    if(typed){
      // Require old affirmative evidence AND exact typed role/span AND the
      // statement-visible persisted native page/hash. When a typed probe is
      // identified, a stale/missing page is a no-op. This is not a cross-table
      // lifecycle lock; other geometry retains its existing verification path.
      if(!row.document_hash?.trim()||row.stored_method!=="native"||page?.extraction_method!=="native"||row.stored_page_text!==text)continue;
      const agrees=verified&&typed.verified&&typed.span?.start===evidence.start&&typed.span?.end===evidence.end;
      await query(
        `UPDATE policy_benefits b SET source_text_start=$3,source_text_end=$4,extraction_method=$5,
          passage_verified=$6
          WHERE b.account_id=$1 AND b.id=$2 AND b.policy_id=$7 AND b.reviewed_at IS NULL
          AND EXISTS (SELECT 1 FROM policies p JOIN policy_pages pg ON pg.policy_id=p.id AND pg.account_id=p.account_id
            WHERE p.account_id=b.account_id AND p.id=b.policy_id AND ${activePredicate("p")} AND p.superseded_at IS NULL
            AND p.file_hash=$8 AND pg.page_number=b.source_page AND pg.text=$9 AND to_jsonb(pg)->>'extraction_method'='native')
          AND b.source_page IS NOT DISTINCT FROM $10 AND b.quote IS NOT DISTINCT FROM $11 AND b.formula_kind=$12
          AND b.formula_value IS NOT DISTINCT FROM $13::numeric AND b.currency IS NOT DISTINCT FROM $14
          AND b.basis_inferred IS NOT DISTINCT FROM $15 AND b.conditions IS NOT DISTINCT FROM $16::jsonb
          AND (to_jsonb(b)->>'tier') IS NOT DISTINCT FROM $17 AND (to_jsonb(b)->>'row_kind') IS NOT DISTINCT FROM $18
          AND b.offset_days IS NOT DISTINCT FROM $19 AND b.maximum_days IS NOT DISTINCT FROM $20 AND b.benefit_name IS NOT DISTINCT FROM $21`,
        [accountId,row.id,evidence.start,evidence.end,method,agrees,policyId,row.document_hash,row.stored_page_text,
          row.source_page,row.quote,row.formula_kind,row.formula_value,row.currency,row.basis_inferred,JSON.stringify(row.conditions),
          row.tier,row.row_kind,row.offset_days,row.maximum_days,row.benefit_name]);
    }else await query(
      `UPDATE policy_benefits SET source_text_start=$3,source_text_end=$4,extraction_method=$5,passage_verified=$6 WHERE account_id=$1 AND id=$2`,
      [accountId, row.id, evidence.start, evidence.end, method, verified]);
  }
  return rows.length;
}

/** Span, method and verification for a document's coverage rows. The name
 * checked is the insured person's name as printed. */
export async function annotateCoverageEvidence(accountId: string, policyId: string, pages: EvidencePage[], printedNames: Map<string, string>, singleSchedule?: { memberId: string; name: string; contractNumber: string }) {
  await ensureEvidenceSchema();
  const byPage = new Map(pages.map((p) => [p.page_number, p]));
  const rows = (await query<{ id: string; family_member_id: string; category: string; amount: string | null; currency: string | null; source_page: number | null; evidence_text: string | null; evidence_verified: boolean | null; confirmed: boolean | null }>(
    `SELECT id,family_member_id,category,amount::text,currency,source_page,evidence_text,evidence_verified,confirmed FROM policy_coverages WHERE account_id=$1 AND policy_id=$2`, [accountId, policyId])).rows;
  for (const row of rows) {
    const page = row.source_page != null ? byPage.get(row.source_page) : undefined;
    let evidence = evidenceFor({ pageText: page?.text, quote: row.evidence_text, name: printedNames.get(row.family_member_id) ?? null,
      amount: row.amount == null ? null : Number(row.amount), amountKind: "money", currency: row.currency });
    if (!evidence.verified && singleSchedule?.memberId === row.family_member_id && printedNames.size === 1 &&
        printedNames.get(row.family_member_id) === singleSchedule.name && row.confirmed === true && row.evidence_verified === true &&
        page && row.amount != null && row.evidence_text) {
      const check = { amount: Number(row.amount), amountKind: "money" as const, currency: row.currency };
      const span = singleNativeScheduleSpan({ pages, sourcePage: row.source_page, quote: row.evidence_text,
        name: singleSchedule.name, contractNumber: singleSchedule.contractNumber, category: row.category, amount: check.amount, currency: row.currency });
      if (span && verifyPassage({ ...check, passage: row.evidence_text }) &&
          verifyPassage({ ...check, passage: page.text.slice(span.start, span.end), name: singleSchedule.name })) {
        evidence = { ...span, verified: true };
      }
    }
    await query(`UPDATE policy_coverages SET source_text_start=$3,source_text_end=$4,extraction_method=$5,passage_verified=$6 WHERE account_id=$1 AND id=$2`,
      [accountId, row.id, evidence.start, evidence.end, methodFor("model", page?.extraction_method), evidence.verified]);
  }
  return rows.length;
}

/** Span, method and verification for a document's coverage-ledger rows. A
 * row seeded from a benefit row inherits that row's method and any conflict. */
export async function annotateLedgerEvidence(accountId: string, policyId: string) {
  await ensureEvidenceSchema();
  const exists = (await query<{ t: string | null }>("SELECT to_regclass('public.coverage_rules')::text AS t")).rows[0]?.t;
  if (!exists) return 0;
  const pages = (await query<EvidencePage>(
    `SELECT page_number,text,to_jsonb(pg)->>'extraction_method' AS extraction_method FROM policy_pages pg WHERE account_id=$1 AND policy_id=$2`, [accountId, policyId])).rows;
  const byPage = new Map(pages.map((p) => [p.page_number, p]));
  const benefits = (await query<{ source_page: number | null; quote: string | null; extraction_method: string | null; conflict_note: string | null }>(
    `SELECT source_page,quote,to_jsonb(b)->>'extraction_method' AS extraction_method,to_jsonb(b)->>'conflict_note' AS conflict_note FROM policy_benefits b WHERE account_id=$1 AND policy_id=$2`,
    [accountId, policyId]).catch(() => ({ rows: [] as { source_page: number | null; quote: string | null; extraction_method: string | null; conflict_note: string | null }[] }))).rows;
  const rows = (await query<{ id: string; note: string | null; pays_kind: string; amount: string | null; currency: string | null; source_page: number | null; quote: string | null; seed_key: string | null; origin: string }>(
    `SELECT id,note,pays_kind,amount::text,currency,source_page,quote,seed_key,origin FROM coverage_rules WHERE account_id=$1 AND policy_id=$2`, [accountId, policyId])).rows;
  for (const row of rows) {
    if (row.origin === "person") {
      await query(`UPDATE coverage_rules SET extraction_method='manual' WHERE account_id=$1 AND id=$2`, [accountId, row.id]);
      continue;
    }
    const page = row.source_page != null ? byPage.get(row.source_page) : undefined;
    const kind = row.pays_kind === "percent_of_sum" ? "fraction" : row.pays_kind === "stated" ? null : "money";
    const evidence = evidenceFor({ pageText: page?.text, quote: row.quote, name: row.note,
      amount: kind && row.amount != null ? Number(row.amount) : null, amountKind: kind, currency: kind === "fraction" ? null : row.currency });
    const source = benefits.find((b) => b.source_page === row.source_page && String(b.quote ?? "").replace(/\s+/g, " ").trim() === String(row.quote ?? "").replace(/\s+/g, " ").trim());
    const method = (source?.extraction_method as ExtractionMethod | null) ?? methodFor(String(row.seed_key ?? "").startsWith("ai:") ? "model" : "table", page?.extraction_method);
    await query(`UPDATE coverage_rules SET source_text_start=$3,source_text_end=$4,extraction_method=$5,passage_verified=$6,conflict_note=COALESCE($7,conflict_note) WHERE account_id=$1 AND id=$2`,
      [accountId, row.id, evidence.start, evidence.end, method, evidence.verified, source?.conflict_note ?? null]);
  }
  return rows.length;
}

type GroupPolicy = { id: string; original_filename: string | null; current: boolean; doc_date: string | null; amends: boolean; role: string | null;
  policy_number: string | null; authority: number | null; created: string | null; people?: unknown };
/** The document plus every other document of the same plan in the household:
 * the same policy number, or the same insurer and product name. `amends` is
 * an endorsement, or a document whose own text says it amends or replaces
 * terms; `doc_date` its printed issue/effective date. */
async function planGroup(accountId: string, policyId: string): Promise<GroupPolicy[]> {
  return (await query<GroupPolicy>(
    `WITH me AS (SELECT id,policy_number,lower(insurer) AS ins,lower(product_name) AS prod FROM policies WHERE id=$2 AND account_id=$1 AND ${activePredicate()})
     SELECT p.id,p.original_filename,(p.lifecycle_state='active' AND p.superseded_at IS NULL) AS current,
            coalesce(to_jsonb(p)->>'document_date',p.effective_date::text) AS doc_date,p.document_role AS role,
            p.policy_number,(to_jsonb(p)->>'document_authority')::int AS authority,p.created_at::text AS created,${insuredPeopleSql("p")} AS people,
            (p.document_role='endorsement' OR EXISTS(SELECT 1 FROM policy_pages pg WHERE pg.account_id=p.account_id AND pg.policy_id=p.id
               AND pg.text ~* '(\\m(is|are|hereby|be)\\s+amended\\M|\\mamended\\s+(to|as\\s+follows)\\M|\\mreplaced\\s+(by|with)\\M|\\mendorsement\\s+no)')) AS amends
       FROM policies p,me
      WHERE p.account_id=$1 AND ${activePredicate("p")} AND (p.id=me.id
         OR (me.policy_number IS NOT NULL AND p.policy_number=me.policy_number)
         OR (me.ins IS NOT NULL AND me.prod IS NOT NULL AND lower(p.insurer)=me.ins AND lower(p.product_name)=me.prod))`,
    [accountId, policyId])).rows;
}

export type Statement = { id: string; policyId: string; signature: string; page: number | null; label: string };
export type StatementDoc = { date: string | null; amends: boolean; name: string | null };
export type Resolution = {
  /** Rows that contradict another row with no evidence of which is current. */
  conflicts: Map<string, Statement[]>;
  /** Older rows replaced by a later amendment: id -> the amending row. */
  amendedBy: Map<string, Statement>;
  /** Amending rows: id -> the older rows they replace. */
  replaces: Map<string, Statement[]>;
};
/** Decides, for statements of ONE benefit (or cover) across the pages and
 * current versions of one plan, which differences are genuine
 * contradictions and which are an amendment.
 *
 * A later endorsement or amendment of the same plan that states a different
 * value IS evidence of the current value: when every differing statement
 * comes from a document dated strictly before the latest amending document,
 * and that document states one value, the older statements are marked
 * replaced (both kept) and nothing is a conflict. Anything else -- no
 * amending document, an undated statement, two amendments of the same date,
 * an amendment that contradicts itself -- stays a conflict. Pure. */
export function resolveStatements(rows: Statement[], docs: Map<string, StatementDoc>): Resolution {
  const out: Resolution = { conflicts: new Map(), amendedBy: new Map(), replaces: new Map() };
  if (new Set(rows.map((r) => r.signature)).size < 2) return out;
  const amenders = [...new Set(rows.map((r) => r.policyId))]
    .filter((id) => docs.get(id)?.amends && docs.get(id)?.date)
    .sort((a, b) => String(docs.get(b)!.date).localeCompare(String(docs.get(a)!.date)));
  const latest = amenders[0];
  const tie = latest && amenders[1] && docs.get(amenders[1])!.date === docs.get(latest)!.date;
  if (latest && !tie) {
    const latestRows = rows.filter((r) => r.policyId === latest);
    const signatures = new Set(latestRows.map((r) => r.signature));
    const latestDate = String(docs.get(latest)!.date);
    const differing = rows.filter((r) => !signatures.has(r.signature));
    const resolvable = signatures.size === 1 && differing.every((r) => r.policyId !== latest && docs.get(r.policyId)?.date && String(docs.get(r.policyId)!.date) < latestDate);
    if (resolvable) {
      for (const r of differing) out.amendedBy.set(r.id, latestRows[0]);
      for (const r of latestRows) out.replaces.set(r.id, differing);
      return out;
    }
  }
  for (const row of rows) out.conflicts.set(row.id, rows.filter((o) => o.signature !== row.signature));
  return out;
}

function describe(kind: string, value: number | null, currency: string | null) {
  if (value == null) return "no amount";
  if (kind === "sum_insured") return Math.round(value * 10000) / 100 + "% of the sum insured";
  const amount = value.toLocaleString("en-SG", { maximumFractionDigits: 2 });
  return (currency ? currency + " " : "") + amount + (kind === "daily" ? " a day" : kind === "expense_cap" ? " (limit)" : "");
}
function where(policy: GroupPolicy | undefined, page: number | null, sameDocument: boolean) {
  const at = page != null ? "page " + page : "an unrecorded page";
  return sameDocument ? at + " of this document" : at + " of " + (policy?.original_filename ?? "another version of this plan");
}

/** Which papers of a plan are compared with each other: those naming a person in common, however many papers join them. A
 * paper naming nobody may be anybody's, and is compared with every set. */
function peopleSets(group: GroupPolicy[]): Map<string, number[]> {
  const set = new Map<string, number>(), named = group.filter((g) => insuredOf(g.people).length);
  named.forEach((g, i) => {
    set.set(g.id, i);
    for (const other of named.slice(0, i)) if (!differentPeople(insuredOf(g.people), insuredOf(other.people))) {
      const from = set.get(other.id)!; for (const [id, n] of set) if (n === from) set.set(id, i);
    }
  });
  const all = [...new Set(set.values())];
  return new Map(group.map((g) => [g.id, set.has(g.id) ? [set.get(g.id)!] : all.length ? all : [0]]));
}

/** The same policy uploaded as two different files (a re-download, a copy
 * sent by the agent) is one set of rows, not two. Among current documents of
 * one plan that carry the SAME policy number, the most authoritative document
 * (then the latest dated, then the first uploaded) keeps its rows; a row of
 * another of those documents that states exactly what a kept row states
 * (name, tier, kind, value, currency) is marked duplicate_of_policy_id and is
 * no longer listed or used. Nothing is deleted, and a row the other document
 * states differently stays (and is compared as usual). Documents of the same
 * product for different policy numbers -- two people's certificates -- are
 * never merged, and nor are two people's papers under one number. Recomputed from scratch; returns the rows marked. */
async function markDuplicates(accountId: string, group: GroupPolicy[]) {
  const docs = group.filter((g) => g.current && g.policy_number);
  if (docs.length < 2) return 0;
  const rank = [...docs].sort((a, b) => (Number(b.authority ?? 0) - Number(a.authority ?? 0))
    || String(b.doc_date ?? "").localeCompare(String(a.doc_date ?? ""))
    || String(a.created ?? "").localeCompare(String(b.created ?? "")) || a.id.localeCompare(b.id));
  const rows = (await query<{ id: string; policy_id: string; benefit_name: string; tier: string | null; row_kind: string | null; formula_kind: string; formula_value: string | null; currency: string | null; reviewed: boolean }>(
    `SELECT id,policy_id,benefit_name,tier,row_kind,formula_kind,formula_value::text,currency,reviewed_at IS NOT NULL AS reviewed FROM policy_benefits WHERE account_id=$1 AND policy_id=ANY($2::uuid[])`,
    [accountId, docs.map((d) => d.id)])).rows;
  const sig = (r: (typeof rows)[number]) => [r.benefit_name.toLowerCase().replace(/[^a-z0-9]/g, ""), (r.tier ?? "").toLowerCase(), r.row_kind ?? "", r.formula_kind, r.formula_value == null ? "" : Number(r.formula_value), r.currency ?? ""].join("|");
  let marked = 0;
  const byNumber = new Map<string, GroupPolicy[]>();
  for (const d of rank) byNumber.set(d.policy_number!.toUpperCase(), [...(byNumber.get(d.policy_number!.toUpperCase()) ?? []), d]);
  for (const same of byNumber.values()) {
    if (same.length < 2) continue;
    const kept = new Map<string, GroupPolicy[]>();
    for (const doc of same) {
      for (const row of rows.filter((r) => r.policy_id === doc.id)) {
        // Two people's papers under one number each keep their rows (lib/policies/insured-names.ts; TE2 round 194).
        const keepers = kept.get(sig(row)) ?? [], keeper = keepers.find((k) => !namedOnlyIn(insuredOf(doc.people), insuredOf(k.people)).length)?.id;
        if (keeper && keeper !== doc.id && !row.reviewed) {
          await query(`UPDATE policy_benefits SET duplicate_of_policy_id=$3 WHERE account_id=$1 AND id=$2`, [accountId, row.id, keeper]);
          marked++;
        } else if (!keeper) kept.set(sig(row), [...keepers, doc]);
      }
    }
  }
  return marked;
}

/** The amounts a document states, one entry per benefit or cover: its key (benefits: the whole name in any script,
 * ignoring case and spacing, with tier, row kind and kind; covers: the person, category and tier), the set of amounts
 * stated under that key, and the set of currencies printed with them. A benefit printed twice under one key (two wards'
 * room rates) is one entry with both amounts, never two figures paired across. Rows marked a duplicate of a third
 * document are left out ($3 is the document they may be a duplicate of). */
const STATED = (doc: string, partner: string) => `
  SELECT 'b|'||regexp_replace(lower(trim(benefit_name)),'\\s+',' ','g')||'|'||coalesce(lower(trim(tier)),'')||'|'||coalesce(row_kind,'benefit')||'|'||formula_kind AS k,
         array_agg(DISTINCT formula_value ORDER BY formula_value) AS amounts,
         array_remove(array_agg(DISTINCT upper(currency) ORDER BY upper(currency)),NULL) AS currencies
    FROM policy_benefits WHERE account_id=$1 AND policy_id=${doc} AND formula_kind<>'none' AND formula_value IS NOT NULL
     AND (duplicate_of_policy_id IS NULL OR duplicate_of_policy_id=${partner}) GROUP BY 1
  UNION ALL
  SELECT 'c|'||family_member_id::text||'|'||regexp_replace(lower(trim(category)),'\\s+',' ','g')||'|'||coalesce(lower(trim(tier)),''),
         array_agg(DISTINCT amount ORDER BY amount), array_remove(array_agg(DISTINCT upper(currency) ORDER BY upper(currency)),NULL)
    FROM policy_coverages WHERE account_id=$1 AND policy_id=${doc} AND amount IS NOT NULL
     AND (duplicate_of_policy_id IS NULL OR duplicate_of_policy_id=${partner}) GROUP BY 1`;

/** Whether two documents are proven to state the same amounts: at least one benefit or cover is stated with amounts in
 * BOTH, and every one stated in both has the same set of amounts (and the same currencies wherever both print one).
 * Proof of sameness, never the absence of a difference: a document whose amounts were not read (a reading cut short,
 * figures withheld from unchecked pages) proves nothing, so it is never filed as a copy of another (Critic #325 M1).
 * A benefit or cover only one states is neither proof nor difference, so a photo that read fewer figures is still a
 * copy when what it read agrees. Covers are compared per person (TE #325: two people's covers on one schedule). */
export async function provesSameAmounts(accountId: string, policyId: string, otherId: string): Promise<boolean> {
  const result = await query<{ n: number; differ: number }>(
    `WITH a AS (${STATED("$2", "$3")}), b AS (${STATED("$3", "$2")})
     SELECT count(*)::int AS n,
            count(*) FILTER (WHERE a.amounts<>b.amounts OR (cardinality(a.currencies)>0 AND cardinality(b.currencies)>0 AND a.currencies<>b.currencies))::int AS differ
       FROM a JOIN b ON b.k=a.k`,
    [accountId, policyId, otherId]);
  const row = result.rows[0];
  return !!row && row.n > 0 && row.differ === 0;
}

/** Whether `setAsideId` may be filed as a copy of `keptId`: the two are proven to state the same amounts, and the one set
 * aside states no benefit or cover with an amount that the kept one does not state (a rider added on reissue is never
 * hidden behind the schedule without it; Critic #325 M2). A photo that read fewer figures than the kept PDF still
 * qualifies: what it states is a subset. Nor may it name an insured person the kept one does not: equal amounts under one
 * number are also two people's own certificates (TE2 round 194). */
export async function isCopyOf(accountId: string, setAsideId: string, keptId: string): Promise<boolean> {
  const people = new Map((await query<{ id: string; people: unknown }>(
    `SELECT p.id::text AS id,${insuredPeopleSql("p")} AS people FROM policies p WHERE p.account_id=$1 AND p.id=ANY($2::uuid[]) AND ${activePredicate("p")}`,
    [accountId, [setAsideId, keptId]])).rows.map((r) => [r.id, insuredOf(r.people)]));
  if (namedOnlyIn(people.get(setAsideId) ?? [], people.get(keptId) ?? []).length) return false;
  if (!(await provesSameAmounts(accountId, setAsideId, keptId))) return false;
  const extra = await query<{ extra: boolean }>(
    `WITH a AS (${STATED("$2", "$3")}), b AS (${STATED("$3", "$2")})
     SELECT EXISTS(SELECT 1 FROM a WHERE NOT EXISTS(SELECT 1 FROM b WHERE b.k=a.k)) AS extra`,
    [accountId, setAsideId, keptId]);
  return !extra.rows[0]?.extra;
}

/** Contradictory amounts or currencies for the same benefit -- two pages of
 * one document, or two current versions of the same plan -- are never
 * silently collapsed: every row involved is kept and carries a
 * conflict_note naming the other statement(s). An answer that would have to
 * choose between them has the evidence it needs to withhold.
 *
 * The exception is evidence of which one is current: a later endorsement or
 * amendment of the same plan (see resolveStatements). Then the older row is
 * marked amended_by_policy_id (not current, still kept) with an
 * amendment_note, the amending row notes what it replaced, and neither is a
 * conflict. Superseded or deleted versions are not in conflict with the
 * current one; their notes are cleared. Recomputed from scratch each time. */
export async function markConflicts(accountId: string, policyId: string) {
  await ensureEvidenceSchema();
  const group = await planGroup(accountId, policyId);
  if (!group.length) return 0;
  const ids = group.map((g) => g.id);
  const current = group.filter((g) => g.current).map((g) => g.id);
  const byId = new Map(group.map((g) => [g.id, g]));
  const docs = new Map<string, StatementDoc>(group.map((g) => [g.id, { date: g.doc_date, amends: !!g.amends, name: g.original_filename }]));
  // Two people's papers never contradict each other: a statement is compared among the papers of one set of people.
  const sets = peopleSets(group);
  let marked = 0;
  const dated = (id: string) => docs.get(id)?.date ? ", effective " + docs.get(id)!.date : "";

  async function resolve(table: "policy_benefits" | "policy_coverages" | "coverage_rules", groups: Iterable<Statement[]>, subject: string) {
    for (const rows of groups) {
      const result = resolveStatements(rows, docs);
      for (const row of rows) {
        const conflicting = result.conflicts.get(row.id);
        const amender = result.amendedBy.get(row.id);
        const replaced = result.replaces.get(row.id);
        let conflictNote: string | null = null, amendedBy: string | null = null, amendmentNote: string | null = null;
        if (conflicting?.length) {
          conflictNote = "Conflicting statements for this " + subject + ": this row says " + row.label + " ("
            + where(byId.get(row.policyId), row.page, true).replace(" of this document", "") + "), but "
            + conflicting.slice(0, 3).map((o) => where(byId.get(o.policyId), o.page, o.policyId === row.policyId) + " states " + o.label).join("; ") + ".";
        }
        if (amender) {
          amendedBy = amender.policyId;
          amendmentNote = "Amended: " + where(byId.get(amender.policyId), amender.page, false) + dated(amender.policyId)
            + " changes this " + subject + " to " + amender.label + ". This row (" + row.label + ") is no longer current.";
        }
        if (replaced?.length) {
          amendmentNote = "This amendment" + dated(row.policyId) + " replaces " + replaced.slice(0, 3)
            .map((o) => o.label + " (" + where(byId.get(o.policyId), o.page, o.policyId === row.policyId) + ")").join("; ") + ".";
        }
        if (conflictNote || amendedBy || amendmentNote) {
          await query(`UPDATE ${table} SET conflict_note=$3,amended_by_policy_id=$4,amendment_note=$5 WHERE account_id=$1 AND id=$2`,
            [accountId, row.id, conflictNote, amendedBy, amendmentNote]);
          marked++;
        }
      }
    }
  }
  const grouped = <T>(items: T[], key: (item: T) => string | string[], statement: (item: T) => Statement) => {
    const map = new Map<string, Statement[]>();
    for (const item of items) for (const k of [key(item)].flat()) map.set(k, [...(map.get(k) ?? []), statement(item)]);
    return map.values();
  };

  // Benefits. A multi-column table states one value per tier or person class
  // ("Plan A" / "Plan B", "Adult" / "Child"): those are different statements,
  // never a contradiction. Typed schedule terms (a deductible, a co-insurance
  // percentage, a policy-year limit) are compared like any other stated value.
  await query(`UPDATE policy_benefits SET conflict_note=NULL,amended_by_policy_id=NULL,amendment_note=NULL,duplicate_of_policy_id=NULL WHERE account_id=$1 AND policy_id=ANY($2::uuid[])`, [accountId, ids]);
  const benefits = (await query<{ id: string; policy_id: string; benefit_name: string; formula_kind: string; formula_value: string | null; currency: string | null; source_page: number | null; tier: string | null; row_kind: string | null }>(
    `SELECT id,policy_id,benefit_name,formula_kind,formula_value::text,currency,source_page,tier,row_kind FROM policy_benefits
      WHERE account_id=$1 AND policy_id=ANY($2::uuid[]) AND (formula_kind<>'none' OR (formula_value IS NOT NULL AND coalesce(row_kind,'benefit')<>'benefit'))`, [accountId, current])).rows;
  const benefitSignature = (b: (typeof benefits)[number]) => [b.row_kind && b.row_kind !== "benefit" ? b.row_kind : b.formula_kind, b.formula_value == null ? "" : Number(b.formula_value), b.currency ?? ""].join("|");
  const benefitKey = (b: { benefit_name: string; tier: string | null }) => b.benefit_name.toLowerCase().replace(/[^a-z0-9]/g, "") + "|" + (b.tier ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  await resolve("policy_benefits", grouped(benefits, (b) => (sets.get(b.policy_id) ?? [0]).map((set) => benefitKey(b) + "|" + set), (b) => {
    const value = b.formula_value == null ? null : Number(b.formula_value);
    const kind = b.row_kind === "co_insurance" || b.row_kind === "pro_ration" ? "sum_insured" : b.formula_kind === "none" ? "fixed" : b.formula_kind;
    const label = (b.row_kind === "co_insurance" || b.row_kind === "pro_ration") && value != null ? Math.round(value * 10000) / 100 + "%" : describe(kind, value, b.currency);
    return { id: b.id, policyId: b.policy_id, page: b.source_page, signature: benefitSignature(b), label: (b.tier ? b.tier + ": " : "") + label };
  }), "benefit");
  marked += await markDuplicates(accountId, group);

  // Coverages: the same person's cover in the same category.
  await query(`UPDATE policy_coverages SET conflict_note=NULL,amended_by_policy_id=NULL,amendment_note=NULL WHERE account_id=$1 AND policy_id=ANY($2::uuid[])`, [accountId, ids]);
  const coverages = (await query<{ id: string; policy_id: string; family_member_id: string; category: string; amount: string | null; currency: string | null; source_page: number | null }>(
    `SELECT id,policy_id,family_member_id,category,amount::text,currency,source_page FROM policy_coverages
      WHERE account_id=$1 AND policy_id=ANY($2::uuid[]) AND amount IS NOT NULL`, [accountId, current])).rows;
  await resolve("policy_coverages", grouped(coverages, (c) => c.family_member_id + "|" + c.category.toLowerCase(), (c) => ({
    id: c.id, policyId: c.policy_id, page: c.source_page, signature: Number(c.amount) + "|" + (c.currency ?? ""), label: describe("fixed", Number(c.amount), c.currency) })), "cover");

  // Within one document, a fixed benefit that names the cover itself (a
  // "Death benefit" row under a Death cover) must agree with the cover's
  // stated amount: "Sum insured S$300,000" on page 1 and "Death benefit
  // US$350,000" on page 2 are two answers to one question, and the answer
  // must not pick one. Different benefits of a cover (accidental death,
  // fractures) are not compared.
  const coverIndex = new Map(coverages.map((c) => [c.policy_id + "|" + c.category, c]));
  for (const b of benefits) {
    if (b.formula_kind !== "fixed" || b.formula_value == null) continue;
    // A tier's column is one person class's amount, not the cover itself.
    if (b.tier || (b.row_kind && b.row_kind !== "benefit")) continue;
    // Round 10: a part of the cover ("Accidental medical expenses (per accident)", "Fracture") has its own
    // smaller limit under an accident plan's S$50,000; only a row naming the cover itself is compared.
    if (/\b(?:medical|expenses?|fractures?|cash|hospital\w*|burns?|dental|physio\w*|chinese|tcm|per day|daily|reimburs\w*|transport|funeral|ambulance|per accident)\b/i.test(b.benefit_name)) continue;
    // Round 7 (port): a stage of a multi-stage critical illness plan ("Early stage ... S$50,000", "Severe stage ... S$200,000")
    // pays its own amount by design; it does not contradict the plan's cover amount.
    if (/\b(?:early|intermediate|severe|advanced|minor|major|partial)\b[^\n]{0,20}\bstage\b|\bstage\b|\bper claim\b/i.test(b.benefit_name)) continue;
    const cover = coverIndex.get(b.policy_id + "|" + normalizeCoverageCategory(b.benefit_name));
    if (!cover || cover.amount == null) continue;
    const same = Number(cover.amount) === Number(b.formula_value) && (cover.currency ?? "") === (b.currency ?? "");
    if (same) continue;
    const benefitLabel = describe("fixed", Number(b.formula_value), b.currency), coverLabel = describe("fixed", Number(cover.amount), cover.currency);
    await query(`UPDATE policy_benefits SET conflict_note=$3 WHERE account_id=$1 AND id=$2 AND conflict_note IS NULL AND amended_by_policy_id IS NULL`,
      [accountId, b.id, "Conflicting statements for this benefit: this row says " + benefitLabel + " (page " + (b.source_page ?? "?") + "), but page " + (cover.source_page ?? "?") + " of this document states the cover as " + coverLabel + "."]);
    await query(`UPDATE policy_coverages SET conflict_note=$3 WHERE account_id=$1 AND id=$2 AND conflict_note IS NULL AND amended_by_policy_id IS NULL`,
      [accountId, cover.id, "Conflicting statements for this cover: this row says " + coverLabel + ", but page " + (b.source_page ?? "?") + " of this document states " + b.benefit_name + " as " + benefitLabel + "."]);
    marked += 2;
  }

  const ledger = (await query<{ t: string | null }>("SELECT to_regclass('public.coverage_rules')::text AS t")).rows[0]?.t;
  if (ledger) {
    // Ledger rows read by the model are resolved like benefits.
    await query(`UPDATE coverage_rules SET conflict_note=NULL,amended_by_policy_id=NULL,amendment_note=NULL WHERE account_id=$1 AND policy_id=ANY($2::uuid[])`, [accountId, ids]);
    const rules = (await query<{ id: string; policy_id: string; family_member_id: string; event_type: string; detail: string | null; cause: string | null; pays_kind: string; amount: string | null; currency: string; source_page: number | null }>(
      `SELECT id,policy_id,family_member_id,event_type,detail,cause,pays_kind,amount::text,currency,source_page FROM coverage_rules
        WHERE account_id=$1 AND policy_id=ANY($2::uuid[]) AND seed_key LIKE 'ai:%' AND status<>'rejected' AND amount IS NOT NULL`, [accountId, current])).rows;
    await resolve("coverage_rules", grouped(rules, (r) => [r.family_member_id, r.event_type, (r.detail ?? "").toLowerCase(), r.cause ?? "", r.pays_kind].join("|"), (r) => ({
      id: r.id, policyId: r.policy_id, page: r.source_page, signature: Number(r.amount) + "|" + r.currency,
      label: describe(r.pays_kind === "percent_of_sum" ? "sum_insured" : "fixed", Number(r.amount), r.currency) })), "rule");
    // Rows seeded from a benefit carry that benefit's status.
    await query(
      `UPDATE coverage_rules c SET conflict_note=b.conflict_note,amended_by_policy_id=b.amended_by_policy_id,amendment_note=b.amendment_note
         FROM policy_benefits b
        WHERE c.account_id=$1 AND c.policy_id=ANY($2::uuid[]) AND (c.seed_key IS NULL OR c.seed_key NOT LIKE 'ai:%')
          AND b.account_id=c.account_id AND b.policy_id=c.policy_id AND b.source_page IS NOT DISTINCT FROM c.source_page
          AND regexp_replace(coalesce(b.quote,''),'\\s+',' ','g')=regexp_replace(coalesce(c.quote,''),'\\s+',' ','g')`,
      [accountId, ids]);
  }
  return marked;
}
