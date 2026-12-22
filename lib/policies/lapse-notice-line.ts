/** Home's words for an insurer's lapse notice (lib/policies/lapse-notice.ts). Pure, safe for the browser. */
export type LapseNotice = { printed: string; mayReinstate: boolean };
export type LapseNoticeDoc = { id: string; product_name: string | null; original_filename: string | null; insurer: string | null; document_role: string | null; policy_number: string | null } & LapseNotice;

/** What lapsed and when, as printed, and whether the notice offers reinstatement. Never more than the notice prints. */
export function lapseNoticeLine(title: string, notice: LapseNotice): string {
  return `${title} lapsed on ${notice.printed}, as printed in the insurer's notice.${notice.mayReinstate ? " The notice says it may be reinstated." : ""}`;
}
