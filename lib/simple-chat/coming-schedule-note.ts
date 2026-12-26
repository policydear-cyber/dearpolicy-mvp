/** Next year's schedule is on file and waits for its start (lib/policies/coming-schedules.ts): the answer uses the one in force,
 * and says so after the last amount read from it. Without this, somebody who had just uploaded their renewal was shown this
 * year's amounts with no word of the new one. The note only adds a point; it gives no amount of either schedule. */
import { query } from "@/lib/db/client";
import { isoDateWords } from "@/lib/format/detail-date";
import { COMING_KEY, comingScheduleSql } from "@/lib/policies/coming-schedules";
import type { TripCard } from "./trip-over-note";

/** A schedule that waits: `current` is the one in force it will replace, `from` its own printed start (ISO). */
export type Waiting = { current: string; from: string };

/** The schedules waiting behind any of these documents. */
export async function schedulesWaitingOf(accountId: string, documentIds: readonly string[]): Promise<Waiting[]> {
  if (!documentIds.length) return [];
  return (await query<Waiting>(`SELECT p.extracted_json->'${COMING_KEY}'->>'current' AS current,p.extracted_json->'${COMING_KEY}'->>'from' AS "from"
    FROM policies p WHERE p.account_id=$1 AND ${comingScheduleSql("p")} AND p.extracted_json->'${COMING_KEY}'->>'current'=ANY($2::text[])`, [accountId, [...documentIds]])).rows;
}

/** "2027-02-30" is no day. */
const realDay = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso); };

/** The answer's points, with one note after the last amount of each document whose next schedule waits. The earliest start of a
 * document is the one said; a start that has come, or can't be read, says nothing. */
export function noteComingSchedules<T extends { id: string; text: string }>(statements: T[], cards: readonly TripCard[], waiting: readonly Waiting[], today: string, label: (card: TripCard) => string, make: (id: string, text: string) => T): T[] {
  const from = new Map<string, string>();
  for (const w of waiting) if (w.from > today && realDay(w.from) && isoDateWords(w.from) && (!from.has(w.current) || w.from < from.get(w.current)!)) from.set(w.current, w.from);
  const last = new Map<string, number>();
  statements.forEach((s, i) => {
    for (const c of cards) if (c.statementId === s.id && from.has(c.documentId))
      last.set(`The next schedule for ${label(c)} starts on ${isoDateWords(from.get(c.documentId)!)}. Its amounts here are from the schedule before that one.`, i);
  });
  const notes = [...last];
  return !notes.length ? statements : statements.flatMap((s, i) => [s, ...notes.flatMap(([text, at], n) => (at === i && !statements.some((o) => o.text === text) ? [make(`coming-schedule-${n + 1}`, text)] : []))]);
}
