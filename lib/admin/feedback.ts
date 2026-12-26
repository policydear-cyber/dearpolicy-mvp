/** What /admin/feedback shows: what people wrote in "Share feedback". Called after the admin allow-list check. */
import { query } from "@/lib/db/client";
import { audit } from "@/lib/admin/invites";
import type { AdminUser } from "@/lib/admin/access";
import { FEEDBACK_KINDS, type FeedbackKind } from "@/lib/feedback/kinds";
import { feedbackOpen } from "@/lib/reading-quality/tables";

export type FeedbackRow = { id: string; householdId: string; kind: string; message: string; status: "open" | "done"; createdAt: string };
export type FeedbackView = { open: false } | { open: true; notes: FeedbackRow[]; total: number; unread: number; households: number };
export const FEEDBACK_SHOWN = 100;

export async function readFeedback(): Promise<FeedbackView> {
  if (!(await feedbackOpen())) return { open: false };
  const [totals, notes] = await Promise.all([
    query<{ total: number; unread: number; households: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE status='open')::int AS unread, count(DISTINCT account_id)::int AS households FROM feedback_notes`),
    query<{ id: string; account_id: string; kind: string; message: string; status: FeedbackRow["status"]; created_at: string }>(
      `SELECT id::text, account_id::text, kind, message, status, created_at::text FROM feedback_notes ORDER BY (status='open') DESC, created_at DESC LIMIT ${FEEDBACK_SHOWN}`),
  ]);
  return { open: true, ...totals.rows[0], notes: notes.rows.map((r) => ({ id: r.id, householdId: r.account_id, kind: FEEDBACK_KINDS[r.kind as FeedbackKind] ?? r.kind, message: r.message, status: r.status, createdAt: r.created_at })) };
}

export type FeedbackChange = { ok: true; message: string } | { ok: false; reason: string };

export async function markFeedback(id: unknown, status: unknown, admin: AdminUser): Promise<FeedbackChange> {
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || (status !== "open" && status !== "done")) return { ok: false, reason: "That note can’t be changed." };
  try {
    const { rowCount } = await query(`UPDATE feedback_notes SET status=$2, handled_at=CASE WHEN $2='open' THEN NULL ELSE now() END WHERE id=$1::uuid`, [id, status]);
    await audit(admin, "mark_feedback", rowCount ? "completed" : "refused", rowCount ?? 0);
    return rowCount ? { ok: true, message: "Saved." } : { ok: false, reason: "That note is gone. It was deleted after 90 days or with its household." };
  } catch { return { ok: false, reason: "Couldn’t save just now. Try again." }; }
}
