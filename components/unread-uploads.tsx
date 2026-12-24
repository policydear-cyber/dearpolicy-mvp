"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { mayStillBeRead, waitsForPassword } from "@/lib/documents/upload-problems";
import { mayPrintPremium } from "@/lib/documents/paper-kinds";
import { stillReadingUpload } from "@/lib/documents/still-reading-upload";
export { stillReadingUploadsLine, readingPremiumLine } from "@/lib/documents/still-reading-upload";

// How many of the unread uploads can still be read (they wait for their PDF password, or the reading stopped on our side), kept beside the count the hooks below return, so
// UnreadUploadsLine can say "couldn't be read" for broken files without every page passing it on. Set from the same
// document list and before the count, so the line never shows one wording and then the other. undefined until a list arrived.
let lockedUnread: number | undefined;
const lockedListeners = new Set<() => void>();
/** Of a document list, the unread uploads that can still be read (mayStillBeRead). */
export function stillReadableCount(policies: { processing_status?: string; processing_error?: string | null }[]): number {
  return policies.filter((p) => p.processing_status === "failed" && mayStillBeRead({ processing_status: "failed", processing_error: p.processing_error ?? null })).length;
}
function setLockedUnread(policies: { processing_status?: string; processing_error?: string | null }[]): void {
  const next = stillReadableCount(policies);
  if (next === lockedUnread) return;
  lockedUnread = next;
  lockedListeners.forEach((l) => l());
}
function useLockedUnread(): number | undefined {
  return useSyncExternalStore((l) => { lockedListeners.add(l); return () => { lockedListeners.delete(l); }; }, () => lockedUnread, () => undefined);
}

/** How many of the household's uploads finished without being read (a blank scan, a locked PDF waiting for its
 * password): processing_status "failed" in the document list, the same rule Ask's empty screen uses. undefined while
 * it is not known yet (not asked, or still loading), null when the list can't be read; either way a page then says
 * what it said before. A page that would swap a button for this line can wait for undefined to pass (PR 836). */
export function useUnreadUploads(enabled: boolean, opts?: { noneRead?: boolean }): number | null | undefined {
  // noneRead: count only while none of the household's uploads has been read. A page about one person (Life stages)
  // can't tell whose an unread upload is, so once anything was read it keeps its own wording (Test engineer, PR 835).
  const noneRead = opts?.noneRead ?? false;
  const [count, setCount] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // A list that never arrives counts as unreadable after 10 seconds, so a page waiting on it shows what it said before.
    fetch("/api/policies", { cache: "no-store", ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(10000) } : {}) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { policies?: { processing_status?: string; processing_error?: string | null }[] } | null) => {
        if (!live) return;
        if (!d?.policies) { setCount(null); return; }
        setLockedUnread(d.policies);
        setCount(noneRead && d.policies.some((p) => p.processing_status === "ready") ? 0 : d.policies.filter((p) => p.processing_status === "failed").length);
      })
      .catch(() => { if (live) setCount(null); });
    return () => { live = false; };
  }, [enabled, noneRead]);
  return count;
}

/** How many of the household's uploads were read (processing_status "ready") as papers that could print a premium (not
 * a letter, claim paper or wording: Critic on #1189) and how many finished without being read ("failed"), from one
 * document list. undefined while loading, null when the list can't be read. A page that is empty
 * although documents were read says that, not "nothing shows here" because of the unread ones (TE2 round 78 #3). */
export function useUploadCounts(enabled: boolean): { unread: number; read: number; reading: number; locked: number } | null | undefined {
  const [counts, setCounts] = useState<{ unread: number; read: number; reading: number; locked: number } | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch("/api/policies", { cache: "no-store", ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(10000) } : {}) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { policies?: { processing_status?: string; processing_stalled?: boolean; document_role?: string | null; processing_error?: string | null }[] } | null) => {
        if (!live) return;
        if (d?.policies) setLockedUnread(d.policies);
        // locked: unread ones that can still be read (a PDF password, or a reading that stopped on our side), so a page can say the rest couldn't be read (TE2 round 142 #1).
        setCounts(d?.policies ? { unread: d.policies.filter((p) => p.processing_status === "failed").length, locked: stillReadableCount(d.policies), read: d.policies.filter((p) => p.processing_status === "ready" && mayPrintPremium(p.document_role)).length, reading: d.policies.filter(stillReadingUpload).length } : null);
      })
      .catch(() => { if (live) setCounts(null); });
    return () => { live = false; };
  }, [enabled]);
  return counts;
}

/** How uploads that finished without being read are described: "couldn't be read" when none of them can still be read
 * (mayStillBeRead: a PDF waiting for its password, a reading that stopped on our side), as Documents says "Could not be
 * read" (TE2 round 142 #1); otherwise "hasn't been read yet". `locked` counts those that can still be read. */
export function notReadWords(unread: number, locked: number): string {
  if (!locked) return "couldn’t be read";
  return unread === 1 ? "hasn’t been read yet" : "haven’t been read yet";
}

/** Premiums with nothing found although documents were read: what was read, and the unread ones' step after it. */
export function noPremiumConfirmedLine(read: number, unread: number, member: boolean, locked = unread): string {
  const first = `No premium could be confirmed in the ${read === 1 ? "document" : `${read} documents`} read so far`;
  if (!unread) return first + ".";
  return `${first}, and ${unread === 1 ? "1 upload" : `${unread} uploads`} ${notReadWords(unread, locked)}. ${member ? "The household owner can see what to do for" : "Documents shows what to do for"} ${unread === 1 ? "it" : "each one"}.`;
}

/** The empty Coverage, benefits, Premiums and Life stages pages, for an owner whose uploads were not read: said there too, with the way to
 * Documents, instead of "Nothing here yet. Upload…" as if nothing had been uploaded (new-household score round 3,
 * 15 Dec). Home and Ask say the same. */
// A member can't upload or unlock anything, so their line says whose uploads they are and who acts on them
// (new-household score round 7: members were told nothing had been uploaded).
// When none of them only waits for its PDF password the line says "couldn't be read", as Documents and Premiums do
// (notReadWords); until that is known, or while one waits for a password, "hasn't been read yet".
export function UnreadUploadsLine({ count, member = false }: { count: number; member?: boolean }) {
  const locked = useLockedUnread();
  return <span className="unread-uploads-line" data-testid="unread-uploads-line">{unreadUploadsWords(count, member, locked ?? count)}, so nothing shows here. {member ? <>The household owner can see what to do for {count === 1 ? "it" : "each one"} on Documents.</> : <>Documents shows what to do for {count === 1 ? "it" : "each one"}.</>} <Link className="text-link" href="/policies">Open Documents</Link></span>;
}

/** "Your upload hasn't been read yet" / "2 of the household's uploads couldn't be read": the opening of UnreadUploadsLine. */
export function unreadUploadsWords(count: number, member: boolean, locked: number): string {
  const whose = member ? "the household’s" : "your";
  const first = count === 1 ? `${whose} upload` : `${count} of ${whose} uploads`;
  return `${first[0].toUpperCase()}${first.slice(1)} ${notReadWords(count, locked)}`;
}

/** The ids of the household's uploads that wait for their PDF password (lib/documents/upload-problems.ts waitsForPassword,
 * the rule Documents and Ask use), so a page that lists unread documents can say these need a password instead of
 * calling them unreadable (new-household score round 4, 15 Dec). Empty while loading or when the list can't be read:
 * the page then says what it said before. */
export function useLockedUploads(enabled: boolean): ReadonlySet<string> {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch("/api/policies", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { policies?: { id?: string; processing_status: string; processing_error?: string | null }[] } | null) => {
        if (live && d?.policies) setIds(new Set(d.policies.filter((p) => p.id && waitsForPassword(p)).map((p) => String(p.id))));
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  return ids;
}
