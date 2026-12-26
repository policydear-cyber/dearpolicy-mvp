/** Last year's schedule after a renewal (TE2 round 103 #3). When a schedule printing the same policy number for a later
 * period is read, the earlier one gives way (lib/rag/ingest.ts settleSameSchedule): it is marked superseded and every
 * answer, total and card uses the newer one. A family claiming for something that happened last year still needs the
 * terms that applied then, so Documents lists these earlier schedules apart, read-only, with the period each was for, and
 * each can be opened. Nothing else reads them: they are never counted, linked, foldered or used in an answer.
 *
 * Only a schedule that a later-ending schedule of the same policy number replaced, or one that says it does: never a copy set aside for the same
 * period, a corrected re-upload, a deleted document, one not read or one waiting for its own start (coming-schedules.ts). */
import { COMING_KEY } from "@/lib/policies/coming-schedules";
import { activePredicate } from "@/lib/lifecycle/scopes";

/** On a schedule replaced in the middle of its period: the day the new one starts (lib/policies/replaces-earlier.ts). */
export const REPLACED_FROM_KEY = "replacedFrom";
/** … and the new schedule's id: with that one deleted, this one is in force again (bringBackReplaced). */
export const REPLACED_BY_KEY = "replacedBy";
const ROLES = "('personal_schedule','certificate','endorsement')";
const NUMBER = (a: string) => `upper(regexp_replace(${a}.policy_number,'[^A-Za-z0-9]','','g'))`;

/** SQL true for a row of `policies` (by alias, or the table name) that is an earlier schedule of a renewed policy. */
export function earlierScheduleSql(a: string): string {
  return `(${a}.superseded_at IS NOT NULL AND ${activePredicate(a)} AND NOT coalesce(${a}.extracted_json ? '${COMING_KEY}',false) AND ${a}.processing_status='ready' AND ${a}.document_role IN ${ROLES}
    AND ${a}.renewal_or_expiry_date IS NOT NULL AND length(${NUMBER(a)})>=5
    AND (coalesce(${a}.extracted_json ? '${REPLACED_FROM_KEY}',false) OR EXISTS (SELECT 1 FROM policies later WHERE later.account_id=${a}.account_id AND later.id<>${a}.id AND ${activePredicate("later")}
      AND later.document_role IN ${ROLES} AND later.renewal_or_expiry_date>${a}.renewal_or_expiry_date AND ${NUMBER("later")}=${NUMBER(a)})))`;
}

export type EarlierScheduleRow = { id: string; policy_number: string | null; effective_date: string | null; renewal_or_expiry_date: string | null };

/** One row per policy and period: a copy of an earlier schedule set aside beside it is not listed twice. Latest first. */
export function oneEachPeriod<T extends EarlierScheduleRow>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  const key = (r: T) => [(r.policy_number ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""), r.effective_date ?? "", r.renewal_or_expiry_date ?? ""].join("|");
  return [...rows].sort((x, y) => (y.renewal_or_expiry_date ?? "").localeCompare(x.renewal_or_expiry_date ?? "")).filter((r) => (seen.has(key(r)) ? false : (seen.add(key(r)), true)));
}
