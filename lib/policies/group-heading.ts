/** A benefit group's heading on the Benefits pages. Two documents can print the same readable name ("Insurer policy
 * wording"): those are told apart as "1 of 2". Runs in the browser: no database code here. */
import { isCodeName } from "@/lib/policies/document-name";

export type Named = { productName: string | null; documentName: string; insurer?: string | null };

/** Which group a benefit is shown in: one per plan of one insurer, and one per document with no plan name. A plan name is
 * not unique across insurers: a reader may take a section heading as the plan ("Hospitalisation" on a travel insurer's
 * table and on a group scheme's summary), and two insurers' rows must never share one group, its insurer and its owners. */
export function benefitGroupKey(b: { productName: string | null; insurer?: string | null; policyId: string }): string {
  // With no insurer read, nothing shows the two plans are one insurer's, so each document keeps its own group (Critic R396 L1).
  const insurer = b.insurer?.trim();
  if (b.productName == null) return "doc:" + b.policyId;
  return insurer ? insurer + "\u0000" + b.productName : "doc:" + b.policyId + "\u0000" + b.productName;
}

export function groupHeading(groups: [string, Named[]][], key: string): string {
  // A filing or system code stored as the plan ("1105 CD-594 COI_SAF", "SGGRP_COI_APP") is not a name a household reads:
  // the group is headed by its document's name instead (Live tester 12 Dec).
  const name = (rows: Named[]) => { const product = rows[0].productName?.trim(); return product && !isCodeName(product) ? rows[0].productName! : rows[0].documentName; };
  const own = groups.find(([k]) => k === key)?.[1];
  if (!own) return key;
  // Numbered only among groups the page cannot tell apart: same name and same insurer (the insurer heads each group).
  const insurer = (rows: Named[]) => rows[0].insurer?.trim() || null;
  const same = groups.filter(([, rows]) => name(rows) === name(own) && insurer(rows) === insurer(own));
  return same.length > 1 ? name(own) + " (" + (same.findIndex(([k]) => k === key) + 1) + " of " + same.length + ")" : name(own);
}
