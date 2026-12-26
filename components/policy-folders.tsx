"use client";

import { folderOfferLine } from "@/lib/policies/folder-offer";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { coverSheet } from "@/components/cover-kinds";
import { send as sendWithin } from "@/components/customer-fetch";
import { customerError } from "@/components/customer-text";
import { FINISH_LIMIT_MS, UploadError, uploadPolicyDocument } from "@/components/upload-document";
import { forHousehold } from "@/components/for-household";
import { documentReadLabel } from "@/lib/documents/upload-problems";
import { folderShown, folderSuggestions, folderTitle, folderTitles, policyStarters, sameNumberSchedules, slotForRole, SLOT_HINTS, SLOT_LABELS, type FolderDoc, type FolderSuggestion, type FolderView } from "@/lib/policies/folder-view";
import type { FolderSlot } from "@/lib/policies/folders";

/* Policy folders on the Documents page (sql/policy-folders.sql, app/api/policies/folders). The household puts the documents
 * of one policy into one folder: who it is for, its schedule or certificate, its wording, its riders and anything else, and
 * then answers "Are these all the documents for this policy?". Each policy shows as a folder with Add a document and Remove.
 * Each schedule or certificate on file starts its own folder, for the people it is linked to, with any document printing
 * the same policy number (DC, 19 Nov: "Make them all automatically"); the household checks and confirms each, and a folder
 * it deletes is not made again. Only the household's owner changes folders; a member sees them. Until the folders table
 * exists this shows nothing at all. */

export type FolderPageDoc = FolderDoc & {
  original_filename: string;
  document_role: string | null;
  processing_status: string;
  processing_message: string | null;
  processing_error?: string | null;
  /** Only an earlier schedule of a renewal on file (GET /api/policies). */
  replaced_by_later?: boolean;
};
type Member = { id: string; display_name: string; relationship: string };
type Props = {
  documents: FolderPageDoc[];
  family: Member[];
  /** The household the page shows, so an upload never lands in another one opened since. */
  household: () => string | null;
  name: (doc: FolderPageDoc) => string;
  /** Called after anything changes the library (an upload), so the page reloads its documents. */
  onLibraryChanged: () => Promise<void> | void;
  /** The folders, for the page's "In policy" line on each document. */
  onFolders?: (folders: FolderView[], title: (f: FolderView) => string) => void;
};
const SLOTS: FolderSlot[] = ["schedule", "wording", "rider", "other"];
/** What a document in a folder is: the slot the household put it in, else its kind as read, else "Document". */
function kindLabel(slot: FolderSlot | null, doc: FolderPageDoc | undefined) {
  if (slot) return SLOT_LABELS[slot];
  const role = doc?.document_role;
  if (role === "personal_schedule" || role === "schedule") return "Policy schedule";
  if (!role || role === "unknown") return "Document";
  const t = role.replaceAll("_", " "); return t.charAt(0).toUpperCase() + t.slice(1);
}
const ACCEPT = "application/pdf,.pdf,image/jpeg,.jpg,.jpeg,image/png,.png,image/webp,.webp,image/tiff,.tif,.tiff,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx";

async function send(url: string, method: string, body?: unknown) {
  const response = await sendWithin(url, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), timeoutMs: FINISH_LIMIT_MS });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "That didn't save.");
  return payload;
}

/** Uploads files one at a time; returns the documents made and the names of any that did not upload. `elsewhere`: another
 * household is open now, so the rest were not tried and nothing more is to be saved from this form. */
async function uploadAll(files: { file: File; slot: FolderSlot }[], memberId: string | null, household: string | null, progress: (text: string) => void) {
  const made: { policyId: string; slot: FolderSlot }[] = [];
  const failed: string[] = [];
  let elsewhere = "";
  for (const [i, { file, slot }] of files.entries()) {
    progress(files.length === 1 ? "Uploading…" : `Uploading ${i + 1} of ${files.length}…`);
    try {
      const { policyId } = await uploadPolicyDocument(file, { familyMemberId: memberId, household });
      made.push({ policyId, slot });
    } catch (error) {
      if (error instanceof UploadError && error.reasonCode === "ANOTHER_HOUSEHOLD_OPEN") { elsewhere = error.message; break; }
      failed.push(`${file.name} (${customerError(error, "the upload did not go through").replace(/\.$/, "")})`);
    }
  }
  return { made, failed, elsewhere };
}

export function PolicyFolders({ documents, family, household, name, onLibraryChanged, onFolders }: Props) {
  const [ready, setReady] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [folders, setFolders] = useState<FolderView[]>([]);
  const [auto, setAuto] = useState<{ on: boolean; handled: Set<string> }>({ on: false, handled: new Set() });
  const tried = useRef(new Set<string>());
  const [creating, setCreating] = useState<{ people: string[]; existing: string[] } | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const docs = useMemo(() => new Map(documents.map((d) => [d.id, d])), [documents]);
  const titles = useMemo(() => folderTitles(folders, docs), [folders, docs]);
  const title = useCallback((f: FolderView) => titles.get(f.id) ?? folderTitle(f, docs), [titles, docs]);

  const load = useCallback(async () => {
    const r = await fetch("/api/policies/folders", { cache: "no-store" }).then((x) => x.ok ? x.json() : null).catch(() => null) as { ready?: boolean; canManage?: boolean; auto?: boolean; handled?: string[]; folders?: FolderView[] } | null;
    setReady(r?.ready === true);
    setCanManage(r?.canManage === true);
    setAuto({ on: r?.auto === true, handled: new Set(r?.handled ?? []) });
    setFolders((r?.folders ?? []).filter(folderShown));
  }, []);
  // Folders are read again whenever a document joins or leaves the library (an upload, a delete), so a card's "In …"
  // line and the folder list never describe a document that is gone (Test engineer #772). Polling that only changes a
  // document's reading status leaves the ids, and so this, unchanged.
  const docIds = useMemo(() => documents.map((d) => d.id).sort().join(","), [documents]);
  useEffect(() => { void load(); }, [load, docIds]);
  useEffect(() => { onFolders?.(folders, title); }, [folders, title, onFolders]);

  // Each schedule or certificate in no folder, not made into one before: its folder is made once, for the owner's page.
  useEffect(() => {
    if (!ready || !canManage || !auto.on) return;
    const starters = policyStarters(documents, folders, auto.handled).filter((s) => !tried.current.has(s.scheduleId));
    if (!starters.length) return;
    starters.forEach((s) => tried.current.add(s.scheduleId));
    void send("/api/policies/folders/auto", "POST", { starters: starters.map((s) => ({ scheduleId: s.scheduleId, people: s.personIds, documents: s.documents })) })
      .then(async (r: { made?: number }) => {
        await load();
        if (r.made) setNotice({ text: `Made ${r.made === 1 ? "a policy folder" : `${r.made} policy folders`} from your documents.`, error: false });
      })
      .catch((e: unknown) => setNotice({ text: customerError(e, "Your policy folders could not be made just now."), error: true }));
  }, [ready, canManage, auto, documents, folders, load]);

  const suggestions = useMemo(() => folderSuggestions(documents, folders, auto.handled), [documents, folders, auto.handled]);
  if (!ready) return null;
  // A household with no document on file has nothing to put in a folder: the section, its "Create a policy" button and
  // "No policies yet" wait until the first document is there (or a folder already exists), so a new household meets
  // one thing to do on this page, uploading.
  if (!documents.length && !folders.length && !creating && !notice) return null;

  const changed = async (text: string, error = false) => { setNotice({ text, error }); await load(); };
  const startFrom = (s?: FolderSuggestion) => { setNotice(null); setCreating({ people: s?.personIds ?? (family.length === 1 ? [family[0].id] : []), existing: s?.policyIds ?? [] }); };

  const askingId = folders.find((f) => !f.complete && f.documents.length > 0)?.id ?? null;
  return <section className="section policy-folders" data-testid="policy-folders">
    <div className="section-heading">
      <div className="icon-heading"><span className="title-icon"><Icon name="folder"/></span><h2>Policy folders</h2></div>
      {canManage && !creating && <button type="button" className="button primary" onClick={() => startFrom()} data-testid="create-policy"><Icon name="plus"/> Create a policy</button>}
    </div>
    {!canManage && <p className="muted" data-testid="owner-only-note">Only the household owner can change policies.</p>}
    {notice && <div className={`upload-status${notice.error ? " error" : ""}`} role={notice.error ? "alert" : "status"} data-testid="folder-notice">{notice.text}<button type="button" className="mini-button" onClick={() => setNotice(null)} aria-label="Dismiss">✕</button></div>}

    {creating && <CreatePolicy family={family} household={household} documents={documents} name={name} folders={folders} title={title} initial={creating}
      onCancel={() => setCreating(null)}
      onDone={async (text, error) => { setCreating(null); await onLibraryChanged(); await changed(text, error); }} />}

    {canManage && !creating && suggestions.map((s) => <div className="folder-suggestion" key={s.policyIds.join()} data-testid="folder-suggestion">
      <span>{s.policyIds.length} documents print policy number {s.policyNumber}. Make them one policy?</span>
      <button type="button" className="mini-button" onClick={() => startFrom(s)}>Make one policy</button>
    </div>)}

    {!folders.length && !creating && <p className="muted" data-testid="no-policies">{canManage ? "No policies yet. Create one to keep its schedule, wording and riders together." : "No policies yet."}</p>}

    {/* "Are these all the documents for this policy?" is asked of one folder at a time, the first unfinished one: four
        single-document policies asked it four times over (TE2 round 51 #2, DC 16 Dec: only lines of high value). */}
    <div className="folder-list">{folders.map((f) => <Folder key={f.id} folder={f} asks={f.id === askingId} title={title(f)} allFolders={folders} handled={auto.handled} titleOf={title} docs={docs} documents={documents} family={family} household={household} name={name}
      canManage={canManage} onChanged={changed} onLibraryChanged={onLibraryChanged} />)}</div>
  </section>;
}

function DocLine({ doc, name }: { doc: FolderPageDoc | undefined; name: (d: FolderPageDoc) => string }) {
  if (!doc) return <span className="muted">A document no longer on file</span>;
  const read = documentReadLabel(doc);
  return <><a className="text-link" href={`#doc-${doc.id}`}>{name(doc)}</a>{read.tone !== "ready" && <small className={`folder-doc-state ${read.tone}`}><span className="folder-doc-sep" aria-hidden="true"> · </span>{read.tone === "reading" ? "Reading…" : read.label}</small>}
    {/* Two schedules of one policy share a title: the earlier one says so, as its card does (TE2 round 35). */}
    {read.tone === "ready" && doc.replaced_by_later && <small className="folder-doc-state" data-testid="folder-doc-replaced"><span className="folder-doc-sep" aria-hidden="true"> · </span>Replaced by a later schedule</small>}</>;
}

function Folder({ folder, asks, title, allFolders, handled, titleOf, docs, documents, family, household, name, canManage, onChanged, onLibraryChanged }: {
  folder: FolderView; asks: boolean; title: string; allFolders: FolderView[]; handled: ReadonlySet<string>; titleOf: (f: FolderView) => string; docs: Map<string, FolderPageDoc>; documents: FolderPageDoc[]; family: Member[]; household: () => string | null; name: (d: FolderPageDoc) => string;
  canManage: boolean; onChanged: (text: string, error?: boolean) => Promise<void>; onLibraryChanged: () => Promise<void> | void;
}) {
  const [adding, setAdding] = useState(false);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = async (body: unknown, done: string) => {
    setBusy(true);
    try { await send(forHousehold(`/api/policies/folders/${folder.id}`, household()), "PATCH", body); await onChanged(done); }
    catch (e) { await onChanged(customerError(e, "That didn't save. Please try again."), true); }
    finally { setBusy(false); setArmed(null); }
  };
  const remove = async () => {
    setBusy(true);
    try { await send(forHousehold(`/api/policies/folders/${folder.id}`, household()), "DELETE"); await onChanged(`Deleted the folder for ${title}. Its documents are still on file.`); }
    catch (e) { await onChanged(customerError(e, "That didn't delete. Please try again."), true); }
    finally { setBusy(false); setArmed(null); }
  };
  const forWhom = folder.people.map((p) => p.name).join(", ");
  const docName = (id: string) => { const d = docs.get(id); return d ? name(d) : "this document"; };
  return <div className={`folder-card policy-folder${folder.complete ? "" : " unfinished"}`} data-testid="policy-folder" data-folder-id={folder.id}>
    <div className="document-head">
      <div className="policy-logo" data-card={coverSheet(title, title).card}><Icon name="folder"/></div>
      <div className="document-title"><strong>{title}</strong><span>{forWhom ? `For ${forWhom}` : "Not linked to anyone yet"}</span></div>
      {/* The unfinished pill only repeated the question below it, and a member can't answer it (TE2 round 49 #5): the pill shows
          only once the household has said the folder is complete. */}
      {folder.complete && <em className="status ready" data-testid="folder-status"><Icon name="check"/> All documents added</em>}
    </div>
    {folder.documents.length ? <ul className="folder-docs">{folder.documents.map((d) => <li key={d.policyId} data-testid="folder-document">
      <span className="folder-doc-kind">{kindLabel(d.slot, docs.get(d.policyId))}</span>
      <span className="folder-doc-name"><DocLine doc={docs.get(d.policyId)} name={name}/></span>
      {canManage && (armed === d.policyId
        ? <span className="folder-doc-actions"><button type="button" className="mini-button danger" disabled={busy} autoFocus aria-label={`Remove from this policy: ${docName(d.policyId)}`} onClick={() => void patch({ remove: [d.policyId] }, `Removed it from ${title}. It is still on file.`)}>Remove from this policy</button><button type="button" className="mini-button" onClick={() => setArmed(null)}>Keep</button></span>
        : <button type="button" className="mini-button" disabled={busy} aria-label={`Remove from policy: ${docName(d.policyId)}`} onClick={() => setArmed(d.policyId)}>Remove from policy</button>)}
    </li>)}</ul> : <p className="muted" data-testid="folder-empty">No documents in it yet.</p>}

    {canManage && sameNumberSchedules(folder, documents, allFolders, handled).map((d) => <div className="folder-suggestion" key={d.id} data-testid="folder-same-number">
      <span>{!d.replaced_by_later && folder.documents.some((x) => docs.get(x.policyId)?.replaced_by_later) ? <>A later schedule of this policy, {name(d)}, is on file. Add it here?</> : <>{folderOfferLine(name(d), d.document_role)}</>}</span>
      <button type="button" className="mini-button" disabled={busy} aria-label={`Add ${name(d)} to this policy`} onClick={() => void patch({ add: [{ policyId: d.id, slot: slotForRole(d.document_role) }] }, `Added ${name(d)} to ${title}.`)}>Add it</button>
    </div>)}
    {canManage && (folder.replacements ?? []).map((r) => { const copy = docs.get(r.by); return copy ? <div className="folder-suggestion" key={r.by} data-testid="folder-replacement">
      <span>{name(copy)} replaced a document in this policy. Add it here too?</span>
      <button type="button" className="mini-button" disabled={busy} aria-label={`Add ${name(copy)} to this policy`} onClick={() => void patch({ add: [{ policyId: r.by, slot: r.slot }] }, `Added ${name(copy)} to ${title}.`)}>Add it</button>
    </div> : null; })}

    {canManage && asks && !folder.complete && folder.documents.length > 0 && !adding && <div className="folder-confirm" data-testid="folder-confirm">
      <span>Are these all the documents for this policy?</span>
      <button type="button" className="mini-button" disabled={busy} onClick={() => void patch({ complete: true }, `Saved. ${title} has all its documents.`)}>Yes</button>
      <button type="button" className="mini-button" disabled={busy} onClick={() => setAdding(true)}>No, add more</button>
    </div>}

    {canManage && adding && <AddDocuments folder={folder} folders={allFolders} title={titleOf} documents={documents} family={family} household={household} name={name} onCancel={() => setAdding(false)}
      onDone={async (text, error) => { setAdding(false); await onLibraryChanged(); await onChanged(text, error); }} />}

    {canManage && !adding && <div className="folder-actions">
      {/* While the folder asks "Are these all the documents?", its "No, add more" is the way to add: one button, not two
          (TE2 round 36 #10). */}
      {(folder.complete || folder.documents.length === 0 || !asks) && <button type="button" className="mini-button" disabled={busy} onClick={() => setAdding(true)} data-testid="folder-add"><Icon name="plus"/> Add a document</button>}
      {armed === "__folder"
        ? <><button type="button" className="mini-button danger" disabled={busy} autoFocus onClick={() => void remove()}>Delete folder, keep documents</button><button type="button" className="mini-button" onClick={() => setArmed(null)}>Keep</button></>
        : <button type="button" className="mini-button" disabled={busy} onClick={() => setArmed("__folder")}>Delete folder</button>}
    </div>}
  </div>;
}

/** Files chosen per slot, and documents already on file. */
function useChoice(initialExisting: string[] = []) {
  const [files, setFiles] = useState<Record<FolderSlot, File[]>>({ schedule: [], wording: [], rider: [], other: [] });
  const [existing, setExisting] = useState<string[]>(initialExisting);
  const chosen = SLOTS.flatMap((slot) => files[slot].map((file) => ({ file, slot })));
  return { files, setFiles, existing, setExisting, chosen, count: chosen.length + existing.length };
}

function SlotPicker({ slot, files, onChange }: { slot: FolderSlot; files: File[]; onChange: (f: File[]) => void }) {
  const id = `slot-${slot}-${useId()}`;
  return <div className="field folder-slot">
    <label htmlFor={id}>{SLOT_LABELS[slot]} <span>{SLOT_HINTS[slot]}</span></label>
    <input id={id} type="file" multiple accept={ACCEPT} data-testid={`slot-${slot}`} onChange={(e) => onChange([...files, ...Array.from(e.target.files ?? [])])}/>
    {!!files.length && <ul className="folder-chosen">{files.map((f, i) => <li key={`${f.name}-${i}`}>{f.name}<button type="button" className="mini-button" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>✕</button></li>)}</ul>}
  </div>;
}

function OnFile({ documents, skip, chosen, onChange, name, folders, title }: { documents: FolderPageDoc[]; skip: Set<string>; chosen: string[]; onChange: (ids: string[]) => void; name: (d: FolderPageDoc) => string; folders?: FolderView[]; title?: (f: FolderView) => string }) {
  const list = documents.filter((d) => !skip.has(d.id));
  if (!list.length) return null;
  // Two documents of one product read apart by what each is ("Harbour Term · Policy wording"), then by the policy number's
  // last four, never by a file name (TE #559 L1).
  const withKind = (d: FolderPageDoc) => { const n = name(d), k = kindLabel(null, d); return k !== "Document" && !n.toLowerCase().includes(k.toLowerCase()) ? `${n} · ${k}` : n; };
  const counts = new Map<string, number>();
  for (const d of list) counts.set(withKind(d), (counts.get(withKind(d)) ?? 0) + 1);
  const label = (d: FolderPageDoc) => {
    const l = withKind(d), digits = (d.policy_number ?? "").replace(/[^a-z0-9]/gi, "");
    return (counts.get(l) ?? 0) > 1 && /\d/.test(digits) && !l.includes(`ending ${digits.slice(-4)}`) ? `${l} (ending ${digits.slice(-4)})` : l;
  };
  return <fieldset className="field folder-onfile" data-testid="folder-onfile">
    <legend>Already on file</legend>
    {list.map((d) => {
      const inFolders = (folders ?? []).filter((f) => f.documents.some((x) => x.policyId === d.id));
      return <label key={d.id} className="folder-check"><input type="checkbox" checked={chosen.includes(d.id)} onChange={(e) => onChange(e.target.checked ? [...chosen, d.id] : chosen.filter((x) => x !== d.id))}/>
        <span>{label(d)}{inFolders.length && title ? <small className="muted"> · in {inFolders.map(title).join(", ")}</small> : null}</span></label>;
    })}
  </fieldset>;
}

function CreatePolicy({ family, household, documents, name, folders, title, initial, onCancel, onDone }: {
  family: Member[]; household: () => string | null; documents: FolderPageDoc[]; name: (d: FolderPageDoc) => string; folders: FolderView[]; title: (f: FolderView) => string;
  initial: { people: string[]; existing: string[] }; onCancel: () => void; onDone: (text: string, error?: boolean) => Promise<void>;
}) {
  const [people, setPeople] = useState<string[]>(initial.people);
  const choice = useChoice(initial.existing);
  const [errors, setErrors] = useState<{ people?: string; documents?: string }>({});
  const [problem, setProblem] = useState("");
  const [progress, setProgress] = useState("");
  const busy = !!progress;

  async function save(complete: boolean) {
    const next = { people: people.length ? undefined : "Required", documents: complete && !choice.count ? "Add at least one document" : undefined };
    setErrors(next); setProblem("");
    if (next.people || next.documents) return;
    const { made, failed, elsewhere } = await uploadAll(choice.chosen, people.length === 1 ? people[0] : null, household(), setProgress);
    // What was chosen stays while nothing was uploaded: the form used to close and take it away (Test engineer, PR 1556).
    if (elsewhere) { setProgress(""); setProblem(made.length ? `${elsewhere} The documents that uploaded are on file.` : elsewhere); return; }
    setProgress("Saving…");
    try {
      await send(forHousehold("/api/policies/folders", household()), "POST", { people, complete: complete && !failed.length,
        documents: [...choice.existing.map((policyId) => ({ policyId })), ...made] });
      const lost = failed.length ? ` ${failed.join(", ")} didn't finish uploading. Use Add a document to try again.` : "";
      await onDone(`Saved the policy.${made.length ? " DearPolicy is reading its new documents now." : ""}${lost}`, failed.length > 0);
    } catch (e) {
      setProgress("");
      if (!made.length) { setProblem(customerError(e, "The policy didn't save. Please try again.")); return; }
      await onDone(customerError(e, "The policy didn't save. Please try again.") + " The documents that uploaded are on file.", true);
    }
  }

  return <div className="upload-panel folder-create" data-testid="create-policy-form" onKeyDown={(e) => { if (e.key === "Escape" && !busy) onCancel(); }}>
    <h3 tabIndex={-1} ref={(h) => { if (h && !h.dataset.focused) { h.dataset.focused = "1"; h.focus(); } }}>Create a policy</h3>
    <fieldset className="field" aria-describedby={errors.people ? "folder-people-error" : undefined}>
      <legend>Who is this policy for?</legend>
      {family.map((m) => <label key={m.id} className="folder-check"><input type="checkbox" checked={people.includes(m.id)} onChange={(e) => setPeople(e.target.checked ? [...people, m.id] : people.filter((x) => x !== m.id))}/><span>{m.display_name}</span></label>)}
      {errors.people && <small className="error" id="folder-people-error">{errors.people}</small>}
    </fieldset>
    {SLOTS.map((slot) => <SlotPicker key={slot} slot={slot} files={choice.files[slot]} onChange={(f) => choice.setFiles({ ...choice.files, [slot]: f })}/>)}
    <OnFile documents={documents} skip={new Set()} chosen={choice.existing} onChange={choice.setExisting} name={name} folders={folders} title={title}/>
    {errors.documents && <small className="error" role="alert">{errors.documents}</small>}
    <div className="folder-confirm final">
      <span>Are these all the documents for this policy?</span>
      <button type="button" className="button primary" disabled={busy} onClick={() => void save(true)} data-testid="create-yes">Yes, save</button>
      <button type="button" className="button" disabled={busy} onClick={() => void save(false)} data-testid="create-not-yet">Not yet, save for now</button>
      <button type="button" className="mini-button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
    {problem && <div className="upload-status error" role="alert" data-testid="folder-problem">{problem}</div>}
    {progress && <div className="upload-status" role="status">{progress}</div>}
  </div>;
}

function AddDocuments({ folder, folders, title, documents, family, household, name, onCancel, onDone }: {
  folder: FolderView; folders: FolderView[]; title: (f: FolderView) => string; documents: FolderPageDoc[]; family: Member[]; household: () => string | null; name: (d: FolderPageDoc) => string; onCancel: () => void; onDone: (text: string, error?: boolean) => Promise<void>;
}) {
  const [slot, setSlot] = useState<FolderSlot>("other");
  const choice = useChoice();
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const people = folder.people.map((p) => p.id).filter((id) => family.some((m) => m.id === id));
  async function add() {
    if (!choice.count) { setError("Choose a document"); return; }
    setError("");
    const { made, failed, elsewhere } = await uploadAll(choice.chosen, people.length === 1 ? people[0] : null, household(), setProgress);
    if (elsewhere) { setProgress(""); setError(made.length ? `${elsewhere} The documents that uploaded are on file.` : elsewhere); return; }
    setProgress("Saving…");
    try {
      if (made.length || choice.existing.length) await send(forHousehold(`/api/policies/folders/${folder.id}`, household()), "PATCH", { add: [...choice.existing.map((policyId) => ({ policyId })), ...made] });
      const added = made.length || choice.existing.length;
      await onDone(`${added ? "Added." : ""}${made.length ? " DearPolicy is reading it now." : ""}${failed.length ? ` ${failed.join(", ")} didn't finish uploading. Please try again.` : ""}`.trim(), failed.length > 0);
    } catch (e) {
      setProgress("");
      if (!made.length) { setError(customerError(e, "That didn't save. Please try again.")); return; }
      await onDone(customerError(e, "That didn't save. Please try again."), true);
    }
  }
  const inFolder = new Set(folder.documents.map((d) => d.policyId));
  return <div className="folder-add" data-testid="folder-add-form" onKeyDown={(e) => { if (e.key === "Escape" && !progress) onCancel(); }}>
    <div className="field"><label htmlFor={`kind-${folder.id}`}>What is it?</label>
      <select id={`kind-${folder.id}`} autoFocus value={slot} onChange={(e) => { const s = e.target.value as FolderSlot; choice.setFiles({ schedule: [], wording: [], rider: [], other: [], [s]: SLOTS.flatMap((k) => choice.files[k]) }); setSlot(s); }}>
        {SLOTS.map((s) => <option key={s} value={s}>{SLOT_LABELS[s]}</option>)}
      </select></div>
    <SlotPicker slot={slot} files={choice.files[slot]} onChange={(f) => choice.setFiles({ ...choice.files, [slot]: f })}/>
    <OnFile documents={documents} skip={inFolder} chosen={choice.existing} onChange={choice.setExisting} name={name} folders={folders} title={title}/>
    {error && <small className="error" role="alert">{error}</small>}
    <div className="folder-actions">
      <button type="button" className="button primary" disabled={!!progress} onClick={() => void add()} data-testid="folder-add-save">Add</button>
      <button type="button" className="mini-button" disabled={!!progress} onClick={onCancel}>Cancel</button>
    </div>
    {progress && <div className="upload-status" role="status">{progress}</div>}
  </div>;
}
