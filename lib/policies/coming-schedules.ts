/** Next year's schedule uploaded before it starts (TE2 round 190 #1). A later schedule of a policy used to replace the one in
 * force at once, so on the day a renewal arrived, weeks early, this year's cover was on no page. The later one now waits:
 * it is set aside with COMING_KEY in its extracted_json, listed on Documents with its start, and takes over on that day,
 * or as soon as no schedule of the policy is left in force on file. The swap runs in the daily job run, after any upload
 * and after a deletion. Server only. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { isoDateWords } from "@/lib/format/detail-date";
import { appendPolicyDocumentAudit } from "@/lib/policies/quarantine/audit";
import { differentPeople, insuredOf, insuredPeopleSql } from "@/lib/policies/insured-names";
import { singaporeToday } from "@/lib/policies/record-when";

export const COMING_KEY = "startsLater";
const NUMBER = (a: string) => `upper(regexp_replace(coalesce(${a}.policy_number,''),'[^A-Za-z0-9]','','g'))`;
const ROLES = "('personal_schedule','certificate','endorsement')";
/** How many households one daily run brings schedules in for. */
const SCAN_MAX = 500;

/** SQL true for a row of `policies` (by alias, or the table name) that waits for its own start. */
export function comingScheduleSql(a: string): string {
  return `(${a}.superseded_at IS NOT NULL AND ${activePredicate(a)} AND ${a}.processing_status='ready' AND coalesce(${a}.extracted_json ? '${COMING_KEY}',false))`;
}

/** Whether the newer schedule waits: its printed start is after today, and the schedule it would replace runs on, or ended
 * within a month before that start. One that ended long ago is not the cover in force (Critic on #1570). */
export function waitsForStart(start: string | null | undefined, earlierEnd: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start ?? "") || start! <= today) return false;
  return earlierEnd >= today || Date.parse(start!) - Date.parse(earlierEnd) <= 31 * 86_400_000;
}

export const comingNote = (start: string): string =>
  `This schedule starts on ${isoDateWords(start) ?? start}. Until then, DearPolicy uses the schedule in force now.`;

const COMING_NOTE_SQL = "This schedule starts on [^.]*[.] Until then, DearPolicy uses the schedule in force now[.]";

/** Sets a schedule aside until `start`; `current` is the schedule in force. One write, so it is never set aside without the
 * key that brings it back (Critic on #1570). */
export async function setAsideUntilStart(accountId: string, policyId: string, start: string, current: string): Promise<void> {
  await query(`UPDATE policies SET superseded_at=now(),processing_message=concat_ws(' ', nullif(processing_message,''), $3::text),
      extracted_json=jsonb_set(jsonb_set(coalesce(extracted_json,'{}'::jsonb),'{documentNotes}',coalesce(extracted_json->'documentNotes','[]'::jsonb)||to_jsonb($3::text)),'{${COMING_KEY}}',$4::jsonb),updated_at=now()
    WHERE id=$1 AND account_id=$2 AND superseded_at IS NULL`, [policyId, accountId, comingNote(start), JSON.stringify({ from: start, current })]);
  await appendPolicyDocumentAudit(accountId, { actor: "system", action: "superseded", policyId, newValue: { startsLater: start, current } })
    .catch((error) => console.warn(`coming schedule: not in the audit log (${error instanceof Error ? error.name : "unknown"})`));
}

/** SQL for the policy's other schedules in force on file (`c`), beside the waiting one (`p`). */
const OTHERS = `FROM policies c WHERE c.account_id=p.account_id AND c.id<>p.id AND ${activePredicate("c")} AND c.superseded_at IS NULL AND c.document_role IN ${ROLES}`;
/** SQL true for a schedule that may be brought in: its day has come ($1 is today), the schedule it waits behind is no longer in
 * force on file, or an earlier run brought it in and stopped before the schedule it replaces gave way (the key is still
 * there). Whether another schedule of the policy still covers the same people is checked on the names (isDue). */
const DUE = `(${activePredicate("p")} AND coalesce(p.extracted_json ? '${COMING_KEY}',false) AND (p.superseded_at IS NULL OR (${comingScheduleSql("p")}
  AND (coalesce(p.extracted_json->'${COMING_KEY}'->>'from','')<=$1
    OR NOT EXISTS (SELECT 1 ${OTHERS} AND c.id::text=p.extracted_json->'${COMING_KEY}'->>'current')))))`;

type Waiting = { id: string; now: boolean; people: unknown; others: unknown[] | null };
/** With its day still to come, a schedule goes on waiting while another one in force under its number may insure the same
 * people. Another person's paper under that number is not the cover in force for this one (lib/policies/insured-names.ts). */
const isDue = (w: Waiting) => w.now || (w.others ?? []).every((o) => differentPeople(insuredOf(w.people), insuredOf(o)));

/** Brings in every schedule that is due (DUE), and lets it replace the earlier one (`settle`, lib/rag/ingest.ts
 * settleSameSchedule). The key goes last: until the earlier one has given way, the next run does it again. Returns the
 * documents brought in. */
export async function bringInComing(accountId: string, settle: (accountId: string, policyId: string) => Promise<void>, today: string = singaporeToday()): Promise<string[]> {
  const broughtIn: string[] = [];
  // One at a time, the earliest start first: once it is in force, a still later one goes on waiting.
  for (let i = 0; i < 20; i++) {
    const due = (await query<Waiting>(`SELECT p.id::text AS id,(p.superseded_at IS NULL OR coalesce(p.extracted_json->'${COMING_KEY}'->>'from','')<=$1) AS now,
        ${insuredPeopleSql("p")} AS people,
        (SELECT jsonb_agg(${insuredPeopleSql("c")}) ${OTHERS} AND length(${NUMBER("p")})>=5 AND ${NUMBER("c")}=${NUMBER("p")}) AS others
      FROM policies p WHERE ${activePredicate("p")} AND ${DUE} AND p.account_id=$2
      ORDER BY p.superseded_at IS NULL DESC, p.extracted_json->'${COMING_KEY}'->>'from', p.created_at, p.id`, [today, accountId])).rows.find(isDue);
    if (!due) break;
    await query(`UPDATE policies SET superseded_at=NULL,updated_at=now() WHERE id=$1 AND account_id=$2 AND ${activePredicate()} AND superseded_at IS NOT NULL AND extracted_json ? '${COMING_KEY}'`, [due.id, accountId]);
    await settle(accountId, due.id);
    // Two runs at once: the one that takes the key off counts it. Set aside again to wait (this year's was just uploaded
    // again), it keeps its key; set aside for good by a later one that has started, it doesn't.
    const done = await query<{ inForce: boolean }>(`UPDATE policies SET processing_message=nullif(btrim(regexp_replace(coalesce(processing_message,''),$3,'','g')),''),
        extracted_json=jsonb_set(extracted_json-'${COMING_KEY}','{documentNotes}',coalesce((SELECT jsonb_agg(n) FROM jsonb_array_elements(coalesce(extracted_json->'documentNotes','[]'::jsonb)) n WHERE n #>> '{}' !~ $3),'[]'::jsonb)),updated_at=now()
      WHERE id=$1 AND account_id=$2 AND ${activePredicate()} AND extracted_json ? '${COMING_KEY}'
        AND (superseded_at IS NULL OR coalesce(extracted_json->'${COMING_KEY}'->>'from','')<=$4) RETURNING superseded_at IS NULL AS "inForce"`, [due.id, accountId, COMING_NOTE_SQL, today]);
    if (!done.rows[0]?.inForce) continue;
    broughtIn.push(due.id);
    // Read while it waited, its sections have no cover to link to yet: a link run is queued for it.
    const { queueLinksIfMissing } = await import("@/lib/benefit-table/app");
    await queueLinksIfMissing(accountId, due.id).catch((error) => console.warn(`coming schedule: links not queued (${error instanceof Error ? error.name : "unknown"})`));
  }
  return broughtIn;
}

const REPLACED_NOTE_SQL = "An earlier schedule of the same policy, replaced from .{1,40} by the schedule “.*”, which says so; kept for reference[.]";
/** A schedule replaced in the middle of its period (lib/policies/replaces-earlier.ts) is in force again once the one that
 * replaced it is deleted, unless a still later one of the policy is in force. Returns the documents brought back. */
export async function bringBackReplaced(accountId: string, settle: (accountId: string, policyId: string) => Promise<void>): Promise<string[]> {
  const { REPLACED_BY_KEY, REPLACED_FROM_KEY } = await import("@/lib/policies/earlier-schedules");
  const back: string[] = [];
  for (let i = 0; i < 20; i++) {
    // The latest first: with it in force, the ones before it stay set aside.
    const id = (await query<{ id: string }>(`UPDATE policies SET superseded_at=NULL,updated_at=now(),processing_message=nullif(btrim(regexp_replace(coalesce(processing_message,''),$2,'','g')),''),
        extracted_json=jsonb_set(extracted_json-'${REPLACED_FROM_KEY}'-'${REPLACED_BY_KEY}','{documentNotes}',coalesce((SELECT jsonb_agg(n) FROM jsonb_array_elements(coalesce(extracted_json->'documentNotes','[]'::jsonb)) n WHERE n #>> '{}' !~ $2),'[]'::jsonb))
      WHERE account_id=$1 AND ${activePredicate()} AND superseded_at IS NOT NULL AND id=(SELECT p.id FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NOT NULL AND p.extracted_json ? '${REPLACED_BY_KEY}'
          AND NOT EXISTS (SELECT 1 FROM policies n WHERE n.account_id=p.account_id AND n.id::text=p.extracted_json->>'${REPLACED_BY_KEY}' AND ${activePredicate("n")})
          AND NOT EXISTS (SELECT 1 ${OTHERS} AND ${NUMBER("c")}=${NUMBER("p")} AND c.renewal_or_expiry_date>=p.renewal_or_expiry_date AND c.effective_date>p.effective_date)
        ORDER BY p.effective_date DESC,p.id LIMIT 1) RETURNING id::text`, [accountId, REPLACED_NOTE_SQL])).rows[0]?.id;
    if (!id) break;
    back.push(id);
    await settle(accountId, id);
  }
  return back;
}

/** How long after its end an earlier schedule still beside a newer one is looked at again. */
const ENDED_DAYS = 60;
/** A schedule kept beside a newer one of its policy, for somebody the newer one doesn't name, gives way once it has ended:
 * the newer one is settled again (`settle`, which leaves two people's own papers alone). So does one that a schedule on file
 * before this rule says it replaces, with the same end (lib/policies/replaces-earlier.ts). Never throws. */
export async function settleEndedEverywhere(settle: (accountId: string, policyId: string) => Promise<void>, today: string = singaporeToday()): Promise<void> {
  try {
    const pairs = (await query<{ id: string; account: string }>(`SELECT DISTINCT p.id::text AS id,p.account_id::text AS account FROM policies p
        JOIN policies c ON c.account_id=p.account_id AND c.id<>p.id AND ${activePredicate("c")} AND c.superseded_at IS NULL AND c.processing_status='ready' AND c.document_role IN ${ROLES} AND ${NUMBER("c")}=${NUMBER("p")}
      WHERE ${activePredicate("p")} AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.document_role IN ${ROLES} AND length(${NUMBER("p")})>=5
        AND ((c.renewal_or_expiry_date<$1::date AND c.renewal_or_expiry_date>=$1::date-${ENDED_DAYS} AND p.renewal_or_expiry_date>c.renewal_or_expiry_date)
          OR (p.renewal_or_expiry_date=c.renewal_or_expiry_date AND p.effective_date>c.effective_date
            AND EXISTS (SELECT 1 FROM policy_pages pp WHERE pp.policy_id=p.id AND pp.account_id=p.account_id AND pp.text ~* 'this[^.]{0,60}(replaces|supersedes)')))
      ORDER BY 1 LIMIT ${SCAN_MAX}`, [today])).rows;
    for (const p of pairs) await settle(p.account, p.id).catch((error) => console.warn(`ended schedules: a policy was skipped (${error instanceof Error ? error.name : "unknown"})`));
  } catch (error) { console.warn(`ended schedules: pass failed (${error instanceof Error ? error.name : "unknown"})`); }
}

/** The daily run's pass over every household with a schedule due. Never throws. */
export async function bringInComingEverywhere(settle: (accountId: string, policyId: string) => Promise<void>, today: string = singaporeToday()): Promise<number> {
  let n = 0;
  try {
    const accounts = (await query<{ id: string }>(`SELECT DISTINCT p.account_id::text AS id FROM policies p WHERE ${activePredicate("p")} AND ${DUE} ORDER BY 1 LIMIT ${SCAN_MAX}`, [today])).rows;
    for (const a of accounts) {
      try { n += (await bringInComing(a.id, settle, today)).length; }
      catch (error) { console.warn(`coming schedules: a household was skipped (${error instanceof Error ? error.name : "unknown"})`); }
    }
  } catch (error) { console.warn(`coming schedules: pass failed (${error instanceof Error ? error.name : "unknown"})`); }
  return n;
}
