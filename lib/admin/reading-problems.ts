/**
 * What /admin/reading shows: which kinds of reading problem affect the most households, and what people told us looks wrong.
 * Report cards hold fixed codes only (lib/reading-quality/problems.ts). A report's note is what a person wrote to us; it is
 * the one thing here in anyone's own words. Masked layouts are only counted. Called after the admin allow-list check.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { audit } from "@/lib/admin/invites";
import type { AdminUser } from "@/lib/admin/access";
import { isReadingProblem, READING_PROBLEMS, REPORT_KINDS, type ReportKind } from "@/lib/reading-quality/problems";
import { recordingStarted, startRecording } from "@/lib/reading-quality/tables";

export type ProblemRow = { code: string; label: string; documents: number; households: number; fileKinds: { kind: string; documents: number }[] };
export type ReportRow = { id: string; householdId: string; documentId: string | null; kind: string; message: string; status: "open" | "fixed" | "closed"; createdAt: string };
export type ReadingProblemsView = { started: false } | {
  started: true; documents: number; clean: number; sharingHouseholds: number; layoutDocuments: number;
  problems: ProblemRow[]; reports: ReportRow[]; openReports: number;
};
export const REPORTS_SHOWN = 100;

export async function readReadingProblems(): Promise<ReadingProblemsView> {
  if (!(await recordingStarted())) return { started: false };
  const [totals, byProblem, reports] = await Promise.all([
    query<{ documents: number; clean: number; sharing: number; layouts: number; open: number }>(
      `SELECT count(*)::int AS documents, count(*) FILTER (WHERE cardinality(c.problems)=0)::int AS clean,
              (SELECT count(*)::int FROM household_reading_choices WHERE share_layouts) AS sharing,
              (SELECT count(DISTINCT policy_id)::int FROM reading_layouts) AS layouts,
              (SELECT count(*)::int FROM reading_problem_reports WHERE status='open') AS open
         FROM reading_report_cards c JOIN policies p ON p.id=c.policy_id AND ${activePredicate("p")}`),
    query<{ code: string; file_kind: string | null; documents: number; households: number }>(
      `SELECT x AS code, c.file_kind, count(*)::int AS documents, count(DISTINCT c.account_id)::int AS households
         FROM reading_report_cards c JOIN policies p ON p.id=c.policy_id AND ${activePredicate("p")}, unnest(c.problems) x
        GROUP BY GROUPING SETS ((x), (x, c.file_kind))`),
    query<{ id: string; account_id: string; policy_id: string | null; kind: string; message: string; status: ReportRow["status"]; created_at: string }>(
      `SELECT id::text, account_id::text, policy_id::text, kind, message, status, created_at::text FROM reading_problem_reports
        ORDER BY (status='open') DESC, created_at DESC LIMIT ${REPORTS_SHOWN}`),
  ]);
  const t = totals.rows[0];
  const problems = byProblem.rows.filter((r) => r.file_kind == null && isReadingProblem(r.code)).map((r) => ({
    code: r.code, label: READING_PROBLEMS[r.code as keyof typeof READING_PROBLEMS], documents: r.documents, households: r.households,
    fileKinds: byProblem.rows.filter((k) => k.code === r.code && k.file_kind != null).map((k) => ({ kind: k.file_kind!, documents: k.documents }))
      .sort((a, b) => b.documents - a.documents || a.kind.localeCompare(b.kind)),
  })).sort((a, b) => b.households - a.households || b.documents - a.documents || a.label.localeCompare(b.label));
  return {
    started: true, documents: t.documents, clean: t.clean, sharingHouseholds: t.sharing, layoutDocuments: t.layouts, openReports: t.open, problems,
    reports: reports.rows.map((r) => ({ id: r.id, householdId: r.account_id, documentId: r.policy_id, kind: REPORT_KINDS[r.kind as ReportKind] ?? r.kind,
      message: r.message, status: r.status, createdAt: r.created_at })),
  };
}

export type ReadingChange = { ok: true; message: string } | { ok: false; reason: string };

export async function startReadingRecords(admin: AdminUser): Promise<ReadingChange> {
  try { await startRecording(); } catch {
    await audit(admin, "start_reading_records", "failed", 0);
    return { ok: false, reason: "Couldn’t start just now. Try again." };
  }
  await audit(admin, "start_reading_records", "completed", 1);
  return { ok: true, message: "Recording has started." };
}

/** "fixed" tells the household so; "closed" (nothing to fix) says nothing; "open" puts it back. */
export async function settleReport(id: unknown, status: unknown, admin: AdminUser): Promise<ReadingChange> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id) || (status !== "fixed" && status !== "closed" && status !== "open")) return { ok: false, reason: "That report can’t be changed." };
  try {
    const { rowCount } = await query(`UPDATE reading_problem_reports SET status=$2, handled_at=CASE WHEN $2='open' THEN NULL ELSE now() END WHERE id=$1::uuid`, [id, status]);
    await audit(admin, "settle_reading_report", rowCount ? "completed" : "refused", rowCount ?? 0);
    return rowCount ? { ok: true, message: "Saved." } : { ok: false, reason: "That report is gone. Its document or household was deleted." };
  } catch { return { ok: false, reason: "Couldn’t save just now. Try again." }; }
}
