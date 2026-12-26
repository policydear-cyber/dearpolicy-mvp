/**
 * One request, one read: Home asked the database the same question three or four times while it built one answer, and the
 * questions that look through every page of every document take most of its time (live check, 26 Dec: 5.5 to 6 s for a
 * household with some 80 documents). Inside sharingReads() a read with the same key runs once and its answer is shared.
 *
 * Nothing is kept past the request: each has a store of its own, so no household's answer can reach another, and work left
 * running after the response reads afresh. Outside sharingReads() every read runs as before, so a route that writes and
 * then reads back must not be wrapped. A shared answer is the same object for every caller: none may change it.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type Reads = { over: boolean; seen: Map<string, Promise<unknown>> };
const scope = new AsyncLocalStorage<Reads>();

export async function sharingReads<T>(run: () => Promise<T>): Promise<T> {
  const reads: Reads = { over: false, seen: new Map() };
  try { return await scope.run(reads, run); } finally { reads.over = true; reads.seen.clear(); }
}

/** `key` names the question with everything it depends on: the household, the person, the options. A read that fails is
 * asked again by the next caller. */
export function oncePerRequest<T>(key: readonly (string | number | boolean | null)[], read: () => Promise<T>): Promise<T> {
  const reads = scope.getStore();
  if (!reads || reads.over) return read();
  const k = JSON.stringify(key), had = reads.seen.get(k);
  if (had) return had as Promise<T>;
  const asked = read();
  reads.seen.set(k, asked);
  asked.catch(() => reads.seen.delete(k));
  return asked;
}

/** Whether reads are being shared now, so an answer a caller may change must be copied first. */
export const sharingNow = (): boolean => { const reads = scope.getStore(); return !!reads && !reads.over; };
