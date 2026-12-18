/**
 * A notice from the insurer that a policy lapsed ("Notice of Lapse": "Your policy lapsed on 15 August 2026 … You may
 * apply to reinstate it within 3 years"). Reading files it as a notice ("other", lib/documents/messy.ts
 * statusNoticeRole), never as cover, so until now its lapse appeared nowhere and Home invited "ask what it covers"
 * (TE2 round 61 #2). The lapse is the one printedPolicyLapse finds (the policy itself lapsed on a printed date, no later
 * reinstatement, no "remains in force"); the notice proves only what it prints, never cover or an amount.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";

/** "You may apply to reinstate it", "can be reinstated", "apply for reinstatement": the notice says a way back exists. */
const MAY_REINSTATE = /\b(?:may|can|could)\s+(?:(?:still\s+)?(?:apply|ask)\s+(?:to|for)\s+)?(?:reinstate\w*|revive|revival)\b|\b(?:may|can|could)\s+be\s+(?:reinstated|revived)\b|\bapply\s+(?:to\s+reinstate|for\s+(?:its\s+|the\s+)?reinstatement)\b/i;

/** The lapse a notice prints, or null. Pure. */
export function lapseNoticeOf(pages: { page: number; text: string }[]): LapseNotice | null {
  const lapse = printedPolicyLapse(pages);
  if (!lapse?.printed) return null;
  return { printed: lapse.printed, mayReinstate: pages.some((p) => MAY_REINSTATE.test(p.text.replace(/\s+/g, " "))) };
}

import type { LapseNotice, LapseNoticeDoc } from "@/lib/policies/lapse-notice-line";
export type { LapseNotice, LapseNoticeDoc };

/** The person's own notices (role "other", linked to them, current) that print a lapse. Notices are short: only the
 * first three pages are read. */
export async function lapseNoticesFor(accountId: string, familyMemberId: string): Promise<LapseNoticeDoc[]> {
  const docs = await query<Omit<LapseNoticeDoc, keyof LapseNotice>>(
    `SELECT p.id::text AS id,p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number FROM policies p
      WHERE p.account_id=$1 AND p.document_role='other' AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
      ORDER BY p.created_at DESC LIMIT 12`, [accountId, familyMemberId]);
  if (!docs.rows.length) return [];
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number`,
    [accountId, docs.rows.map((d) => d.id)]);
  return docs.rows.flatMap((d) => {
    const notice = lapseNoticeOf(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text ?? "" })));
    return notice ? [{ ...d, ...notice }] : [];
  });
}
