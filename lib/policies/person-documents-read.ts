import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { NO_POLICY_DATES_ROLES } from "@/lib/documents/paper-kinds";
import { APPLICATION_PAPER_SQL } from "@/lib/documents/application-paper";

/** How many of a person's current documents were read and could print their policy dates (a schedule, a certificate or
 * a paper of unknown kind; never a letter, receipt, payment paper or a wording, summary or brochure, which only a schedule
 * upload helps: Critic on #1189): a page with nothing to show for them says these were read, instead of asking
 * for an upload already made (TE2 round 78 #3: Life stages said "No policies on file… Upload a policy schedule" beside
 * two read policies whose kind the reading could not confirm). */
export const PERSON_DOCUMENTS_READ_SQL = (roles: readonly string[] = NO_POLICY_DATES_ROLES) => `SELECT count(DISTINCT p.id)::int AS count FROM policy_members pm
  JOIN policies p ON p.id=pm.policy_id AND p.account_id=pm.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")}
  WHERE pm.account_id=$1 AND pm.family_member_id=$2 AND p.processing_status='ready'
    AND (p.document_role IS NULL OR p.document_role NOT IN (${roles.map((r) => `'${r}'`).join(",")}))`;

/** A person's current, read applications whose cover has not started (the same test Home's application line uses,
 * lib/family/opening-person.ts), and their other read documents that could print a premium (outside `roles`, not an
 * application). Premiums says "cover has not started" only when the second is 0: a read schedule beside a pending
 * application keeps its own line (Critic on #1301; TE2 round 121 #3). */
export const PERSON_APPLICATIONS_SQL = (roles: readonly string[]) => `SELECT count(DISTINCT p.id) FILTER (WHERE ${APPLICATION_PAPER_SQL("p")})::int AS applications,
  count(DISTINCT p.id) FILTER (WHERE NOT ${APPLICATION_PAPER_SQL("p")} AND (p.document_role IS NULL OR p.document_role NOT IN (${roles.map((r) => `'${r}'`).join(",")})))::int AS others
  FROM policy_members pm JOIN policies p ON p.id=pm.policy_id AND p.account_id=pm.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")}
  WHERE pm.account_id=$1 AND pm.family_member_id=$2 AND p.processing_status='ready'`;

/** The person's applications whose cover has not started, or 0 when any other read document of theirs could print a premium. */
export async function personApplications(accountId: string, memberId: string, roles: readonly string[]): Promise<number> {
  const row = (await query<{ applications: number; others: number }>(PERSON_APPLICATIONS_SQL(roles), [accountId, memberId])).rows[0];
  return row && !Number(row.others) ? Number(row.applications) : 0;
}

/** `roles`: the roles left out; by default those that can't print policy dates, NO_PREMIUM_ROLES for Premiums. */
export async function personDocumentsRead(accountId: string, memberId: string, roles: readonly string[] = NO_POLICY_DATES_ROLES): Promise<number> {
  return Number((await query<{ count: number }>(PERSON_DOCUMENTS_READ_SQL(roles), [accountId, memberId])).rows[0]?.count ?? 0);
}
