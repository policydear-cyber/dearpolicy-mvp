/** Next year's schedule is on file and waits for its start (lib/policies/coming-schedules.ts): the answer uses the one in force,
 * and says so after the last amount read from it. Without this, somebody who had just uploaded their renewal was shown this
 * year's amounts with no word of the new one. The note only adds a point; it gives no amount of either schedule. */
import { query } from "@/lib/db/client";
import { isoDateWords } from "@/lib/format/detail-date";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { COMING_KEY, comingScheduleSql } from "@/lib/policies/coming-schedules";
import { NOT_SHOWN_AS_COVERED } from "@/lib/policies/coverage-assignments";
import type { TripCard } from "./trip-over-note";

/** A schedule that waits: `current` is the one in force it will replace, `from` its own printed start (ISO),
 * `people` who it covers: next year's schedule may leave out somebody this year's names (Test engineer, PR 1591). */
export type Waiting = { current: string; from: string; people: readonly string[] };

/** The schedules waiting behind any of these documents. */
export async function schedulesWaitingOf(accountId: string, documentIds: readonly string[]): Promise<Waiting[]> {
  if (!documentIds.length) return [];
  return (await query<Waiting>(`SELECT p.extracted_json->'${COMING_KEY}'->>'current' AS current,p.extracted_json->'${COMING_KEY}'->>'from' AS "from",
      ARRAY(SELECT m.family_member_id::text FROM policy_members m WHERE m.policy_id=p.id AND m.account_id=p.account_id AND NOT (m.source=ANY($3::text[]))) AS people
    FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND ${comingScheduleSql("p")} AND p.extracted_json->'${COMING_KEY}'->>'current'=ANY($2::text[])`, [accountId, [...documentIds], NOT_SHOWN_AS_COVERED])).rows;
}

/** "2027-02-30" is no day. */
const realDay = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso); };

/** The answer's points, with one note after the last amount of each document whose next schedule waits, for the
 * people that schedule covers. The earliest start is the one said; a start that has come, or can't be read, says nothing. */
export function noteComingSchedules<T extends { id: string; text: string }>(statements: T[], cards: readonly TripCard[], waiting: readonly Waiting[], today: string, label: (card: TripCard) => string, make: (id: string, text: string) => T): T[] {
  const start = (c: TripCard) => waiting.filter((w) => w.current === c.documentId && w.people.includes(c.personId) && w.from > today && realDay(w.from) && isoDateWords(w.from)).map((w) => w.from).sort()[0];
  const last = new Map<string, number>();
  statements.forEach((s, i) => {
    for (const c of cards) {
      const from = c.statementId === s.id ? start(c) : undefined;
      if (from) last.set(`The next schedule for ${label(c)} starts on ${isoDateWords(from)}. Its amounts here are from the schedule before that one.`, i);
    }
  });
  const notes = [...last];
  return !notes.length ? statements : statements.flatMap((s, i) => [s, ...notes.flatMap(([text, at], n) => (at === i && !statements.some((o) => o.text === text) ? [make(`coming-schedule-${n + 1}`, text)] : []))]);
}
