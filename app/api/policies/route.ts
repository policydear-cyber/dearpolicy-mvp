import { nameChangeNotes, type NameChangeNote } from "@/lib/family/name-change-load";
import { NOT_INSURANCE_SQL } from "@/lib/documents/not-insurance";
import { endedOnDocuments } from "@/lib/policies/ended-on-documents";
import { letterDateText } from "@/lib/documents/letter-date";
import type { EndedKind } from "@/lib/policies/ended-card-line";
import { NextResponse, type NextRequest } from "next/server";
import { isUuid,query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { scheduleRequestDrain } from "@/lib/jobs/request-drain";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { POLICY_PROCESSING_STOPPED_MESSAGE, userFacingScanResultDetail, type DocumentSafetyMode } from "@/lib/policies/quarantine/ui";
import { malwareScanningIntentionallyDisabled } from "@/lib/scanning/adapter";
import { livePolicyJob, POLICY_PROCESSING_JOB_TYPE, UNCLAIMED_STALL_MINUTES } from "@/lib/rag/processing-queue";
import { USER_ACTIONABLE_PROCESSING_ERRORS } from "@/lib/documents/processing-errors";
import { nameKeySql, notDismissedCondition } from "@/lib/policies/name-dismissals";
import { ensurePolicyMemberTierSchema, loadTableTiers, namedTierFor, tierOptionsForDocument } from "@/lib/policies/member-tier";
import { planChoiceAsked } from "@/lib/policies/plan-choice";
import { simpleChatEnabled } from "@/lib/simple-chat/flag";
import { READING_POLICY_SQL } from "@/lib/policies/document-filter";
import { maskIdentityText } from "@/lib/chat/identity-numbers";
import { readingCacheReady } from "@/lib/policies/read-failures";
import { CHOSEN_KEY } from "@/lib/policies/upload-owner";
import { replacedSchedules } from "@/lib/policies/replaced-schedules";
import { CONTINUED_SQL, PAGE_MARK_SQL, lastPageMark, missingLaterPages, pagesOnFileElsewhere, partialPage } from "@/lib/documents/partial-upload";
import { COPIES_KEPT_SQL, COPY_OF_SQL } from "@/lib/documents/copy-of";
import { EMPLOYER_PLAN_SQL } from "@/lib/policies/employer-plan";
import { APPLICATION_PAPER_SQL } from "@/lib/documents/application-paper";
import { comingScheduleSql } from "@/lib/policies/coming-schedules";
import { REPLACED_FROM_KEY, earlierScheduleSql, oneEachPeriod } from "@/lib/policies/earlier-schedules";
import { documentName } from "@/lib/policies/document-name";
import { isPolicyProcessingAllowed } from "@/lib/policies/quarantine/store";
export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

type PolicyRow = {
  id: string; family_member_id: string; insurer: string | null; product_name: string | null; policy_number: string | null;
  group_policy_number: string | null; policy_type: string | null; document_role: string | null; personal_coverage_confirmed: boolean;
  document_authority: number; document_authority_label: string | null; reading_policy: boolean; needs_review: boolean; review_reason: string | null; status: string;
  processing_status: string; processing_stage: string; processing_progress: number; processing_message: string | null;
  quarantine_status: string; scan_result_detail: string | null;
  original_filename: string; page_count: number | null; processing_error: string | null;
  linked_people: { id: string; name: string; relationship: string; source: string; planTier: string | null }[];
  insured_hints: { name: string | null; hint: string | null }[] | null;
  detected_people: { name: string; matchedFamilyMemberId: string | null }[]; created_at: Date;
  /** Family members whose full name the document's pages print, with the few characters before it (a title such as "Mr"),
   * only while a printed name on it is still unmatched: what an initial ("Mr S. Nkosi") may be offered as. */
  named_on_pages: { id: string; before: string }[];
  /** Printed names the household marked "Not in my family" on this document. */
  dismissed_names: string[];
  /** The person chosen at upload, as chosen (null when "Not sure", or uploaded before this was kept). */
  upload_choice: string | null;
  /** The first "Page N of M" the document's first stored page prints, as [N, M] (lib/documents/partial-upload.ts). */
  first_page_mark: string[] | null;
  /** The document's printed start (effective date), only to tell apart uploads of one policy from different years. */
  doc_start: string | null;
  last_page_mark: string[] | null;
  last_page_continued: boolean | null;
  stored_page_count: number | null;
  /** The earlier document this one looks like a re-scan of (lib/documents/copy-of.ts). */
  copy_of: string | null;
  copies_kept: number;
  letter_page: string | null;
};

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    scheduleRequestDrain(); // bounded job drain after the response (lib/jobs/request-drain.ts)
    const url = new URL(request.url);
    const familyMemberId = url.searchParams.get("familyMemberId");
    if (familyMemberId && !isUuid(familyMemberId)) return NextResponse.json({ policies: [] });

    await ensurePolicyMemberTierSchema();
    // A name the household said is not in its family stays hidden while nobody is linked to it.
    const notDismissed = await notDismissedCondition("pd");
    const hasReadingCache = await readingCacheReady(); // before the transaction: it asks the pool
    const policies = await createUserSupabaseClient(ctx.userId, async (client) => {
      const params: unknown[] = [ctx.householdId];
      let memberClause = "";
      if (familyMemberId) {
        params.push(familyMemberId);
        memberClause = ` AND EXISTS (SELECT 1 FROM policy_members x WHERE x.policy_id=p.id AND x.account_id=p.account_id AND x.family_member_id=$${params.length})`;
      }
      // What the document's own benefit reading found it to be (lib/policies/document-filter.ts readAsPolicyDocument);
      // false where this database has no benefit readings.
      const readings = await client.query<{ ok: boolean }>("SELECT to_regclass('public.benefit_readings') IS NOT NULL AS ok");
      const readingPolicy = readings.rows[0]?.ok ? READING_POLICY_SQL : "false";
      const uploadChoice = hasReadingCache ? `p.reading_cache->'${CHOSEN_KEY}'->>'member'` : "NULL";
      const result = await client.query<PolicyRow>(
        `SELECT p.id,p.family_member_id,p.insurer,p.product_name,p.policy_number,p.group_policy_number,p.policy_type,p.document_role,
         p.personal_coverage_confirmed,p.document_authority,p.document_authority_label,p.needs_review,
         ${readingPolicy} AS reading_policy,${uploadChoice} AS upload_choice,p.review_reason,p.status,
         p.processing_status,p.processing_stage,p.processing_progress,p.processing_message,p.quarantine_status,p.scan_result_detail,p.original_filename,p.page_count,p.processing_error,p.created_at,
         COALESCE((SELECT json_agg(json_build_object('id',f.id,'name',f.display_name,'relationship',f.relationship,'source',pm.source,'planTier',pm.benefit_tier) ORDER BY f.display_name)
           FROM policy_members pm JOIN family_members f ON f.id=pm.family_member_id WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND ${activePredicate("f")}),'[]'::json) AS linked_people,
         COALESCE((SELECT json_agg(json_build_object('name',pd.detected_name,'matchedFamilyMemberId',pd.matched_family_member_id) ORDER BY pd.detected_name)
           FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id
             ${notDismissed ? `AND (pd.matched_family_member_id IS NOT NULL OR ${notDismissed})` : ""}),'[]'::json) AS detected_people,
         -- Names the household said are not its family that the document still prints, so the card can offer to take that
         -- back after its notice is gone (TE2 new-household round 24). Empty before the dismissals table exists.
         ${notDismissed ? `COALESCE((SELECT json_agg(DISTINCT nd.detected_name) FROM policy_name_dismissals nd WHERE nd.policy_id=p.id AND nd.account_id=p.account_id
           AND EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id AND ${nameKeySql("pd.detected_name")}=nd.name_key)),'[]'::json)` : "'[]'::json"} AS dismissed_names,
         -- TE2 round 71 #4: who the pages print in full, for an unmatched name with an initial (lib/family/name-words.ts).
         CASE WHEN EXISTS(SELECT 1 FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id AND pd.matched_family_member_id IS NULL)
         THEN (SELECT COALESCE(json_agg(json_build_object('id',x.id,'before',x.before)),'[]'::json) FROM (
           SELECT DISTINCT ON (f.id) f.id, substring(t.flat FROM greatest(1,t.at-12) FOR t.at-greatest(1,t.at-12)) AS before
             FROM family_members f
             CROSS JOIN LATERAL (SELECT regexp_replace(lower(pg.text),'[[:space:]]+',' ','g') AS flat FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id) pgt
             CROSS JOIN LATERAL (SELECT pgt.flat, lower(regexp_replace(trim(f.display_name),'[[:space:]]+',' ','g')) AS name) n
             CROSS JOIN LATERAL (SELECT n.flat, n.name, position(n.name IN n.flat) AS at) t
            WHERE f.account_id=p.account_id AND ${activePredicate("f")} AND length(t.name)>=5 AND t.at>0
              AND substring(t.flat FROM t.at+length(t.name) FOR 1) !~ '[[:alpha:]]' AND (t.at=1 OR substring(t.flat FROM t.at-1 FOR 1) !~ '[[:alpha:]]')
            ORDER BY f.id) x) ELSE '[]'::json END AS named_on_pages,
         -- TE2 round 54 #1: a document that starts on "Page 2 of 4" is part of one (lib/documents/partial-upload.ts).
         (SELECT regexp_match(pg.text,'${PAGE_MARK_SQL}','i') FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id ORDER BY pg.page_number LIMIT 1) AS first_page_mark,
         p.effective_date::text AS doc_start,
         -- TE2 round 63 #3: the last stored page prints "Page 1 of 2", so later pages were never uploaded.
         (SELECT regexp_match(pg.text,'${PAGE_MARK_SQL}','i') FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id ORDER BY pg.page_number DESC LIMIT 1) AS last_page_mark,
         (SELECT pg.text ~* '${CONTINUED_SQL}' FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id ORDER BY pg.page_number DESC LIMIT 1) AS last_page_continued,
         (SELECT count(*)::int FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id) AS stored_page_count,
         -- TE2 round 56 #2: a re-scan of a document already on file (lib/documents/copy-of.ts).
         ${COPY_OF_SQL} AS copy_of,
         -- TE2 round 146 #2: the same schedule uploaded again and set aside as a copy is not listed; this one says so.
         ${COPIES_KEPT_SQL} AS copies_kept,
         -- TE2 round 158 #3: two letters about one policy are told apart by the day each prints (lib/documents/letter-date.ts).
         CASE WHEN p.document_role IN ('insurer_letter','claim_decision') THEN (SELECT left(pg.text,3000) FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number=1 LIMIT 1) END AS letter_page,
         -- TE2 round 91 #2: an acknowledgement of application whose cover has not started (lib/documents/application-paper.ts).
         ${APPLICATION_PAPER_SQL("p")} AS application_paper,
         -- TE2 round 187 #4: an everyday bill is no insurance paper (lib/documents/not-insurance.ts).
         ${NOT_INSURANCE_SQL("p")} AS not_insurance,
         -- TE2 round 156 #3: an employer's scheme is not a "Personal policy" (lib/policies/employer-plan.ts).
         ${EMPLOYER_PLAN_SQL("p")} AS employer_plan,
         -- Round 5: the people the document names and the tier each is covered
         -- as (employee / spouse / child), for the "who does this cover" picker.
         CASE WHEN jsonb_typeof(p.extracted_json->'insuredPeople')='array' THEN
           (SELECT json_agg(json_build_object('name',ip->>'name','hint',ip->>'relationshipHint'))
              FROM jsonb_array_elements(p.extracted_json->'insuredPeople') ip) END AS insured_hints
         FROM policies p WHERE p.account_id=$1 AND p.superseded_at IS NULL AND p.lifecycle_state='active' ${memberClause}
         ORDER BY CASE WHEN p.processing_status IN ('queued','extracting','indexing') THEN 0 ELSE 1 END,
                  p.needs_review DESC,p.personal_coverage_confirmed DESC,p.document_authority DESC,p.created_at DESC`,
        params,
      );
      // Overlay the newest household correction per field (append-only log;
      // the policies row itself keeps the AI-extracted original).
      const corrected = await client.query<{ policy_id: string; field_name: string; corrected_value: unknown }>(
        `SELECT DISTINCT ON (policy_id, field_name) policy_id, field_name, corrected_value
           FROM policy_corrections WHERE account_id=$1 ORDER BY policy_id, field_name, created_at DESC`,
        [ctx.householdId],
      );
      const overlays = new Map<string, Record<string, string>>();
      for (const row of corrected.rows) {
        if (typeof row.corrected_value !== "string") continue;
        const entry = overlays.get(row.policy_id) ?? {};
        entry[row.field_name] = row.corrected_value;
        overlays.set(row.policy_id, entry);
      }
      const tableTiers = await loadTableTiers(client, ctx.householdId, result.rows.map((r) => r.id));
      // A document uploaded in parts ("Page 1 of 2" and "Page 2 of 2" as two files of the same policy): together they are the
      // whole document, so neither is told to upload it (TE2 round 117 #1). Read from the printed marks, as each part's own note.
      for (const r of result.rows) r.last_page_mark = lastPageMark(r.first_page_mark, r.last_page_mark, r.stored_page_count, r.page_count) as PolicyRow["last_page_mark"];
      const marks = result.rows.map((r) => {
        const first = partialPage(r.first_page_mark, false), last = missingLaterPages(r.last_page_mark, r.stored_page_count, r.last_page_continued === true);
        const lastMark = r.last_page_mark?.length === 2 && Number(r.last_page_mark[0]) >= 1 && Number(r.last_page_mark[1]) >= Number(r.last_page_mark[0]) ? { last: Number(r.last_page_mark[0]), of: Number(r.last_page_mark[1]) } : null;
        // A last mark the page rule set aside (a re-paginated pack, a "continued" page) says nothing sure: that upload is left out.
        const sure = !!lastMark && (lastMark.last === lastMark.of || (!!last && !("continued" in last) && last.last === lastMark.last));
        return { id: r.id, policy_number: sure ? r.policy_number : null, insurer: r.insurer, member: r.family_member_id ?? null, role: r.document_role, start: r.doc_start, first, last: lastMark };
      });
      const wholeInParts = pagesOnFileElsewhere(marks);
      return result.rows.map(({ insured_hints, first_page_mark, last_page_mark, last_page_continued, stored_page_count, letter_page, doc_start: _docStart, ...rest }) => {
        const inParts = wholeInParts.has(rest.id);
        const base = { ...rest, partial_page: inParts ? null : partialPage(first_page_mark, rest.personal_coverage_confirmed), missing_pages: inParts ? null : missingLaterPages(last_page_mark, stored_page_count, last_page_continued === true), letter_date: letterDateText(letter_page) };
        const columns = tableTiers.get(base.id) ?? [];
        const tierOptions = tierOptionsForDocument({ hints: (insured_hints ?? []).map((h) => h.hint), groupPolicyNumber: base.group_policy_number, policyType: base.policy_type, tableTiers: columns });
        // Who the document names, and as which tier -- used to pre-select.
        const namedTiers = (insured_hints ?? []).filter((h) => h.name).map((h) => ({ name: h.name as string, tier: namedTierFor(h.hint, tierOptions, columns) }));
        const row = { ...base, tier_options: tierOptions, named_tiers: namedTiers };
        const overlay = overlays.get(row.id);
        if (!overlay) return row;
        return {
          ...row,
          insurer: overlay.insurer ?? row.insurer,
          product_name: overlay.product_name ?? row.product_name,
          policy_number: overlay.policy_number ?? row.policy_number,
          policy_type: overlay.policy_type ?? row.policy_type,
        };
      });
    });
    // A document stuck in an in-flight status whose background job died
    // permanently can only be recovered through Re-analyse, so the UI needs
    // to know "stalled" from "being analysed". Jobs are service-only; this
    // reads them on the trusted connection, scoped to the policies the RLS
    // query above already authorised, and the 2-minute grace covers the
    // window between a policy being marked queued and its job row landing.
    // A job still queued that nothing has claimed for UNCLAIMED_STALL_MINUTES
    // is stalled too: nothing is running it (25 Oct), and Try again starts it.
    // The one later re-read intake schedules after a reading-service failure
    // (key `<id>:retry-read`, lib/rag/ingest.ts) backs the document too: while
    // it waits, the document is not stalled and Try again is not offered (TE).
    // A document on hold for its malware scan is never stalled either: it waits on its scan, the Scanning notice says so,
    // and Try again could not start it (the reprocess route refuses until the scan is clean; Critic R312).
    const inFlightIds = policies.filter((p) => ["queued", "extracting", "indexing"].includes(p.processing_status)).map((p) => p.id);
    const stalledIds = new Set<string>();
    if (inFlightIds.length) {
      const stalledRows = await query<{ id: string }>(
        `SELECT p.id FROM policies p
          WHERE p.account_id=$1 AND p.id=ANY($2::uuid[]) AND ${activePredicate("p")}
            AND p.updated_at < now() - interval '2 minutes'
            AND p.quarantine_status IN ('scan_clean','not_scanned_prototype')
            AND NOT EXISTS (SELECT 1 FROM background_jobs j
                  WHERE j.job_type=$3 AND j.idempotency_key IN (p.id::text, p.id::text || ':retry-read')
                    AND ${livePolicyJob("j", "$4")})`,
        [ctx.householdId, inFlightIds, POLICY_PROCESSING_JOB_TYPE, UNCLAIMED_STALL_MINUTES],
      );
      for (const stalledRow of stalledRows.rows) stalledIds.add(stalledRow.id);
    }
    // scan_result_detail is operator-facing (it can hold a scanner's analysis
    // id and engine counts); only a fixed, category-level string is returned.
    // processing_error holds the raw pipeline error for operators; the UI only
    // needs to know that analysis stopped, so a fixed string is returned.
    const documentSafetyMode: DocumentSafetyMode = malwareScanningIntentionallyDisabled() ? "not_scanned_prototype" : "malware_scan";
    // Whether the page asks which plan each covered person is on: not when the household's Coverage and chat both run
    // on the benefit table, which never reads the plan (lib/policies/plan-choice.ts). Stored plans are returned as before.
    const benefitTable = await import("@/lib/benefit-table/app").then((m) => m.benefitTableLive(ctx.householdId)).catch(() => false);
    const planChoice = planChoiceAsked({ benefitTable, simpleChat: simpleChatEnabled(process.env, ctx.householdId) });
    // An earlier schedule replaced by a renewal on file (lib/policies/replaced-schedules.ts). Nothing when unknown.
    let replaced = new Set<string>();
    // Not while a document is being read: a polling page would repeat the table read (Critic #938); the flag waits for the list to settle.
    if (benefitTable && policies.length > 1 && !inFlightIds.length) {
      try {
        const { tableFor } = await import("@/lib/benefit-table/service");
        const { appDb } = await import("@/lib/benefit-table/app");
        replaced = replacedSchedules((await tableFor(appDb, ctx.householdId)).table);
      } catch (error) { console.warn("Replaced schedules unavailable:", error instanceof Error ? error.message : error); }
    }
    // A policy its insurer's page says was surrendered, cancelled, matured or ended: its documents' cards say so (TE2 round
    // 144 #2). Not while a document is being read, as above; nothing when unknown.
    let ended = new Map<string, EndedKind>();
    if (policies.length > 1 && !inFlightIds.length) {
      try { ended = await endedOnDocuments(ctx.householdId); }
      catch (error) { console.warn("Ended policies unavailable:", error instanceof Error ? error.message : error); }
    }
    // Last year's schedule after a renewal: listed apart, read-only, with its period (lib/policies/earlier-schedules.ts).
    // One uploaded before it starts is listed apart too, with its start (lib/policies/coming-schedules.ts).
    const { earlier, coming } = await createUserSupabaseClient(ctx.userId, async (client) => {
      const params: unknown[] = [ctx.householdId];
      let memberClause = "";
      if (familyMemberId) {
        params.push(familyMemberId);
        memberClause = ` AND EXISTS (SELECT 1 FROM policy_members x WHERE x.policy_id=p.id AND x.account_id=p.account_id AND x.family_member_id=$${params.length})`;
      }
      const listed = async (which: string) => oneEachPeriod((await client.query<{ id: string; product_name: string | null; original_filename: string; insurer: string | null; document_role: string | null; policy_number: string | null; effective_date: string | null; renewal_or_expiry_date: string | null; quarantine_status: string }>(
        `SELECT p.id::text,p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number,p.effective_date::text AS effective_date,
                coalesce(((p.extracted_json->>'${REPLACED_FROM_KEY}')::date-1),p.renewal_or_expiry_date)::text AS renewal_or_expiry_date,p.quarantine_status
           FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND ${which} ${memberClause}`, params)).rows);
      return { earlier: await listed(earlierScheduleSql("p")), coming: await listed(comingScheduleSql("p")) };
    }).catch((error) => { console.warn("Earlier schedules unavailable:", error instanceof Error ? error.message : error); return { earlier: [], coming: [] }; });
    // A printed name waiting for the owner that an insurer's letter says was changed (lib/family/name-change.ts, TE2 round 177 #1).
    const nameChanges = await nameChangeNotes(ctx.householdId, policies.filter((p) => p.processing_status === "ready").map((p) => ({ id: p.id, policy_number: p.policy_number, insurer: p.insurer,
      names: p.detected_people.filter((n) => !n.matchedFamilyMemberId).map((n) => n.name) }))).catch(() => new Map<string, NameChangeNote[]>());
    const apart = (e: (typeof earlier)[number]) => ({ id: e.id, name: maskIdentityText(documentName(e)), from: e.effective_date, to: e.renewal_or_expiry_date,
      original_filename: maskIdentityText(e.original_filename ?? ""), canOpen: isPolicyProcessingAllowed({ quarantine_status: e.quarantine_status ?? "" }) });
    return NextResponse.json({
      householdId: ctx.householdId,
      documentSafetyMode,
      planChoice,
      earlier: earlier.map(apart), coming: coming.map(apart),
      policies: policies.map((p) => ({
        ...p,
        // The names and notes a card shows, with ID numbers masked as on every other screen (lib/chat/identity-numbers.ts).
        // Detected names are not changed: the page sends them back to link a person.
        original_filename: maskIdentityText(p.original_filename ?? ""), product_name: p.product_name && maskIdentityText(p.product_name),
        processing_message: p.processing_message && maskIdentityText(p.processing_message), review_reason: p.review_reason && maskIdentityText(p.review_reason),
        scan_result_detail: userFacingScanResultDetail(p),
        processing_stalled: stalledIds.has(p.id),
        ...(replaced.has(p.id) ? { replaced_by_later: true } : {}),
        ...(nameChanges.has(p.id) ? { name_changes: nameChanges.get(p.id)!.map(({ name, memberId, memberName, line }) => ({ name, memberId, memberName, line })) } : {}),
        ...(ended.has(p.id) ? { ended: ended.get(p.id) } : {}),
        processing_error: p.processing_error ? (USER_ACTIONABLE_PROCESSING_ERRORS.has(p.processing_error) ? p.processing_error : POLICY_PROCESSING_STOPPED_MESSAGE) : null,
      })),
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
