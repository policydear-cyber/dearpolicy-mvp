"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

/** How many of the household's uploads finished without being read (a blank scan, a locked PDF waiting for its
 * password): processing_status "failed" in the document list, the same rule Ask's empty screen uses. null while
 * loading or when the list can't be read, so a page then says what it said before. */
export function useUnreadUploads(enabled: boolean, opts?: { noneRead?: boolean }): number | null {
  // noneRead: count only while none of the household's uploads has been read. A page about one person (Life stages)
  // can't tell whose an unread upload is, so once anything was read it keeps its own wording (Test engineer, PR 835).
  const noneRead = opts?.noneRead ?? false;
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch("/api/policies", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { policies?: { processing_status?: string }[] } | null) => {
        if (!live || !d?.policies) return;
        setCount(noneRead && d.policies.some((p) => p.processing_status === "ready") ? 0 : d.policies.filter((p) => p.processing_status === "failed").length);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [enabled, noneRead]);
  return count;
}

/** The empty Coverage, benefits, Premiums and Life stages pages, for an owner whose uploads were not read: said there too, with the way to
 * Documents, instead of "Nothing here yet. Upload…" as if nothing had been uploaded (new-household score round 3,
 * 15 Dec). Home and Ask say the same. */
export function UnreadUploadsLine({ count }: { count: number }) {
  return <span className="unread-uploads-line" data-testid="unread-uploads-line">{count === 1 ? "Your upload hasn’t been read yet" : `${count} of your uploads haven’t been read yet`}, so nothing shows here. Documents shows what to do for {count === 1 ? "it" : "each one"}. <Link className="text-link" href="/policies">Open Documents</Link></span>;
}
