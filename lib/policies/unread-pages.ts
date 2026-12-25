/** The pages of each read document that could not be read, as its stored message says (lib/documents/processing-errors.ts).
 * Home and Documents say so; Coverage listed the document's cover as if every page had been read (TE2 round 173). */
import { query } from "@/lib/db/client";
import { notedUnreadPages } from "@/lib/documents/processing-errors";
import { activePredicate } from "@/lib/lifecycle/scopes";

export async function unreadPagesByDocument(accountId: string): Promise<Map<string, number[]>> {
  const rows = (await query<{ id: string; processing_message: string | null }>(
    `SELECT p.id::text AS id,p.processing_message FROM policies p
      WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.processing_message ~ 'read'`, [accountId])).rows;
  return new Map(rows.flatMap((r) => { const pages = notedUnreadPages(r.processing_message); return pages.length ? [[r.id, pages] as const] : []; }));
}
