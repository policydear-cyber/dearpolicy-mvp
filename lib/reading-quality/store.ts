/**
 * What is kept to learn from reading mistakes (sql/reading-quality.sql). Runs on the trusted server connection; every
 * statement names the household and writes only for a document still on file, whose row it locks, so a delete in progress
 * is waited for and then seen.
 *
 * Recording a reading never fails or slows an upload: those functions never throw, and do nothing until recording has been
 * started (tables.ts). What a person does on purpose (sending a report, making the sharing choice) does say when it failed.
 */
import { query } from "@/lib/db/client";
import { withServiceTransaction } from "@/lib/db/authz-client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { LAYOUT_LIMITS, maskedLayout } from "./masked-layout";
import { KEEP_CARDS_DAYS, KEEP_LAYOUTS_DAYS, KEEP_REPORTS_DAYS, type ReadingProblem, type ReportKind } from "./problems";
import type { ReportCard } from "./report-card";
import { layoutSharingOffered, SHARING_WORDING_VERSION } from "./sharing";
import { recordingStarted } from "./tables";

/** Reports one household can send in a day: enough for a careful person, too few to fill the table by script. */
export const MAX_REPORTS_PER_DAY = 40;
/** How long a fixed report is mentioned to the household. */
export const FIXED_NOTE_DAYS = 30;

const quietly = async (what: string, work: () => Promise<unknown>) => {
  try { if (await recordingStarted()) await work(); }
  catch (error) { console.warn(`reading quality: ${what} was not recorded (${error instanceof Error ? error.name : "unknown"})`); }
};

/** The document's report card, replacing the one of its reading before. `offered` is for tests. */
export async function saveReportCard(accountId: string, policyId: string, make: ReportCard | (() => ReportCard), offered = layoutSharingOffered()): Promise<void> {
  await quietly("a report card", async () => {
    // Made in here, so that a mistake in making it is as harmless as one in keeping it.
    const card = typeof make === "function" ? make() : make;
    await query(
      `INSERT INTO reading_report_cards(policy_id, account_id, outcome, file_kind, page_count, scanned_pages, problems, read_at)
       SELECT p.id, p.account_id, $3, $4, $5, $6, $7::text[], now() FROM policies p WHERE p.id=$1 AND p.account_id=$2 AND ${activePredicate("p")} FOR SHARE OF p
       ON CONFLICT (policy_id) DO UPDATE SET outcome=EXCLUDED.outcome, file_kind=EXCLUDED.file_kind, page_count=EXCLUDED.page_count,
         scanned_pages=EXCLUDED.scanned_pages, problems=EXCLUDED.problems, read_at=now()
       WHERE reading_report_cards.account_id=EXCLUDED.account_id`,
      [policyId, accountId, card.outcome, card.fileKind, card.pageCount, card.scannedPages, card.problems]);
    // The layout belongs to this reading: one kept for the reading before goes, and is made again if it is still wanted.
    await query(`DELETE FROM reading_layouts WHERE policy_id=$1 AND account_id=$2`, [policyId, accountId]);
    if (card.problems.length && card.outcome !== "not_read") await keepLayout(accountId, policyId, offered);
  });
}

/** Problems found after the card was made (the benefit table is read last, sometimes in a later run). */
export async function addReadingProblems(accountId: string, policyId: string, problems: readonly ReadingProblem[], offered = layoutSharingOffered()): Promise<void> {
  if (!problems.length) return;
  await quietly("a reading problem", async () => {
    const added = await query(
      `UPDATE reading_report_cards SET problems=ARRAY(SELECT DISTINCT x FROM unnest(problems || $3::text[]) x ORDER BY x) WHERE policy_id=$1 AND account_id=$2`,
      [policyId, accountId, problems]);
    if (added.rowCount) await keepLayout(accountId, policyId, offered);
  });
}

/** Keeps the document's masked pages, only while the household's yes to the current wording stands. The choice's row is
 * locked with the insert, so a change of mind either comes first (nothing is kept) or deletes what was just kept. */
async function keepLayout(accountId: string, policyId: string, offered: boolean): Promise<void> {
  if (!offered || !(await sharesLayouts(accountId))) return;
  const { rows: pages } = await query<{ page_number: number; text: string }>(
    `SELECT pp.page_number, pp.text FROM policy_pages pp JOIN policies p ON p.id=pp.policy_id AND p.account_id=pp.account_id
      WHERE pp.policy_id=$1 AND pp.account_id=$2 AND ${activePredicate("p")} AND pp.text ~ '\\S' ORDER BY pp.page_number LIMIT ${LAYOUT_LIMITS.pages}`, [policyId, accountId]);
  if (!pages.length) return;
  // Names are masked because they are not on the kept list; these are hidden even where one is also an ordinary word.
  const { rows: names } = await query<{ name: string }>(
    `SELECT display_name AS name FROM family_members f WHERE f.account_id=$2 AND ${activePredicate("f")}
     UNION SELECT preferred_name FROM family_members f WHERE f.account_id=$2 AND ${activePredicate("f")}
     UNION SELECT detected_name FROM policy_detected_people WHERE policy_id=$1 AND account_id=$2
     UNION SELECT name FROM accounts a WHERE a.id=$2 AND ${activePredicate("a")}`, [policyId, accountId]);
  const layout = maskedLayout(pages.map((p) => ({ pageNumber: p.page_number, text: p.text })), names.map((n) => n.name ?? ""));
  await query(
    `INSERT INTO reading_layouts(policy_id, account_id, page_number, layout)
     SELECT p.id, p.account_id, (r->>'page')::int, r->>'layout' FROM jsonb_array_elements($3::jsonb) r
       JOIN policies p ON p.id=$1 AND p.account_id=$2 AND ${activePredicate("p")}
       JOIN household_reading_choices c ON c.account_id=p.account_id AND c.share_layouts AND c.wording_version=$4
       FOR SHARE OF p, c
     ON CONFLICT (policy_id, page_number) DO UPDATE SET layout=EXCLUDED.layout, created_at=now() WHERE reading_layouts.account_id=EXCLUDED.account_id`,
    [policyId, accountId, JSON.stringify(layout), SHARING_WORDING_VERSION]);
}

/** The household's standing yes to the current wording. */
export async function sharesLayouts(accountId: string): Promise<boolean> {
  const { rows } = await query(`SELECT 1 FROM household_reading_choices WHERE account_id=$1 AND share_layouts AND wording_version=$2`, [accountId, SHARING_WORDING_VERSION]);
  return rows.length > 0;
}

/** The owner's choice. No deletes every layout kept from the household, in the same transaction. */
export async function chooseSharing(accountId: string, share: boolean): Promise<void> {
  await withServiceTransaction(async (tx) => {
    await tx.query(
      `INSERT INTO household_reading_choices(account_id, share_layouts, wording_version, chosen_at) VALUES($1,$2,$3,now())
       ON CONFLICT (account_id) DO UPDATE SET share_layouts=EXCLUDED.share_layouts, wording_version=EXCLUDED.wording_version, chosen_at=now()`,
      [accountId, share, SHARING_WORDING_VERSION]);
    if (!share) await tx.query(`DELETE FROM reading_layouts WHERE account_id=$1`, [accountId]);
  });
}

export type ReportAbout = { documentId: string } | { personId: string };
/** Keeps what a person told us looks wrong. "not_found": not a document or person of this household. */
export async function saveProblemReport(accountId: string, about: ReportAbout, kind: ReportKind, message: string): Promise<"saved" | "not_found" | "too_many"> {
  const { rows } = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM reading_problem_reports WHERE account_id=$1 AND created_at > now() - interval '1 day'`, [accountId]);
  if (Number(rows[0]?.n ?? 0) >= MAX_REPORTS_PER_DAY) return "too_many";
  const saved = "documentId" in about
    ? await query(`INSERT INTO reading_problem_reports(account_id, policy_id, kind, message)
        SELECT p.account_id, p.id, $3, $4 FROM policies p WHERE p.id=$1 AND p.account_id=$2 AND ${activePredicate("p")} FOR SHARE OF p`, [about.documentId, accountId, kind, message])
    : await query(`INSERT INTO reading_problem_reports(account_id, family_member_id, kind, message)
        SELECT f.account_id, f.id, $3, $4 FROM family_members f WHERE f.id=$1 AND f.account_id=$2 AND ${activePredicate("f")} FOR SHARE OF f`, [about.personId, accountId, kind, message]);
  return saved.rowCount ? "saved" : "not_found";
}

/** Whose reported problem was fixed lately. One whose document (for a person: any of their documents) was read again since
 * the fix is left out: the page already shows it. */
export async function fixedReports(accountId: string): Promise<{ documents: string[]; people: string[] }> {
  const { rows } = await query<{ policy_id: string | null; family_member_id: string | null }>(
    `SELECT DISTINCT r.policy_id::text, r.family_member_id::text FROM reading_problem_reports r
      WHERE r.account_id=$1 AND r.status='fixed' AND r.handled_at > now() - make_interval(days => ${FIXED_NOTE_DAYS})
        AND NOT EXISTS (SELECT 1 FROM reading_report_cards c WHERE c.account_id=r.account_id AND c.read_at >= r.handled_at
          AND (c.policy_id=r.policy_id OR c.policy_id IN (SELECT m.policy_id FROM policy_members m WHERE m.family_member_id=r.family_member_id)))`, [accountId]);
  return { documents: rows.flatMap((r) => r.policy_id ?? []), people: rows.flatMap((r) => r.family_member_id ?? []) };
}

/** Daily (app/api/internal/jobs/run): what has been kept long enough goes. Never throws. */
export async function forgetOldReadingRecords(): Promise<void> {
  await quietly("the daily clear-out", async () => {
    await query(`DELETE FROM reading_problem_reports WHERE created_at < now() - make_interval(days => ${KEEP_REPORTS_DAYS})`);
    await query(`DELETE FROM reading_layouts WHERE created_at < now() - make_interval(days => ${KEEP_LAYOUTS_DAYS})`);
    await query(`DELETE FROM reading_report_cards WHERE read_at < now() - make_interval(days => ${KEEP_CARDS_DAYS})`);
    // Kept under a yes that no longer counts (the wording changed since): Account settings says "off", so nothing stays.
    await query(`DELETE FROM reading_layouts l WHERE NOT EXISTS (SELECT 1 FROM household_reading_choices c WHERE c.account_id=l.account_id AND c.share_layouts AND c.wording_version=$1)`, [SHARING_WORDING_VERSION]);
  });
}
