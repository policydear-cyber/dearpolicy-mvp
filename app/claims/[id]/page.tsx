"use client";
import { useEffect, useCallback, useState } from "react";
import { useParams } from "next/navigation";
import { OwnerOnlyNote, useCanManageHousehold } from "@/components/household-role";
import { GuidedClaimsUnavailable, useGuidedEntryMode } from "@/components/guided-entry-mode";
import {
  DOCUMENT_TYPE_GROUPS, DOCUMENT_TYPE_OPTIONS, buildEvidenceUploadForm, defaultDocumentTypeFor, documentTypeGroup, documentTypeLabel, evidenceStatusDisplay,
  POLICY_DEFINITION_REVIEW_REQUIRED_MESSAGE,
} from "@/lib/claims/evidence/document-catalogue";
import { BILL_REVIEW_NOTICE, billReviewDraftFrom, buildBillReviewRequest, type BillReviewDraft } from "@/lib/claims/evidence/bill-review";
import { isMedicalClaimEligibleDocumentType, type ClaimEvidenceDocumentType } from "@/lib/claims/evidence/types";
import { HOUSEHOLD_REVIEW_STATUS_COPY, INDICATIVE_ESTIMATE_NOTICE, type HouseholdReviewStatus } from "@/lib/claims/reviewers/copy";
import { IndicativeEstimatePanel } from "./indicative-panel";
import { customerError, customerMessage } from "@/components/customer-text";
import { maybeSgDate, singaporeDay } from "@/components/format-date";

/** claimDisplayStatus() output (lib/claims/status.ts), attached by the claims
 * API -- the ONLY source of this page's status line and "what to send" list,
 * shared with the claims list. */
type ClaimDisplay = { label: string; tone: "info" | "waiting" | "ready"; hasEstimate: boolean; requestedDocuments: string[]; detail?: string };
type Claim = { id: string; family_member_id: string; conversation_id?: string | null; status: string; event_summary: string | null; display?: ClaimDisplay | null; facts: Record<string, unknown>; decision_packet: { assessments?: { id: string; coverageId?: string; title: string }[] } | null };
type ExtractedFields = {
  deceasedName: string | null; otherNamesMentioned: string[]; personIdentifiers: { label: string; value: string }[];
  dateOfDeath: string | null; statedCauseOfDeath: string | null; mannerOfDeath: string | null; issuingAuthority: string | null;
  documentReference: string | null; documentType: string | null; pageCitations: { field: string; pageStart: number; pageEnd: number; excerpt: string }[];
  confidence: Record<string, number>;
  patientName?: string | null; exactDiagnosis?: string | null; diagnosisDate?: string | null; diseaseStage?: string | null;
  hospitalName?: string | null; hospitalCountry?: string | null; admissionDate?: string | null; dischargeDate?: string | null;
  admissionType?: string | null; wardType?: string | null;
  billLineItems?: { category: string; description: string | null; amountText: string; currency: string | null }[];
  thirdPartyPayments?: { source: string; amountText: string; currency: string | null }[];
};
type Extraction = { id: string; extracted_fields: ExtractedFields; reviewed_fields: Partial<ExtractedFields> | null; identity_conflicts: { code: string; message: string }[] };
type EvidenceDoc = { id: string; document_type: string; original_filename: string; status: string; scan_status: string; identity_status: string; processing_error_code: string | null; created_at: string; extraction: Extraction | null;
  /** Server-computed policy-definition review status; never who reviewed or why. */
  reviewStatus?: HouseholdReviewStatus | null };
/** A claim document as the household knows it: what it is and the day it was uploaded, never its file name (DC 18 Nov). */
const evidenceName = (doc: Pick<EvidenceDoc, "document_type" | "created_at">) => {
  // The store sends Postgres's text form ("2026-11-19 04:45:56.472088+00"); read it as a moment, then write the day in
  // Singapore time, never the raw value (TE #559 M2).
  const iso = /^\d{4}-\d{2}-\d{2} \d/.test(doc.created_at)
    ? doc.created_at.replace(" ", "T").replace(/(\.\d{3})\d+/, "$1").replace(/([+-]\d{2})$/, "$1:00") : doc.created_at;
  // The day is Singapore's whatever the device's time zone (TE #559 L2): an upload at 16:01Z is the next day in Singapore.
  const day = singaporeDay(iso);
  return `${documentTypeLabel(doc.document_type)}${day ? ` (uploaded ${day})` : ""}`;
};

const NON_TERMINAL = new Set(["uploaded", "quarantined", "processing", "extracted"]);

/** Reviewer corrections win over the model's raw proposal -- mirrors
 * lib/claims/evidence/matches.ts's effectiveFields() on the server. */
function reviewedValue(doc: EvidenceDoc, field: keyof ExtractedFields): unknown {
  if (!doc.extraction) return null;
  const reviewed = doc.extraction.reviewed_fields;
  if (reviewed && field in reviewed) return reviewed[field];
  return doc.extraction.extracted_fields[field];
}

/** Which document types answer the documents this claim asks for
 * (claimDisplayStatus().requestedDocuments), in that order -- so a fracture
 * claim's picker starts with medical and imaging reports, not a death
 * certificate. */
const REQUEST_TYPE_HINTS: { pattern: RegExp; types: string[] }[] = [
  { pattern: /x-ray|scan|imaging|mri|ct\b/i, types: ["imaging_report"] },
  { pattern: /doctor|medical|specialist|diagnos/i, types: ["medical_report", "doctor_memo", "specialist_memo"] },
  { pattern: /discharge/i, types: ["discharge_summary"] },
  { pattern: /surg|operation|procedure/i, types: ["surgical_report", "procedure_report"] },
  { pattern: /patholog|biopsy/i, types: ["pathology_report"] },
  { pattern: /lab/i, types: ["laboratory_report"] },
  { pattern: /itemi[sz]ed/i, types: ["itemised_bill"] },
  { pattern: /bill|invoice/i, types: ["hospital_bill", "itemised_bill"] },
  { pattern: /receipt|proof of payment/i, types: ["receipt_payment_proof"] },
  { pattern: /medishield|integrated shield/i, types: ["medishield_integrated_shield_settlement_statement"] },
  { pattern: /settlement|other insurer/i, types: ["other_insurer_settlement_statement"] },
  { pattern: /police|accident report/i, types: ["police_report"] },
  { pattern: /death certificate/i, types: ["death_certificate"] },
  { pattern: /coroner/i, types: ["coroners_report"] },
  { pattern: /referral/i, types: ["referral"] },
];
function suggestedTypes(requested: string[]): string[] {
  const known = new Set(DOCUMENT_TYPE_OPTIONS.map((o) => o.value as string));
  const out: string[] = [];
  for (const text of requested) for (const hint of REQUEST_TYPE_HINTS) if (hint.pattern.test(text)) for (const t of hint.types) if (known.has(t) && !out.includes(t)) out.push(t);
  return out;
}
/** A document counts as sent once it is uploaded and not failed or rejected. */
const SENT_STATUSES = new Set(["uploaded", "quarantined", "processing", "extracted", "needs_review", "matched"]);
/** Which uploaded document answers one requested item, by the document types that item maps to. */
function sentFor(requested: string, documents: EvidenceDoc[]): EvidenceDoc | null {
  const types = suggestedTypes([requested]);
  return documents.find((d) => types.includes(d.document_type) && SENT_STATUSES.has(d.status)) ?? null;
}

/** What happens next for this claim, in plain steps. Follows only the server's display tone; it never says what the
 * insurer will decide or how long anything takes. */
function nextSteps(tone: ClaimDisplay["tone"], canManage = true): string[] {
  if (tone === "info") return [
    "Answer the remaining questions in the chat, so DearPolicy knows what happened.",
    "DearPolicy then lists the documents this claim needs.",
    canManage ? "You upload them here, and DearPolicy reads each one." : "The household owner uploads them here, and DearPolicy reads each one.",
  ];
  if (tone === "waiting") return [
    canManage ? "Upload each document still needed. A photo or a PDF is fine." : "The household owner uploads each document still needed.",
    "DearPolicy reads each one and checks the name matches. Anything that must meet the policy’s own definition is checked by a DearPolicy reviewer.",
    "An indicative estimate appears below once your documents support it. The insurer makes the final decision.",
  ];
  return [
    "Check the indicative estimate below.",
    "Send the claim and its documents to your insurer. The insurer makes the final decision on any amount.",
  ];
}

export default function ClaimEvidencePage() {
  const mode = useGuidedEntryMode();
  return mode === "legacy" ? <LegacyClaimEvidencePage/> : <GuidedClaimsUnavailable/>;
}
function LegacyClaimEvidencePage() {
  const params = useParams<{ id: string }>();
  const claimSessionId = params.id;
  // Adding, rejecting or deleting a claim document is the household owner's (components/household-role).
  const canManage = useCanManageHousehold();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [documents, setDocuments] = useState<EvidenceDoc[]>([]);
  // Two documents of one kind uploaded the same day read apart as "(2)", "(3)" in upload order (Critic #559 L2).
  const nameOf = (doc: EvidenceDoc) => {
    const base = evidenceName(doc), same = documents.filter((d) => evidenceName(d) === base)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    const n = same.findIndex((d) => d.id === doc.id);
    return n > 0 ? `${base} (${n + 1})` : base;
  };
  const [error, setError] = useState("");
  // Starts empty: only a death claim gets a default (see
  // defaultDocumentTypeFor); anything else must be chosen explicitly.
  const [docType, setDocType] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [busy, setBusy] = useState(false);
  // Deleting is two clicks: "Delete document" asks, "Confirm delete" acts.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  /** "Upload this" on a needed item: preselects its document type and brings the file picker into view. */
  function startUpload(requested: string) {
    const type = suggestedTypes([requested])[0];
    if (type) setDocType(type);
    const input = document.getElementById("claim-file");
    input?.scrollIntoView({ block: "center" });
    input?.focus();
  }

  const load = useCallback(async () => {
    const claimRes = await fetch(`/api/claims/${claimSessionId}`).then((r) => r.json());
    if (claimRes.error || !claimRes.claim) { setError(customerMessage(claimRes.error, "This claim couldn't be loaded. Refresh the page in a moment.")); return; }
    setClaim(claimRes.claim);
    setDocType((current) => current || defaultDocumentTypeFor(claimRes.claim.facts?.eventType));
    const familyMemberId = claimRes.claim.family_member_id;
    const docsRes = await fetch(`/api/claims/evidence?familyMemberId=${familyMemberId}&claimSessionId=${claimSessionId}`).then((r) => r.json());
    if (!docsRes.error) setDocuments(docsRes.documents ?? []);
  }, [claimSessionId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!documents.some((d) => NON_TERMINAL.has(d.status))) return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [documents, load]);
  // A DearPolicy reviewer works on their own schedule: check back now and
  // then while a review is pending, so a finished review shows up.
  useEffect(() => {
    if (!documents.some((d) => d.reviewStatus === "in_review" || d.reviewStatus === "awaiting_assignment")) return;
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [documents, load]);

  async function handleUpload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fileInput = form.elements.namedItem("file") as HTMLInputElement;
    const file = fileInput.files?.[0];
    if (!claim) return;
    const built = buildEvidenceUploadForm({ file, fileName: file?.name, familyMemberId: claim.family_member_id, claimSessionId, documentType: docType });
    if (!built.ok) { setUploadError(built.message); return; }
    setUploadError("");
    setBusy(true);
    const res = await fetch("/api/claims/evidence/upload", { method: "POST", body: built.form }).then((r) => r.json());
    setBusy(false);
    if (res.error) { setUploadError(customerMessage(res.error, "The upload didn't go through. Choose the file and try again.")); return; }
    fileInput.value = "";
    await load();
  }

  async function handleReject(id: string) {
    if (!claim) return;
    await fetch(`/api/claims/evidence/${id}/reject`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ familyMemberId: claim.family_member_id, claimSessionId, reason: "Rejected by reviewer." }) });
    await load();
  }

  async function handleDelete(doc: EvidenceDoc) {
    if (!claim) return;
    if (confirmDeleteId !== doc.id) { setConfirmDeleteId(doc.id); setNotice(""); return; }
    setDeletingId(doc.id);
    setNotice("");
    try {
      const query = new URLSearchParams({ familyMemberId: claim.family_member_id, claimSessionId });
      const res = await fetch(`/api/claims/evidence/${doc.id}?${query}`, { method: "DELETE", headers: { "Idempotency-Key": `delete:${doc.id}` } });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || "This document couldn't be deleted. Try again.");
      setNotice(`${nameOf(doc)} was deleted. Anything estimated from it has been removed.`);
      setConfirmDeleteId(null);
      await load();
    } catch (err) {
      setNotice(customerError(err, "This document couldn't be deleted. Try again."));
    } finally {
      setDeletingId(null);
    }
  }

  if (error) return <div className="page"><div className="alert error" role="alert"><strong>{error}</strong></div></div>;
  if (!claim) return <div className="page"><div className="empty-card">Loading claim…</div></div>;

  return (
    <div className="page">
      <header className="page-header"><div><div className="eyebrow">Claim documents</div><h1>{claim.event_summary ?? "Your claim"}</h1><p className="lead">{canManage ? "Upload the documents for this claim here, and check what DearPolicy read from them." : "See the documents for this claim and what DearPolicy read from them. The household owner uploads them."} Nothing is used for an estimate until it has been reviewed. The insurer decides what is paid.</p></div>{claim.conversation_id ? <a className="button secondary" href={`/chat?conversation=${claim.conversation_id}`} data-testid="claim-conversation-link">← Back to the conversation</a> : null}</header>

      <section className="section claim-status-panel" data-testid="claim-display" data-tone={claim.display?.tone ?? "info"}>
        <div className="eyebrow">Status</div>
        <h2 data-testid="claim-display-label">{claim.display?.label ?? "Open"}</h2>
        {claim.display?.detail && <p>{claim.display.detail}</p>}
        {claim.display?.tone === "info" && <p><a className="text-link" href={`/chat?member=${claim.family_member_id}&claim=${claim.id}`}>Continue answering questions →</a></p>}
        {claim.display && claim.display.requestedDocuments.length > 0 ? (() => {
          const items = claim.display.requestedDocuments.map((d) => ({ text: d, sent: sentFor(d, documents) }));
          const left = items.filter((i) => !i.sent).length;
          return <div className="claim-needed" data-testid="claim-requested-documents">
            <strong>Documents to upload <span className="muted">{left ? `${left} of ${items.length} still needed` : "All uploaded"}</span></strong>
            <ul>{items.map(({ text, sent }) => <li key={text} className={sent ? "sent" : ""}>
              <span className="claim-needed-mark" aria-hidden="true">{sent ? "✓" : ""}</span>
              <span className="claim-needed-text">{text}{sent ? <small>Uploaded: {nameOf(sent)}</small> : <small>Still needed</small>}</span>
              {!sent && canManage && <button type="button" className="button secondary compact" onClick={() => startUpload(text)} aria-label={`Upload ${text}`}>Upload</button>}
            </li>)}</ul>
          </div>;
        })() : null}
        <div className="claim-next" data-testid="claim-next-steps">
          <strong>What happens next</strong>
          <ol>{nextSteps(claim.display?.tone ?? "info", canManage).map((step) => <li key={step}>{step}</li>)}</ol>
          {claim.display?.tone === "ready" && claim.decision_packet ? <p><a className="text-link" href={`/api/claims/${claim.id}/pack`}>Download the claim pack (PDF) →</a></p> : null}
        </div>
      </section>

      <section className="section">
        <h2>Upload a document</h2>
        {!canManage ? <OwnerOnlyNote>Only the household owner can upload documents for a claim. Send yours to them to add.</OwnerOnlyNote> :
        <form onSubmit={handleUpload} className="field claim-upload-form" style={{ display: "grid", gap: 10, maxWidth: 480 }}>
          <label>Document type
            <select value={docType} onChange={(e) => setDocType(e.target.value)} required>
              <option value="" disabled>Choose what this document is…</option>
              {suggestedTypes(claim.display?.requestedDocuments ?? []).length > 0 && (
                <optgroup label="Asked for on this claim">
                  {suggestedTypes(claim.display?.requestedDocuments ?? []).map((value) => <option key={`s-${value}`} value={value}>{documentTypeLabel(value)}</option>)}
                </optgroup>
              )}
              {DOCUMENT_TYPE_GROUPS.map((group) => group.options.every((option) => suggestedTypes(claim.display?.requestedDocuments ?? []).includes(option.value)) ? null : (
                <optgroup key={group.id} label={group.label}>
                  {group.options.filter((option) => !suggestedTypes(claim.display?.requestedDocuments ?? []).includes(option.value)).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {(() => {
            const option = DOCUMENT_TYPE_OPTIONS.find((o) => o.value === docType);
            const group = DOCUMENT_TYPE_GROUPS.find((g) => g.id === option?.group);
            return option && group
              ? <p className="muted"><b>{group.label}:</b> {group.guidance} {option.description}</p>
              : <p className="muted">Pick the closest match. Death records, medical evidence and bills are each read differently.</p>;
          })()}
          <label>Document file<input id="claim-file" type="file" name="file" accept="application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,image/webp,.webp,image/tiff,.tif,.tiff" required /></label>
          {uploadError && <div className="alert error" role="alert">{uploadError}</div>}
          <button className="button primary" type="submit" disabled={busy || !docType}>{busy ? "Uploading…" : "Upload"}</button>
        </form>}
      </section>

      <section className="section">
        <h2>Indicative estimate</h2>
        <p className="muted">{INDICATIVE_ESTIMATE_NOTICE}</p>
        <IndicativeEstimatePanel claimSessionId={claimSessionId} refreshKey={documents.map((d) => `${d.id}:${d.status}:${d.reviewStatus ?? ""}`).join("|")} />
      </section>

      <section className="section">
        <h2>Documents</h2>
        {notice && <p className="upload-status evidence-status" role="status">{notice}</p>}
        {documents.length === 0 ? <div className="empty-card">No documents uploaded for this claim yet. Upload the first one above.</div> : documents.map((doc) => (
          <div key={doc.id} className="action-card" style={{ gridTemplateColumns: "1fr", marginBottom: 12 }}>
            <div>
              {(() => {
                const display = evidenceStatusDisplay(doc);
                return (<>
                  <strong>{nameOf(doc)}</strong> <span className={`status ${doc.status}`}>{display.label}</span>{" "}
                  <span className="status">{doc.identity_status === "confirmed" ? "Name matches" : doc.identity_status === "mismatch" ? "Name doesn't match this family member" : doc.identity_status === "needs_review" ? "Name needs checking by a DearPolicy reviewer" : "Name not checked yet"}</span>
                  <p><em>{display.detail}</em></p>
                </>);
              })()}

              {doc.extraction && documentTypeGroup(doc.document_type) === "cause_of_death" && (
                <div style={{ marginTop: 8 }}>
                  <p>Deceased name: <b>{String(reviewedValue(doc, "deceasedName") ?? "—")}</b></p>
                  <p>Date of death: <b>{maybeSgDate(reviewedValue(doc, "dateOfDeath")) || "—"}</b></p>
                  <p>Stated cause of death: <b>{String(reviewedValue(doc, "statedCauseOfDeath") ?? "—")}</b></p>
                  <p>Manner of death: <b>{String(reviewedValue(doc, "mannerOfDeath") ?? "—")}</b></p>
                  <p>Issuing authority: <b>{String(reviewedValue(doc, "issuingAuthority") ?? "—")}</b></p>
                  {doc.extraction.identity_conflicts.length > 0 && (
                    <ul>{doc.extraction.identity_conflicts.map((c) => <li key={c.code} style={{ color: "var(--critical, crimson)" }}>{c.message}</li>)}</ul>
                  )}
                </div>
              )}

              {doc.extraction && documentTypeGroup(doc.document_type) === "medical_evidence" && (
                <div style={{ marginTop: 8 }}>
                  <p>Patient: <b>{String(reviewedValue(doc, "patientName") ?? "—")}</b></p>
                  <p>Diagnosis as stated: <b>{String(reviewedValue(doc, "exactDiagnosis") ?? "—")}</b></p>
                  <p>Stage as stated: <b>{String(reviewedValue(doc, "diseaseStage") ?? "—")}</b></p>
                  <p>Diagnosis date: <b>{maybeSgDate(reviewedValue(doc, "diagnosisDate")) || "—"}</b></p>
                </div>
              )}

              {/* Whether evidence satisfies a policy's own definition (cause of
                  death, critical illness, disability, travel) is never a
                  household decision -- see the *-match routes. */}
              {["needs_review", "matched"].includes(doc.status) && documentTypeGroup(doc.document_type) !== "bills_and_settlements" && (
                <div>
                  {doc.reviewStatus !== "reviewed" && <p className="muted"><b>{POLICY_DEFINITION_REVIEW_REQUIRED_MESSAGE}</b></p>}
                  {doc.reviewStatus && (
                    <p><span className="status">{HOUSEHOLD_REVIEW_STATUS_COPY[doc.reviewStatus].label}</span> {HOUSEHOLD_REVIEW_STATUS_COPY[doc.reviewStatus].detail}</p>
                  )}
                </div>
              )}

              {doc.extraction && ["needs_review", "matched"].includes(doc.status) && isMedicalClaimEligibleDocumentType(doc.document_type as ClaimEvidenceDocumentType) && (
                doc.identity_status === "confirmed"
                  ? <BillReview doc={doc} familyMemberId={claim.family_member_id} claimSessionId={claimSessionId} onSaved={load} />
                  : <p className="muted">DearPolicy has not confirmed this document is about this family member, so its bill details can't be checked yet.</p>
              )}

              {canManage && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                {["needs_review", "extracted", "uploaded", "quarantined", "processing", "matched", "failed"].includes(doc.status) && (
                  <button className="button secondary compact" onClick={() => handleReject(doc.id)}>Reject document</button>
                )}
                <button className="button secondary compact danger" disabled={!!deletingId} onClick={() => handleDelete(doc)}
                  aria-label={confirmDeleteId === doc.id ? `Confirm delete ${nameOf(doc)}` : `Delete ${nameOf(doc)}`}>
                  {deletingId === doc.id ? "Deleting…" : confirmDeleteId === doc.id ? "Confirm delete" : "Delete document"}
                </button>
                {confirmDeleteId === doc.id && !deletingId && (
                  <button className="button secondary compact" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                )}
              </div>}
              {confirmDeleteId === doc.id && !deletingId && (
                <p className="muted" role="note">Deleting removes this document and anything DearPolicy read or estimated from it. This can&rsquo;t be undone.</p>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

const SCALAR_FIELDS: { key: "patientName" | "hospitalName" | "hospitalCountry" | "admissionDate" | "dischargeDate" | "admissionType" | "wardType"; label: string; placeholder?: string }[] = [
  { key: "patientName", label: "Patient name" },
  { key: "hospitalName", label: "Hospital or clinic" },
  { key: "hospitalCountry", label: "Country" },
  { key: "admissionDate", label: "Admission date", placeholder: "YYYY-MM-DD" },
  { key: "dischargeDate", label: "Discharge date", placeholder: "YYYY-MM-DD" },
  { key: "admissionType", label: "Admission type" },
  { key: "wardType", label: "Ward type" },
];

/** Household review of the facts printed on one bill document. Amounts are
 * edited and sent as the printed text; this component never converts or
 * adds them up -- the server parses them and the calculators decide any
 * amount. */
function BillReview({ doc, familyMemberId, claimSessionId, onSaved }: { doc: EvidenceDoc; familyMemberId: string; claimSessionId: string; onSaved: () => Promise<void> | void }) {
  const [draft, setDraft] = useState<BillReviewDraft>(() => billReviewDraftFrom(doc.extraction?.extracted_fields ?? {}, doc.extraction?.reviewed_fields));
  const [confirmed, setConfirmed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const citations = doc.extraction?.extracted_fields.pageCitations ?? [];
  const pagesFor = (field: string) => citations.filter((c) => c.field === field)
    .map((c) => (c.pageStart === c.pageEnd ? `page ${c.pageStart}` : `pages ${c.pageStart}-${c.pageEnd}`)).join(", ");
  const errorFor = (path: string) => fieldErrors[path] ? <small role="alert" style={{ color: "var(--critical, crimson)" }}>{fieldErrors[path]}</small> : null;
  const setScalar = (key: (typeof SCALAR_FIELDS)[number]["key"], value: string) =>
    setDraft((d) => { const next = { ...d }; next[key] = value; return next; });
  const setLine = (index: number, patch: Partial<BillReviewDraft["billLineItems"][number]>) =>
    setDraft((d) => ({ ...d, billLineItems: d.billLineItems.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const setPayment = (index: number, patch: Partial<BillReviewDraft["thirdPartyPayments"][number]>) =>
    setDraft((d) => ({ ...d, thirdPartyPayments: d.thirdPartyPayments.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));

  async function save() {
    const built = buildBillReviewRequest({ draft, familyMemberId, claimSessionId, confirmed });
    if (!built.ok) { setMessage(built.message); return; }
    setSaving(true); setMessage(""); setFieldErrors({});
    const res = await fetch(`/api/claims/evidence/${doc.id}/medical-bill-review`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(built.body),
    }).then((r) => r.json()).catch(() => ({ error: "Your check couldn't be saved. Try again." }));
    setSaving(false);
    if (res.error) { setFieldErrors(res.fieldErrors ?? {}); setMessage(res.error); return; }
    setConfirmed(false);
    await onSaved();
  }

  return (
    <div className="bill-review" style={{ marginTop: 10, display: "grid", gap: 8, maxWidth: 640 }}>
      <h3 style={{ margin: 0 }}>Check the bill details</h3>
      <p className="muted">{BILL_REVIEW_NOTICE} Compare each detail with the{" "}
        <a href={`/api/claims/evidence/${doc.id}/file?familyMemberId=${familyMemberId}&claimSessionId=${claimSessionId}`} target="_blank" rel="noreferrer">original document</a>
        {" "}and correct anything that doesn&rsquo;t match what is printed.</p>
      {SCALAR_FIELDS.map((f) => (
        <label key={f.key} style={{ display: "grid", gap: 2 }}>
          <span>{f.label}{pagesFor(f.key) && <small className="muted"> ({pagesFor(f.key)})</small>}</span>
          <input value={draft[f.key]} placeholder={f.placeholder} onChange={(e) => setScalar(f.key, e.target.value)} />
          {errorFor(f.key)}
        </label>
      ))}
      <fieldset style={{ display: "grid", gap: 6 }}>
        <legend>Bill lines (amounts exactly as printed){pagesFor("billLineItems") && <small className="muted"> ({pagesFor("billLineItems")})</small>}</legend>
        {draft.billLineItems.length === 0 && <p className="muted">No bill lines were read from this document.</p>}
        {draft.billLineItems.map((row, i) => (
          <div key={i} style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
            <label>What for<input value={row.category} onChange={(e) => setLine(i, { category: e.target.value })} />{errorFor(`billLineItems.${i}.category`)}</label>
            <label>Description<input value={row.description} onChange={(e) => setLine(i, { description: e.target.value })} />{errorFor(`billLineItems.${i}.description`)}</label>
            <label>Amount as printed<input inputMode="decimal" value={row.amountText} onChange={(e) => setLine(i, { amountText: e.target.value })} />{errorFor(`billLineItems.${i}.amountText`)}</label>
            <label>Currency code (for example USD or EUR)<input value={row.currency} maxLength={3} onChange={(e) => setLine(i, { currency: e.target.value })} />{errorFor(`billLineItems.${i}.currency`)}</label>
          </div>
        ))}
      </fieldset>
      <fieldset style={{ display: "grid", gap: 6 }}>
        <legend>Already paid by others (for example another insurer, a government scheme or an employer)</legend>
        {draft.thirdPartyPayments.length === 0 && <p className="muted">None were read from this document.</p>}
        {draft.thirdPartyPayments.map((row, i) => (
          <div key={i} style={{ display: "grid", gap: 4, gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
            <label>Paid by<input value={row.source} onChange={(e) => setPayment(i, { source: e.target.value })} />{errorFor(`thirdPartyPayments.${i}.source`)}</label>
            <label>Amount as printed<input inputMode="decimal" value={row.amountText} onChange={(e) => setPayment(i, { amountText: e.target.value })} />{errorFor(`thirdPartyPayments.${i}.amountText`)}</label>
            <label>Currency code (for example USD or EUR)<input value={row.currency} maxLength={3} onChange={(e) => setPayment(i, { currency: e.target.value })} />{errorFor(`thirdPartyPayments.${i}.currency`)}</label>
          </div>
        ))}
      </fieldset>
      <label className="bill-review-confirm" style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>I have checked these details against the document and they match what is printed.</span>
      </label>
      {message && <div className="alert error" role="alert">{message}</div>}
      <button className="button primary" type="button" disabled={saving || !confirmed} onClick={save}>{saving ? "Saving…" : doc.status === "matched" ? "Save corrected review" : "Confirm bill details"}</button>
      <p className="muted">If the details were read wrongly and can&rsquo;t be fixed here, reject the document below and upload a clearer copy.</p>
    </div>
  );
}
