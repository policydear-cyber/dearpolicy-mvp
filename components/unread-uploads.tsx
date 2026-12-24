"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { waitsForPassword } from "@/lib/documents/upload-problems";
import { mayPrintPremium } from "@/lib/documents/paper-kinds";
import { stillReadingUpload } from "@/lib/documents/still-reading-upload";
export { stillReadingUploadsLine, readingPremiumLine } from "@/lib/documents/still-reading-upload";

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
      .then((d: { policies?: { processing_status?: string }[] } | null) => {
        if (!live) return;
        if (!d?.policies) { setCount(null); return; }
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
        // locked: unread ones that only wait for their PDF password, so a page can say the rest couldn't be read (TE2 round 142 #1).
        setCounts(d?.policies ? { unread: d.policies.filter((p) => p.processing_status === "failed").length, locked: d.policies.filter((p) => p.processing_status === "failed" && waitsForPassword({ processing_status: "failed", processing_error: p.processing_error ?? null })).length, read: d.policies.filter((p) => p.processing_status === "ready" && mayPrintPremium(p.document_role)).length, reading: d.policies.filter(stillReadingUpload).length } : null);
      })
      .catch(() => { if (live) setCounts(null); });
    return () => { live = false; };
  }, [enabled]);
  return counts;
}

/** How uploads that finished without being read are described: "couldn't be read" when none of them only waits for its
 * PDF password, as Documents says "Could not be read" (TE2 round 142 #1); otherwise "hasn't been read yet", since a
 * password still lets it be read. */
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
export function UnreadUploadsLine({ count, member = false }: { count: number; member?: boolean }) {
  if (member) return <span className="unread-uploads-line" data-testid="unread-uploads-line">{count === 1 ? "The household’s upload hasn’t been read yet" : `${count} of the household’s uploads haven’t been read yet`}, so nothing shows here. The household owner can see what to do for {count === 1 ? "it" : "each one"} on Documents. <Link className="text-link" href="/policies">Open Documents</Link></span>;
  return <span className="unread-uploads-line" data-testid="unread-uploads-line">{count === 1 ? "Your upload hasn’t been read yet" : `${count} of your uploads haven’t been read yet`}, so nothing shows here. Documents shows what to do for {count === 1 ? "it" : "each one"}. <Link className="text-link" href="/policies">Open Documents</Link></span>;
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
