/**
 * Who is asking: the household owner, or a member who joined by invitation (members view and use Ask only).
 *
 * The household's family details are written by the owner: "self" is the owner, and every other relationship ("spouse",
 * "son", "mother") is the owner's. Read for a member, "I", "me", "my" and "my husband" would land on the owner or the
 * owner's relatives (TE round 16: a member asking "Am I covered for critical illness?" was answered about the owner, by
 * the owner's chip). So for a member the relationships are not read as theirs: the owner is "household owner", and the
 * others carry no relationship, so no word of the member's is resolved through them. The member's own chip, or a name,
 * still picks the person; otherwise the chat asks who is meant, as it does for anyone unnamed.
 */
export const HOUSEHOLD_OWNER = "household owner";

export function familyAsSeenBy<T extends { relationship: string }>(family: T[], askerIsMember: boolean | undefined): T[] {
  if (!askerIsMember) return family;
  return family.map((p) => ({ ...p, relationship: /^self$/i.test(p.relationship ?? "") ? HOUSEHOLD_OWNER : "" }));
}

/** An instruction to upload, as the chat writes it to the household: "Upload a policy schedule…", "…, upload it on the
 * Documents page", "When you can, upload an unlocked copy", "or upload one", "uploading it lets DearPolicy…". Members can't
 * upload (only the owner can, as Documents, Payments and Life stages already say), so for a member the step is the
 * owner's: "Ask the household owner to upload…" (TE round 16, item 3). "Uploaded", "uploads" and "the upload" are not
 * instructions and are left as they are. */
const UPLOAD_STEP = /(^|[.!?;:]\s+|,\s+|\b(?:or|then|and|can|please|you)\s+)(upload)(?![\w-])/gi;
const UPLOADING = /\buploading (it|them|one|this|that)\b/gi;

/** An upload to DearPolicy: its page, its name, asking again, or the kind of paper the library reads. */
const TO_DEARPOLICY = /\bDocuments page\b|\bDearPolicy\b|\bask again\b|\bschedule\b|\bcertificate\b|\bwording\b|\brenewal notice\b|\bpremium receipt\b|\bunlocked copy\b|\bpolicy document\b|\boriginal (?:file|PDF)\b|\bclearer scan\b/i;
/** An upload somewhere else: the insurer's own portal, app or claims page is the household's own claim step (TE2 #897 D1). */
const ELSEWHERE = /\binsurer|\bportal\b|\bapp\b|\bclaims?\s+(?:page|form|portal|team|site|website)\b|\bhospital\b|\bclinic\b|\bagent\b|\bemployer\b|\bHR\b|\be-?mail\b/i;

/** A step only the owner's Documents page offers: entering a locked PDF's password, or its "Read again"-style button. A
 * member's Documents page has neither ("Only the household owner can read it again"), so for a member it is the owner's
 * step too (TE2 #904 D1). */
const OWNER_PAGE_STEP = /(?<!\bhousehold owner to )\b(enter its password|press “[^”]+”)(?= on the Documents page\b)/gi;
function ownerPageStepForMember(text: string): string {
  return text.replace(OWNER_PAGE_STEP, (m: string) => (m[0] === m[0].toUpperCase() ? "Ask" : "ask") + " the household owner to " + m.charAt(0).toLowerCase() + m.slice(1));
}

export function uploadStepForMember(text: string): string {
  text = ownerPageStepForMember(text);
  if (!/\bupload(?:ing)?(?![\w-])/i.test(text)) return text;
  return text.split(/(?<=[.!?])\s+/).map((sentence) => {
    // Only an upload to DearPolicy is the owner's, and never one the sentence already gives the owner (TE2 #897 D2).
    if (!TO_DEARPOLICY.test(sentence) || ELSEWHERE.test(sentence) || /\bhousehold owner\b/i.test(sentence)) return sentence;
    const out = sentence
      .replace(UPLOAD_STEP, (_m, before: string, word: string, at: number) => {
        const opens = at === 0 && before === "" || /[.!?:]\s+$/.test(before);
        return before + (opens || word[0] === "U" ? "Ask" : "ask") + " the household owner to upload";
      })
      .replace(UPLOADING, (m, what: string, at: number) => `${at === 0 && m[0] === "U" ? "The" : "the"} household owner uploading ${what}`);
    return out === sentence ? sentence : out.replace(/\s+on the Documents page\b/g, "");
  }).join(" ");
}

type Said = { summary?: string; bottomLine?: string | null; details?: string[]; nextSteps?: string[];
  statements?: { text: string; fullText?: string; amount?: unknown }[]; questions?: { text: string }[] };
/** The answer as a member reads it: every upload step is the household owner's. Amount cards keep every word. In place. */
export function answerForMember<T extends Said>(answer: T): T {
  if (typeof answer.summary === "string") answer.summary = uploadStepForMember(answer.summary);
  if (typeof answer.bottomLine === "string") answer.bottomLine = uploadStepForMember(answer.bottomLine);
  if (answer.details) answer.details = answer.details.map(uploadStepForMember);
  if (answer.nextSteps) answer.nextSteps = answer.nextSteps.map(uploadStepForMember);
  for (const s of answer.statements ?? []) {
    if (s.amount) continue;
    s.text = uploadStepForMember(s.text);
    if (typeof s.fullText === "string") s.fullText = uploadStepForMember(s.fullText);
  }
  for (const q of answer.questions ?? []) q.text = uploadStepForMember(q.text);
  return answer;
}
