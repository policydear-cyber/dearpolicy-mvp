"use client";

import { relationshipLabel } from "@/lib/family/relationship-label";
import { withoutLeadingHonorific } from "@/lib/family/honorific";
import { BENEFITS_NOTE_KEY, reviewNotes } from "@/lib/documents/review-note";
import { ANOTHER_HOUSEHOLD_MESSAGE } from "@/lib/household/another-household-message";
import { stillUnsure } from "@/lib/policies/unsure-name";
import { missingLaterPagesLine, partialPageLine, type MissingPages, type PartialPage } from "@/lib/documents/partial-upload";
import { copiesKeptLine, copyOfLine } from "@/lib/documents/copy-of";
import { endedCardLine, type EndedKind } from "@/lib/policies/ended-card-line";
import { isMatchedWording, matchedKind, referenceLinkLine } from "@/lib/policies/reference-link-note";
import { asksReread } from "@/lib/documents/asks-reread";
import { Icon } from "@/components/icons";
import { TellUs, useFixedReports } from "@/components/tell-us";
import Link from "next/link";
import { lineFigure, linePeriodWords } from "@/lib/coverage/line-period";
import { formatMoney } from "@/lib/format/currency";
import { isoDateWords } from "@/lib/format/detail-date";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isPolicyQuarantineHeld, isPolicyScanRejected, policyQuarantineLabel } from "@/lib/policies/quarantine/ui";
import { customerError, isAlreadyOnFile } from "@/components/customer-text";
import { NO_CONNECTION_MESSAGE, send } from "@/components/customer-fetch";
import { READING_LIMIT_RESETS, attachedDocumentsAdvice, coverReadingPending, failedDocumentAdvice, longListAdvice, noNumberAdvice, notReadPagesAdvice, readInPartAdvice, unreadablePagesAdvice } from "@/lib/documents/failure-advice";
import { UPLOAD_ACCEPT, acceptedUpload } from "@/lib/documents/upload-accept";
import { otherKindByName } from "@/lib/documents/other-kind";
import { FINISH_LIMIT_MS, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, UploadError, uploadPolicyDocument } from "@/components/upload-document";
import { OwnerOnlyNote, useCanManageHousehold } from "@/components/household-role";
import { UpgradeLink, UpgradePrompt, usePlanStatus } from "@/components/plan-status";
import { POLL_LIMIT_MS, pollDelay } from "@/lib/documents/poll-schedule";
import { leftTheFold, splitAfter } from "@/lib/policies/held-rows";
import { canFold } from "@/lib/policies/fold-documents";
import { CONFIRM_READ_AGAIN, LONG_WAIT_MINUTES, documentReadLabel, unitOnly, isReadingFinishedLine, mayHaveArrived, CHANGE_NOT_CONFIRMED, CHANGE_NOT_SENT, isReadingNotice, pressReadAgain, readingFinishedSummary, readingNotice, readingWaitCopy } from "@/lib/documents/upload-problems";
import type { ReadingDocument } from "@/components/reading-status";
import { coverSheet, documentFoundLabels, documentTableKinds, OTHER_LABEL, type KindRow } from "@/components/cover-kinds";
import { NOT_FAMILY_KEY } from "@/components/device-memory";
import { initialSuggestion } from "@/lib/family/name-words";
import { coversPlanPrompt } from "@/lib/policies/plan-choice";
import { documentCardTitle, sameName, shownMatchedName } from "@/lib/policies/document-name";
import { PRODUCT_INFO, authorityLabel, coverageSavedNotice, cardKindLabel, documentFilter, documentRoleLabel, plainAuthority, readAsPolicyDocument } from "@/lib/policies/document-filter";
import { uploadOverrideLine } from "@/lib/policies/upload-override";
import { offersOneTapApply, uploadedFor, uploadedForName } from "@/lib/policies/uploaded-for";
import { namedAsFor } from "@/lib/policies/named-as-for";
import { PolicyFolders } from "@/components/policy-folders";
import { cardFolderNames, type FolderView } from "@/lib/policies/folder-view";
import { shownInsurer } from "@/lib/policies/insurer-name";

/* V1.1: the household library shows what each document is, whose it is and
 * whether it is ready -- never processing stages, page counts, search-index
 * state, raw processing errors or confidence scores. Those, with field
 * corrections, are in the operator area (/operator/documents). Processing
 * failures are retried automatically; a document that stays unreadable gets
 * one plain sentence about what is unavailable, a "Try reading it again"
 * button, and what to do if that fails. */

type Member = { id: string; display_name: string; relationship: string; policy_count: number };
type LinkedPerson = { id: string; name: string; relationship: string; source: string; planTier?: string | null };
type DetectedPerson = { name: string; matchedFamilyMemberId: string | null };
type Policy = {
  id: string;
  insurer: string | null;
  product_name: string | null;
  policy_number: string | null;
  group_policy_number: string | null;
  policy_type: string | null;
  document_role: string | null;
  personal_coverage_confirmed: boolean;
  document_authority: number;
  /** An application whose cover has not started (lib/documents/application-paper.ts). */
  application_paper?: boolean | null;
  not_insurance?: boolean | null;
  /** An employer's scheme, as its page prints (lib/policies/employer-plan.ts). */
  employer_plan?: boolean | null;
  document_authority_label: string | null;
  reading_policy?: boolean;
  needs_review: boolean;
  review_reason: string | null;
  processing_status: string;
  processing_stage: string;
  processing_progress: number;
  processing_message: string | null;
  quarantine_status: string;
  scan_result_detail: string | null;
  original_filename: string;
  page_count: number | null;
  processing_error: string | null;
  processing_stalled?: boolean;
  linked_people: LinkedPerson[];
  detected_people: DetectedPerson[];
  /** What an insurer's letter on file says about a changed name (lib/family/name-change.ts). */
  name_changes?: { name: string; memberId: string; memberName: string; line: string }[];
  named_on_pages?: { id: string; before: string }[];
  /** Printed names the household marked "Not in my family" on it (GET /api/policies); optional from an older server. */
  dismissed_names?: string[];
  /** Only an earlier schedule of a renewal on file (GET /api/policies, lib/policies/replaced-schedules.ts). */
  replaced_by_later?: boolean;
  /** Who was chosen at upload, as chosen (none for "Not sure" or an older upload). */
  upload_choice?: string | null;
  /** Its first page prints "Page N of M" with N > 1 and it is nobody's own cover (lib/documents/partial-upload.ts). */
  partial_page?: PartialPage | null;
  /** Its last stored page prints "Page 1 of 2" or "Continued on page 2": later pages were never uploaded. */
  missing_pages?: MissingPages | null;
  /** The earlier document this one looks like a re-scan of (lib/documents/copy-of.ts). */
  copy_of?: string | null;
  copies_kept?: number;
  /** The day a letter prints as its own, "2 Sep 2026" (lib/documents/letter-date.ts). */
  letter_date?: string | null;
  /** Its policy ended, as the insurer's own page prints it (lib/policies/ended-on-documents.ts). */
  ended?: EndedKind;
  /** Cover tiers the document describes (e.g. Employee / Spouse / Child). */
  tier_options?: string[];
  /** Who the document names, and as which tier. */
  named_tiers?: { name: string; tier: string | null }[];
};
type Filter = "all" | "personal" | "reference" | "attention";

const ACTIVE_STATUSES = new Set(["queued", "uploaded", "extracting", "indexing"]);
function isProcessing(policy: Policy) { return ACTIVE_STATUSES.has(policy.processing_status); }
const DOCUMENTS_SHOWN_FIRST = 8;
/** A question for the owner on the card: a printed name not yet placed, a name matched only by part of it, or the upload choice
 * overridden by the names printed in it. Who a document is for is where a wrong amount starts, so these stay in view. */
function asksTheOwner(policy: Policy, family: Member[], notFamily: string[]) {
  if (policy.detected_people.some((p) => !p.matchedFamilyMemberId && !notFamily.includes(`${policy.id}:${p.name}`))) return true;
  if (policy.detected_people.some((p) => { const m = p.matchedFamilyMemberId ? family.find((f) => f.id === p.matchedFamilyMemberId) : null; return !!m && matchedByPart(m.display_name, p.name); })) return true;
  return !!uploadOverrideLine({ uploadChoice: policy.upload_choice, linkedIds: policy.linked_people.map((l) => l.id), named: policy.detected_people.map((p) => ({ name: p.name, memberId: p.matchedFamilyMemberId })) }, family);
}
/** A card behind the fold has nothing to answer (lib/policies/fold-documents.ts): read, placed, plan settled, benefits read. */
function foldable(policy: Policy, family: Member[], notFamily: string[], planChoice: boolean, benefitState: boolean) {
  // A card that says "Looks like a copy of the earlier … If it is, delete this one." asks the owner to act: it stays in view
  // and is counted under "Needs a look" (TE2 round 87 #3).
  if (policy.copy_of && policy.processing_status === "ready") return false;
  const covered = policy.linked_people.filter((p) => p.source !== "scheme_reference_match");
  const referenceLinkCount = policy.linked_people.length - covered.length;
  return canFold({
    busy: isProcessing(policy) || isQuarantineHeld(policy) || isScanRejected(policy),
    notReadyLabel: documentReadLabel(policy).tone !== "ready",
    needsReview: !!policy.needs_review,
    ready: policy.processing_status === "ready",
    hasProcessingError: !!policy.processing_error,
    asksWho: asksTheOwner(policy, family, notFamily),
    coveredCount: covered.length,
    referenceLinkCount,
    planMissing: coversPlanPrompt({ tierOptions: policy.tier_options ?? [], covered, planChoice }).planMissing,
    benefitState,
  });
}
const isQuarantineHeld = isPolicyQuarantineHeld;
const isScanRejected = isPolicyScanRejected;
const quarantineLabel = policyQuarantineLabel;
const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const fileSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
type Named = Pick<Policy, "product_name" | "original_filename" | "insurer" | "document_role" | "policy_number">;
/** What a household calls a document: the same name sentences give it (lib/policies/document-name.ts) -- its product,
 * else a readable file name a person chose, else insurer and kind ("Singlife policy wording"), never a made-up file name. */
function documentName(policy: Named) {
  return documentCardTitle(policy);
}
/** A document's kind in a household's words; the stored role name is internal ("personal_schedule"). */
const roleLabel = documentRoleLabel;
/** How much a document says about the household's own cover, in their words: the stored labels are internal. */
/** "a, b and 2 more": what a document was found to pay for, in a line. "Other" is never named as a kind (beside a named
 * kind it is dropped; alone, the caller says in words that the kind is not clear yet). */
function foundLine(labels: string[]) {
  const l = labels.filter((k) => k !== OTHER_LABEL);
  // A kind named with "and" ("Hospital and medical") is never joined by another "and": "Hospital and medical, Travel" (TE2 round 48 #6).
  if (l.length > 1 && l.some((k) => / and /.test(k))) return l.length <= 3 ? l.join(", ") : `${l.slice(0, 3).join(", ")} and ${l.length - 3} more`;
  return l.length <= 3 ? l.join(l.length === 2 ? " and " : ", ").replace(/, ([^,]*)$/, " and $1") : `${l.slice(0, 3).join(", ")} and ${l.length - 3} more`;
}

/** What a member is told where the owner would see a next step (one owner per household). */
const OWNER_NEXT = "The household owner can read it again or upload another copy. Answers depend on confirmed details.";

/** Every refusal of the file's own content (app/api/policies/upload/accept.ts, lib/documents/formats.ts), e.g. an
 * iPhone HEIC photo named .jpg: choosing again can't help, so the file is let go. */
const FILE_REFUSED = new Set(["UNSUPPORTED_EXTENSION", "UNSUPPORTED_FORMAT", "UNSUPPORTED_MIME_TYPE", "MIME_EXTENSION_MISMATCH",
  "SIGNATURE_MISMATCH", "ARCHIVE_FILE", "EXECUTABLE_FILE", "EMPTY_FILE", "FILE_TOO_LARGE", "CORRUPTED_FILE", "MALWARE_DETECTED"]);
/** An upload refused for the file itself, not for how or when it was sent. */
function fileRefused(err: UploadError): boolean {
  return !!err.reasonCode && FILE_REFUSED.has(err.reasonCode);
}
const WRONG_KIND = "That file type can't be read. Use a PDF, Word (.docx), scan or photo.";
/** An iPhone photo (HEIC/HEIF) is a photo, so "use a photo" would read oddly: say how to get one that can be read. */
const HEIC_PHOTO = "iPhone photos in HEIC format can't be read yet. Share or export the photo as a JPEG, or take a screenshot of it, and upload that.";
function kindRefusal(files: { name: string; type: string }[]): string {
  if (files.some((f) => /\.hei[cf]$/i.test(f.name) || /^image\/hei[cf]/i.test(f.type))) return HEIC_PHOTO;
  // A spreadsheet, slides, an older Word file, rich text or a saved web page is told what it is and how to get it in.
  for (const f of files) { const named = otherKindByName(f); if (named) return named; }
  return WRONG_KIND;
}
/** The same limits the upload itself enforces (components/upload-document.ts), said before the file is shown as chosen. */
function sizeRefusal(f: File): string | null {
  if (f.size <= 0) return "That file is empty. Choose another.";
  if (f.size > MAX_UPLOAD_BYTES) return `Files must be ${MAX_UPLOAD_LABEL} or smaller. Split the document or export it at a lower resolution, then upload it again.`;
  return null;
}

/** Who the document names in full: its matched printed names, and family members its pages print in full with the word
 * printed before them (a title), so an initial ("Mr S. Nkosi") can be offered as one of them (TE2 round 71 #4). */
function namedOnDocument(policy: Policy, family: { id: string; display_name: string }[]) {
  const onPages = (policy.named_on_pages ?? []).flatMap((n) => {
    const member = family.find((m) => m.id === n.id);
    return member ? [{ name: `${(n.before ?? "").trim().split(" ").pop() ?? ""} ${member.display_name}`.trim(), memberId: member.id }] : [];
  });
  return [...policy.detected_people.map((p) => ({ name: p.name, memberId: p.matchedFamilyMemberId })), ...onPages];
}

export default function PoliciesPage() {
  // Only the household owner uploads, reads again, deletes or links documents; a member sees them (components/household-role).
  const canManage = useCanManageHousehold();
  const [family, setFamily] = useState<Member[]>([]);
  // Whether the family list was read: a failed /api/family (an error or offline) is not an empty family, so the page then
  // keeps the file picker, as before, and the upload route still refuses a household with no people.
  const [familyKnown, setFamilyKnown] = useState(false);
  /** The household whose people and documents are shown, so an upload never lands in another one opened since. */
  const household = useRef<string | null>(null);
  /** Presses before this time are ignored: the message naming the household has only just appeared. */
  const readFirst = useRef(0);
  const [policies, setPolicies] = useState<Policy[]>([]);
  /** Last year's schedules of renewed policies (lib/policies/earlier-schedules.ts). */
  const [earlier, setEarlier] = useState<EarlierSchedule[]>([]);
  /** Schedules uploaded before they start (lib/policies/coming-schedules.ts). */
  const [coming, setComing] = useState<EarlierSchedule[]>([]);
  // "malware_scan" (default) or "not_scanned_prototype" -- reported by the
  // policies API so held documents never show malware-scan language when
  // scanning is intentionally disabled in this prototype build.
  // Whether to ask which plan each covered person is on: decided by GET /api/policies (planChoice; lib/policies/plan-choice.ts).
  const [planChoice, setPlanChoice] = useState(true);
  const [documentSafetyMode, setDocumentSafetyMode] = useState<"malware_scan" | "not_scanned_prototype">("malware_scan");
  const [memberId, setMemberId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  /** A file is being dragged over the upload box (desktop): the box says where to let go. */
  const [dragging, setDragging] = useState(false);
  const [pdfPassword, setPdfPassword] = useState("");
  /** A ready, locked PDF whose Read again asked for its password (the reading stays until it is given). */
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  // An upload that failed or was refused is shown as an error, never in the
  // same box (and colour) as a successful one.
  const [statusIsError, setStatusIsError] = useState(false);
  // The upload was refused at the plan's document limit: the owner is offered the way to upgrade under the message.
  const [atDocumentLimit, setAtDocumentLimit] = useState(false);
  const plan = usePlanStatus();
  const [busy, setBusy] = useState(false);
  // A card the household has acted on keeps its place (open list or fold) for the page session, so answering on it never moves it away mid-edit.
  const cardPlace = useRef(new Map<string, "first" | "rest">());
  const foldedNow = useRef(new Set<string>());
  const movedCard = useRef<string | null>(null);
  useEffect(() => { const id = movedCard.current; if (!id) return; movedCard.current = null; document.getElementById(`doc-${id}`)?.scrollIntoView({ block: "center" }); });
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  /** Family's "N documents linked" opens this page as /policies?person=<id>: only that person's documents. */
  const [personId, setPersonId] = useState<string | null>(null);
  useEffect(() => { setPersonId(new URLSearchParams(window.location.search).get("person")); }, []);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  // A ready document is read again only after a second click: it re-runs the reading on the PDF already kept.
  const [confirmRereadId, setConfirmRereadId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  // Asked again whenever a reading starts or ends, so the note goes with the re-read it asked for.
  const fixedReports = useFixedReports(policies.filter(isProcessing).map((p) => p.id).join());
  /** A ready document's row shows Preview, Details and Delete; Read again, rarely needed, shows once its details are open
   * (or while it waits for its confirming press), so a row carries three actions, not four (DC 15 Dec: "UI still looks
   * very cluttered"). A document that needs reading again says so in its card, with its own Read again button. */
  const manageOpen = (p: { id: string }) => detailsId === p.id || confirmRereadId === p.id;
  /** The policy folders each document is in, by name, for the "In" line on its card (components/policy-folders.tsx). */
  const [folderNames, setFolderNames] = useState<Record<string, string[]>>({});
  const onFolders = useCallback((folders: FolderView[], title: (f: FolderView) => string) => {
    setFolderNames(cardFolderNames(folders, title));
  }, []);
  const previousActiveCount = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const statusBox = useRef<HTMLDivElement | null>(null);
  // A refused upload is said where the person can see it, not below the fold.
  // A file let go anywhere off the upload box would otherwise open in the browser in place of this page, losing it.
  useEffect(() => {
    const keep = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files") && !(e.target as Element | null)?.closest?.(".upload-drop, input[type=file]")) { e.preventDefault(); e.dataTransfer.dropEffect = "none"; } };
    window.addEventListener("dragover", keep); window.addEventListener("drop", keep);
    return () => { window.removeEventListener("dragover", keep); window.removeEventListener("drop", keep); };
  }, []);
  useEffect(() => { if (statusIsError && status) statusBox.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [status, statusIsError]);
  // Confirmations of actions taken on the library itself (delete, who a
  // document covers, unlocking), shown where the person is looking.
  const [libraryNotice, setLibraryNotice] = useState("");
  /** What was just saved about who a document covers: said on its own card, under the buttons. As a line above the list it
   * pushed the people down 95 px, and a quick second tap landed on someone else (Test engineer 1, PR 1619). */
  const [coverSaved, setCoverSaved] = useState<{ policyId: string; text: string } | null>(null);
  /** Names the household said are not in the family. The server remembers this answer and leaves those names out of
   * detected_people; until its table is applied it answers remembered: false, and the answer is then kept on this
   * device only, and the page says so. */
  const [notFamily, setNotFamily] = useState<string[]>([]);
  useEffect(() => { try { setNotFamily(JSON.parse(localStorage.getItem(NOT_FAMILY_KEY) || "[]")); } catch { /* storage unavailable */ } }, []);
  /** The last "Not in my family" answer, so the notice can offer to undo it. */
  const [undoNotFamily, setUndoNotFamily] = useState<{ policyId: string; detectedName: string; notice: string } | null>(null);
  function saveNotFamily(next: string[]) {
    setNotFamily(next);
    try { localStorage.setItem(NOT_FAMILY_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }
  /** Set after a change whose answer never came, or that was saved, and whose list could not be read again: what is on screen may be
   * older than what is saved. Holds how many times the list had been asked for by then (0: sure): only a list asked for
   * later settles it, never a check on a document being read that was already on its way. */
  const unsure = useRef(0);
  /** The last list read was another household's, opened in another tab. */
  const openedElsewhere = useRef(false);
  const listsAsked = useRef(0), listShown = useRef(0);
  /** Sends a change to a document. When no answer comes back it may still have been made, so the list is read again
   * before anything else can be pressed: "who it covers" is saved as a whole list, and the next tap on an old one took
   * off a person the server had just added (Test engineer 1, PR 1610). */
  async function change(url: string, init: RequestInit): Promise<{ response: Response; payload: Record<string, unknown> & { error?: string } }> {
    if (unsure.current) await readAfterLostAnswer(CHANGE_NOT_SENT);
    const response = await send(url, { ...init, timeoutMs: FINISH_LIMIT_MS });
    const payload = await response.json().catch(() => ({}));
    // A gateway that gave up says nothing about what the server did.
    if (payload.noConnection || (response.status >= 500 && !payload.error)) await readAfterLostAnswer(CHANGE_NOT_CONFIRMED);
    // An error of ours can come after part of the work is done: what it says is shown, over the list as it is now.
    if (response.status >= 500) await refreshAfterChange(true);
    return { response, payload };
  }
  async function readAfterLostAnswer(once: string): Promise<never> {
    unsure.current = Math.max(1, listsAsked.current);
    openedElsewhere.current = false;
    await refresh(true);
    // Only of a change that was not sent can it be said that nothing was changed.
    if (openedElsewhere.current && once === CHANGE_NOT_SENT) throw new Error(ANOTHER_HOUSEHOLD_MESSAGE);
    throw new Error(unsure.current ? NO_CONNECTION_MESSAGE : once);
  }
  /** After a change was answered. When the list can't be read, the one on screen is from before the change, and the next
   * tap on it would take the change back: it is read again before that tap counts (Test engineer 1, PR 1610). */
  async function refreshAfterChange(polling = false): Promise<void> {
    const asked = Math.max(1, listsAsked.current);
    if (!(await refresh(polling)) && listShown.current <= asked) unsure.current = Math.max(unsure.current, asked);
  }
  async function postNotFamily(policyId: string, detectedName: string, notFamily: boolean) {
    const { response, payload } = await change("/api/policies/link-person", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ policyId, detectedName, notFamily }),
    });
    return { status: response.status, ok: response.ok, remembered: payload.remembered === true, error: payload.error as string | undefined };
  }
  /** Returns false when the answer was not taken, so the question stays as it was. */
  async function markNotFamily(policyId: string, detectedName: string): Promise<boolean> {
    try {
      const result = await postNotFamily(policyId, detectedName, true);
      if (result.status === 409) {
        setLibraryNotice(result.error || "Could not save that answer.");
        return false;
      }
      if (!result.ok) throw new Error(result.error || "Could not save that answer");
      let notice = `Noted: ${detectedName} is not in your family, so nothing in this document is used for them.`;
      if (!result.remembered) {
        saveNotFamily([...new Set([...notFamily, `${policyId}:${detectedName}`])]);
        notice += " This is remembered on this device only for now, so DearPolicy may ask again elsewhere.";
      }
      setUndoNotFamily({ policyId, detectedName, notice });
      setLibraryNotice(notice);
      if (result.remembered) await refreshAfterChange();
      return true;
    } catch (error) {
      setLibraryNotice(customerError(error, "Could not save that answer. Please try again in a moment."));
      return false;
    }
  }
  /** Takes back an earlier "Not in my family" from the card itself, once its notice is gone (TE2 new-household round 24). */
  async function putBackName(policyId: string, detectedName: string) {
    try {
      const result = await postNotFamily(policyId, detectedName, false);
      if (!result.ok) throw new Error(result.error || "Could not undo that answer");
      saveNotFamily(notFamily.filter((k) => k !== `${policyId}:${detectedName}`));
      if (undoNotFamily?.policyId === policyId && undoNotFamily.detectedName === detectedName) setUndoNotFamily(null);
      setLibraryNotice(`Undone: ${detectedName} is no longer marked as not in your family on this document.`);
      await refreshAfterChange();
    } catch (error) {
      setLibraryNotice(customerError(error, "Could not undo that. Please try again in a moment."));
    }
  }
  async function undoMarkNotFamily() {
    if (!undoNotFamily) return;
    const { policyId, detectedName } = undoNotFamily;
    try {
      const result = await postNotFamily(policyId, detectedName, false);
      if (!result.ok) throw new Error(result.error || "Could not undo that answer");
      saveNotFamily(notFamily.filter((k) => k !== `${policyId}:${detectedName}`));
      setUndoNotFamily(null);
      setLibraryNotice("");
      await refreshAfterChange();
    } catch (error) {
      setLibraryNotice(customerError(error, "Could not undo that. Please try again in a moment."));
    }
  }
  const [loaded, setLoaded] = useState(false);
  /** The list could not be read. It used to read "No documents yet. Upload…" to a household with documents on file, and
   * a dropped connection left "Loading" up for good (failed-answers walk, 25 Dec). */
  const [loadFailed, setLoadFailed] = useState(false);
  // Arriving from Family with ?person=, the filtered list is what they came for, so it is brought into view.
  useEffect(() => { if (loaded && personId) document.querySelector("[data-testid=person-filter]")?.scrollIntoView({ block: "start" }); }, [loaded, personId]);
  // "Open in Documents" from a chat source lands here with #doc-<id>: once the
  // library has loaded, bring that document into view and outline it.
  useEffect(() => {
    if (!loaded || typeof window === "undefined") return;
    const id = window.location.hash.slice(1);
    if (!id.startsWith("doc-")) return;
    const card = document.getElementById(id);
    if (!card) return;
    // A document behind "N more documents" is opened first, so the link never lands on something hidden.
    const more = card.closest("details.documents-more") as HTMLDetailsElement | null;
    if (more) more.open = true;
    card.scrollIntoView({ block: "center" });
    card.classList.add("focused");
    const timer = setTimeout(() => card.classList.remove("focused"), 2400);
    return () => clearTimeout(timer);
  }, [loaded]);
  // The same for a link on this page (a folder's document list): open the fold that holds it.
  useEffect(() => {
    const onHash = () => {
      const card = document.getElementById(window.location.hash.slice(1));
      const more = card?.closest("details.documents-more") as HTMLDetailsElement | null;
      if (card && more && !more.open) { more.open = true; card.scrollIntoView({ block: "center" }); }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // What each document was found to pay for (benefit table or Coverage rows by document), and documents whose benefits are still
  // being read, or could not be read, for Coverage (reading.documents). Neither is needed for the page to work.
  const [found, setFound] = useState<Record<string, string[]>>({});
  const [benefitReading, setBenefitReading] = useState<Record<string, ReadingDocument>>({});
  /** `polling`: a background check that gets no list back (an error, offline) keeps what is shown, so a hiccup in a long
   * reading never empties the library or ends the polling as if every document had finished. Returns whether it got one. */
  async function refresh(polling = false): Promise<boolean> {
    const turn = ++listsAsked.current;
    const [f, p] = await Promise.all([
      // `send` gives up after 30 seconds: a server that never answered left "Loading your documents…" up for good, and
      // stopped the checks on a document being read.
      send("/api/family", { cache: "no-store" }).then(async (r) => r.ok ? r.json() : null) as Promise<{ family?: Member[]; householdId?: string } | null>,
      send("/api/policies", { cache: "no-store" }).then(async (r) => r.ok ? r.json() : null),
    ]);
    // What is on screen stays: an answer that is not the list says nothing about what is on file.
    if (!Array.isArray(p?.policies)) { if (!polling) setLoadFailed(true); return false; }
    // Another household was opened since, in another tab. This page keeps showing the one it showed: swapping the list
    // under a file already chosen would send that file to the other one (Test engineer, PR 1556).
    openedElsewhere.current = !!household.current && !!p.householdId && p.householdId !== household.current;
    if (openedElsewhere.current) return false;
    // Opened between the two answers: the people belong to the other household, so neither answer is used.
    if (p.householdId && f?.householdId && f.householdId !== p.householdId) { if (!polling) setLoadFailed(true); return false; }
    setLoadFailed(false);
    // An older list than the one shown, or one asked for before a change whose answer was lost, never replaces it.
    if (turn < listShown.current || turn <= unsure.current) return true;
    listShown.current = turn; unsure.current = 0;
    // What each document was found to pay for. A household on the benefit table: from its table rows (documentTableKinds),
    // never from its Coverage rows, which stopped updating; the table not loaded (an error, offline): no Found line.
    // Otherwise from the Coverage rows; what only a plan type suggests is never shown as cover.
    const table = fetch("/api/benefit-table", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    const ledger = fetch("/api/ledger", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
    // Whether a document is still being read for Coverage comes from the reader that serves Coverage: the benefit table's
    // own state when it is on (a document its job is reading now), else the ledger's. The ledger never reads for a table
    // household, so its list would say "Reading…" forever there.
    void Promise.all([table, ledger]).then(([t, l]: [{ enabled?: boolean; people?: Parameters<typeof documentTableKinds>[0]; documents?: { id: string; name: string; state: string }[] } | null, { rows?: (KindRow & { policyId: string | null; eventLabel: string; status: string })[]; reading?: { documents?: ReadingDocument[] } } | null]) => {
      if (t?.enabled) {
        setBenefitReading(Object.fromEntries((t.documents ?? []).filter((d) => d.state === "waiting").map((d) => [d.id, { policyId: d.id, name: d.name, state: "waiting" } as ReadingDocument])));
        return setFound(documentTableKinds(t.people ?? []));
      }
      if (l) setBenefitReading(Object.fromEntries((l.reading?.documents ?? []).map((d) => [d.policyId, d])));
      if (t && l) setFound(documentFoundLabels(l.rows ?? []));
    }).catch(() => undefined);
    // The same for the people: one failed check must not empty the "Who is this for?" list.
    if (Array.isArray(f?.family)) { setFamily(f.family); setFamilyKnown(true); }
    setPolicies(p.policies);
    // From the documents' own answer: the list of people can fail to load while the documents are shown (Test engineer, PR 1556).
    household.current = p.householdId ?? f?.householdId ?? household.current;
    setEarlier(Array.isArray(p.earlier) ? p.earlier : []);
    setComing(Array.isArray(p.coming) ? p.coming : []);
    setPlanChoice(p.planChoice !== false);
    setLoaded(true);
    if (p.documentSafetyMode === "not_scanned_prototype" || p.documentSafetyMode === "malware_scan") setDocumentSafetyMode(p.documentSafetyMode);
    return true;
  }

  useEffect(() => { void refresh(); }, []);

  const activeCount = policies.filter(isProcessing).length;
  // Bounded polling: fast for the first minute, relaxed up to ten minutes, slower after that, and never infinite --
  // a long document can take half an hour or more, so the page keeps checking for an hour before it asks the person
  // to check again. How long it has watched is kept (in minutes) so the wait copy can say it is still working.
  const pollingSince = useRef<number | null>(null);
  const [pollingPaused, setPollingPaused] = useState(false);
  const [waitedMinutes, setWaitedMinutes] = useState(0);
  // A document being read that the page had not seen before (an upload) while it had stopped checking starts the checking
  // again from the beginning. Ids, not a count: another document may have finished meanwhile.
  const activeIds = policies.filter(isProcessing).map((p) => p.id).join(",");
  const lastActive = useRef<Set<string>>(new Set());
  useEffect(() => {
    const now = new Set(activeIds ? activeIds.split(",") : []);
    if (pollingPaused && [...now].some((id) => !lastActive.current.has(id))) { pollingSince.current = Date.now(); setPollingPaused(false); }
    lastActive.current = now;
  }, [activeIds, pollingPaused]);
  useEffect(() => {
    if (!activeCount) { pollingSince.current = null; setPollingPaused(false); setWaitedMinutes(0); return; }
    pollingSince.current ??= Date.now();
    let timer: number | undefined, stopped = false, misses = 0;
    const tick = () => {
      const elapsed = Date.now() - (pollingSince.current ?? Date.now());
      setWaitedMinutes(Math.floor(elapsed / 60_000));
      if (elapsed > POLL_LIMIT_MS) { setPollingPaused(true); return; }
      // Slower after a failed check, and no checks at all while the tab is hidden: a long reading needs neither.
      const wait = pollDelay(elapsed, misses);
      timer = window.setTimeout(() => {
        const check = document.hidden ? Promise.resolve(true) : refresh(true).catch(() => false);
        void check.then((got) => { misses = got ? 0 : misses + 1; if (!stopped) tick(); });
      }, wait);
    };
    tick();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [activeCount, pollingPaused]); // "Check again" clears the pause, so the loop starts again even when the count is the same

  // The documents that were being read, so the line said when they finish is about them: a failed one, or one with a
  // page not read, is named, and "ready" is never said of a document with a page missing (lib/documents/upload-problems.ts).
  const wasActive = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (previousActiveCount.current > 0 && activeCount === 0) {
      const finished = policies.filter((p) => wasActive.current.has(p.id));
      // One being read that is no longer listed was set aside once read: the same policy as one already on file.
      const waiting = coming.filter((c) => wasActive.current.has(c.id));
      const setAside = policies.length ? [...wasActive.current].filter((id) => !policies.some((p) => p.id === id) && !waiting.some((c) => c.id === id)).length : 0;
      const summary = readingFinishedSummary(finished.length ? finished : policies, documentName, setAside, waiting);
      setStatusIsError(summary.problem);
      setAtDocumentLimit(false);
      setStatus(summary.text);
      // "Reading … again…" was true while it ran; once it has finished it must not sit beside the result.
      setLibraryNotice((notice) => (isReadingNotice(notice) ? "" : notice));
      wasActive.current = new Set();
      // A document that couldn't be read stops counting towards the plan.
      if (plan.status?.upgrade) plan.refresh();
    }
    for (const p of policies) if (isProcessing(p)) wasActive.current.add(p.id);
    previousActiveCount.current = activeCount;
  }, [activeCount, policies]);

  /** From a card that couldn't be read: back to the upload box, with the file picker open. */
  function chooseAnother() {
    fileInput.current?.closest(".upload-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
    fileInput.current?.click();
  }

  /** A file DearPolicy won't take: said in red, and any file chosen earlier is let go too, so the box never shows a
   * different file beside the error and Upload never sends it by surprise (launch roadmap, Uploads). */
  function refuseFile(message: string) {
    setFile(null); setPdfPassword("");
    if (fileInput.current) fileInput.current.value = "";
    setStatusIsError(true); setStatus(message);
  }
  /** A file chosen in the picker: phones offer any file, so the same rules as a drop apply before it is shown as chosen. */
  function pickFile(next: File | null) {
    if (next && !acceptedUpload(next)) { refuseFile(kindRefusal([next])); return; }
    const tooBig = next && sizeRefusal(next);
    if (tooBig) { refuseFile(tooBig); return; }
    setFile(next); if (!next || !isPdf(next)) setPdfPassword("");
    if (next && statusIsError) { setStatusIsError(false); setStatus(""); }
  }

  /** A file let go on the upload box: held to the picker's own rules, one file at a time. */
  function dropFiles(list: FileList | null) {
    const dropped = list ? Array.from(list) : [];
    if (!dropped.length) return;
    // A file dropped while one is uploading would vanish when that upload finishes and clears the box.
    if (busy) { setStatusIsError(false); setStatus("Wait for this upload to finish, then add the next file."); return; }
    const next = dropped.find(acceptedUpload);
    if (!next) { refuseFile(kindRefusal(dropped)); return; }
    const tooBig = sizeRefusal(next);
    if (tooBig) { refuseFile(tooBig); return; }
    setFile(next); if (!isPdf(next)) setPdfPassword("");
    // The picker shows the same file, so Upload and "choose another" behave as if it had been chosen there.
    try { const held = new DataTransfer(); held.items.add(next); if (fileInput.current) fileInput.current.files = held.files; } catch { /* older browsers: the held file still uploads */ }
    setStatusIsError(false);
    setStatus(dropped.length > 1 ? `One file at a time: ${next.name} is ready. Upload the others after it.` : "");
  }

  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file || Date.now() < readFirst.current) return;
    setBusy(true);
    setStatusIsError(false);
    setAtDocumentLimit(false);
    setStatus("Uploading document…");
    try {
      // Nothing is sent from a page that has not shown which household it is for. If the list loads only now, it may be
      // another household's than the person has in mind, so they see it first and press again (Test engineer, PR 1556).
      // Someone with one household has nothing to mix up, so the upload just goes on.
      if (!household.current) {
        if (!(await refresh())) throw new UploadError("Your documents couldn\u2019t be loaded. Refresh the page and try again.");
        const mine = await send("/api/household", { cache: "no-store" }).then(async (r) => r.ok ? r.json() : null).catch(() => null) as { memberships?: { householdId: string }[]; activeHouseholdId?: string | null; activeHouseholdName?: string | null; lastOpenGone?: boolean } | null;
        const same = !!mine && mine.activeHouseholdId === household.current;
        if (!(same && mine.memberships?.length === 1 && !mine.lastOpenGone)) {
          readFirst.current = Date.now() + 1000; // a second press already on its way is not an answer to this message
          throw new UploadError(same && mine.activeHouseholdName
            ? `You have \u201c${mine.activeHouseholdName}\u201d open. If this document belongs there, press Upload and read again.`
            : "Your documents have only just loaded. Check them below, then press Upload and read again.");
        }
      }
      // Straight to secure storage (components/upload-document.ts): large
      // scanned booklets never pass through a size-limited server request.
      await uploadPolicyDocument(file, {
        familyMemberId: memberId || null,
        household: household.current,
        pdfPassword,
        onProgress: (fraction) => setStatus(`Uploading document… ${Math.round(fraction * 100)}%`),
      });
      setStatus("Uploaded. DearPolicy is reading it now. You can keep using DearPolicy while it does.");
      setFile(null);
      setPdfPassword("");
      if (fileInput.current) fileInput.current.value = "";
      await refresh();
      if (plan.status?.upgrade) plan.refresh();
    } catch (err) {
      setStatusIsError(true);
      setAtDocumentLimit(err instanceof UploadError && err.reasonCode === "PLAN_DOCUMENT_LIMIT");
      // It may be on file after all, or already was: the list below shows it without a refresh.
      if (err instanceof UploadError && (mayHaveArrived(err.message) || isAlreadyOnFile(err.message))) await refresh(true);
      setStatus(customerError(err, "The upload did not go through. Please try again.").replace(/\s--\s/g, " — "));
      // The file itself was refused (wrong kind, empty, too large or damaged): sending it again can't
      // help, so it is let go and the box asks for another. A failed send, a safety check or the plan limit keeps it.
      if (err instanceof UploadError && fileRefused(err)) { setFile(null); setPdfPassword(""); if (fileInput.current) fileInput.current.value = ""; }
    } finally {
      setBusy(false);
    }
  }

  /** Reads an unreadable document again from the PDF DearPolicy already
   * kept: nothing is re-uploaded, and it is the same request the locked-PDF
   * form uses, without a password. Offered on an unreadable document, and
   * (after a confirming click) on a ready one whose type or people were read
   * wrongly: re-reading rewrites its pages in place, and answers saved from
   * them are not withdrawn (open item C1-3). */
  async function retryReading(policy: Policy) {
    const label = documentName(policy);
    setRetryingId(policy.id);
    try {
      const { response, payload } = await change("/api/policies/reprocess", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ policyId: policy.id }),
      });
      // A locked PDF: nothing changed; its password is asked for where the document is (LockedPdf below).
      if (payload.reasonCode === "PDF_PASSWORD_NEEDED") { setPasswordFor(policy.id); return; }
      if (!response.ok) throw new Error(payload.error || "Could not start reading it again.");
      setStatus(""); setStatusIsError(false);
      setLibraryNotice(readingNotice(label, "again"));
      await refreshAfterChange();
    } catch (err) {
      setLibraryNotice(customerError(err, "Could not start reading it again. Please try later."));
    } finally {
      setRetryingId(null);
    }
  }

  /** Every Read again button: the first press arms it, the confirming press reads (lib/documents/upload-problems.ts). */
  function pressRead(policy: Policy) {
    pressReadAgain(confirmRereadId, policy.id, { arm: setConfirmRereadId, send: () => void retryReading(policy) });
  }

  /** Give the password for a locked PDF that is already in the library:
   * it is read again with that password; nothing is re-uploaded. */
  async function unlock(policy: Policy, password: string) {
    const label = documentName(policy);
    const { response, payload } = await change("/api/policies/reprocess", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ policyId: policy.id, pdfPassword: password }),
    });
    if (!response.ok) throw new Error(payload.error || "Could not read it with that password.");
    setStatus(""); setStatusIsError(false);
    setLibraryNotice(readingNotice(label, "with the password you entered"));
    setPasswordFor(null);
    await refreshAfterChange();
  }

  // Who a document covers: one or several people (a group booklet names
  // the employee, spouse and children), each with the cover tier they hold
  // when the booklet has tiers.
  async function saveCoverage(policy: Policy, assignments: { familyMemberId: string; planTier: string | null }[]) {
    const label = documentName(policy);
    const { response, payload } = await change("/api/policies/link-person", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ policyId: policy.id, assignments }),
    });
    if (!response.ok) throw new Error(payload.error || "Could not save that");
    const names = assignments.map((a) => {
      const m = family.find((f) => f.id === a.familyMemberId);
      return m ? `${m.display_name}${a.planTier ? ` (${a.planTier})` : ""}` : null;
    }).filter(Boolean);
    setCoverSaved({ policyId: policy.id, text: coverageSavedNotice(label, names as string[], policy) });
    await refreshAfterChange();
  }

  async function linkPerson(policyId: string, detectedName: string, familyMemberId: string): Promise<boolean> {
    try {
      const { response, payload } = await change("/api/policies/link-person", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ policyId, detectedName, familyMemberId }),
      });
      if (!response.ok) throw new Error(payload.error || "Could not link person");
      const who = family.find((m) => m.id === familyMemberId)?.display_name;
      setLibraryNotice(who ? `Saved: ${detectedName} is ${who}. This document is now used for ${who} on every page.` : `Linked ${detectedName} to the selected family profile.`);
      await refreshAfterChange();
      return true;
    } catch (error) {
      setLibraryNotice(customerError(error, "Could not link that person. Please try again in a moment."));
      return false;
    }
  }

  async function deleteDocument(policy: Policy) {
    // A document held in quarantine (or rejected by scanning) must still be
    // deletable -- it will otherwise sit at processing_status='queued'
    // (isProcessing()'s raw check) indefinitely, with no other way for the
    // person to remove it. See isQuarantineHeld()/isScanRejected() above.
    if (isProcessing(policy) && !isQuarantineHeld(policy) && !isScanRejected(policy)) return;
    const label = documentName(policy);
    // A native confirm() blocks the tab's whole event loop until dismissed --
    // an inline arm-then-confirm click (see the Delete button below) avoids
    // that while still requiring a deliberate second click first.
    if (confirmDeleteId !== policy.id) { setConfirmDeleteId(policy.id); return; }
    await deleteConfirmed(policy, `Deleted ${label}. It is no longer used in answers, and Home has been updated.`);
  }

  /** Once confirmed: a document on the list, or an earlier schedule, which no answer used. */
  async function deleteConfirmed(policy: { id: string }, done: string) {
    setConfirmDeleteId(null);
    setDeletingId(policy.id);
    try {
      const { response, payload } = await change(`/api/policies/${policy.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(payload.error || "Could not delete document");
      // A document deleted while it was being read was not set aside as a copy: it is no longer counted as one.
      wasActive.current.delete(policy.id);
      // Taken off the list here too, so it is gone even if the list can't be read again just now.
      setPolicies((list) => list.filter((p) => p.id !== policy.id));
      setEarlier((list) => list.filter((e) => e.id !== policy.id));
      setComing((list) => list.filter((e) => e.id !== policy.id));
      setLibraryNotice(done);
      await refreshAfterChange();
      if (plan.status?.upgrade) plan.refresh();
    } catch (error) {
      setLibraryNotice(customerError(error, "Could not delete that document. Please try again in a moment."));
    } finally {
      setDeletingId(null);
    }
  }

  const forPerson = useMemo(() => policies.filter((p) => !personId || p.linked_people.some((l) => l.id === personId)), [policies, personId]);
  // A document that still asks the household something or was not read in full: the same rule that keeps a card out of the
  // fold, less a document still being read (it needs nothing from them and settles on its own).
  // The card's status reads "Benefits not read yet" (its pages read, its benefits not): the review note for benefit
  // rules not read is then left out, as the status already says it.
  const benefitsNotReadShown = (p: Policy) => { const b = benefitReading[p.id]; return !p.not_insurance && documentReadLabel(p).tone === "ready" && !!b && (b.state === "failed" || b.state === "backed_off"); };
  // While its benefits are being read again the card says "Reading its benefits for Coverage…": an earlier "couldn't
  // finish" note would say the opposite on the same card, so it waits for this reading to end (new-household score round 11).
  const benefitsBeingRead = (p: Policy) => { const b = benefitReading[p.id]; return !!b && b.state !== "failed" && b.state !== "backed_off"; };
  /** Read again shows in the row when the card's own words ask for it (lib/documents/asks-reread.ts). */
  const cardAsksReread = (p: Policy) => !isProcessing(p) && asksReread({ ...p, benefits: benefitReading[p.id] ?? null, benefitsNotReadShown: benefitsNotReadShown(p) });
  const cardHasInlineReread = (p: Policy) => !isProcessing(p) && p.processing_status === "ready" && !!(unreadablePagesAdvice(p.processing_message) || notReadPagesAdvice(p.processing_message) || (!readInPartAdvice(p.processing_message) && /Read again/.test(coverReadingPending(p.processing_message)?.next ?? "")));
  // A card whose only open item is its benefits being read needs nothing from the household (it settles on its own), so
  // "Needs a look" leaves it out, as it leaves out a document still being read; its earlier benefits note doesn't count
  // while it is hidden (new-household score round 12).
  const onlyBenefitsReading = (p: Policy) => benefitsBeingRead(p) && foldable({ ...p, needs_review: !!p.needs_review && reviewNotes(p.review_reason).some((note) => note.key !== BENEFITS_NOTE_KEY) }, family, notFamily, planChoice, false);
  const needsALook = (p: Policy) => !isProcessing(p) && !foldable(p, family, notFamily, planChoice, !!benefitReading[p.id]) && !onlyBenefitsReading(p);
  const attentionCount = forPerson.filter(needsALook).length;
  const counts = {
    personal: forPerson.filter((p) => documentFilter(p) === "personal").length,
    reference: forPerson.filter((p) => documentFilter(p) === "reference").length,
    attention: attentionCount,
  };
  // A filter with nothing in it is not offered (TE2 round 63: "Product info 0"); when the last document of the chosen one
  // goes, the page shows everything again, not an empty list.
  const chosenEmpty = filter !== "all" && counts[filter] === 0;
  const view: Filter = chosenEmpty ? "all" : filter;
  // And the choice itself goes back to All, so a document that comes later never narrows the list on its own (Critic, TE #682).
  useEffect(() => { if (chosenEmpty) setFilter("all"); }, [chosenEmpty]);
  const shown = forPerson.filter((p) => view === "all" || view === "personal" && documentFilter(p) === "personal" || view === "reference" && documentFilter(p) === "reference" || view === "attention" && needsALook(p) || false);
  // The first card shown that says "Read in part": it carries the whole next step; later ones carry the part that differs.
  const firstReadInPartId = shown.find((p) => p.processing_status === "ready" && !isProcessing(p) && readInPartAdvice(p.processing_message)?.next)?.id ?? null;


  const libraryFirst = policies.length > 0;
  const uploadPanel = <section key="upload" id="upload-document" tabIndex={-1} className={`upload-panel${forPerson.length ? " upload-panel-compact" : ""}`} aria-label="Upload insurance document">
      {/* On a phone the file comes first, as one large target; who it is for is optional, and a password is asked
          only once a PDF is chosen. What happened shows right under the button, where the thumb just was. */}
      {/* A household with no one in it yet cannot upload (the server needs a person to file the document under): it is
          asked to add the people first, before choosing a file, never after (Live tester, new-household walk 11 Nov). */}
      {!canManage ? <div className="upload-form" data-testid="upload-owner-only">
        <p><strong>Only the household owner can upload.</strong> Send yours to them.</p>
      </div> : loaded && familyKnown && !family.length ? <div className="upload-form" data-testid="upload-needs-family">
        <p><strong>First, add the people your policies cover.</strong> Yourself is enough to start.</p>
        <Link className="button primary" href="/family"><Icon name="family"/> Add family members</Link>
      </div> : <form onSubmit={upload} className="upload-form">
        <div className="field upload-pick">
          <input id="up-file" ref={fileInput} type="file" aria-label="Insurance document" className="upload-file-input" accept={UPLOAD_ACCEPT} onChange={(e) => pickFile(e.target.files?.[0] ?? null)}/>
          {/* A file dragged from the computer can be let go on this box; one that misses it never opens in place of the page (see the effect above). */}
          <label htmlFor="up-file" className={`upload-drop${file ? " chosen" : ""}${dragging ? " dragging" : ""}`} data-testid="upload-drop"
            onDragEnter={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
            onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={(e) => { e.preventDefault(); setDragging(false); dropFiles(e.dataTransfer.files); }}>
            <span className="upload-drop-mark" aria-hidden="true"><Icon name={file ? "documents" : "upload"}/></span>

            {file
              ? <><span className="upload-drop-file">{file.name}</span><span className="upload-drop-hint">{fileSize(file.size)} · choose another</span></>
              : <><span className="upload-drop-cta">Choose a file or take a photo</span><span className="upload-drop-drag" aria-hidden="true">or drag it here</span><span className="upload-drop-hint">PDF, DOCX or image · {MAX_UPLOAD_LABEL} max</span></>}
          </label>
        </div>
        <div className="field"><label htmlFor="up-profile">Who is this for? <span>(optional)</span></label><select id="up-profile" value={memberId} onChange={(e) => setMemberId(e.target.value)}><option value="">Not sure: match by name</option>{family.map((m) => <option value={m.id} key={m.id}>{m.display_name} · {relationshipLabel(m.relationship)}</option>)}</select></div>
        {file && isPdf(file) ? <div className="field"><label htmlFor="up-password">PDF password <span>(only if it asks for one)</span></label><input id="up-password" type="password" autoComplete="off" value={pdfPassword} onChange={(e) => setPdfPassword(e.target.value)} placeholder="Leave blank if not required" aria-describedby="up-password-note"/><small id="up-password-note" className="field-note">Used only to read this file, and not stored.</small></div> : null}
        <button disabled={busy || !file} className="button primary" type="submit">{busy ? "Uploading…" : <><Icon name="upload"/>Upload and read</>}</button>
        {!file && !busy && !status ? <small className="field-note" data-testid="upload-next-note">Reading continues in the background.</small> : null}
        {status && <div ref={statusBox} className={`upload-status${statusIsError ? " error" : ""}`} role={statusIsError ? "alert" : "status"}>{statusIsError && !isReadingFinishedLine(status) && !mayHaveArrived(status) && <strong>Not uploaded. </strong>}{status}{/^Your documents are ready/.test(status) && <> <Link className="text-link" href="/chat">Ask anything about them →</Link></>}{statusIsError && atDocumentLimit && <> <UpgradeLink/></>}</div>}
      </form>}
    </section>;
  const libraryPanel = <section key="library" className="section">
      <div className="section-heading"><div className="icon-heading"><span className="title-icon"><Icon name="documents"/></span><h2>Library</h2></div></div>
      {forPerson.length > 0 && <div className="filter-pills" onFocus={(e) => (e.target as HTMLElement).scrollIntoView?.({ block: "nearest", inline: "nearest" })}><button className={view === "all" ? "active" : ""} aria-pressed={view === "all"} onClick={() => setFilter("all")}>All <b>{forPerson.length}</b></button>{counts.personal > 0 && <button className={view === "personal" ? "active" : ""} aria-pressed={view === "personal"} onClick={() => setFilter("personal")}>Policies <b>{counts.personal}</b></button>}{counts.reference > 0 && <button className={view === "reference" ? "active" : ""} aria-pressed={view === "reference"} onClick={() => setFilter("reference")}>{PRODUCT_INFO} <b>{counts.reference}</b></button>}{counts.attention > 0 && <button className={view === "attention" ? "active" : ""} data-testid="filter-needs-a-look" aria-pressed={view === "attention"} onClick={() => setFilter("attention")}>Needs a look <b>{counts.attention}</b></button>}</div>}
      {personId && <p className="document-person-filter" data-testid="person-filter">Showing documents linked to <b>{family.find((m) => m.id === personId)?.display_name ?? "one person"}</b>. <button type="button" className="text-link" onClick={() => { setPersonId(null); window.history.replaceState(null, "", "/policies"); }}>Show all documents</button></p>}

      {libraryNotice && <div className="upload-status library-notice" role="status" data-testid="library-notice">{libraryNotice}{undoNotFamily?.notice === libraryNotice && <button type="button" className="mini-button" onClick={undoMarkNotFamily}>Undo</button>}<button type="button" className="mini-button" onClick={() => { setLibraryNotice(""); setUndoNotFamily(null); }} aria-label="Dismiss">✕</button></div>}
      {/* The sentence "Everything else in it is used…" opens the next step once, on the first card that says it; the others carry the rest (Live tester 28 Nov: said three times). */}
      <div className="document-list rows">{(() => { const pinCard = (id: string) => { if (!cardPlace.current.has(id)) cardPlace.current.set(id, foldedNow.current.has(id) ? "rest" : "first"); }; const card = (policy: Policy) => {
        const quarantineHeld = isQuarantineHeld(policy);
        const scanRejected = isScanRejected(policy);
        // A document held in quarantine (or rejected outright) still sits at
        // processing_status='queued' the entire time -- lib/rag/ingest.ts's
        // processPolicy() gate returns before ever touching that column --
        // so it is deliberately excluded from "processing" here. Otherwise
        // the existing "Analysis in progress" bar below and the new
        // quarantine banner would render at the same time and contradict
        // each other.
        const processing = isProcessing(policy) && !quarantineHeld && !scanRejected;
        const unmatched = policy.detected_people.filter((p) => !p.matchedFamilyMemberId && !notFamily.includes(`${policy.id}:${p.name}`));
        const referenceLinks = policy.linked_people.filter((p) => p.source === "scheme_reference_match");
        const personalLinks = policy.linked_people.filter((p) => p.source !== "scheme_reference_match");
        // A units-only reading message says nothing about separate checks on this card.
        const readingNote = !processing && policy.processing_status === "ready" ? readInPartAdvice(policy.processing_message) : null;
        const unitNote = readingNote && !readingNote.next && !readingNote.again;
        const unitMessage = unitOnly(policy);
        const benefitState = benefitReading[policy.id]?.state;
        const unitBenefitFailure = unitMessage && !policy.not_insurance && (benefitState === "failed" || benefitState === "backed_off");
        const informationalUnits = unitMessage && policy.quarantine_status === "scan_clean" && !benefitReading[policy.id] &&
          !policy.needs_review && !policy.review_reason && !fixedReports.documents.includes(policy.id) && !policy.partial_page && !policy.missing_pages &&
          !policy.copy_of && !policy.ended && !policy.replaced_by_later && !policy.processing_stalled && !policy.not_insurance &&
          !asksTheOwner(policy, family, notFamily) &&
          !coversPlanPrompt({ tierOptions: policy.tier_options ?? [], covered: personalLinks, planChoice }).planMissing;
        const pct = Math.max(0, Math.min(100, Number(policy.processing_progress ?? 0)));
        const numbers = [policy.policy_number && `${policy.application_paper ? "Application" : "Policy"} ${policy.policy_number}`, policy.group_policy_number && `Group ${policy.group_policy_number}`].filter((n): n is string => !!n);
        return <div className={`document-card ${policy.needs_review ? "needs-review" : ""} ${processing ? "processing" : ""}`} key={policy.id} id={`doc-${policy.id}`} data-policy-id={policy.id} onClickCapture={() => pinCard(policy.id)} onChangeCapture={() => pinCard(policy.id)}>
          {/* One document per row: what it is, whose it is and what was found on the left; its actions on the right (phone: underneath). */}
          <div className="document-main">
          <div className="document-head">
            <div className="policy-logo" data-card={coverSheet(documentName(policy), documentName(policy)).card}>{(shownInsurer(policy.insurer) ?? documentName(policy)).slice(0, 2).toUpperCase()}</div>
            <div className="document-title"><strong>{documentName(policy)}</strong>{(policy.processing_status === "failed" && !processing) || (processing && policy.processing_stalled) ? null : <span>{processing ? readingWaitCopy(policy.processing_stage, waitedMinutes).eta : [shownInsurer(policy.insurer) ?? (policy.document_role === "medical_bill" ? null : "Insurer not known yet"), cardKindLabel(policy.application_paper ? "Application" : readAsPolicyDocument(policy) ? "Policy document" : roleLabel(policy.document_role), authorityLabel(policy, !canManage)), readAsPolicyDocument(policy) ? null : policy.letter_date, authorityLabel(policy, !canManage), ...numbers].filter(Boolean).join(" · ")}</span>}{policy.not_insurance && !processing && <span data-testid="not-insurance">{canManage ? "This doesn’t look like an insurance paper. If it isn’t one, you can delete it." : "This doesn’t look like an insurance paper."}</span>}
              {/* Its numbers sit with what it is, so the actions stand alone. */}
              {!!numbers.length && (processing || policy.processing_status === "failed") && <small className="document-numbers">{numbers.join(" · ")}</small>}</div>
              {!processing && !quarantineHeld && !scanRejected && (() => {
                // A document with a page not read, or its cover reading unfinished, is never labelled plain "Ready".
                const read = documentReadLabel(policy);
                if (unitMessage && !informationalUnits) return <em className="status ready partial" data-testid="document-status"><Icon name="alert"/> {unitBenefitFailure ? "Benefits not read yet" : "Details to check"}</em>;
                if (informationalUnits) return <em className="status policy-units" data-testid="document-status"><Icon name="info"/> {read.label}</em>;
                // Its pages were read but its benefits could not be yet: never a green "Ready" beside that note.
                if (benefitsNotReadShown(policy)) return <em className={`status ${policy.processing_status} partial`} data-testid="document-status"><Icon name="alert"/> Benefits not read yet</em>;
                return <em className={`status ${policy.processing_status}${read.tone === "partial" ? " partial" : ""}`} data-testid="document-status">{read.tone === "ready" ? <><Icon name="check"/> Ready</> : read.tone === "partial" ? <><Icon name="alert"/> {read.label}</> : read.tone === "failed" ? <><Icon name="fileOff"/> {read.label}</> : read.label}</em>;
              })()}
          </div>

          {/* Whose it is, then what was found in it: the two things a person checks first. */}
          {/* When the names printed in it are exactly the people it is for, the "Named in it" line below says "For" with its
              Change, so the same name is not shown twice (declutter, DC 15 Dec). */}
          {!processing && policy.personal_coverage_confirmed && !!personalLinks.length && !namedAsFor(policy, family, personalLinks.map((p) => p.name)) && <p className="document-for"><b>For</b> {personalLinks.map((p) => p.name).join(", ")}</p>}
          {/* A document that could not be read has no name of its own: two locked PDFs read "Document" twice, so each says whom it
              was uploaded for, as Home does (TE2 round 152 #1). Only the upload's own choice, and only while linked to nobody. */}
          {!processing && policy.processing_status === "failed" && uploadedForName(policy, family) && <p className="document-for" data-testid="document-uploaded-for"><b>Uploaded for</b> {uploadedForName(policy, family)}</p>}
          {/* Two schedules of one renewed policy share a title, insurer and number: the earlier one says it was replaced (TE2 round 30). */}
          {!processing && policy.replaced_by_later && <p className="document-for" data-testid="document-replaced"><b>Replaced</b> by a later schedule of this policy</p>}
          {!!folderNames[policy.id]?.length && <p className="document-for" data-testid="document-in-policy"><b>In</b> {folderNames[policy.id].join(", ")}</p>}


          {(quarantineHeld || scanRejected) && <div className={`accuracy-warning ${scanRejected ? "danger" : ""}`}>
            <b>{scanRejected ? "Rejected" : documentSafetyMode === "not_scanned_prototype" ? "Received" : "Scanning"}</b>
            <span>{quarantineLabel(policy, documentSafetyMode)}{scanRejected ? ". DearPolicy won’t read this file or use it in answers. Delete it, then upload the document again, ideally the copy your insurer sent you." : ""}</span>
          </div>}

          {processing && <div className="document-progress" aria-live="polite">
            <div className="document-progress-copy"><strong>{policy.processing_stalled ? "Taking longer than usual" : readingWaitCopy(policy.processing_stage, waitedMinutes).title}</strong></div>
            <div className="progress-track"><div className="progress-fill" style={{ width: `${Math.max(4, pct)}%` }}/></div>
            {/* Stalled means nothing is reading it now: say so and offer to start it, never "will keep trying" (25 Oct). */}
            {policy.processing_stalled
              ? <><small>Reading has not started. Nothing is lost, and you do not need to upload it again.</small>{canManage && <div className="row-error-actions"><button type="button" className="mini-button" disabled={busy || !!deletingId || retryingId === policy.id} onClick={() => void retryReading(policy)}>{retryingId === policy.id ? "Starting…" : "Try again"}</button></div>}</>
              : <small>{readingWaitCopy(policy.processing_stage, waitedMinutes).note}</small>}
          </div>}

          {/* Read in part: which pages, and the next step that can work (lib/documents/failure-advice.ts). It already says
              that those amounts are not used, so "Some details not used yet" is not shown under it as well.
              The first such card shows its next step open; later ones keep it one tap away, so a list of them is not a wall of the
              same steps (Live tester 14 Dec). */}
          {(() => {
            // A unit explanation has no retry step and must not suppress independent review notes.
            const part = unitNote && !quarantineHeld && !scanRejected ? null : readingNote;
            // Cover reading not finished: its own reason and next step, never "could not be matched to the page" (audit 3 Nov).
            const pending = !part && !processing && policy.processing_status === "ready" ? coverReadingPending(policy.processing_message) : null;
            // A page that could not be read at all: said on the card, whatever else the document's state is.
            const missing = !processing && policy.processing_status === "ready" ? unreadablePagesAdvice(policy.processing_message) : null;
            // Scanned pages no reader looked at: not read yet, never "couldn't be read" (#323 follow-up).
            const unread = !processing && policy.processing_status === "ready" ? notReadPagesAdvice(policy.processing_message) : null;
            const attached = !processing && policy.processing_status === "ready" ? attachedDocumentsAdvice(policy.processing_message) : null;
            const longList = !processing && policy.processing_status === "ready" ? longListAdvice(policy.processing_message) : null;
            const noNumber = !processing && policy.processing_status === "ready" ? noNumberAdvice(policy.processing_message) : null;
            // The retry path, where the card is: the same confirming Read again as the actions row below (re-reading
            // makes this document's cover unavailable for a minute, and that row says so).
            const readAgainButton = !canManage ? null : <div className="row-error-actions"><button type="button" className="mini-button" data-testid="read-again-pages" disabled={busy || !!deletingId || retryingId === policy.id} onClick={() => pressRead(policy)}>{retryingId === policy.id ? "Starting…" : confirmRereadId === policy.id ? CONFIRM_READ_AGAIN : "Read again"}</button></div>;
            return <>
              {missing && <div className="accuracy-warning" data-testid="pages-not-read"><b>{missing.title}</b><span>{missing.what}</span><small>{canManage ? missing.next : OWNER_NEXT}</small>{readAgainButton}</div>}
              {unread && <div className="accuracy-warning" data-testid="pages-not-read-yet"><b>{unread.title}</b><span>{unread.what}</span><small>{canManage ? unread.next : "The household owner can try reading this scan again later."}</small>{!missing && readAgainButton}</div>}
              {readingNote && !part && <div className={informationalUnits ? "policy-units-note" : "accuracy-warning compact partial"} data-testid="read-in-part"><span>{unitMessage && (policy.needs_review || policy.review_reason)
                ? "Some values are in policy units. Reading the document again won’t convert those units into money."
                : readingNote.what}</span></div>}
              {part && <div className="accuracy-warning compact partial" data-testid="read-in-part"><span>{part.what}</span>{part.next && <details className="warning-next" open={policy.id === firstReadInPartId}><summary>What can I do?</summary><small>{canManage ? (policy.id === firstReadInPartId ? part.next : part.again) : OWNER_NEXT}</small></details>}</div>}
              {(() => { const original = policy.copy_of && policy.processing_status === "ready" && !processing ? policies.find((p) => p.id === policy.copy_of) : null; if (!original) return null; const line = copyOfLine(canManage);
                return <div className="accuracy-warning compact" data-testid="copy-of"><span>{line.before}<a href={`#doc-${original.id}`}>{documentName(original)}</a>{line.after}</span></div>; })()}
              {attached && <div className="accuracy-warning compact partial" data-testid="attached-not-read"><span>{attached.what} {canManage ? attached.next : "The household owner can upload it."}</span></div>}
              {longList && <div className="accuracy-warning compact partial" data-testid="long-list"><span>{longList.what} {canManage ? longList.next : "The household owner can upload the missing pages on their own."}</span></div>}
              {noNumber && <div className="accuracy-warning compact partial" data-testid="no-policy-number"><span>{noNumber.what} {canManage ? noNumber.next : "The household owner can upload the whole page."}</span></div>}
              {!!policy.copies_kept && policy.processing_status === "ready" && !processing && <p className="document-found" data-testid="copies-kept">{copiesKeptLine(policy.copies_kept)}</p>}
              {/* Its insurer's letter on file says the policy ended: said on the card, never only "Ready" (TE2 round 144 #2). */}
              {!!policy.ended && policy.processing_status === "ready" && !processing && <p className="document-found" data-testid="policy-ended">{endedCardLine(policy.ended)}</p>}
              {!policy.personal_coverage_confirmed && policy.partial_page && policy.processing_status === "ready" && !processing && <div className="accuracy-warning compact partial" data-testid="partial-page"><span>{partialPageLine(policy.partial_page, canManage)}</span></div>}
              {!policy.partial_page && policy.missing_pages && policy.processing_status === "ready" && !processing && <div className="accuracy-warning compact partial" data-testid="missing-pages"><span>{missingLaterPagesLine(policy.missing_pages, canManage, policy.document_role)}</span></div>}
              {pending && <div className="accuracy-warning" data-testid="cover-reading-pending"><b>{pending.automaticWasScheduled ? "Cover to check" : "Details to check"}</b><span>{pending.what}</span><small>{pending.automaticWasScheduled || canManage ? pending.next : OWNER_NEXT}</small>{!missing && !unread && /Read again/.test(pending.next) && readAgainButton}</div>}
              {/* Worded from what was flagged (lib/documents/review-note.ts), never one fixed sentence for every reason. */}
              {!part && !pending && !processing && policy.needs_review && !policy.processing_error && reviewNotes(policy.review_reason).filter((note) => note.key !== BENEFITS_NOTE_KEY || !policy.not_insurance && !benefitsNotReadShown(policy) && !benefitsBeingRead(policy)).map((note) => <div className="accuracy-warning" data-testid={`review-note-${note.key}`} key={note.key}><b>{note.title}</b><span>{[note.what, note.step ? (canManage ? note.step : "Only the household owner can read it again.") : ""].filter(Boolean).join(" ")}</span>{note.key === "uploaded-for" && canManage && stillUnsure(policy, family).map((u) => { return <button type="button" className="button secondary small" key={u.name} data-testid="unsure-name-yes" onClick={() => void linkPerson(policy.id, u.name, u.memberId)}>{`Yes, ${u.name} is ${u.kept}`}</button>; })}</div>)}
            </>;
          })()}

          {/* Names printed in it and matched to someone: one quiet line with a way to change each, on every kind of document
              (a wording or summary that prints a name is linked by it too, live check 3 Nov). */}
          {/* Names marked "Not in my family" stay listed with a way back, after the notice has gone (TE2 round 24). */}
          {!processing && !!policy.dismissed_names?.length && <p className="document-names" data-testid="not-family-names">Not in your family: {policy.dismissed_names.map((name, i) => <span key={name}>{i ? ", " : ""}{name}{canManage && <>{" "}<button type="button" className="text-link" aria-label={`Undo: ${name} is not in my family`} onClick={() => void putBackName(policy.id, name)}>Undo</button></>}</span>)}</p>}
          {!processing && policy.detected_people.some((p) => p.matchedFamilyMemberId) && <MatchedNames policy={policy} family={family} readOnly={!canManage} forNames={policy.personal_coverage_confirmed ? personalLinks.map((p) => p.name) : []} onMove={(name, to) => to === "__not_family" ? markNotFamily(policy.id, name) : linkPerson(policy.id, name, to)} />}
          {!processing && policy.personal_coverage_confirmed ? <>
            {/* Each unmatched printed name asks who it is. */}
            {!!unmatched.length && !canManage && <p className="document-names">Named in it: {unmatched.map((p) => p.name).join(", ")}. The household owner can choose who {unmatched.length === 1 ? "this is" : "these are"}.</p>}
            {!!unmatched.length && canManage && <div className="detected-block">{unmatched.map((person) => <div className="detected-row" key={person.name}>
              <label htmlFor={`who-${policy.id}-${person.name}`}>&ldquo;{person.name}&rdquo; is named in it. Who is this?</label>
              {/* An initial ("Mr S. Nkosi") that fits one person only is offered, never linked on its own (TE2 round 71 #4). */}
              {(() => { const suggested = initialSuggestion(person.name, family, namedOnDocument(policy, family)); return suggested ? <button type="button" className="button secondary" data-testid="initial-suggestion" onClick={() => void linkPerson(policy.id, person.name, suggested.id)}>It&rsquo;s {suggested.display_name}</button> : null; })()}
              {/* The insurer's own letter says this name was changed: quoted, with that person offered, never linked on its own (TE2 round 177 #1). */}
              {(policy.name_changes ?? []).filter((c) => c.name === person.name).map((c) => <span key={c.memberId} data-testid="name-change" style={{ gridColumn: "1 / -1" }}><small>{c.line}</small> <button type="button" className="button secondary" onClick={() => void linkPerson(policy.id, person.name, c.memberId)}>It&rsquo;s {c.memberName}</button></span>)}
              <select id={`who-${policy.id}-${person.name}`} defaultValue="" onChange={(e) => { const select = e.target; if (select.value === "__not_family") void markNotFamily(policy.id, person.name).then((taken) => { if (!taken) select.value = ""; }); else if (select.value) void linkPerson(policy.id, person.name, select.value); }}><option value="">Choose a family member…</option>{family.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}<option value="__not_family">Not in my family</option></select>
            </div>)}<small className="muted">Until you choose, nothing in it is used for that person.</small></div>}
          </> : !processing && policy.processing_status === "ready" ? <CoversPicker policy={policy} family={family} planChoice={planChoice} readOnly={!canManage} onSave={(a) => saveCoverage(policy, a)} savedLine={coverSaved?.policyId === policy.id ? coverSaved.text : ""} onSavedSeen={() => setCoverSaved(null)} referenceLinks={referenceLinks.map((p) => p.name)} /> : null}

          {!processing && policy.processing_status === "ready" && (() => {
            // An everyday bill has no benefits to read: no "couldn’t finish reading its benefits" and no second try (TE2 on #1558).
            if (policy.not_insurance) return null;
            const state = benefitReading[policy.id];
            const labels = found[policy.id] ?? [];
            // Said once, in plain words: what the household can do, never which internal service failed. Only a reason the
            // household can act on (use Read again) is passed on.
            if (state && (state.state === "failed" || state.state === "backed_off")) return <p className="document-found warn" data-testid="document-found">DearPolicy couldn&rsquo;t finish reading its benefits yet.{state.reason && /Read again/.test(state.reason) ? (unitNote && !canManage ? " Only the household owner can read it again." : ` ${state.reason}`) : state.state === "backed_off" && state.retryAfter ? " It tries again on its own." : ""} You can still ask about it.</p>;
            if (state) return <p className="document-found" data-testid="document-found">Reading its benefits for Coverage…</p>;
            // Only cover whose kind nothing names: never "Found Other", and no "not yet what kind" (Coverage names it in its own
            // words; TE2 round 45 #7).
            if (labels.length === 1 && labels[0] === OTHER_LABEL) return <p className="document-found" data-testid="document-found"><b>Found</b> its cover. <Link className="text-link" href="/ledger">See in Coverage →</Link></p>;
            if (labels.length) return <p className="document-found" data-testid="document-found"><b>Found</b> {foundLine(labels)}. <Link className="text-link" href="/ledger">See in Coverage →</Link></p>;
            return null;
          })()}
          {/* A reading problem they told us about is fixed (app/api/reading-reports); gone once the document is read again. */}
          {canManage && !processing && policy.processing_status === "ready" && fixedReports.documents.includes(policy.id) && <div className="document-found" data-testid="report-fixed"><b>A problem reported here is fixed.</b> Choose Read again to update this document.{!manageOpen(policy) && !cardAsksReread(policy) && !cardHasInlineReread(policy) && <div className="row-error-actions"><button type="button" className="mini-button" disabled={busy || !!deletingId || retryingId === policy.id} onClick={() => pressRead(policy)}>{retryingId === policy.id ? "Starting…" : confirmRereadId === policy.id ? CONFIRM_READ_AGAIN : "Read again"}</button></div>}</div>}
          {!processing && !policy.processing_error && passwordFor === policy.id && <LockedPdf policy={policy} wrong={false} rereading onUnlock={(password) => unlock(policy, password)} />}
          {/* Why, and the one next step that can work for this kind of failure (lib/documents/failure-advice.ts). */}
          {!processing && policy.processing_error && (() => {
            const advice = failedDocumentAdvice(policy.processing_error, { hasPages: !!policy.page_count });
            // The hint is the owner's next step ("Try reading it again…", "Enter its password…"): a member, who can do
            // neither, gets the reason and who can act (new-household score round 7). When a paused reading resumes is
            // information, not a step, so a member keeps it (Critic, PR 849).
            if (advice.nextStep === "unlock" && canManage) return <LockedPdf policy={policy} wrong={advice.kind === "password_wrong"} onUnlock={(password) => unlock(policy, password)} />;
            // A locked PDF is not a failure: it waits for its password, which only the owner can enter (TE2 round 58 #2). Its
            // chip already says "Needs its password", so no heading repeats it.
            const locked = advice.nextStep === "unlock";
            return <div className="row-error processing-error" data-testid="document-unreadable" data-failure={advice.kind}>{!locked && <strong>This document could not be read</strong>}<span>{advice.reason}</span>{canManage ? <small>{advice.hint}</small> : advice.kind === "limit" ? <small>The limit resets {READING_LIMIT_RESETS}.</small> : null}
              {!canManage ? <OwnerOnlyNote>{locked ? "The household owner can enter its password to read it." : "Only the household owner can read it again or upload another copy."}</OwnerOnlyNote> : <div className="row-error-actions">{advice.nextStep === "upload_another"
                ? <button type="button" className="mini-button" onClick={chooseAnother}>{advice.action}</button>
                : <><button type="button" className="mini-button" data-testid="read-again-failed" disabled={busy || !!deletingId || retryingId === policy.id} onClick={() => pressRead(policy)}>{retryingId === policy.id ? "Starting…" : confirmRereadId === policy.id ? CONFIRM_READ_AGAIN : advice.action}</button>{advice.uploadAction && <button type="button" className="mini-button" onClick={chooseAnother}>{advice.uploadAction}</button>}</>}</div>}</div>;
          })()}

          </div>

          {/* The actions on it come last. */}
          <div className="document-meta">{(policy.quarantine_status === "scan_clean" || policy.quarantine_status === "not_scanned_prototype") && <PreviewLink policy={policy} />}{!processing && policy.processing_status === "ready" && <button type="button" className="mini-button document-details-action" aria-expanded={detailsId === policy.id} onClick={() => setDetailsId(detailsId === policy.id ? null : policy.id)}><Icon name="list"/>{detailsId === policy.id ? "Hide details" : "Details"}</button>}{canManage && !processing && !cardHasInlineReread(policy) && policy.processing_status === "ready" && (manageOpen(policy) || cardAsksReread(policy)) && <button type="button" className="mini-button" data-testid="read-again-row" title="Read this document again from the file DearPolicy kept. People you chose for it stay chosen." disabled={busy || !!deletingId || retryingId === policy.id} onClick={() => pressRead(policy)}><Icon name="refresh"/>{retryingId === policy.id ? "Starting…" : confirmRereadId === policy.id ? CONFIRM_READ_AGAIN : "Read again"}</button>}{confirmRereadId === policy.id && <><button type="button" className="mini-button" onClick={() => setConfirmRereadId(null)}>Cancel</button><small className="reread-note" data-testid="reread-note">{policy.processing_status === "ready" ? <>Coverage for this document is unavailable for a minute while it&rsquo;s read again.</> : "This reads the whole document again."}</small></>}{canManage && <button className={`mini-button danger${confirmDeleteId === policy.id ? " armed" : ""}`} disabled={(processing && !policy.processing_stalled) || busy || !!deletingId} onClick={() => deleteDocument(policy)}><Icon name="trash"/>{deletingId === policy.id ? "Deleting…" : confirmDeleteId === policy.id ? "Confirm delete" : "Delete"}</button>}{confirmDeleteId === policy.id && <button className="mini-button" onClick={() => setConfirmDeleteId(null)}>Cancel</button>}</div>

          {detailsId === policy.id && <PolicyDetailsPanel policyId={policy.id} />}
          {detailsId === policy.id && !processing && policy.processing_status === "ready" && <TellUs about={{ documentId: policy.id }} name={documentName(policy)} />}
        </div>;
      };
      // A long library shows its first documents and the rest behind one tap; a document that needs the household's attention is never behind it.
      const { first, rest } = splitAfter(shown, DOCUMENTS_SHOWN_FIRST, (p) => !foldable(p, family, notFamily, planChoice, !!benefitReading[p.id]), (p) => cardPlace.current.get(p.id));
      foldedNow.current = new Set(rest.map((p) => p.id));
      // A card the household acted on inside the fold that now asks something (Read again, a plan to choose) moves out of it: say where it went.
      for (const id of leftTheFold(first, (p) => p.id, (id) => cardPlace.current.get(id))) { cardPlace.current.set(id, "first"); movedCard.current = id; }
      return <>{first.map(card)}{rest.length > 0 && <details className="documents-more" data-testid="documents-more"><summary>{rest.length === 1 ? "1 more document" : `${rest.length} more documents`}</summary><div className="document-list rows">{rest.map(card)}</div></details>}</>; })()}{loadFailed && <div className="alert error" role="alert" data-testid="documents-load-failed"><strong>{loaded ? "This list may be out of date." : "Your documents couldn\u2019t be loaded."}</strong><span> {loaded ? "DearPolicy couldn\u2019t check it just now." : "They are safe."} Refresh the page in a moment.</span></div>}{/* A list that could not be read is never called empty: after a first upload that worked, "No documents yet. Upload…" asked for it again. */}
      {!shown.length && !(loadFailed && !policies.length) && <div className="empty-card">{!loaded ? "Loading your documents…" : policies.length ? "No documents in this view." : !canManage || (familyKnown && !family.length) ? "No documents yet." : "No documents yet. Upload a policy schedule, certificate, renewal notice or benefits booklet above, and DearPolicy reads it for you."}</div>}</div>
      {loaded && coming.length > 0 && <EarlierSchedules coming items={coming} remove={canManage ? { confirmId: confirmDeleteId, deletingId, ask: setConfirmDeleteId, go: deleteConfirmed } : null}/>}
      {loaded && earlier.length > 0 && <EarlierSchedules items={earlier} remove={canManage ? { confirmId: confirmDeleteId, deletingId, ask: setConfirmDeleteId, go: deleteConfirmed } : null}/>}
    </section>;

  return <div className="page documents-page">
    <header className="page-header compact documents-header"><h1>Documents</h1>{libraryFirst&&canManage&&family.length>0?<a href="#upload-document" className="button primary documents-upload-jump"><Icon name="upload"/>Upload</a>:null}</header>
    {/* An owner on Free sees how many of the plan's documents are kept, with one link to upgrade (components/plan-status.tsx). */}
    <UpgradePrompt place="documents"/>


    {pollingPaused && <div className="processing-banner"><div><strong>Still reading in the background.</strong><small> This page stopped checking on its own after an hour. <button className="mini-button" onClick={() => { pollingSince.current = Date.now(); setPollingPaused(false); void refresh(true).catch(() => false); }}>Check again</button></small></div></div>}
    {activeCount > 0 && !pollingPaused && <div className="processing-banner"><span className="processing-spinner"/><div><strong>DearPolicy is reading your {activeCount === 1 ? "document" : "documents"}</strong><small>{waitedMinutes >= LONG_WAIT_MINUTES ? "Still working. A long document can take a good while, and nothing is wrong. " : "A long document can take many minutes. "}This page updates on its own, and you can keep using DearPolicy.</small></div></div>}
    {libraryFirst ? [libraryPanel, uploadPanel] : [uploadPanel, libraryPanel]}
    {/* The folders load separately, below the library and uploader so neither moves when they arrive. */}
    {loaded && familyKnown && family.length > 0 && <PolicyFolders documents={policies} family={family} household={() => household.current} name={documentName} onLibraryChanged={async () => { await refresh(); }} onFolders={onFolders}/>}
  </div>;
}

type EarlierSchedule = { id: string; name: string; from: string | null; to: string | null; original_filename: string; canOpen: boolean };

/** Last year's schedules after a renewal: the newer schedule replaced each one for answers and totals, but a claim for
 * something that happened then needs the terms that applied then (TE2 round 103 #3). Open it, or the
 * owner deletes one uploaded by mistake (TE2 round 182); nothing else. `remove` is null for a member. `coming`: schedules
 * uploaded before they start, open on arrival so the one just uploaded is seen (TE2 round 190 #1). */
function EarlierSchedules({ items, remove, coming = false }: { coming?: boolean; items: EarlierSchedule[]; remove: { confirmId: string | null; deletingId: string | null; ask: (id: string | null) => void; go: (e: { id: string }, done: string) => Promise<void> } | null }) {
  const period = (e: EarlierSchedule) => { const from = isoDateWords(e.from), to = isoDateWords(e.to); return coming && from ? `Starts ${from}` : from && to ? `${from} to ${to}` : to ? `Ended ${to}` : ""; };
  const named = (e: EarlierSchedule) => period(e) ? `${e.name} (${period(e)})` : e.name;
  return <details className="documents-more" data-testid={coming ? "documents-coming" : "documents-earlier"} open={coming || undefined}>
    <summary>{coming ? (items.length === 1 ? "1 schedule that starts later" : `${items.length} schedules that start later`) : items.length === 1 ? "1 earlier schedule" : `${items.length} earlier schedules`}</summary>
    <p className="field-note">{coming ? "DearPolicy uses the schedule in force now, and changes to the new one on the day it starts." : "Earlier schedules of these policies, kept so you can check what applied then."}</p>
    <div className="document-list rows">{items.map((e) => <article className="document-card" key={e.id} data-testid="earlier-schedule">
      <div className="document-main"><b>{e.name}</b>{period(e) && <small className="document-for">{period(e)}</small>}</div>
      <div className="document-meta">{e.canOpen && <PreviewLink policy={{ id: e.id, original_filename: e.original_filename, product_name: e.name, insurer: null, document_role: null, policy_number: null }}/>}
      {remove && <button type="button" className={`mini-button danger${remove.confirmId === e.id ? " armed" : ""}`} disabled={!!remove.deletingId} aria-label={`${remove.confirmId === e.id ? "Confirm delete" : "Delete"} ${named(e)}`} onClick={() => remove.confirmId === e.id ? void remove.go(e, `Deleted ${named(e)}.`) : remove.ask(e.id)}><Icon name="trash"/>{remove.deletingId === e.id ? "Deleting…" : remove.confirmId === e.id ? "Confirm delete" : "Delete"}</button>}
      {remove?.confirmId === e.id && <button type="button" className="mini-button" onClick={() => remove.ask(null)}>Cancel</button>}</div>
    </article>)}</div>
  </details>;
}

/** Opens the stored file itself, so a person can see which document this is when its file name says nothing. The
 * server checks the household and the security scan on every open (app/api/policies/[id]/file); it is offered only once
 * the scan has cleared the file, as the server requires. A Word file can't be shown in a browser, so it downloads. */
function PreviewLink({ policy }: { policy: Named & Pick<Policy, "id"> }) {
  const word = /\.docx$/i.test(policy.original_filename ?? "");
  return <a className="mini-button" href={`/api/policies/${policy.id}/file`} target="_blank" rel="noopener noreferrer"
    aria-label={`${word ? "Download" : "Preview"} ${documentName(policy)}`}><Icon name={word ? "download" : "eye"}/>{word ? "Download" : "Preview"}</a>;
}

/** A locked PDF already in the library: enter its password here and it is
 * read again -- no delete, no re-upload. Says plainly whether a password
 * was missing or did not work. */
/** The words of a name, ignoring case and punctuation, so "TAN, Alex" and "Alex Tan" have the same words. */
function nameWords(name: string): string[] {
  return name.normalize("NFKC").toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
/** Matched the way the reader matches part of a name: every word of the person's name is in the printed one, which
 * has more. A name the household chose by hand fits no such pattern and gets no hint. */
function matchedByPart(memberName: string, printed: string): boolean {
  const own = nameWords(memberName), words = new Set(nameWords(printed));
  // A courtesy title before the person's own name ("Mr. Rohan Mehta") is not a part match; the title is only ever
  // dropped to remove the hint, never to add one (TE2 round 69 #4).
  if (sameName(memberName, withoutLeadingHonorific(printed))) return false;
  return own.length > 0 && own.every((w) => words.has(w)) && words.size > new Set(own).size;
}

/** Names printed in a personal document that DearPolicy matched to someone, each with a way to say it is someone
 * else or no one in the family. A match made from part of a name says so, because that is where a wrong match
 * hides (a cousin who shares a given name). The household's answer is used on every page. */
function MatchedNames({ policy, family, onMove, readOnly = false, forNames = [] }: { policy: Policy; family: Member[]; onMove: (name: string, to: string) => Promise<boolean>; readOnly?: boolean; forNames?: string[] }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const matched = policy.detected_people.filter((p) => p.matchedFamilyMemberId);
  const shown = matched.map((p) => {
    const member = family.find((m) => m.id === p.matchedFamilyMemberId);
    const byPart = !!member && matchedByPart(member.display_name, p.name);
    return { ...p, member, byPart };
  });
  const anyByPart = shown.some((p) => p.byPart);
  // The names printed in it put it with someone other than the person chosen at upload: said once, beside the way to
  // change it (lib/policies/upload-override.ts).
  const override = uploadOverrideLine({ uploadChoice: policy.upload_choice, linkedIds: policy.linked_people.map((l) => l.id),
    named: policy.detected_people.map((p) => ({ name: p.name, memberId: p.matchedFamilyMemberId })) }, family);
  return <div className="matched-names">
    {override && <p className="document-override" data-testid="upload-override">{override}</p>}
    {namedAsFor(policy, family, forNames) ? <p className="document-for" data-testid="document-for-named"><b>For</b> {forNames.join(", ")}{" "}
      {!readOnly && <button type="button" className="text-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Done" : "Change"}</button>}</p>
    : <p className="document-names">Named in it: {shown.map((p, i) => <span key={p.name}>{i ? ", " : ""}{shownMatchedName(p.name, p.member?.display_name)}{(() => { const who = p.member?.display_name ?? "matched", same = sameName(who, p.name) || sameName(who, withoutLeadingHonorific(p.name)); return same && !p.byPart ? "" : ` (${same ? "matched" : who}${p.byPart ? ", matched by part of the name" : ""})`; })()}</span>)}{" "}
      {!readOnly && <button type="button" className="text-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Done" : anyByPart ? "Not them? Change" : "Change"}</button>}</p>}
    {open && !readOnly && <div className="detected-block">{shown.map((p) => <div className="detected-row" key={p.name}>
      <label htmlFor={`is-${policy.id}-${p.name}`}>&ldquo;{p.name}&rdquo; is</label>
      <select id={`is-${policy.id}-${p.name}`} value={p.matchedFamilyMemberId ?? ""} disabled={saving === p.name} onChange={(e) => {
        const to = e.target.value;
        if (!to || to === p.matchedFamilyMemberId) return;
        setSaving(p.name);
        void onMove(p.name, to).finally(() => setSaving(null));
      }}>{family.map((m) => <option key={m.id} value={m.id}>{m.display_name}</option>)}<option value="__not_family">Not in my family</option></select>
    </div>)}<small className="muted">Changing this moves the document&rsquo;s cover for that name to the person you choose, on every page.</small></div>}
  </div>;
}

function LockedPdf({ policy, wrong, rereading = false, onUnlock }: { policy: Policy; wrong: boolean; rereading?: boolean; onUnlock: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = `unlock-${policy.id}`;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) { setError("Enter the PDF's password."); return; }
    setBusy(true); setError("");
    try { await onUnlock(password); setPassword(""); }
    catch (err) { setError(customerError(err, "Could not read it with that password. Please try again.")); }
    finally { setBusy(false); }
  }
  return <div className="row-error processing-error locked-pdf" data-testid="document-locked">
    <strong>{wrong ? "The password didn’t work" : "This PDF is password-protected"}</strong>
    <span>{wrong ? "DearPolicy tried the password you gave, but the PDF did not open. Check it (passwords are case-sensitive) and try again."
      : rereading ? "To read it again, enter the PDF’s password. The email it came with usually says what it is. Until then, it stays as it is."
      : "Enter the PDF’s password and DearPolicy will read it. The email it came with usually says what it is."}</span>
    <form onSubmit={submit} className="unlock-form">
      <label htmlFor={id}>PDF password</label>
      <input id={id} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button type="submit" className="mini-button" disabled={busy}>{busy ? "Reading…" : wrong ? "Try again" : "Unlock and read"}</button>
    </form>
    {error && <small role="alert">{error}</small>}
    <small>The password is used only to read this document and is not stored.</small>
  </div>;
}

/** Who a document covers. A booklet can cover several people (employee,
 * spouse, children): each family member is a toggle -- press everyone it
 * covers -- and, when the booklet has cover tiers, each covered person gets
 * a tier (only where the household's answers read it: lib/policies/plan-choice.ts).
 * Every change is saved at once and confirmed. People the booklet
 * names are pointed out. */
/** Documents whose Covers picker is open, so it survives the card moving between lists (TE #657). */
const pickersOpen = new Set<string>();
function CoversPicker({ policy, family, planChoice, onSave, savedLine, onSavedSeen, referenceLinks, readOnly = false }: { policy: Policy; family: Member[]; planChoice: boolean; onSave: (assignments: { familyMemberId: string; planTier: string | null }[]) => Promise<void>; /** What the last save here said, kept by the page: the card can move once answered. */ savedLine: string; onSavedSeen: () => void; referenceLinks: string[]; readOnly?: boolean }) {
  const tiers = policy.tier_options ?? [];
  const named = policy.named_tiers ?? [];
  const namedFor = (m: Member) => named.find((n) => {
    const a = n.name.toLowerCase(), b = m.display_name.toLowerCase();
    return a === b || a.includes(b) || b.includes(a);
  });
  const covered = policy.linked_people.filter((p) => p.source !== "scheme_reference_match");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const savedNote = savedLine ? <p className="covers-saved covers-saved-line" role="status" data-testid="covers-saved-line">{savedLine}</p> : null;
  const current = () => covered.map((p) => ({ familyMemberId: p.id, planTier: p.planTier ?? null }));
  async function save(next: { familyMemberId: string; planTier: string | null }[]) {
    setBusy(true); setError("");
    try { await onSave(next); }
    catch (err) { setError(customerError(err, "Could not save that. Please try again in a moment.")); }
    finally { setBusy(false); }
  }
  function toggle(m: Member) {
    const on = covered.some((p) => p.id === m.id);
    const next = on ? current().filter((a) => a.familyMemberId !== m.id)
      : [...current(), { familyMemberId: m.id, planTier: namedFor(m)?.tier ?? null }];
    void save(next);
  }
  function setTier(memberId: string, tier: string) {
    void save(current().map((a) => a.familyMemberId === memberId ? { ...a, planTier: tier || null } : a));
  }
  // Kept outside the card: answering can move the card between the fold and the open list, which remounts it, and the picker must stay open for the next tap.
  const [open, setOpenState] = useState(() => pickersOpen.has(policy.id));
  const setOpen = (value: boolean) => { if (value) pickersOpen.add(policy.id); else pickersOpen.delete(policy.id); onSavedSeen(); setOpenState(value); };
  const summary = covered.map((p) => p.planTier ? `${p.name} (${p.planTier})` : p.name).join(", ");
  // A household whose answers never read the plan is not asked for it (lib/policies/plan-choice.ts); stored plans stay.
  const { planMissing, tierSelect } = coversPlanPrompt({ tierOptions: tiers, covered, planChoice });
  // Always one line until "Change" opens it: a library of reference documents would otherwise be a wall of empty choices.
  // A reference document already used as matching wording for someone's plan says whose; only one linked to nobody at
  // all says "nobody yet" and what choosing does.
  const linked = covered.length > 0 || referenceLinks.length > 0;
  const chosen = linked || !offersOneTapApply(policy.document_role) ? null : uploadedFor({ uploadChoice: policy.upload_choice, linkedIds: policy.linked_people.map((p) => p.id) }, family);
  if (!open) return <div className={`covers-summary${linked ? "" : " empty"}`} data-testid="covers-picker">
    {covered.length
      ? <span><b>Applies to</b> {summary}{planMissing && <small className="covers-plan-missing"> · plan not chosen yet</small>}</span>
      : referenceLinks.length
        ? <span><b>Used for</b> {referenceLinks.join(", ")}{isMatchedWording(policy.document_role) && <small className="covers-plan-note"> · as {matchedKind(policy.document_role) === "wording" ? "the wording" : "product information"} for their plan</small>}</span>
        : chosen
          // Chosen at upload but not linked (a wording or brochure is never linked by that alone): one tap applies it (TE2 round 60 #2).
          ? <span><b>Applies to</b> nobody yet<small className="covers-plan-missing"> · uploaded for {chosen.display_name}{readOnly ? "; the household owner can apply it" : ""}</small></span>
          : <span><b>Applies to</b> nobody yet<small className="covers-plan-missing"> · {readOnly ? "the household owner can choose who it applies to" : "choose who it applies to so answers can use it"}</small></span>}
    {error && <small role="alert" className="row-error">{error}</small>}
    {!readOnly && chosen && <button type="button" className="mini-button" disabled={busy} onClick={() => toggle(chosen)}>Apply to {chosen.display_name}</button>}
    {!readOnly && <button type="button" className="mini-button" onClick={() => setOpen(true)} aria-expanded={false}>{linked ? "Change" : "Choose"}</button>}
    {savedNote}
  </div>;
  return <div className="reference-explainer covers-picker" data-testid="covers-picker"><span className="reference-icon">i</span><div>
    <strong>Who does this document cover?</strong>
    <p>Tap everyone it covers. DearPolicy then uses it when you ask about them.{named.length ? ` It names ${named.map((n) => n.name).join(", ")}.` : ""}</p>
    <div className="declare-owner covers-chips" role="group" aria-label="Family members this document covers">{family.map((m) => {
      const on = covered.some((p) => p.id === m.id);
      return <button key={m.id} type="button" className={`chip-toggle${on ? " on" : ""}`} aria-pressed={on} disabled={busy} onClick={() => toggle(m)}>
        <span className="chip-check" aria-hidden="true">{on ? "\u2713" : ""}</span>{m.display_name}{!on && namedFor(m) ? <small> · named in it</small> : null}
      </button>;
    })}</div>
    {tierSelect && <div className="covers-list">{covered.map((p) => (
      <div className="covers-row" key={p.id}>
        <label htmlFor={`tier-${policy.id}-${p.id}`}>{p.name}&rsquo;s cover (which plan?)</label>
        <select id={`tier-${policy.id}-${p.id}`} value={p.planTier ?? ""} disabled={busy} onChange={(e) => setTier(p.id, e.target.value)}>
          <option value="">Not sure</option>
          {tiers.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
    ))}</div>}
    <p className="covers-note">Amounts in it stay the document&rsquo;s own figures until a schedule or statement confirms yours.</p>
    {error && <small role="alert" className="row-error">{error}</small>}
    {referenceLinks.length > 0 && <small>{referenceLinkLine(policy.document_role, referenceLinks)}</small>}
    <div className="covers-actions"><button type="button" className="mini-button" onClick={() => setOpen(false)} disabled={busy}>Done</button>{busy ? <span className="covers-saved" role="status">Saving…</span> : null}</div>
    {!error && savedNote}
  </div></div>;
}

type PolicyDetailsPayload = {
  document: Record<string, unknown> & { needsReview?: boolean; reviewReason?: string | null };
  linkedMembers: { id: string; display_name: string; source: string; confidence: number | string | null }[];
  detectedPeople: { detected_name: string; matched_family_member_id: string | null; confidence: number | string | null }[];
  coverages: { category: string; amount: number | string | null; currency: string | null; product_name: string | null; source_page: number | null; evidence_text: string | null; evidence_verified: boolean; member_name: string }[];
  referenceCoverages: { category: string; product_name: string | null; source_page: number | null }[];
  premiums: { amount: number | string | null; currency: string | null; frequency: string | null; payment_date: string | null; source_page: number | null }[];
  extracted: { documentType: string | null; documentNotes: string[]; productsMentioned: string[]; keyExclusions: string[]; waitingPeriods: string[]; deductiblesAndCoinsurance: string[]; riders: string[]; premium: { amount: number | null; currency: string | null; frequency: string | null } | null };
  corrections: { field_name: string; corrected_value: unknown; created_at: string }[];
};

/** How an extracted amount is shown on the review screen: with its currency
 * when the document stated one, otherwise honestly without one -- a missing
 * currency is never rendered as SGD. */
function reviewAmount(amount: number | string | null, currency: string | null): string {
  if (amount == null || (typeof amount === "string" && amount.trim() === "") || !Number.isFinite(Number(amount))) return "—";
  // The same figure as Home, Coverage and Premiums print: S$300,000, never "SGD 300,000"; no currency stated says so.
  // A negative amount (a refund) keeps its currency mark: "-S$50.00", never a bare "-$50.00".
  const numeric = Number(amount);
  return numeric < 0 ? "-" + formatMoney(-numeric, currency) : formatMoney(numeric, currency);
}
/** A date the document prints, as the rest of the site writes it ("19 October 2026"); anything else is shown as written. */
const detailDate = (value: unknown): string => isoDateWords(value) ?? showValue(value);
/** A cover line's figure: a figure paid per period carries its printed period, and a periodic cover's figure with none
 * is not shown (lib/coverage/line-period.ts), as on Home and Coverage. */
function coverFigure(c: { category: string; amount: number | string | null; currency: string | null; evidence_text: string | null }): string {
  const f = lineFigure(c.category, c.amount == null ? null : Number(c.amount), c.evidence_text);
  if (c.amount != null && f.amount == null) return "see the document for how much it pays";
  return reviewAmount(f.amount, c.currency) + (f.period ? " " + linePeriodWords(f.period) : "");
}
const showValue = (value: unknown) => (value == null || value === "" ? "Not stated in this document" : String(value));

/** What one document establishes, for the household: its identity, whose it
 * is, the cover it confirms (with page and whether the amount was checked
 * against that page) and its conditions. Extraction internals -- confidence
 * scores, stored page counts, field corrections -- are operator-only
 * (/operator/documents). */
function PolicyDetailsPanel({ policyId }: { policyId: string; onCorrected?: () => void }) {
  const [data, setData] = useState<PolicyDetailsPayload | null>(null);
  const [error, setError] = useState("");
  const canManage = useCanManageHousehold();
  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/policies/${policyId}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error);
      setData(payload);
    } catch (err) { setError(customerError(err, "The details of this document could not be loaded. Please try again.")); }
  }, [policyId]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <div className="detail-panel"><span className="row-error">{error}</span></div>;
  if (!data) return <div className="detail-panel">Loading…</div>;
  const d = data.document as Record<string, string | number | boolean | null>;
  const conditions = [...data.extracted.waitingPeriods, ...data.extracted.keyExclusions, ...data.extracted.deductiblesAndCoinsurance];
  return (
    <div className="detail-panel" data-testid="policy-details">
      <dl className="detail-grid">
        <div><dt>Insurer</dt><dd data-testid="detail-insurer">{showValue(shownInsurer(d.insurer))}</dd></div>
        <div><dt>Product</dt><dd data-testid="detail-product">{showValue(d.productName)}</dd></div>
        <div><dt>Policy number</dt><dd data-testid="detail-policy-number">{showValue(d.policyNumber)}</dd></div>
        <div><dt>Effective date</dt><dd data-testid="detail-effective">{detailDate(d.effectiveDate)}</dd></div>
        <div><dt>Expiry / renewal</dt><dd data-testid="detail-expiry">{detailDate(d.renewalOrExpiryDate)}</dd></div>
        <div><dt>What it is</dt><dd>{showValue(plainAuthority(d.authorityLabel, !canManage) ?? d.documentRole)}</dd></div>
      </dl>
      {!!data.linkedMembers.length && <div className="detail-section"><b>Whose cover</b>{[...new Map(data.linkedMembers.map((m) => [m.id, m] as const)).values()].map((m) => <div key={m.id}>{m.display_name}</div>)}</div>}
      {!!data.coverages.length && <div className="detail-section"><b>Cover this document shows</b>{data.coverages.map((c, i) => <div key={i} data-testid="detail-coverage">{c.member_name}: {c.category} · {coverFigure(c)}{c.source_page ? <small> · page {c.source_page}</small> : null}{c.evidence_verified ? <small className="matched"> · confirmed against the page</small> : <small className="muted"> · amount not yet confirmed against the page</small>}</div>)}</div>}
      {!!data.referenceCoverages.length && <div className="detail-section"><b>Benefits it describes</b>{data.referenceCoverages.map((c, i) => <div key={i}>{c.category}{c.product_name && c.product_name.trim().toLowerCase() !== c.category.trim().toLowerCase() ? ` · ${c.product_name}` : ""}{c.source_page ? <small> · page {c.source_page}</small> : null}</div>)}</div>}
      {!!data.premiums.length && <div className="detail-section"><b>Premiums</b>{data.premiums.map((p, i) => <div key={i}>{reviewAmount(p.amount, p.currency)}{p.frequency ? ` · ${p.frequency}` : ""}{p.payment_date ? ` · ${detailDate(p.payment_date)}` : ""}{p.source_page ? <small> · page {p.source_page}</small> : null}</div>)}</div>}
      {!!data.extracted.riders.length && <div className="detail-section"><b>Riders</b>{data.extracted.riders.map((w, i) => <div key={i}>{w}</div>)}</div>}
      {!!conditions.length && <details className="detail-section source-details"><summary>Waiting periods, exclusions and deductibles</summary>{conditions.map((w, i) => <div key={i}>{w}</div>)}</details>}
    </div>
  );
}

