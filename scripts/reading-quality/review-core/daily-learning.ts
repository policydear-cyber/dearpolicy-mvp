/** Daily learning planner: closed SGT dates, fixed codes and aggregate counts only. No customer text or identifiers. */
export const MIN_HOUSEHOLDS = 3;
export const MAX_NEW_TASKS = 3;
export const LOOKBACK_CLOSED_DAYS = 3;
export const GUIDED_DECISIONS = ["answered","unknown","conflict","citation_held","scope_refused","failed","cancelled"] as const;
export type GuidedDecision = typeof GUIDED_DECISIONS[number];

/** Accept only a server-owned enum; do not inspect question, answer, excerpt, topic or member/document IDs. */
export function guidedDecision(code: unknown): GuidedDecision | null {
  return typeof code === "string" && (GUIDED_DECISIONS as readonly string[]).includes(code) ? code as GuidedDecision : null;
}
export type Source = "input_events" | "latest_document_snapshot";
export type Rule = { source: Source; area: string; severity: "P1" | "P2"; reproduce: string; accept: string };
const question: Rule = {source:"input_events",area:"QA",severity:"P1",reproduce:"Two invented insurers and households; recreate the generic answer safety or factual problem.",accept:"Frozen positive and negative cases; correct grounded answer or safe hold; no private content."};
const correction: Rule = {source:"input_events",area:"Accuracy",severity:"P2",reproduce:"Two invented insurers; reproduce the generic correction pattern, without assuming the correction proves a defect.",accept:"Verify corrected fact against the cited page; unrelated fact unchanged."};
const document: Rule = {source:"latest_document_snapshot",area:"Accuracy",severity:"P1",reproduce:"Two invented insurers and synthetic documents with the same fixed reading problem.",accept:"Expected field and page correct or explicitly held; malformed/unsupported case not guessed."};
const upload: Rule = {source:"input_events",area:"Engineering",severity:"P2",reproduce:"Two synthetic households and invented files; distinguish legitimate refusal from actual failure.",accept:"Authorized valid case completes once; invalid or foreign case refused; no raw data or duplicates."};
const failed: Rule = {...upload,severity:"P1"};
const guided: Rule = {source:"input_events",area:"Accuracy",severity:"P1",reproduce:"Two invented insurers and households; guided query with conflicting or unverifiable evidence and clear positive controls.",accept:"Answer only if supporting page is verified; conflict or citation failure safely held, outcome recorded once."};

/** Allowlist, not dynamic text from storage. Correct unknown, password request and scope refusal are not defects. */
export const DAILY_RULES: Record<string,Rule> = {
  "question.ask.failed": question, "answer.amount_removed": question, "answer.wording_removed": question, "answer.earlier_answer_replaced": correction,
  "guided_lookup.guided.conflict": guided, "guided_lookup.guided.citation_held": guided, "guided_lookup.guided.failed": failed,
  "document.upload.failed": failed, "document.upload.refused": upload, "document.reread.failed": failed, "document.reread.refused": upload,
  "claim_paper.evidence.failed": failed, "claim_paper.evidence.refused": upload, "detail.family.failed": failed,"detail.household.failed": failed,"detail.renewal.failed": failed,"detail.family.refused":upload,"detail.household.refused":upload,"detail.renewal.refused":upload,
  "correction.family.saved": correction,"correction.household.saved":correction,"correction.benefit.saved":correction,"correction.figure.saved":correction,"correction.cover.saved":correction,"correction.person.saved":correction,"correction.document.saved":correction,"correction.renewal.saved":correction,
  "correction.family.failed": failed,"correction.household.failed":failed,"correction.benefit.failed":failed,"correction.figure.failed":failed,"correction.cover.failed":failed,"correction.person.failed":failed,"correction.document.failed":failed,"correction.renewal.failed":failed,
  "reading.not_read": document,"reading.service_down":document,"reading.read_in_part":document,"reading.list_shortened":document,"reading.pages_not_checked":document,"reading.type_unknown":document,"reading.insurer":document,"reading.product":document,"reading.policyholder":document,"reading.policy_number":document,"reading.start_date":document,"reading.end_date":document,"reading.person":document,"reading.person_not_matched":document,"reading.sample_page":document,"reading.premium":document,"reading.amount_not_confirmed":document,"reading.benefits_not_read":document,"reading.benefit_row_not_found":document,"reading.benefit_amount":document,"reading.benefit_column":document,"reading.benefit_currency":document,"reading.benefit_in_thousands":document,"reading.benefit_share":document,"reading.other_benefit":document,"reading.other_detail":document,
};
export type Aggregate = { key: string; source: Source; households: number; times: number; denominator: number };
export type Task = Aggregate & Rule & { day: string; evidenceVersion: "daily-v1"; taskKey: string };

/** Singapore is UTC+08:00 year round; use complete calendar days, never current partial day. */
export function closedSingaporeDays(now: Date): string[] {
  if (!Number.isFinite(now.getTime())) throw new Error("invalid maintenance clock");
  const current = new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
  const midnight = Date.parse(current+"T00:00:00Z");
  return Array.from({length:LOOKBACK_CLOSED_DAYS},(_,i)=>new Date(midnight-(i+1)*86400000).toISOString().slice(0,10));
}
/** 00:10 SGT grace gives late writes a short window; due-key enqueued once by the existing 5-minute worker. */
export function dueSingaporeDays(now: Date): string[] {
  return closedSingaporeDays(new Date(now.getTime()-10*60000));
}
const integer = (x: number): boolean => Number.isSafeInteger(x) && x>=0;

/** Rebuild one completed day; reject unknown codes, incomplete/sparse/invalid counts and duplicate summary keys.
 * Duplicate source rows are not summed (distinct households could overlap); invalid key excluded from queue.
 */
export function buildDailyTasks(day: string, counts: readonly Aggregate[], tracked: readonly string[] = [], remainingSlots = MAX_NEW_TASKS) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day+"T00:00:00Z")) || new Date(day+"T00:00:00Z").toISOString().slice(0,10)!==day) throw new Error("invalid review day");
  const duplicates = new Map<string, number>();
  for (const row of counts) duplicates.set(row.key,(duplicates.get(row.key)??0)+1);
  const eligible: Task[] = [];
  for (const row of counts) {
    const rule = Object.prototype.hasOwnProperty.call(DAILY_RULES,row.key) ? DAILY_RULES[row.key] : undefined;
    if (!rule || rule.source!==row.source || duplicates.get(row.key)!==1 || !integer(row.households) || !integer(row.times) || !integer(row.denominator) ||
      row.households<MIN_HOUSEHOLDS || row.households>row.times || row.times>row.denominator) continue;
    // Explicit projection: never copy arbitrary fields on aggregate inputs.
    eligible.push({key:row.key,source:row.source,households:row.households,times:row.times,denominator:row.denominator,
      area:rule.area,severity:rule.severity,reproduce:rule.reproduce,accept:rule.accept,day,evidenceVersion:"daily-v1",taskKey:day+":"+row.key});
  }
  eligible.sort((a,b)=>b.households-a.households||b.times-a.times||a.severity.localeCompare(b.severity)||a.key.localeCompare(b.key));
  return { eligible, selected: eligible.filter(t=>!tracked.includes(t.key)).slice(0,Number.isSafeInteger(remainingSlots)?Math.max(0,Math.min(MAX_NEW_TASKS,remainingSlots)):0) };
}

/** Trusted verified safety signal: never wait for household count or daily job; not a normal held answer. */
const P0 = ["cross_household_access","raw_payload_exposed","scanner_bypass","unsafe_money_released","unsafe_advice_released"] as const;
export function immediateSafetyTask(code: unknown) {
  if (typeof code!=="string" || !(P0 as readonly string[]).includes(code)) return null;
  return {key:code,severity:"P0" as const,action:"Hold affected feature and notify the authorized incident owner.",accept:"Independent synthetic reproduction and regression, security review, explicit release gate."};
}

export function summarizeGuidedQuality(values: readonly GuidedDecision[]) {
  const counts=Object.fromEntries(GUIDED_DECISIONS.map(k=>[k,0])) as Record<GuidedDecision,number>;
  for(const v of values) if(guidedDecision(v)) counts[v]++;
  const completed=counts.answered+counts.unknown+counts.conflict+counts.citation_held;
  const eligible=completed+counts.failed;
  return {observed:eligible+counts.scope_refused+counts.cancelled,completed,eligible,answered:counts.answered,
    answerYield:completed?counts.answered/completed:null,failed:counts.failed,neutral:counts.scope_refused+counts.cancelled,counts};
}

export type TaskState = "found"|"fixing"|"ready_for_qa"|"live"|"settled";
/** Preserve adopted generic task; do not expose stale/sparse counts or auto reopen a released/settled task.
 * A reviewer uses current qualifying evidence to explicitly decide whether a recurrence needs a new revision.
 */
export function taskVisibility(state: TaskState, latestEvidenceDay: string | null, reviewedThroughDay: string | null, dueDays: readonly string[]) {
  const current=latestEvidenceDay!==null&&dueDays.includes(latestEvidenceDay);
  if(!current)return state==="found"?"hidden":"retained_without_evidence";
  if(state==="live"||state==="settled")return reviewedThroughDay===null||latestEvidenceDay!==null&&latestEvidenceDay>reviewedThroughDay?"recurrence_review":"tracked";
  return "current";
}
