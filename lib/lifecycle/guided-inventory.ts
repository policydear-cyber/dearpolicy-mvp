import { readIncludingDeletedForInternalUse } from "./scopes";

/** Historical inventory is a safety hold, not usable policy evidence. Only a
 * boolean existence predicate is composed into the already account-scoped
 * guided queries. Never read deleted text, files, coverage, or row values.
 * The supported first cohort cannot establish whether a removed amendment
 * was reversed. Conservatively hold any retained removed/superseded amendment
 * or other removed role in that household; only a known old personal schedule
 * is exempt from the removed-role hold, not the separate scanner hold. */
export function guidedHistoryReadyPredicate(account: "$1" | "p.account_id"): string {
  if (account !== "$1" && account !== "p.account_id") throw new Error("Unsupported guided inventory scope");
  readIncludingDeletedForInternalUse("guided_scan_inventory", "inspect only historical scanner/role metadata for a boolean guided safety hold; never expose deleted source content");
  return `NOT EXISTS(SELECT 1 FROM policies h WHERE h.account_id=${account}
    AND (h.quarantine_status IS DISTINCT FROM 'scan_clean' OR h.scanned_at IS NULL OR NULLIF(btrim(h.scan_provider),'') IS NULL
      OR ((h.lifecycle_state IS DISTINCT FROM 'active' OR h.superseded_at IS NOT NULL)
        AND coalesce(lower(btrim(h.document_role)),'') <> 'personal_schedule')))`;
}
