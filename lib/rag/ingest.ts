import { apartFromFigures } from "@/lib/documents/raised-marks";
import { unverifiedPrinted as unverifiedPrintedOf } from "@/lib/documents/worked-out-share";
import { referenceRoles } from "@/lib/policies/inventory";
import { indexUnitOf, indexUnitSentence } from "@/lib/documents/index-unit";
import { POLICY_PROCESSING_FAILED_MESSAGE, recordProcessingFailure } from "@/lib/diagnostics/processing-failures";
import { failedCard, readCard } from "@/lib/reading-quality/report-card";
import { addReadingProblems, saveReportCard } from "@/lib/reading-quality/store";
import type { StatedRow } from "@/lib/policies/replaces-earlier";
import { HOLDS_COVER_KEY, NON_COVER_ROLES, PAYMENT_ROLES, ROLE_WORDS, statementHoldsCover, bundleSegments, mendOcrRows, printedOrder, settleOcrFigures, type BundleSegment } from "@/lib/documents/messy";
import { attachedDocuments, attachedNote, pdfShellProblem } from "@/lib/documents/pdf-shell";
import { DOCUMENT_READ_IN_PART_MESSAGE, DOCUMENT_READ_IN_PART_FINAL_MESSAGE, DOCUMENT_READING_FAILED_MESSAGE, INCOMPLETE_PDF_MESSAGE, UNREADABLE_PHOTO_MESSAGE, DOCUMENT_READING_RETRY_MESSAGE, DOCUMENT_READING_SERVICE_MESSAGE, TemporaryProcessingError, isQuotaOrSpendStop, noPagesProblem, quotaStopReason, UNOPENABLE_DOCUMENT_MESSAGE, UNREADABLE_DOCUMENT_MESSAGE, USER_ACTIONABLE_PROCESSING_ERRORS, UserActionableProcessingError, unreadablePagesNote, notReadPagesNote, withPageNotes } from "@/lib/documents/processing-errors";
import { singaporeToday } from "@/lib/policies/record-when";
import { LONG_LIST_NOTE, NO_NUMBER_NOTE } from "@/lib/documents/failure-advice";
import { plainDates, withPlainDates } from "@/lib/documents/plain-dates";
import { documentDateFrom, ensureEvidenceSchema, evidenceColumnsReady, policyNumberAppears, printedDateAppears, printedDateMatches, printedDates } from "@/lib/documents/evidence";
import { annotateCoverageEvidence, annotateLedgerEvidence, isCopyOf, markConflicts } from "@/lib/documents/evidence-store";
import { classifyPipelineError } from "@/lib/jobs/pipeline-worker";
import { createHash, randomUUID } from "node:crypto";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { RIDER_OWN_PREMIUM_NOTE, sameRiderName } from "@/lib/policies/rider-premium";
export { RIDER_OWN_PREMIUM_NOTE } from "@/lib/policies/rider-premium";
import { readPolicyFile, savePolicyFile } from "@/lib/storage";
import { extractPdfPages, pdfDocumentTitle, type PdfPage } from "@/lib/documents/pdf";
import { ACCEPTED_FORMATS_MESSAGE, imageToPdf, sniffFileFormat, type SupportedUploadFormat } from "@/lib/documents/formats";
import { readDocx } from "@/lib/documents/docx-pictures";
import { completePdfPagesWithOcr, pagesNeedingOcr } from "@/lib/documents/ocr";
import { aiPageReaderOn, crossCheckKeepingUnread } from "@/lib/documents/ai-reader-switch";
import { BaiduReadingPending, baiduWaitDelayMs, type BaiduWaitState } from "@/lib/documents/baidu-wait";
import { JobDeferral } from "@/lib/jobs/deferral";
import { crossCheckPages, suspectPages, uncheckedPagesNote } from "@/lib/documents/layout-check";
import { chunkPages } from "@/lib/documents/chunk";
import { deletePolicyPassages, indexPolicyPassages, pineconeEnabled } from "@/lib/rag/pinecone";
import { buildCodeOnlyExtraction, extractPolicyStructure, replyCutShort, detectHighConfidenceReferenceRole, type PolicyExtraction } from "@/lib/ai/extract-policy";
import { REFERENCE_ROLES, deterministicDocumentRole, formNameExact, documentAuthority, looksLikeActualPersonName, printedDocumentRole, roleOnReread, sanitizePolicyExtraction } from "@/lib/documents/intelligence";
import { factCheckExtraction, onlyNumberMissing, personNamed } from "@/lib/documents/fact-check";
import { withoutExamplePeople } from "@/lib/documents/example-person";
import { nonPersonInsured } from "@/lib/documents/non-person-insured";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { insuredIsAnother } from "@/lib/policies/insured-is-another";
import { allNameOthers, familyMembersForAccount, findFamilyMatchWithKind, householdNameMatches, namedOnlyThrough, onlyTheirWords, linkLoosePages, linkRelatedReferenceDocuments, preferHouseholdMatch, printedCurrencyCode, syncInsuredPersonToMember } from "@/lib/policies/linking";
import { runPolicyQuarantineGate } from "@/lib/policies/quarantine/store";
import { recordErrorEvent, recordEvent } from "@/lib/telemetry";
import { resolveCorrelationId } from "@/lib/telemetry/correlation";
import { pseudonymizeId } from "@/lib/telemetry/pseudonymize";
import { dismissedNameKeys, nameKey } from "@/lib/policies/name-dismissals";
import { householdCurrencyPages } from "@/lib/documents/household-currency";
import { householdCurrencyOf, relatedPolicyTexts, withdrawRelatedHouseholdCurrency } from "@/lib/household/currency";
import { currenciesNamed } from "@/lib/documents/currency-names";

export type ProcessPolicyArgs = {
  accountId: string;
  familyMemberId: string;
  policyId: string;
  storageKey: string;
  pdfPassword?: string;
  linkUploadMember?: boolean;
  // D14 (background job durability): extends the job's lease while this
  // (potentially multi-minute) run is still making progress, so a
  // still-live worker is never reclaimed by recoverExpiredLeases() and
  // double-processed by a second worker. Supplied by
  // lib/jobs/processors.ts's processPolicyProcessingJob(), which is the
  // only real caller that has a jobId/workerId to heartbeat against;
  // left undefined for any other caller (e.g. scripts/reprocess-policy.ts
  // or a direct call from a regression suite), which simply gets no
  // heartbeat -- exactly today's (pre-fix) behavior.
  jobHeartbeat?: () => Promise<void>;
  /** V1.1: which attempt of the durable job this is (attempt_count is
   * incremented when the job is claimed). A temporary failure with attempts
   * left is shown as "still reading" and retried automatically; only the
   * last attempt records a failure the household sees. */
  attempt?: { number: number; max: number };
  /** Round 5: the durable job type running this (so a deferred retry lands
   * on the same queue), and whether this run IS that one deferred retry
   * (which never schedules another). */
  jobType?: string;
  deferredRetry?: boolean;
  /** Round 10: this document is one policy split out of a file that held
   * several (the file's own id); a part is never split again. */
  bundleOf?: string;
  /** Background Baidu reading: set by the job processor (lib/jobs/processors.ts), whose runner can put this reading back
   * in the queue to wait for Baidu (JobDeferral). `baiduWait` is the state the previous run of this reading left. Any
   * other caller (a script, a test, a bundle's part) reads the scanned pages within the one run, as before. */
  deferrable?: boolean;
  baiduWait?: BaiduWaitState | null;
};

/** Round 5: the MediSave and cash portions a renewal notice or receipt
 * prints ("Less: MediSave deduction S$1,050.00", "cash payable S$362.00",
 * "Total cash payable S$1,120.00"), as one note for its premium records.
 * Only printed figures, copied as printed; null when none is printed. */
/** Round 15: a schedule's premium table read as a person reads it. When it prints a total premium for the policy and the
 * premium read from it is one component of that total ("MediShield Life premium S$1,814.00" above "Total ... premium
 * S$4,250.00"), the total is the policy's premium; the MediSave and cash parts printed under it are its split; and a
 * rider's own premium line ("... Rider premium (cash only) S$1,968.00") is a premium of its own. Only figures printed on
 * the page are used. */
/** Riders a page names by label ("Rider: Bayleaf Co-pay Rider", "Rider name - Hospital Cash Rider"): the label's value up to
 * a figure, a bracket, a dash or a wide gap. A premium line ("Rider premium: S$420.00") names none. */
function namedRiders(lines: string[]): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const m = l.match(/^\s*(?:attached\s+)?riders?(?:\s+name)?\s*[:\-–]\s*(.+)$/i);
    if (!m || /\bpremium\b/i.test(l.slice(0, m.index! + m[0].indexOf(m[1])))) continue;
    const value = m[1].split(/\s+[-–—]\s+|\s*\(|\s+(?:S\$|SGD)|\s{2,}|[:;]/)[0].trim();
    // A rider's name names itself a rider ("Bayleaf Co-pay Rider"): "Not selected", "Waived", "Details below" are no name, and
    // a list ("Hospital Cash Rider, Co-pay Rider") is no one rider (Critic on #1332).
    // Its own words come before "rider" ("Co-pay Rider"): a bare "Rider" or "Rider waived" names none (Critic LOW on #1332).
    if (/^\s*\p{L}[\p{L}\p{N}'’-]*\s+(?:.*\s)?riders?\b/iu.test(value) && !/,|&|\/|\band\b|\bor\b/i.test(value) && !/^(?:none|nil|n\/a|not|no)\b/i.test(value)) out.push(value);
  }
  return out;
}
export function printedPremiumTable(text: string, amount: number | null, planName: string | null = null): { total: number | null; split: string | null; riders: { name: string; amount: number }[] } {
  const figure = (line: string) => { const m = line.match(/(?:S\$|SGD\s?)\s?(\d[\d,]*(?:\.\d{1,2})?)/i); return m ? Number(m[1].replace(/,/g, "")) : null; };
  const lines = text.split(/\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const totalLine = lines.find((l) => /\btotal\b[^$]{0,80}\bpremium\b/i.test(l) && !/\bcash\b|\bmedisave\b|\brider\b|\bdependant/i.test(l) && figure(l) != null);
  const total = totalLine ? figure(totalLine) : null;
  const component = amount != null && lines.some((l) => /\bpremium\b/i.test(l) && l !== totalLine && figure(l) === amount);
  const usedTotal = total != null && amount != null && total > amount && component ? total : null;
  // Round 81: the MediSave and cash parts in any common wording ("Paid by MediSave: S$1,230.00" / "Paid in cash: S$416.50",
  // "MediSave: S$x" / "Cash: S$y", "Payable by MediSave S$x and cash S$y", "of which S$x is payable from MediSave",
  // "MediSave deduction S$x" / "Cash payable S$y"), whichever figure the reading took. A pair counts only when it adds up to
  // the printed total or to the reading, so a MediSave withdrawal limit or another plan's cash line never becomes a split.
  // Parts are kept with their line, and a pair is a MediSave line and a cash line at most two lines apart (one premium
  // block), so two members' or two plans' parts never mix (Critic on #1203). Balances, bonuses, values, accounts,
  // refunds, savings and limits are never premium parts.
  // What a part line names before its part word, generic words left out: "Plan A annual premium MediSave: …" names Plan A.
  // Two part lines that name different plans or people are not one premium's parts (Critic LOW on #1203).
  const GENERIC = /\b(?:annual|yearly|monthly|premiums?|payable|paid|pays|by|in|from|via|using|less|amount|portion|part|the|of|to|be|is|s\$|sgd)\b|[^\p{L}\p{N}\s]/giu;
  const ownLabel = (line: string, word: string) => {
    const at = line.search(new RegExp(String.raw`\b${word}\b`, "i"));
    return at < 0 ? "" : line.slice(0, at).replace(GENERIC, " ").replace(/\s+/g, " ").trim().toLowerCase();
  };
  const parts = (word: string, extra: string) => {
    const n = String.raw`(?:S\$|SGD)\s?(\d[\d,]*(?:\.\d{1,2})?)`;
    // A bracketed note of whose account pays may stand between ("MediSave (Policy Owner's account): S$1,800.00").
const after = new RegExp(String.raw`\b${word}\b(?:\s+(?:${extra}))?(?:\s*\([^()0-9$]{0,40}\))?[^0-9$]{0,25}?` + n, "gi");
    const before = new RegExp(n + String.raw`[^0-9$]{0,30}?\b(?:from|by|via|using|through|in)\s+${word}\b`, "gi");
    const found: { v: number; at: number; label: string }[] = [];
    lines.forEach((l, at) => {
      if (/\bcannot\b|\brider\b|\blimits?\b|\bup to\b|\bmaximum\b|\bwithdrawals?\b|\bclaims?\b|\bclaimable\b|\bbalances?\b|\bbonus(?:es)?\b|\bvalues?\b|\bbenefits?\b|\brefunds?\b|\binterest\b|\bsavings\b/i.test(l)) return;
      // "account" on a line is a balance or a statement, unless it only says whose MediSave pays the premium ("Payable by
      // MediSave (Policy Owner's account): S$1,800.00"; TE2 round 93 #1).
      if (/\baccounts?\b/i.test(l) && !(/\bmedisave\b/i.test(l) && /\b(?:payable|paid|pays|deduct\w*)\b/i.test(l))) return;
      for (const re of [before, after]) for (const m of l.matchAll(re)) {
        const v = Number(m[1].replace(/,/g, ""));
        if (!found.some((f) => f.v === v && f.at === at)) found.push({ v, at, label: ownLabel(l, word) });
      }
    });
    return found;
  };
  const medisaves = parts("medisave", "deduction|portion|component|part|amount|payable|pays|paid"), cashes = parts("cash", "portion|component|part|amount|payable|top-?up");
  // A line between the two parts that prints no S$ figure is a heading (a member's name, another plan): a new block.
  const headingBetween = (a: number, b: number) => lines.slice(Math.min(a, b) + 1, Math.max(a, b)).some((l) => !/(?:S\$|SGD)\s?\d/i.test(l));
  const adjacent: { m: number; c: number }[] = [];
  for (const m of medisaves) for (const c of cashes)
    // A cash part of S$0.00 is printed when MediSave pays it all ("MediSave: S$612.00 (Cash: S$0.00)"; TE2 round 91 #1).
    if (m.v > 0 && c.v >= 0 && m.v !== c.v && Math.abs(m.at - c.at) <= 2 && !headingBetween(m.at, c.at) && (m.at === c.at || !m.label || !c.label || m.label === c.label) && !adjacent.some((p) => p.m === m.v && p.c === c.v)) adjacent.push({ m: m.v, c: c.v });
  // The one block pair that adds up to the figure; none when two blocks would.
  const pairOf = (base: number | null) => {
    if (base == null) return null;
    const fits = adjacent.filter((p) => Math.abs(p.m + p.c - base) < 0.01);
    return fits.length === 1 ? fits[0] : null;
  };
  const base = usedTotal ?? (total != null && amount != null && Math.abs(total - amount) < 0.01 ? total : amount);
  let pair = pairOf(base);
  // The reading took one part ("Cash: S$416.50") and the page prints the total its two parts add up to: the total is the premium.
  let partOfTotal: number | null = null;
  if (!pair && usedTotal == null && total != null && amount != null && total > amount) {
    const p = pairOf(total);
    if (p && (Math.abs(p.c - amount) < 0.01 || Math.abs(p.m - amount) < 0.01)) { pair = p; partOfTotal = total; }
  }
  // No total printed, and the reading took one part: the premium is the two printed parts together, when the parts are
  // printed as a premium's ("Premium" on a part line or within the two lines above the first part).
  let summed: number | null = null;
  // Only when the page prints exactly one MediSave part and one cash part, in one block.
  if (!pair && total == null && amount != null && medisaves.length === 1 && cashes.length === 1 && adjacent.length === 1) {
    const p = adjacent[0];
    const at = Math.min(medisaves[0].at, cashes[0].at);
    if ((Math.abs(p.c - amount) < 0.01 || Math.abs(p.m - amount) < 0.01) && lines.slice(Math.max(0, at - 2), Math.max(medisaves[0].at, cashes[0].at) + 1).some((l) => /\bpremiums?\b/i.test(l))) {
      pair = p; summed = Math.round((p.m + p.c) * 100) / 100;
    }
  }
  const money = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2 });
  // "S$1,646.50, of which S$1,230.00 is payable from MediSave" with no cash line: only the MediSave part is printed; the
  // Premiums page works out the cash part from the premium (premiumSplit), never this note.
  // MediSave named first: "of which MediSave pays S$410.00", "of which MediSave payable S$410.00", or a bracket on the
  // premium's own line, "S$612.00 (MediSave: S$410.00)", with no cash part printed (TE2 round 100 #1).
  const NUM = String.raw`(?:S\$|SGD)\s?(\d[\d,]*(?:\.\d{1,2})?)`;
  const ofWhichFirst = new RegExp(String.raw`\bof which\s+(?:the\s+)?medisave\b(?:\s+(?:pays|payable|paid|portion|deduction|part|amount|share|component))?(?:\s+is)?\s*:?\s*` + NUM, "i");
  const bracketed = new RegExp(String.raw`\(\s*medisave\s*(?:pays|payable|portion|deduction|part|amount|share)?\s*:?\s*` + NUM + String.raw`\s*\)`, "i");
  const baseLine = base == null ? -1 : lines.findIndex((l) => figure(l) === base);
  // Only the premium's own line, or the line right after it when that line names no rider, other person or other plan and
  // prints no other premium, and opens with "of which" (Critic LOW: "Mary Lim: of which …"): an "of which" under a spouse's or a rider's premium is never this premium's part (Critic on
  // #1255; the older "of which S$x … from MediSave" form had the same leak).
  const OTHER = /\b(?:riders?|spouse|husband|wife|partner|dependants?|child(?:ren)?|son|daughter|parents?|plan\s+[A-Z0-9]|supplementary|add-?on)\b/i;
  const ownLines = baseLine < 0 ? [] : [lines[baseLine], ...(lines[baseLine + 1] != null && /^\s*[,;(]?\s*of which\b/i.test(lines[baseLine + 1]) && !OTHER.test(lines[baseLine + 1]) && !/\bpremium\b/i.test(lines[baseLine + 1]) ? [lines[baseLine + 1]] : [])];
  const ofWhich = !pair && base != null ? (ownLines.map((l) => l.match(/\bof which\s+(?:S\$|SGD)\s?(\d[\d,]*(?:\.\d{1,2})?)[^0-9$]{0,30}?\b(?:from|by|via|using|through)\s+medisave\b/i) ?? l.match(ofWhichFirst)).find(Boolean)
    ?? (baseLine >= 0 && !cashes.length && medisaves.length === 1 ? lines[baseLine].match(bracketed) : null)) : null;
  const ofWhichM = ofWhich ? Number(ofWhich[1].replace(/,/g, "")) : null;
  // MediSave named as what pays the premium, with no figure of its own, on the premium's own line or the line right after it:
  // "Paid in full from your MediSave Account" (TE2 round 90 #1), "paid from the policyholder's MediSave", "Payable by
  // MediSave", "Deducted from your MediSave Account" (TE2 round 132 #1). With nothing else named as paying (no cash, no
  // part, no limit), MediSave pays all of it. Only with no other MediSave or cash part printed.
  const baseAt = base == null ? -1 : lines.findIndex((l) => figure(l) === base);
  // The premium's own line naming MediSave as its payer reads as one MediSave part of the same figure ("S$180.00 per year, paid
  // in full from MediSave"): that is this case, not a second part.
  // After the payer words nothing but the account, the figure, how often, and a date: "Paid from your MediSave and your bank
  // account", "... mother's MediSave and yours", "... and by credit deduction" each name a second payer, and MediSave does
  // not pay it all (Critic, 25 Dec). A closed list, so a tail it does not know leaves the premium unsplit.
  const PAYER_TAIL = /^(?:\s+(?:savings|funds))?(?:\s+accounts?)?(?:\s*\(MA\))?(?:\s+ending\s+(?:in\s+)?\d{3,4})?(?:\s+deductions?)?(?:\s+automatically|\s+by\s+(?:automatic|auto)\s+deduction)?(?:\s+in\s+full)?(?:\s*:?\s*(?:S\$|SGD)\s?\d[\d,]*(?:\.\d{1,2})?)?(?:\s+(?:yearly|annually|monthly|quarterly))?(?:\s+(?:on|from|as\s+at)\s+(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}\s+[a-z]{3,9}\.?,?(?:\s+\d{4})?|[a-z]{3,9}\s+\d{1,2},?\s+\d{4}))?\s*[.;)]*\s*$/i;
  // A line below that goes on to a second payer ("- and your bank account", "as well as your employer", "The remainder is paid
  // by ...") or names one's money ("Bank account S$200.00"). "With effect from" a date is no payer.
  const SECOND_PAYER_BELOW = /^[\s\p{P}]*(?:(?:and|plus|or|as\s+well\s+as|along\s+with|together\s+with|(?:the\s+)?(?:remainder|remaining|balance|rest)|with(?!\s+effect))\b|[&+])|\b(?:bank\s+accounts?|employers?|credit\s+deduction)\b/iu;
  // The line below also makes MediSave a share when it names another way to pay, a limit, an excess or a part ("up to the
  // Additional Withdrawal Limit", "Any excess is payable in cash", "GIRO S$212.00", "Paid by your spouse"), or prints money or
  // a percentage that is not the premium and not a benefit's own ("You pay S$212.00") (Critic, 25 Dec).
  // Another payer in other words ("You will pay the rest yourself", "Topped up by your parents", "Payer: Mei Lim"; TE2, 25 Dec).
  const PAID_BY_ANOTHER = /\btop(?:ped)?[\s-]?up\b|\bthe\s+(?:rest|other\s+(?:part|share|portion))\b|\bpayer\b|\bmedisave\s+(?:does|do|will|can)\s*(?:not|n['’]t)\b/i;
  const SHARE_BELOW = new RegExp([
    // Another way to pay.
    String.raw`\b(?:cash|giro|(?:credit|debit|bank)\s+cards?|cards?\s+ending|visa|mastercard|amex|paynow|nets|axs|srs|cheques?|direct\s+debit|(?:internet|online|mobile)\s+banking|ordinary\s+account|cpf\s+oa|subsid\w+)\b`,
    String.raw`['’]s?\s+medisave\b|\b(?:another|other|joint)\s+medisave\b`,
    // Someone who pays, or a share.
    String.raw`\b(?:paid|payable|billed|charged|borne)\s+(?:separately\s+)?(?:by|to)\b|\b(?:half|jointly|difference|shortfall|outstanding|excess|part(?:ly|ially)|in\s+part|capped|insufficient|not\s+enough|standing\s+instruction)\b`,
    PAID_BY_ANOTHER.source,
    // A limit or a condition on what MediSave pays.
    String.raw`^\W*subject\s+to\b|\bup\s+to\b|(?<!(?:annual|lifetime|policy|year|benefit|claim)\s)\blimits?\b`,
  ].join("|"), "i");
  const OWN_FIGURE = /\b(?:sums?\s+(?:assured|insured)|benefits?|cover(?:age)?|(?:annual|lifetime|policy|year|claim)\s+limits?|deductibles?|co-?insurance|co-?payments?|accidental|death|gst)\b/i;
  // "No cash payment is needed", "Nothing to pay in cash", "You pay S$0.00": nobody else pays anything.
  const NOTHING_MORE = /^\W*(?:no\s+(?:cash|further|other|additional)\b(?:\s+(?:cash|payments?|outlay|amount|is|are|needed|required|payable|due))*|you\s+(?:do\s+not|don['’]t)\s+(?:need|have)\s+to\s+pay\s+any(?:thing(?:\s+(?:in|by)\s+cash)?|\s+cash)|(?:there\s+is\s+)?nothing\s+(?:more\s+)?(?:to\s+pay|payable|due)(?:\s+(?:in|by)\s+cash)?)\W*$/i;
  const REST_PAID = /\b(?:excess|remainder|remaining|balance|rest|shortfall|difference|amounts?\s+(?:above|over|beyond))\b.*\b(?:paid|payable|pay|due|cash|giro|cards?|bank)\b/i;
  const shareLine = (l: string) => {
    if (NOTHING_MORE.test(l)) return false;
    const v = figure(l), zero = v === 0 && !/[1-9]/.test(l);
    if (zero) return false;
    return SECOND_PAYER_BELOW.test(l) || SHARE_BELOW.test(l) || ((!OWN_FIGURE.test(l) || /\b(?:your?|pay\w*|paid|bill\w*|(?:a|per)\s+(?:year|annum|month)|annually|yearly|monthly)\b/i.test(l)) && ((v != null && v !== base) || /\d\s?%/.test(l)));
  };
  // The second line below may be about anything, so only one that says who pays the rest, or another way to pay with its sum.
  const shareBelow = (k: number) => {
    const second = lines[k + 2] ?? "", v = figure(second);
    return shareLine(lines[k + 1] ?? "") || REST_PAID.test(second) || PAID_BY_ANOTHER.test(second) || (v != null && v !== 0 && v !== base && /\b(?:cash|giro|paynow|cards?|bank|nets|axs)\b/i.test(second));
  };
  const payerTailOnly = (l: string, k: number) => {
    const m = l.match(/\b(?:paid|payable|deducted|charged)\s+(?:in\s+full\s+|fully\s+|wholly\s+|entirely\s+)?(?:from|by|via|using|through|to)\s+([\w'’ ]*?)\bmedisave\b(.*)$/i);
    return !!m && !/\b(?:and|plus|with|or)\b/i.test(m[1]) && PAYER_TAIL.test(m[2]) && !shareBelow(k);
  };
  const inFull = !pair && !ofWhich && base != null && baseAt >= 0 && !cashes.length
    && (!medisaves.length || (medisaves.length === 1 && medisaves[0].at === baseAt && Math.abs(medisaves[0].v - base) < 0.005))
    // On the premium's own line or the line right after it, naming no rider, other person or other plan, with no other
    // premium figure printed beside it (Critic on PR 1241: "Rider paid in full from MediSave" under the basic premium).
    && [lines[baseAt], lines[baseAt + 1] ?? ""].some((l, i) => payerTailOnly(l, baseAt + i) && /\b(?:paid|payable|deducted|charged)\s+(?:in\s+full\s+|fully\s+|wholly\s+|entirely\s+)?(?:from|by|via|using|through|to)\s+(?:(?:your|his|her|their|the)\s+)?(?:[\w'’ ]{0,30}?['’]s?\s+)?medisave\b/i.test(l)
      && !/\b(?:may|can|could|if|when|unless|option\w*|choose|elect\w*)\b/i.test(l)
      // Another payer or only a share: "MediSave and cash", "partly", "up to", "withdrawal limit", "balance".
      && !/\b(?:cash|cheque|giro|card|and\/or|or|partly|partially|part|portion|balance|up\s+to|limit|limits|withdrawal|excess|top-?up|remaining|rest)\b/i.test(l)
      // A refusal ("Not payable by MediSave", "is not allowed", "(declined)") is the reverse of MediSave paying it (Critic on #1323).
      && !/\b(?:not|no|never|cannot|can['’]t|unable|ineligible|disallowed|allowed|declined|rejected|refused|excluded)\b/i.test(l)
      // A condition or a time limit after the payer words ("to the extent available", "where sufficient", "for the first year")
      // makes it a share at most. Only the words from the payer on: "S$180.00 per year, paid from MediSave" is still all of it.
      && !/\b(?:extent|sufficient|insufficient|available|availability|where|wherever|subject|shortfall|until|only|first|years?|thereafter|initially|except|provided|pending|renewals?|this|month|request|upon|(?:in|for|during)\s+20\d\d)\b/i.test(l.slice(Math.max(0, l.search(/\b(?:paid|payable|deducted|charged)\b/i))))
      // The line after the premium says only who pays, nothing of its own before the payer words: "Premium for MediShield Life
      // paid by MediSave" names one component's premium, not this one (TE2 LOW on #1323).
      && (i === 0 || !l.slice(0, Math.max(0, l.search(/\b(?:paid|payable|deducted|charged)\b/i))).replace(/\b(?:the|this|your|annual|yearly|premiums?|is|are|to|be|will)\b|[^\p{L}\p{N}]/giu, "").trim())
      // Whose MediSave pays ("from the parent's MediSave", a baby's plan: TE2 round 150 #1) names the payer, not another
      // person's premium, so only that possessive, right before "MediSave", is set aside here.
      && !/\b(?:riders?|spouse|husband|wife|partner|dependants?|child(?:ren)?|son|daughter|parents?|plan\s+[A-Z0-9]|supplementary|add-?on)\b/i.test(l.replace(/\b(from|by|via|using|through|to)\s+(?:(?:your|his|her|their|the|a)\s+)?(?:spouse|husband|wife|partner|son|daughter|child|children|parent)(?:['’]s|s['’])\s+(?=medisave\b)/gi, "$1 "))
      && (l === lines[baseAt] || figure(l) == null))
    && !lines.slice(Math.max(0, baseAt - 2), baseAt + 3).some((l, k) => k !== Math.min(2, baseAt) && /\bpremium\b/i.test(l) && figure(l) != null && figure(l) !== base);
  const split = pair ? "of which MediSave pays S$" + money(pair.m) + " and cash S$" + money(pair.c)
    : inFull && base != null ? "of which MediSave pays S$" + money(base) + " and cash S$" + money(0)
    : ofWhichM != null && base != null && ofWhichM > 0 && ofWhichM < base ? "of which MediSave pays S$" + money(ofWhichM)
    // MediSave pays it all ("of which MediSave pays S$612.00" of S$612.00; TE2 LOW on #1255): no cash part.
    : ofWhichM != null && base != null && Math.abs(ofWhichM - base) < 0.005 ? "of which MediSave pays S$" + money(base) + " and cash S$" + money(0) : null;
  const usedOrSummed = usedTotal ?? partOfTotal ?? summed;
  const riders: { name: string; amount: number }[] = [];
  const riderLines = lines.flatMap((l) => {
    if (!/\brider\b[^$]{0,80}\bpremium\b/i.test(l) || /\btotal\b/i.test(l)) return [];
    const v = figure(l);
    if (v == null || v === amount || v === total) return [];
    const label = l.replace(/\s*\bpremium\b.*$/i, "").replace(/[:\s]+$/, "").trim();
    return [{ v, label, unnamed: !label.replace(/\b(?:riders?|annual|yearly|monthly|the|total|s\$|sgd)\b|[^\p{L}\p{N}]/giu, "").trim() }];
  });
  // A label that names no rider ("Rider premium: S$420.00", "Annual rider premium") takes the one rider the page names
  // ("Rider: Bayleaf Co-pay Rider") only when it is the page's one such line; else "Rider of <plan>", with its figure when
  // there are several, so each stays a row of its own (TE2 round 137 #1; Critic on #1332). A row titled "Rider" says nothing.
  const unnamedCount = riderLines.filter((r) => r.unnamed).length;
  const named = namedRiders(lines);
  const oneNamed = [...new Set(named.map((r) => r.toLowerCase()))].length === 1 ? named[0] : null;
  for (const { v, label, unnamed } of riderLines) {
    let name = label;
    if (unnamed) name = unnamedCount === 1 && oneNamed ? oneNamed
      : planName?.trim() ? "Rider of " + planName.trim() + (unnamedCount > 1 ? " (S$" + v.toFixed(2) + ")" : "") : label;
    if (name.length >= 4 && !riders.some((r) => r.name === name)) riders.push({ name, amount: v });
  }
  return { total: usedOrSummed, split, riders: usedTotal != null || riders.length ? riders : [] };
}
export function paymentSplitNote(text: string): string | null {
  const MONEY = String.raw`(?:S\$|SGD\s?)\s?\d[\d,]*(?:\.\d{1,2})?`;
  // The figure tied to the label ("cash payable S$780.00", "Cash payable: S$780.00"), or straight before it ("S$780.00
  // cash payable"), or the line's only figure; never the first of several ("MediSave pays S$600.00 and cash payable S$780.00" read
  // S$600.00; Critic on #1334).
  let unreadCash = false;
  const amountOn = (pattern: RegExp, label: string) => {
    const lines = text.split(/\n/);
    for (const [i, line] of lines.entries()) {
      if (!pattern.test(line)) continue;
      const tied = line.match(new RegExp(String.raw`${label}\s*(?:\([^()0-9$]{0,40}\))?\s*[:\-–=]?\s*(${MONEY})`, "i"))?.[1];
      const before = line.match(new RegExp(String.raw`(${MONEY})\s*(?:is\s+)?${label}`, "i"))?.[1];
      // Else the line's only figure ("Cash payable per year S$780.00"), or a figure alone on the next line.
      const figures = line.match(new RegExp(MONEY, "gi")) ?? [];
      const next = !figures.length ? lines[i + 1]?.trim().match(new RegExp(String.raw`^(${MONEY})\s*$`, "i"))?.[1] : undefined;
      // The only figure counts when it comes after the label: "Premium S$1,380.00, cash payable after MediSave" names no cash.
      const afterLabel = line.slice((line.match(new RegExp(label, "i"))?.index ?? line.length));
      const amount = tied ?? before ?? (figures.length === 1 && new RegExp(MONEY, "i").test(afterLabel) ? figures[0] : next);
      if (amount) return amount.replace(/\s+/g, "");
      // A cash line whose figure can't be told apart ("… S$780.00 including GST S$51.00"): the split is not said at all,
      // so a MediSave part alone never turns the row's figure into a made-up cash (Critic on #1334).
      unreadCash = true;
    }
    return null;
  };
  // The MediSave figure is the one tied to MediSave: straight after it ("MediSave pays S$600.00", "MediSave: S$600.00",
  // "MediSave deduction S$600.00") or straight before "from/by MediSave" ("S$600.00 payable from MediSave"), never the first
  // figure on a line that mentions it ("New premium: S$1,380.00 per year, of which MediSave pays S$600.00" read S$1,380.00;
  // TE2 round 137). A withdrawal limit, balance or account figure is no part of a premium.
  const medisaveAmount = () => {
    for (const line of text.split(/\n/)) {
      if (!/\bmedisave\b/i.test(line) || /\b(?:may|can|could|if|option\w*|choose)\b/i.test(line)) continue;
      // A limit or a balance is no part of a premium, unless the line deducts it ("Less: MediSave deduction (Additional
      // Withdrawal Limit) S$1,050.00").
      // "Balance" counts only as an account's balance; "balance S$780.00 by cash" is the rest of the premium.
      if ((/\b(?:limits?|withdrawal|up\s+to|maximum)\b/i.test(line) || /\b(?:account|medisave|available|current)\s+balances?\b|\bbalances?\s+(?:in|of|on)\s+(?:your\s+|the\s+)?(?:medisave|account|a\/c)\b/i.test(line))
        && !/\b(?:deduction|deducted|less)\b/i.test(line)) continue;
      // A refusal anywhere on the line ("Not payable by MediSave S$600.00", "MediSave declined S$600.00") is no MediSave part.
      // A cash line that names MediSave ("Cash payable after MediSave S$780.00") gives the cash, not MediSave's part.
      if (/\bcash\s+payable\b.*\bmedisave\b/i.test(line)) continue;
      // Only in MediSave's own clause: "MediSave pays S$600.00; no GST" keeps its figure (Critic LOW on #1334).
      const clause = line.split(/[;()]|,\s/).find((c) => /\bmedisave\b/i.test(c)) ?? line;
      if (/\b(?:not|no|never|cannot|unable|ineligible|excluded|declined|refused|rejected|unavailable|disallowed)\b/i.test(clause)) continue;
      const after = line.match(new RegExp(String.raw`\bmedisave\b(?:\s+(?:account|a\/c))?(?:\s+(?:pays|deduction|portion|component|part|amount|payable|paid))?(?:\s*\([^()0-9$]{0,60}\))?\s*[:\-–]?\s*(${MONEY})`, "i"))?.[1];
      // Before "by MediSave", the figure is MediSave's only when nothing says it pays a part of it ("partly paid by
      // MediSave", "paid by MediSave and cash"): then the figure is the whole premium, not MediSave's share.
      const beforeMatch = line.match(new RegExp(String.raw`(${MONEY})([^0-9$]{0,30}?)\b(?:from|by|via|using|through)\s+(?:your\s+|the\s+)?medisave\b(?:\s+account)?(.*)$`, "i"));
      const before = beforeMatch && !/\b(?:part|partly|partially|portion|some|share|balance|remaining|rest|not|no|never|cannot|unable|ineligible|excluded)\b/i.test(beforeMatch[2])
        && !(/^\s*(?:and|or|\/|&|plus|with)(?:\b|\s)/i.test(beforeMatch[3]) && !new RegExp(MONEY, "i").test(beforeMatch[3])) ? beforeMatch[1] : undefined;
      const amount = after ?? before;
      if (amount) return amount.replace(/\s+/g, "");
    }
    // No figure tied to MediSave by those words ("MediSave to pay S$600.00", "S$600.00 (MediSave)"): a MediSave line's
    // figure is still MediSave's when it is the line's only figure and nothing says it is a part, a shared payment, a
    // choice or a limit (Critic on #1334). A line with two figures ("S$1,380.00 …, of which MediSave pays S$600.00") never
    // falls back to its first one.
    for (const line of text.split(/\n/)) {
      if (!/\bmedisave\b/i.test(line) || /\bcash\s+payable\b.*\bmedisave\b/i.test(line)) continue;
      const figures = line.match(new RegExp(MONEY, "gi")) ?? [];
      if (figures.length !== 1) continue;
      if (/\b(?:may|can|could|if|option\w*|choose|limits?|balances?|withdrawal|up\s+to|maximum|part|partly|partially|portion|some|share|remaining|rest|cash|giro|cheque|card|not|no|never|cannot|unable|ineligible|excluded|declined|refused|rejected|unavailable|disallowed|and\s*\/\s*or)\b/i.test(line)) continue;
      return figures[0].replace(/\s+/g, "");
    }
    return null;
  };
  const medisave = medisaveAmount();
  const total = amountOn(/\btotal\s+cash\s+payable\b/i, String.raw`\btotal\s+cash\s+payable\b`);
  // "no cash payable" is no cash figure: the line's figure is MediSave's (Critic LOW on #1334).
  const cash = amountOn(/^(?!.*\btotal\b)(?!.*\bno\s+cash\b).*\bcash\s+payable\b/i, String.raw`\bcash\s+payable\b`);
  if (unreadCash) return null;
  const parts = [medisave ? "MediSave pays " + medisave : null, cash ? "cash payable " + cash : null, total ? "total cash payable " + total : null].filter(Boolean);
  return parts.length ? "As printed: " + parts.join("; ") : null;
}

/** Round 5: minutes until the one deferred retry after a reading-service
 * failure outlasted the job's own attempts. */
export const DEFERRED_READ_RETRY_MINUTES = 30;
/** A failure of a reading service, not of the document: retried while the
 * job has attempts left; quota/spend stops and actionable reasons pass
 * through unchanged. */
function asServiceFailure(error: unknown, what: string): unknown {
  if (error instanceof UserActionableProcessingError || error instanceof TemporaryProcessingError || error instanceof DocumentDeletedWhileReadingError || isQuotaOrSpendStop(error)) return error;
  return new TemporaryProcessingError(what + " failed: " + (error instanceof Error ? error.name + ": " + error.message : String(error)).slice(0, 300), error);
}
/** Whether the document is still on file (not deleted). */
async function stillOnFile(args: { policyId: string; accountId: string }): Promise<boolean> {
  return (await query(`SELECT 1 FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`, [args.policyId, args.accountId])).rows.length > 0;
}
function attemptsLeft(args: ProcessPolicyArgs) { return !!args.attempt && args.attempt.number < args.attempt.max; }
/** Schedules the single later re-read after the job's own attempts ran out
 * on a service failure. Idempotent (its own key); never from the deferred
 * run itself, so retries stay bounded. Returns whether one is scheduled. */
async function scheduleDeferredRead(args: ProcessPolicyArgs): Promise<boolean> {
  if (args.deferredRetry) return false;
  // A document deleted meanwhile is never read again: scheduling would bring back its stopped job with the password.
  if (!await stillOnFile(args)) return false;
  try {
    const [{ enqueueJob }, { pool }, { POLICY_PROCESSING_JOB_TYPE }] = await Promise.all([import("@/lib/jobs/queue"), import("@/lib/db/client"), import("@/lib/rag/processing-queue")]);
    await enqueueJob(pool, {
      jobType: args.jobType ?? POLICY_PROCESSING_JOB_TYPE,
      idempotencyKey: args.policyId + ":retry-read",
      accountId: args.accountId,
      resurrectTerminal: true,
      availableAt: new Date(Date.now() + DEFERRED_READ_RETRY_MINUTES * 60_000),
      payload: { policyId: args.policyId, familyMemberId: args.familyMemberId, storageKey: args.storageKey,
        pdfPassword: args.pdfPassword ?? null, linkUploadMember: Boolean(args.linkUploadMember), deferredRetry: true },
    });
    return true;
  } catch (error) {
    console.warn("Deferred re-read could not be scheduled for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
    return false;
  }
}

/** V1.1 cross-check: a policy number or date the extraction reports is kept
 * only when it is printed in the document. What is not printed is not
 * usable; it becomes a document note instead of a fact. */
/** Round 7: a premium the reading model reports is stored only when the
 * document prints that amount in that currency. A misread or invented figure
 * ("S$48,750 a year"), or a US-dollar premium relabelled S$, never becomes the
 * household's premium. OCR's usual misreadings of "S$" ("$$", "5$", "SS") and
 * a decimal comma count as printed. */
// A figure then "x" is a count only when another money figure follows ("10x de R$ 241,80", "10 x R$ 241,80"); before a bare
// count ("R$ 89,50 x 12", "450 × 12") the figure is the amount (TE2 on #1183). The figure must end first: "12.00 months" is
// a count too (Critic on #1183).
/** The number after a multiplier ("x 12", "× 12") is a count, never the amount. */
const AFTER_MULTIPLIER = String.raw`(?<![\s\d][x×]\s?)`;
const NOT_A_COUNT = String.raw`(?![.,]\d)(?!\s?(?:[x×]\s?(?:de\s+|of\s+)?(?:R\$|S\$|US\$|\$|€|£|¥|₹|[A-Z]{3}\b)|times\b|vezes\b|parcelas?\b|presta[çc](?:ão|ões)\b|cuotas?\b|pagos\b|instal(?:l)?ments?\b|months?\b|meses\b|mes\b|years?\b|anos?\b|años?\b|days?\b|dias?\b|días?\b|%))`;
export function premiumPrinted(amount: number | null, currency: string | null, text: string, bareFigure = true): boolean {
  if (amount == null || !Number.isFinite(amount) || amount <= 0) return false;
  const flat = text.replace(/\s+/g, " ");
  const whole = Math.trunc(amount), cents = Math.round((amount - whole) * 100);
  const digits = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, "[,.]?");
  const tail = cents ? "[.,]" + String(cents).padStart(2, "0") : "(?:[.,]00)?";
  const usd = (printedCurrencyCode(currency) ?? "SGD") === "USD";
  const marker = usd ? "(?:US\\$|USD|US \\$)" : "(?:(?<![A-Z])S\\$|\\$\\$|5\\$|SS|SGD|(?<![A-Z$])\\$)";
  if (new RegExp(marker + "\\s?" + digits + tail + "(?![\\d])", "i").test(flat)) return true;
  // A Singapore-dollar document that prints its figures without a sign
  // ("Annual premium  1,936.50"): the bare figure counts, unless the document
  // also deals in US dollars.
  // Never the tail of a space-grouped figure: a reading of 245.80 is not printed by "R1 245,80" (TE2 on #1157). A figure
  // after another figure with cents ("31.44 181.44", lines of a premium table run together) is not a group's tail.
  // A bare figure is never a count: of instalments ("em 10x de R$ 241,80", "12 parcelas", "6 cuotas"), of times, months,
  // years or days, or a percentage (TE2 round 76: "10x" vouched for a premium of 10).
  if (bareFigure && !usd && !/\bUS\$|\bUSD\b/i.test(flat) && new RegExp("(?<![\\d.,])(?<!(?<![\\d.,])\\d{1,3} )" + AFTER_MULTIPLIER + digits + tail + "(?![\\d])" + NOT_A_COUNT, "i").test(flat)) return true;
  // Thousands grouped by spaces ("R1 245,80", "R 4 380.00", "1 245,80 EUR"; TE2 on #1157): right after a currency mark that
  // is the premium's own currency (never "USD 1 245,80" or "S$1 245,80" for another currency's premium: round 7), or, as a
  // bare figure under the same rule as above, after a colon, "=" or "(" or at the start; never after a word or a number
  // ("Plan 1 245,80" is not 1,245.80), and never with more digits after it.
  const groups = String(whole).match(/\d{1,3}(?=(?:\d{3})*$)/g) ?? [];
  if (groups.length < 2) return false;
  const want = printedCurrencyCode(currency) ?? "SGD";
  const spaced = groups.join(" ") + tail + String.raw`(?![\d]| \d{3}(?!\d)|[.,]\d)`;
  const markCode = (mark: string): string[] => {
    const m = mark.trim().toUpperCase().replace(/\s+/g, "");
    const known: Record<string, string[]> = { "US$": ["USD"], "S$": ["SGD"], "SG$": ["SGD"], "$": ["SGD"], "A$": ["AUD"], "HK$": ["HKD"], "NZ$": ["NZD"], "C$": ["CAD"],
      R: ["ZAR"], RS: ["INR"], "RS.": ["INR"], "₹": ["INR"], RM: ["MYR"], RP: ["IDR"], "€": ["EUR"], "£": ["GBP"], "¥": ["JPY", "CNY"], "₱": ["PHP"], "฿": ["THB"], "₩": ["KRW"] };
    return known[m] ?? (/^[A-Z]{3}$/.test(m) ? [m] : []);
  };
  for (const hit of flat.matchAll(new RegExp(String.raw`(?<![A-Za-z$])(US ?\$|[A-Z]{1,2}\$|\$|R|Rs\.?|RM|Rp|[A-Z]{3}|[€£¥₹₱฿₩]) ?` + spaced, "g")))
    if (markCode(hit[1]).includes(want)) return true;
  return bareFigure && !usd && !/\bUS\$|\bUSD\b/i.test(flat) && new RegExp(String.raw`(?:^|[:=(]) ?` + spaced + NOT_A_COUNT, "i").test(flat);
}
/** Why a document's own printed premium is the household's current premium, or null when it is not one.
 * "personal": a personal schedule or certificate that confirms the insured's cover.
 * "rider": a rider filed as its own document (role "rider", so never personal proof of cover) that prints, under a policy
 * number printed on it, its own premium for exactly one household member it names (TE2 round 36: a separate co-pay rider's
 * S$310 a year was never counted and had no note, because only personal proof wrote a premium). A rider's wording names
 * no member and prints no policy number of the household's, so it never qualifies. The amount must be printed, as always.
 * "renewal": a renewal notice or statement that prints, under a policy number printed on it, the premium for exactly one
 * household member it names (TE2 round 72 #1: "New monthly premium from 15/03/2027: NZ$96.40" was never stored, because a
 * renewal notice is not personal proof of cover). Only when the date the new premium starts is printed beside it
 * (renewalPremiumStart); the record carries that date as its period start, so Premiums keeps today's premium and names the
 * new one with its start while it has not begun (premium-summary.ts startsAfter). */
export function currentPremiumBasis(extraction: Pick<PolicyExtraction, "documentRole" | "personalCoverageConfirmed" | "premium" | "paymentRecords" | "policyNumber">,
  printedText: string, matchedMembers: string[]): "personal" | "rider" | "renewal" | null {
  if (extraction.premium.amount == null || extraction.paymentRecords.length > 0 || !premiumPrinted(extraction.premium.amount, extraction.premium.currency, printedText)) return null;
  if (extraction.personalCoverageConfirmed) return "personal";
  if (extraction.documentRole === "rider" && !!extraction.policyNumber?.trim() && new Set(matchedMembers).size === 1) return "rider";
  if (RENEWAL_ROLES.has(extraction.documentRole ?? "") && !!extraction.policyNumber?.trim() && new Set(matchedMembers).size === 1
    && renewalPremiumStart(printedText, extraction.premium.amount, extraction.premium.currency)) return "renewal";
  return null;
}
const RENEWAL_ROLES = new Set(["renewal_statement"]);
/** The household's own pet policy (every insured an animal): its premium is read as a personal policy's, but only from the
 * household's own kinds of paper with a policy number printed. A pet plan's brochure, illustration, wording or quote
 * ("Estimated premium S$396.00") never sets a premium (Critic on #1331). */
const OWN_PET_PAPER_ROLES = new Set(["personal_schedule", "certificate", "endorsement"]);
export function premiumBasisFor(extraction: Parameters<typeof currentPremiumBasis>[0], printedText: string, matchedMembers: string[], petOnly: boolean) {
  const ownPet = petOnly && OWN_PET_PAPER_ROLES.has(extraction.documentRole ?? "") && !!extraction.policyNumber?.trim();
  return currentPremiumBasis(ownPet ? { ...extraction, personalCoverageConfirmed: true } : extraction, printedText, matchedMembers);
}
/** The start written on a current-premium record. A renewal notice's premium always carries its printed start. Any other
 * basis carries it only while it is still to come (Singapore's today): a renewal notice read as personal proof prints next
 * year's premium, which must never count as today's (TE2 round 101: "New premium from 01/02/2027: S$612.00" counted now,
 * S$540 being the current premium). A start already passed is never written there: a schedule's own period start would
 * make a short trip's premium read as yearly (Critic on #1262; premium-summary.ts coverPeriod). */
export function premiumStartOnRecord(basis: "personal" | "rider" | "renewal" | null, start: string | null, now: Date, text: string): string | null {
  if (!start) return null;
  if (basis === "renewal") return start;
  // And only on a page that speaks of a new premium: a schedule of a trip still to come prints its period's start, which is
  // no later premium (its premium stays short-period: a record's start never pairs with the document's end).
  const today = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  return start > today && NEW_PREMIUM_WORDS.test(text) ? start : null;
}
/** Words that name a premium still to come: "New premium", "Revised annual premium", "Renewal premium", "Next premium",
 * "premium will be". */
const NEW_PREMIUM_WORDS = /\b(?:new|next|revised|renewal|upcoming|adjusted|increased)\s+(?:(?:annual|yearly|monthly|quarterly|half-yearly)\s+)?premiums?\b|\bpremiums?\s+will\s+(?:be|change|increase|rise)\b/i;
/** The words that print when a renewal notice's premium starts, right before its date ("from 15/03/2027", "with effect
 * from", "w.e.f.", "effective", "starting", "on renewal", "renews on", "renewal date:"). A policy's first start
 * ("Commencement date", "Policy start date") is never one. */
const NEW_PREMIUM_STARTS = /(?:\bfrom|\bw\.?\s?e\.?\s?f\.?|\beffective(?:\s+(?:from|on|date))?|\bstarting(?:\s+(?:from|on))?|\bon\s+renewal(?:\s+on)?|\brenews\s+on|\brenewal\s+date)\s*[:\-\u2013]?\s*(?:on\s+)?$/i;
const FIRST_START_BEFORE = /\b(?:policy|commencement|inception|original|first|issue)\b/i;
const FIRST_START_AFTER = /^\s*\(?\s*(?:policy\s+start|commenc|inception|original)/i;
/** The date a renewal notice's new premium starts, as printed beside it (Critic on #1163: the notice's own start is often
 * the policy's first commencement, so it never says when the new premium begins). On the premium's own line, else the
 * nearest of the two lines above it that speaks of the premium or the renewal; a start word must stand right before the
 * date, and never one that names the policy's first start ("Policy effective date", "(policy start)"). Two different dates there, or none,
 * gives null, and the premium is not recorded. ISO date. */
export function renewalPremiumStart(text: string, amount: number | null, currency: string | null): string | null {
  if (amount == null) return null;
  const lines = plainDates(String(text ?? "")).split("\n");
  const startsOn = (line: string) => [...new Set(printedDateMatches(line).filter((d) => {
    const before = line.slice(Math.max(0, d.index - 40), d.index), word = NEW_PREMIUM_STARTS.exec(before);
    if (!word) return false;
    // "Policy effective date", "First premium from 15/03/2019", "Effective from 15/03/2019 (policy start)": the policy's
    // first start, not the new premium's (a veto word anywhere in the 40 characters before, unless the start word is "renew").
    if (!/renew/i.test(word[0]) && FIRST_START_BEFORE.test(before.slice(0, word.index))) return false;
    return !FIRST_START_AFTER.test(line.slice(d.index + d.length));
  }).map((d) => d.iso))];
  for (let i = 0; i < lines.length; i++) {
    if (!premiumPrinted(amount, currency, lines[i])) continue;
    for (const j of [i, i - 1, i - 2]) {
      // A line above counts only when it speaks of the premium or the renewal; a bare header is never the new start.
      if (j < 0 || (j < i && !/premium|renew/i.test(lines[j]) && !PERIOD_LABEL.test(lines[j]))) continue;
      const found = startsOn(lines[j]);
      if (found.length === 1) return found[0];
      if (found.length > 1) return null;
      // The period the premium is for, printed as a range under its own label ("Cover period: 01/10/2026 to 30/09/2027"):
      // its first day is when the premium starts (TE2 on PR 1232: a scheme's premium notice printed no start word, so its
      // premium was never stored).
      // Only where the notice prints one such period, and the premium's own line names no renewal or next premium: a
      // renewal notice that prints this year's period above next year's "Renewal premium" says nothing of when that starts.
      const period = periodStart(lines[j]);
      // Only on a notice that nowhere speaks of a coming premium: a renewal notice prints the current period, and its premium
      // is for the next one (Critic on PR 1232). "Previous period" ranges count as periods too.
      if (period && !COMING_PREMIUM.test(text) && lines.filter((l) => periodStart(l) || /\bprevious\s+period\b/i.test(l)).length === 1) return period;
    }
  }
  return null;
}
/** A label naming the period a premium or a cover is for: "Cover period", "Period of insurance", "Policy period", "for the
 * period". */
/** Words that say a notice's premium is for a period still to come, anywhere on it. */
const COMING_PREMIUM = /\brenew\w*|\b(?:up)?coming\b|\bnext\b|\bnew\s+premium|\brevised\b|\bincreas\w*|\bdecreas\w*|\bchang\w*|\bwill\s+be\b|\bpay\s+by\b|\bfrom\s+\d{1,2}[\s/.-]/i;
const PERIOD_LABEL = /\b(?:cover(?:age)?\s+period|period\s+of\s+(?:insurance|cover(?:age)?)|policy\s+period|insurance\s+period|premium\s+period|for\s+the\s+period)\b/i;
/** The first day of a labelled period printed as a range on one line ("Cover period: 01/10/2026 to 30/09/2027"): exactly
 * two dates joined by "to", "until" or a dash, the later after the earlier. ISO date, or null. */
function periodStart(line: string): string | null {
  const label = PERIOD_LABEL.exec(line);
  if (!label) return null;
  const dates = printedDateMatches(line).filter((d) => d.index > label.index);
  if (dates.length !== 2) return null;
  const between = line.slice(dates[0].index + dates[0].length, dates[1].index);
  if (!/^\s*(?:to|until|till|-|\u2013|\u2014)\s*$/i.test(between)) return null;
  return dates[0].iso < dates[1].iso ? dates[0].iso : null;
}
export const RENEWAL_PREMIUM_NOTE = "Premium printed on the renewal notice";
const policyNumberKey = (n: string | null | undefined) => (n ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
/** A rider's own premium (RIDER_OWN_PREMIUM_NOTE) is counted once (TE2 #954): when another document of the same policy
 * number prints that amount with its currency and already counts it (a record of that amount, or a printed total of a
 * printed premium plus it), the rider document's record goes. Run after either document is read, so the order of uploads
 * does not matter. */
/** Whether another document of the same policy number already counts a rider's premium, shown, never by its amount alone
 * (TE2 #954: a basic plan and a rider that both cost S$310 are two premiums). The other document must print the amount
 * with its currency on a line that says it is a rider ("Co-pay Rider SGD 310"), and then either one of its own records is that
 * rider (sameRiderName, the same amount), or one of its records is a total printed on a "total" line that is a printed premium plus this one
 * (S$1,550 = S$1,240 + S$310). Otherwise the rider document's record stays. */
export function riderPremiumCountedIn(rider: { amount: number; currency: string | null; product: string | null }, text: string,
  counted: { amount: number; product: string | null }[]): boolean {
  const lines = text.split(/\n/);
  const printedOn = (line: string, amount: number) => premiumPrinted(amount, rider.currency, line, false);
  const namesRider = (line: string) => /\b(?:riders?|supplement(?:ary)?|add-?on)\b/i.test(line);
  if (!lines.some((l) => printedOn(l, rider.amount) && namesRider(l))) return false;
  return counted.some((c) => (Math.abs(c.amount - rider.amount) < 0.005 && sameRiderName(c.product, rider.product))
    || (c.amount > rider.amount && lines.some((l) => /\btotal\b/i.test(l) && printedOn(l, c.amount))
      && lines.some((l) => !/\btotal\b/i.test(l) && printedOn(l, Math.round((c.amount - rider.amount) * 100) / 100))));
}
export async function settleRiderPremiums(accountId: string, policyNumber: string): Promise<void> {
  const key = policyNumberKey(policyNumber);
  if (key.length < 4) return;
  const riders = (await query<{ id: string; source_document_id: string; policy_number: string | null; amount: string; currency: string | null; family_member_id: string | null; product_name: string | null }>(
    `SELECT pr.id,pr.source_document_id,pr.policy_number,pr.amount::text amount,pr.currency,pr.family_member_id,pr.product_name FROM premium_records pr
       JOIN policies p ON p.id=pr.source_document_id AND p.account_id=pr.account_id AND ${activePredicate("p")}
      WHERE pr.account_id=$1 AND pr.notes LIKE $2`, [accountId, RIDER_OWN_PREMIUM_NOTE + "%"])).rows.filter((r) => policyNumberKey(r.policy_number) === key);
  if (!riders.length) return;
  const others = (await query<{ policy_id: string; policy_number: string | null; text: string | null; amounts: string[]; products: (string | null)[] }>(
    `SELECT p.id policy_id,p.policy_number,(SELECT string_agg(pp.text,E'\n' ORDER BY pp.page_number) FROM policy_pages pp WHERE pp.policy_id=p.id AND pp.account_id=p.account_id) text,
            ARRAY(SELECT o.amount::text FROM premium_records o WHERE o.source_document_id=p.id AND o.account_id=p.account_id AND coalesce(o.notes,'') NOT LIKE $2 ORDER BY o.id) amounts,
            ARRAY(SELECT o.product_name FROM premium_records o WHERE o.source_document_id=p.id AND o.account_id=p.account_id AND coalesce(o.notes,'') NOT LIKE $2 ORDER BY o.id) products
       FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM premium_records o WHERE o.source_document_id=p.id AND o.account_id=p.account_id AND coalesce(o.notes,'') NOT LIKE $2)`,
    [accountId, RIDER_OWN_PREMIUM_NOTE + "%"])).rows.filter((o) => policyNumberKey(o.policy_number) === key);
  for (const r of riders) {
    const amount = Number(r.amount);
    // Counted there already: that document's own record is this figure (its rider row), or is a printed total made of a
    // printed premium plus this one (S$1,550 = S$1,240 + S$310). A schedule that prints the rider's line but counts only the
    // basic premium keeps the rider document's record.
    if (others.some((o) => o.policy_id !== r.source_document_id && riderPremiumCountedIn({ amount, currency: r.currency, product: r.product_name }, o.text ?? "",
      o.amounts.map((x, i) => ({ amount: Number(x), product: o.products[i] ?? null }))))) {
      await query(`DELETE FROM premium_records WHERE id=$1 AND account_id=$2`, [r.id, accountId]);
    }
  }
}
export function crossCheckPrintedFacts<T extends { policyNumber: string | null; startDate: string | null; renewalOrExpiryDate: string | null; documentNotes: string[] }>(extraction: T, pages: { text: string }[]): T {
  const notes = [...extraction.documentNotes], datePages = withPlainDates(pages);
  let { policyNumber, startDate, renewalOrExpiryDate } = extraction;
  if (policyNumber && !policyNumberAppears(pages, policyNumber)) { notes.push("A policy number was reported that is not printed in this document; it was not kept."); policyNumber = null; }
  if (startDate && !printedDateAppears(datePages, startDate)) { notes.push("A start date was reported that is not printed in this document; it was not kept."); startDate = null; }
  if (renewalOrExpiryDate && !printedDateAppears(datePages, renewalOrExpiryDate)) { notes.push("An expiry date was reported that is not printed in this document; it was not kept."); renewalOrExpiryDate = null; }
  return { ...extraction, policyNumber, startDate, renewalOrExpiryDate, documentNotes: notes };
}

function normalizeEvidence(value: string) { return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

// D14 (background job durability): premium_records has no natural unique
// key today (unlike policy_pages' (policy_id,page_number)), so two workers
// concurrently processing the SAME job -- e.g. one whose lease genuinely
// expired mid-run and was reclaimed while it was still alive -- could each
// run the DELETE-then-INSERT block below and leave duplicate rows behind.
// This computes a stable, deterministic identity for "the same extracted
// fact from the same processing pass" so a second worker's insert of the
// identical row collapses onto the first's instead of duplicating it. Two
// genuinely different processing passes over the SAME document (e.g. a
// corrected re-upload, which gets its own new policyId/source_document_id)
// never share a dedupe key, so this only ever collapses true duplicates.
function premiumRecordDedupeKey(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}
function evidenceMatches(hay: string, needle: string) {
  const tokens = normalizeEvidence(needle).split(" ").filter((t) => t.length > 1);
  if (!tokens.length) return false;
  const unique = [...new Set(tokens)];
  const hits = unique.filter((t) => hay.includes(t)).length;
  return hits / unique.length >= 0.7;
}

export function verifyExtractionEvidence(extraction: PolicyExtraction, pages: { pageNumber: number; text: string }[]) {
  const pageMap = new Map(pages.map((p) => [p.pageNumber, normalizeEvidence(p.text)]));
  const rawPages = new Map(pages.map((p) => [p.pageNumber, p.text]));
  return {
    ...extraction,
    insuredPeople: extraction.insuredPeople.map((person) => ({
      ...person,
      coverages: person.coverages.map((coverage) => {
        const hay = coverage.sourcePage ? pageMap.get(coverage.sourcePage) ?? "" : "";
        const needle = coverage.evidenceText ? normalizeEvidence(coverage.evidenceText) : "";
        const nameNeedle = normalizeEvidence(person.name);
        const evidenceVerified = Boolean(hay && needle.length >= 3 && evidenceMatches(hay, coverage.evidenceText ?? "")
          // The whole name, or exactly the name a form prints in its own fields ("Family Name: <surname> <tab> Given Name:
          // <given names>"): the same words, never a part of a longer printed name or words from other fields or people (TE #561).
          && (hay.includes(nameNeedle) || formNameExact(rawPages.get(coverage.sourcePage!) ?? "", person.name)));
        return { ...coverage, evidenceVerified };
      }),
    })),
  } satisfies PolicyExtraction;
}

/** The type this reading stores (roleOnReread): a type the pages print about themselves, else a no-cover type, else
 * personal proof of cover, else the earlier reading's type, else the reader's. */
export async function documentRoleOnReread(args: Pick<ProcessPolicyArgs, "accountId" | "policyId">, extraction: Pick<PolicyExtraction, "documentRole" | "personalCoverageConfirmed">, pages: PdfPage[]): Promise<PolicyExtraction["documentRole"]> {
  const earlier = (await query<{ document_role: string | null }>(`SELECT document_role FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`, [args.policyId, args.accountId])).rows[0]?.document_role ?? null;
  return roleOnReread(earlier, extraction.documentRole, extraction.personalCoverageConfirmed,
    { codeRole: printedDocumentRole(pages) });
}

/** The extraction an earlier, successful read of this document stored (not a
 * plain-code fallback), or null. */
async function previousReading(args: ProcessPolicyArgs): Promise<PolicyExtraction | null> {
  try {
    const row = (await query<{ extracted_json: unknown }>(`SELECT extracted_json FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`, [args.policyId, args.accountId])).rows[0];
    const parsed = PolicyExtractionSchema.safeParse(row?.extracted_json);
    if (!parsed.success) return null;
    const codeOnly = parsed.data.documentNotes.some((n) => /read this document's text and tables with plain code/.test(n));
    return codeOnly || (!parsed.data.insuredPeople.length && !parsed.data.insurer && !parsed.data.productName) ? null : parsed.data;
  } catch { return null; }
}

/** The policy numbers a reading prints: its own and its covers'. */
const policyNumbersOf = (e: PolicyExtraction) => [e.policyNumber, ...e.insuredPeople.flatMap((p) => p.coverages.map((c) => c.policyNumber))];

/** Round 9: a reading as it may be stored -- roles by the document's own
 * wording, people and cover re-found on their pages, and every name, figure,
 * unit, date, number and role checked against the printed text. */
export const verifiedExtraction = (...args: Parameters<typeof verifiedReading>): PolicyExtraction => verifiedReading(...args).extraction;
/** verifiedExtraction() with what the fact check threw out, for the document's report card (lib/reading-quality). */
function verifiedReading(raw: PolicyExtraction, pages: { pageNumber: number; text: string; imageCurrency?: string; imageCurrencies?: string[] }[], opts: { documentTitle?: string | null; allPages?: { pageNumber: number; text: string; imageCurrency?: string; imageCurrencies?: string[]; unreadable?: boolean; notRead?: boolean }[]; householdCurrency?: string | null; relatedTexts?: string[] } = {}): { extraction: PolicyExtraction; dropped: string[] } {
  // A page left out because it could not be checked gives no fact, but it is still part of the document: the kind of
  // document is decided on every page, as it is when every page could be checked.
  const rolePages = opts.allPages ?? pages;
  const roleFromReader = deterministicDocumentRole(rolePages, null) == null;
  // The household's own currency is decided on every page of the document, a page left out included (DC 17 Nov).
  const householdCurrency = householdCurrencyPages(rolePages, opts.householdCurrency, opts.relatedTexts);
  const checked = factCheckExtraction(verifyExtractionEvidence(withoutExamplePeople(sanitizePolicyExtraction(raw, pages, rolePages), rolePages), pages), pages, { roleFromReader, documentTitle: opts.documentTitle, householdCurrency });
  return { extraction: crossCheckPrintedFacts(checked.extraction, pages), dropped: checked.dropped };
}

/** Round 10: what the household should know about how this upload was read, in a sentence or two. */
export function readyNote(extraction: PolicyExtraction, pages: PdfPage[], notes: string[]): string | null {
  const role = extraction.documentRole ?? "";
  const out: string[] = [];
  if (NON_COVER_ROLES.has(role)) out.push(role === "personal_notes" && pages.some((p) => p.legibility === "poor")
    ? "This is handwriting: only parts of it could be read, so it is kept as your own notes and nothing in it is used as a policy fact."
    : "This is " + ROLE_WORDS[role as keyof typeof ROLE_WORDS] + ", not a policy, so nothing in it is counted as cover.");
  const bundle = notes.find((n) => n.startsWith("This file holds"));
  if (bundle) out.push(bundle);
  const holds = notes.find((n) => /^This PDF has /.test(n));
  if (holds) out.push(holds);
  if (notes.includes(LONG_LIST_NOTE)) out.push(LONG_LIST_NOTE);
  if (notes.includes(NO_NUMBER_NOTE)) out.push(NO_NUMBER_NOTE);
  const turned = pages.filter((p) => p.turnedBy);
  if (turned.length) out.push((turned.length === 1 ? "Page " + turned[0].pageNumber + " was" : "Pages " + turned.map((p) => p.pageNumber).join(", ") + " were") + " sideways or upside down; DearPolicy turned " + (turned.length === 1 ? "it" : "them") + " upright to read " + (turned.length === 1 ? "it" : "them") + ".");
  if (notes.some((n) => n.startsWith("The pages of this file are out of order"))) out.push("The pages are out of order in the file; DearPolicy read them in their printed order.");
  const unclear = notes.filter((n) => /can’t be read with certainty/.test(n)).map((n) => n.match(/“([^”]+)”/)?.[1]).filter(Boolean);
  if (unclear.length) out.push("Some figures on the scan can’t be read with certainty (" + unclear.join(", ") + "), so they are not used; check them against the paper copy.");
  return out.length ? out.join(" ") : null;
}

/** Round 10: each further policy in a file that holds several is saved as its
 * own document (those pages only) and read on its own, as if uploaded
 * separately. Reading the file again reuses the parts already made. Returns
 * one phrase per part for the file's own note. */
async function readBundleParts(args: ProcessPolicyArgs, bytes: Uint8Array, segments: BundleSegment[]): Promise<string[]> {
  const { PDFDocument } = await import("pdf-lib");
  const parent = (await query<{ original_filename: string | null; family_member_id: string; quarantine_status: string | null; scan_provider: string | null; scanned_at: string | null }>(
    `SELECT original_filename,family_member_id::text,quarantine_status,scan_provider,scanned_at::text FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`, [args.policyId, args.accountId])).rows[0];
  if (!parent) return [];
  const source = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const base = String(parent.original_filename ?? "Document").replace(/\.pdf$/i, "");
  const phrases: string[] = [];
  for (const [index, segment] of segments.entries()) {
    if (index === 0) continue;
    const part = await PDFDocument.create({ updateMetadata: false });
    const copied = await part.copyPages(source, Array.from({ length: segment.to - segment.from + 1 }, (_, k) => segment.from - 1 + k));
    copied.forEach((page) => part.addPage(page));
    const partBytes = await part.save();
    const fileHash = createHash("sha256").update(partBytes).digest("hex");
    const filename = `${base} — part ${index + 1} of ${segments.length} (pages ${segment.from}–${segment.to}).pdf`;
    const existing = (await query<{ id: string; storage_key: string }>(`SELECT id::text,storage_key FROM policies WHERE account_id=$1 AND file_hash=$2 AND ${activePredicate()} LIMIT 1`, [args.accountId, fileHash])).rows[0];
    let partId = existing?.id, storageKey = existing?.storage_key;
    if (!partId || !storageKey) {
      partId = randomUUID();
      storageKey = await savePolicyFile({ accountId: args.accountId, familyMemberId: parent.family_member_id, policyId: partId, filename, bytes: partBytes });
      // The part is pages of a file that already cleared the upload scan.
      await query(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,file_hash,processing_status,processing_stage,processing_progress,processing_message,quarantine_status,scan_provider,scanned_at)
        VALUES($1,$2,$3,$4,$5,$6,'queued','queued',1,$7,$8,$9,$10)`,
        [partId, args.accountId, parent.family_member_id, filename, storageKey, fileHash, "Read from " + (parent.original_filename ?? "a file that held several policies") + ".", parent.quarantine_status, parent.scan_provider, parent.scanned_at]);
      // A part of a "Not sure" upload is nobody's until someone is linked to it, like the file it came from.
      if (!args.linkUploadMember) { const { noteOwnerUnsure } = await import("@/lib/policies/upload-owner"); await noteOwnerUnsure(args.accountId, partId); }
      else { const { copyOwnerChosen } = await import("@/lib/policies/upload-owner"); await copyOwnerChosen(args.accountId, args.policyId, partId); }
    }
    try {
      await processPolicy({ accountId: args.accountId, familyMemberId: parent.family_member_id, policyId: partId, storageKey, linkUploadMember: args.linkUploadMember, bundleOf: args.policyId, jobHeartbeat: args.jobHeartbeat, attempt: args.attempt, jobType: args.jobType, deferredRetry: args.deferredRetry });
    } catch { /* the part records its own outcome; the file goes on */ }
    phrases.push(`pages ${segment.from}–${segment.to} (${segment.title.replace(/\s+/g, " ").trim()}) became “${filename}”`);
  }
  return phrases;
}

const SCHEDULE_ROLES = ["personal_schedule", "certificate", "endorsement"];
/** Round 10: another current schedule in this household that prints the same
 * policy number (allowing a scan's O/0 and l/1) is the same policy. Printed for
 * the same period, it is the same schedule uploaded twice: the copy read from a
 * photo or scan gives way to the one with a text layer (else the later upload
 * gives way) and is kept as a marked copy. For an earlier period, the earlier
 * schedule gives way to the newer one, or, when the newer one has not started yet, the newer one waits for its start
 * (lib/policies/coming-schedules.ts). Never across households, and never across people: one number is printed on two
 * people's own papers too, and a paper gives way only to one that names everybody it names (lib/policies/insured-names.ts;
 * TE2 round 194: the certificate that ended first left every page). */
async function settleSameSchedule(args: { accountId: string; policyId: string }, extraction: Pick<PolicyExtraction, "documentRole" | "policyNumber" | "renewalOrExpiryDate" | "startDate">, pages: Pick<PdfPage, "text" | "extractionMethod">[]) {
  if (!SCHEDULE_ROLES.includes(extraction.documentRole ?? "")) return;
  const mine = pages.map((p) => p.text).join("\n");
  const myNative = pages.every((p) => (p.extractionMethod ?? "native") === "native");
  const { differentPeople, insuredOf, insuredPeopleSql, namedOnlyIn } = await import("@/lib/policies/insured-names");
  // The benefits a schedule gives an amount for, by their printed names, and what the plan is called.
  type Stated = { product: string | null; benefits: StatedRow[] | null };
  const stated = `p.product_name AS product,(SELECT jsonb_agg(jsonb_build_object('name',b.benefit_name,'value',b.formula_value,'line',b.quote)) FROM policy_benefits b WHERE b.policy_id=p.id AND b.account_id=p.account_id) AS benefits`;
  const others = (await query<{ id: string; original_filename: string | null; policy_number: string | null; effective_date: string | null; renewal_or_expiry_date: string | null; native: boolean; text: string; people: unknown; document_role: string | null } & Stated>(
    `SELECT p.id::text,p.document_role,${stated},${insuredPeopleSql("p")} AS people,p.original_filename,p.policy_number,p.effective_date::text,p.renewal_or_expiry_date::text,
            bool_and(coalesce(to_jsonb(pp)->>'extraction_method','native')='native') AS native,string_agg(pp.text,E'\n' ORDER BY pp.page_number) AS text
       FROM policies p JOIN policy_pages pp ON pp.policy_id=p.id AND pp.account_id=p.account_id
      WHERE p.account_id=$1 AND p.id<>$2 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.document_role=ANY($3::text[])
      GROUP BY p.id,p.account_id,p.document_role,p.product_name,p.extracted_json,p.original_filename,p.policy_number,p.effective_date,p.renewal_or_expiry_date`, [args.accountId, args.policyId, SCHEDULE_ROLES])).rows;
  const me = (await query<{ f: string | null; people: unknown } & Stated>(`SELECT p.original_filename f,${stated},${insuredPeopleSql("p")} AS people FROM policies p WHERE p.id=$1 AND p.account_id=$2 AND ${activePredicate("p")}`, [args.policyId, args.accountId])).rows[0];
  const myFile = me?.f ?? "this upload", myPeople = insuredOf(me?.people);
  const myDates = new Set(printedDates(plainDates(mine)));
  // A plan changed in the middle of its year: the new schedule says that it replaces this one (lib/policies/replaces-earlier.ts).
  const { onePolicy, statedAmounts, takesThePlaceOf } = await import("@/lib/policies/replaces-earlier"), { REPLACED_BY_KEY, REPLACED_FROM_KEY } = await import("@/lib/policies/earlier-schedules");
  const myPaper = { id: args.policyId, text: mine, start: extraction.startDate ?? null, end: extraction.renewalOrExpiryDate || null, endorsement: extraction.documentRole === "endorsement", product: me?.product ?? null, benefits: statedAmounts(me?.benefits), people: myPeople, number: extraction.policyNumber ?? null };
  const papers = [myPaper, ...others.map((o) => ({ id: o.id, text: o.text, start: o.effective_date, end: o.renewal_or_expiry_date, endorsement: o.document_role === "endorsement", product: o.product, benefits: statedAmounts(o.benefits), people: insuredOf(o.people), number: o.policy_number }))];
  /** The one schedule that `newer` says it replaces. Two that fit can't be told apart: none. Both must name who they insure. */
  const replacedBy = (newer: (typeof papers)[number]) => { const fit = papers.filter((o) => o !== newer && takesThePlaceOf(newer, o) && o.people.length && newer.people.length && !namedOnlyIn(o.people, newer.people).length && onePolicy(newer, o)); return fit.length === 1 ? fit[0].id : null; };
  for (const other of others) {
    const theirPeople = insuredOf(other.people);
    if (differentPeople(myPeople, theirPeople)) continue;
    if (!onePolicy(myPaper, { text: other.text, number: other.policy_number, product: other.product })) continue;
    const myEnd = extraction.renewalOrExpiryDate || null, theirEnd = other.renewal_or_expiry_date;
    const shared = printedDates(plainDates(other.text)).filter((d) => myDates.has(d)).length;
    const samePeriod = myEnd && theirEnd ? myEnd === theirEnd : shared >= 2;
    let older: string, newer: string, olderFile: string, newerFile: string, note: string;
    const mineReplaces = replacedBy(myPaper) === other.id, changed = mineReplaces || replacedBy(papers.find((p) => p.id === other.id)!) === args.policyId;
    if (changed) {
      [older, newer, olderFile, newerFile] = mineReplaces ? [other.id, args.policyId, other.original_filename ?? "an earlier upload", myFile] : [args.policyId, other.id, myFile, other.original_filename ?? "an earlier upload"];
      const start = (mineReplaces ? extraction.startDate : other.effective_date)!, { setAsideUntilStart, waitsForStart } = await import("@/lib/policies/coming-schedules");
      if (waitsForStart(start, myEnd!, singaporeToday())) {
        await setAsideUntilStart(args.accountId, newer, start, older);
        await clearSetAsideConflicts(args.accountId, older);
        if (newer === args.policyId) return;
        continue;
      }
      note = `An earlier schedule of the same policy, replaced from ${new Date(start + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} by the schedule “${newerFile}”, which says so; kept for reference.`;
    } else if (samePeriod) {
      const keepMine = myNative && !other.native;
      [older, newer, olderFile, newerFile] = keepMine ? [other.id, args.policyId, other.original_filename ?? "an earlier upload", myFile] : [args.policyId, other.id, myFile, other.original_filename ?? "an earlier upload"];
      // A copy is proven to state the same amounts, and the one set aside states no amount the kept one lacks. Two
      // schedules of one policy and period that state another amount (reissued after a change of cover), whose amounts
      // cannot be compared, or where the one to set aside adds a figured row (a rider added on reissue) are not filed as
      // copies: neither is set aside, and each differing amount keeps its conflict note, so no newer figure and no added
      // cover is hidden (v11 E2: the 2026 schedule was filed as a copy of 2025's; Critic #325 M1, M2).
      // When the one first chosen to give way states more (a rider added on reissue) and the other is a copy of it, the
      // other gives way instead, whichever was uploaded first or is the PDF (TE #325: both stayed current and the base
      // cover was listed twice).
      let fuller = false;
      if (!(await isCopyOf(args.accountId, older, newer))) {
        if (!(await isCopyOf(args.accountId, newer, older))) continue;
        [older, newer, olderFile, newerFile] = [newer, older, newerFile, olderFile];
        fuller = true;
      }
      note = fuller
        ? `Same schedule as “${newerFile}”, which states everything this one does and more; kept as a copy, and answers use “${newerFile}”.`
        : `Same schedule as “${newerFile}”, uploaded again${keepMine || !myNative ? " as a photo or scan" : ""}; kept as a copy, and answers use “${newerFile}”.`;
    } else if (myEnd && theirEnd) {
      const mineNewer = myEnd > theirEnd;
      [older, newer, olderFile, newerFile] = mineNewer ? [other.id, args.policyId, other.original_filename ?? "an earlier upload", myFile] : [args.policyId, other.id, myFile, other.original_filename ?? "an earlier upload"];
      const olderEnd = mineNewer ? theirEnd : myEnd, start = (mineNewer ? extraction.startDate : other.effective_date) ?? null;
      // Next year's schedule on file before it starts: this year's is still the one in force (TE2 round 190 #1).
      const { setAsideUntilStart, waitsForStart } = await import("@/lib/policies/coming-schedules");
      if (waitsForStart(start, olderEnd, singaporeToday())) {
        await setAsideUntilStart(args.accountId, newer, start!, older);
        await clearSetAsideConflicts(args.accountId, older);
        if (newer === args.policyId) return;
        continue;
      }
      // Still running beside a newer one that doesn't name somebody it insures: both stay, until the older one has ended
      // (settleEndedEverywhere). A renewal that starts as it ends replaces it at once.
      if (olderEnd >= singaporeToday() && !(start && start >= olderEnd) && (older === args.policyId ? namedOnlyIn(myPeople, theirPeople) : namedOnlyIn(theirPeople, myPeople)).length) continue;
      note = `An earlier schedule of the same policy (ending ${new Date(olderEnd + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}), replaced by the newer schedule “${newerFile}”; kept for reference.`;
    } else continue;
    // The mark goes first: a schedule is never set aside in the middle of its period without it (bringBackReplaced).
    if (changed) await query(`UPDATE policies SET extracted_json=coalesce(extracted_json,'{}'::jsonb)||jsonb_build_object('${REPLACED_FROM_KEY}',$3::text,'${REPLACED_BY_KEY}',$4::text) WHERE id=$1 AND account_id=$2`, [older, args.accountId, mineReplaces ? extraction.startDate : other.effective_date, newer]);
    // What the older one had replaced itself now waits on the new one: with the middle one deleted, nothing comes back.
    if (changed) await query(`UPDATE policies SET extracted_json=jsonb_set(extracted_json,'{${REPLACED_BY_KEY}}',to_jsonb($3::text)) WHERE account_id=$1 AND ${activePredicate()} AND superseded_at IS NOT NULL AND extracted_json->>'${REPLACED_BY_KEY}'=$2`, [args.accountId, older, newer]);
    const { supersedePolicyDocument } = await import("@/lib/policies/quarantine/store");
    await supersedePolicyDocument({ accountId: args.accountId, oldPolicyId: older, newPolicyId: newer });
    await query(`UPDATE policies SET processing_message=concat_ws(' ', nullif(processing_message,''), $3::text),
        extracted_json=jsonb_set(coalesce(extracted_json,'{}'::jsonb),'{documentNotes}',coalesce(extracted_json->'documentNotes','[]'::jsonb)||to_jsonb($3::text)),updated_at=now()
      WHERE id=$1 AND account_id=$2`, [older, args.accountId, note]);
    await query(`UPDATE policies SET extracted_json=jsonb_set(coalesce(extracted_json,'{}'::jsonb),'{documentNotes}',coalesce(extracted_json->'documentNotes','[]'::jsonb)||to_jsonb($3::text)),updated_at=now()
      WHERE id=$1 AND account_id=$2 AND NOT coalesce(extracted_json->'documentNotes','[]'::jsonb) @> to_jsonb($3::text)`, [newer, args.accountId, `“${olderFile}” is ${samePeriod && !changed ? "a copy of this schedule" : "an earlier schedule of this policy"}.`]);
    // A copy states the same amounts: nothing conflicts, and its rows stay marked as the kept schedule's duplicates.
    if (!samePeriod || changed) await clearSetAsideConflicts(args.accountId, newer);
    if (older === args.policyId) return;
  }
}

/** Notes that two schedules of one policy state different amounts are written while both are on file as current: once one
 * is set aside, the kept one no longer contradicts it (Critic on #1570). */
async function clearSetAsideConflicts(accountId: string, keptId: string): Promise<void> {
  await markConflicts(accountId, keptId).catch((error) => console.warn(`conflict notes not refreshed (${error instanceof Error ? error.name : "unknown"})`));
}

/** settleSameSchedule for a schedule read earlier, from what is stored of it. */
export async function settleStoredSchedule(accountId: string, policyId: string): Promise<void> {
  const row = (await query<{ document_role: string | null; policy_number: string | null; start: string | null; ends: string | null }>(
    `SELECT document_role,policy_number,effective_date::text AS start,renewal_or_expiry_date::text AS ends FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()} AND superseded_at IS NULL`, [policyId, accountId])).rows[0];
  if (!row) return;
  const pages = (await query<{ text: string | null; method: string | null }>("SELECT text,to_jsonb(pp)->>'extraction_method' AS method FROM policy_pages pp WHERE policy_id=$1 AND account_id=$2 ORDER BY page_number", [policyId, accountId])).rows;
  await settleSameSchedule({ accountId, policyId }, { documentRole: row.document_role as PolicyExtraction["documentRole"], policyNumber: row.policy_number, renewalOrExpiryDate: row.ends, startDate: row.start },
    pages.map((p) => ({ text: p.text ?? "", extractionMethod: (p.method ?? undefined) as PdfPage["extractionMethod"] })));
}

/** Thrown at a reading's next step once the person has deleted the document: the reading stops there, writes nothing
 * more and is not retried. What it wrote before stopping is removed by lib/lifecycle/content-scrub.ts. */
export class DocumentDeletedWhileReadingError extends Error {
  constructor() { super("The document was deleted while it was being read"); this.name = "DocumentDeletedWhileReadingError"; }
}

async function progress(args: ProcessPolicyArgs, stage: string, percent: number, message: string, status?: string) {
  // Only a document still on file is updated; none updated means it was deleted, so the reading stops here.
  const updated = await query(
    `UPDATE policies
        SET processing_stage=$1,
            processing_progress=$2,
            processing_message=$3,
            processing_status=COALESCE($4,processing_status),
            updated_at=now()
      WHERE id=$5 AND account_id=$6 AND ${activePredicate()}
      RETURNING id`,
    [stage, Math.max(0, Math.min(100, Math.round(percent))), message, status ?? null, args.policyId, args.accountId],
  );
  if (!updated.rows.length) throw new DocumentDeletedWhileReadingError();
  // Best-effort: a heartbeat failure (including the job's lease already
  // having been lost to another worker, per lib/jobs/queue.ts's
  // LeaseLostError) is logged, never thrown -- this keeps the fix
  // additive rather than changing processPolicy()'s control flow. A
  // worker that has genuinely lost its lease will instead fail to CAS its
  // eventual completeJob()/failJob() call at the end of the run, which
  // lib/jobs/worker-runtime.ts's claimAndProcessOne() already surfaces.
  if (args.jobHeartbeat) {
    await args.jobHeartbeat().catch((error) => {
      console.warn(`processPolicy heartbeat failed for policy ${args.policyId}:`, error instanceof Error ? error.message : error);
    });
  }
}

export async function processPolicy(args: ProcessPolicyArgs) {
  // When this run's function is stopped (lib/jobs/function-time.ts): the benefit table's reading stops in time to save.
  const startedAt = Date.now();
  // Round 5: a reading service failed on the last attempt, but the text
  // layer was readable: the document is completed from what code can read.
  let readInPart = false;
  // What kind of file it is, for the report card of a reading that fails (lib/reading-quality).
  let format: SupportedUploadFormat | null = null;
  // Quarantine gate (checkpoint 3, claude/v1-launch-hardening): this is the
  // SINGLE entry point for OCR, parsing, structured extraction, embeddings
  // and indexing on a policy document (see lib/rag/processing-queue.ts --
  // it is the only real caller), so gating here covers every route,
  // background job and UI action that can trigger processing, with no
  // separate copy of this check needed anywhere else. Always re-reads the
  // persisted quarantine_status from the database (never trusts anything
  // the caller assumed), so a reprocess or a resumed/retried background
  // job re-checks real state every time rather than an in-memory guess.
  const gate = await runPolicyQuarantineGate({
    accountId: args.accountId,
    policyId: args.policyId,
    readBytes: async () => new Uint8Array(await readPolicyFile(args.storageKey)),
  });
  if (!gate.cleared) return; // Still quarantined/scan_pending, rejected, deleted, or superseded -- the gate itself already recorded why.

  try {
    await ensureEvidenceSchema();
    await query(
      `UPDATE policies SET processing_status='extracting',processing_stage='opening',processing_progress=3,
       processing_message='Opening PDF…',processing_error=NULL,processing_started_at=now(),processing_completed_at=NULL,updated_at=now()
       WHERE id=$1 AND account_id=$2`,
      [args.policyId, args.accountId],
    );

    const file = await readPolicyFile(args.storageKey);
    await progress(args, "reading_pdf", 7, "Reading pages and extracting text…", "extracting");

    // The ORIGINAL uploaded bytes are what is stored; every supported
    // non-PDF format is normalized from them here, at processing time
    // (images become a one-page-per-frame PDF for the ordinary scanned-page
    // OCR path; .docx text is split into stored pages) -- see
    // lib/documents/formats.ts.
    const fileBytes = new Uint8Array(file);
    const sniffed = sniffFileFormat(fileBytes);
    if (!sniffed.ok) {
      console.warn(`Stored file is not in a supported format for policy ${args.policyId}. ${ACCEPTED_FORMATS_MESSAGE}`);
      throw new UserActionableProcessingError(UNOPENABLE_DOCUMENT_MESSAGE);
    }
    format = sniffed.format;
    let pages: PdfPage[];
    // The bytes the OCR step reads pages from: the original PDF, the PDF
    // built from the uploaded image, the pictures pasted into a .docx, or null
    // for a .docx of text alone (there is nothing to OCR).
    let ocrSourceBytes: Uint8Array | null = null;
    // What the file holds besides its own pages of text (pictures in a Word file, documents attached inside a PDF).
    let fileNote: string | null = null;
    let settlePictures = (read: PdfPage[]) => read;
    // Round 7 (port): the title the PDF file itself carries (its document
    // properties), one more place a document states its product's name.
    let documentTitle: string | null = null;
    // Opening the file is local work on the stored bytes: if it fails, the
    // file itself cannot be opened (damaged, not really that format), which
    // no retry will change. The household is told what is unavailable; the
    // parser's own error goes to the diagnostics table only.
    const opening = async <R>(work: () => Promise<R>): Promise<R> => {
      try { return await work(); } catch (error) {
        if (error instanceof UserActionableProcessingError) throw error;
        await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "DOCUMENT_UNOPENABLE", error }).catch(() => undefined);
        // Round 10: a PDF that stops part-way (no end-of-file marker) was cut off
        // while downloading or copying: say so, and that a fresh download fixes it.
        if (sniffed.format === "pdf" && !Buffer.from(fileBytes.subarray(Math.max(0, fileBytes.length - 2048))).toString("latin1").includes("%%EOF")) throw new UserActionableProcessingError(INCOMPLETE_PDF_MESSAGE);
        throw new UserActionableProcessingError(UNOPENABLE_DOCUMENT_MESSAGE);
      }
    };
    if (sniffed.format === "docx") {
      await progress(args, "reading_pdf", 12, "Reading the Word document's text…", "extracting");
      // Its text, then each page scanned or photographed and pasted into it, which is read like any scanned page.
      const word = await opening(() => readDocx(fileBytes));
      ({ pages, ocrBytes: ocrSourceBytes, note: fileNote } = word);
      settlePictures = word.settle;
    } else {
      let pdfBytes = fileBytes;
      if (sniffed.format !== "pdf") {
        await progress(args, "reading_pdf", 10, "Preparing the image for reading…", "extracting");
        pdfBytes = new Uint8Array(await opening(() => imageToPdf(fileBytes, sniffed.format)));
      }
      ocrSourceBytes = pdfBytes;
      let lastReportedPage = 0;
      pages = await opening(() => extractPdfPages(pdfBytes, args.pdfPassword, async (completed, total) => {
        // Avoid a database write for every page in very large PDFs. Progress
        // is cosmetic: its failure never fails (or misclassifies) the read.
        if (completed === total || completed - lastReportedPage >= Math.max(1, Math.ceil(total / 12))) {
          lastReportedPage = completed;
          const pct = 7 + (completed / Math.max(total, 1)) * 18;
          await progress(args, "reading_pdf", pct, `Reading page ${completed} of ${total}…`, "extracting").catch(() => undefined);
        }
      }));
      if (sniffed.format === "pdf") {
        const attached = await attachedDocuments(pdfBytes, args.pdfPassword).catch(() => 0), problem = pdfShellProblem(pages, attached);
        if (problem) throw new UserActionableProcessingError(problem);
        fileNote = attachedNote(attached);
      }
      if (sniffed.format === "pdf") documentTitle = await pdfDocumentTitle(pdfBytes, args.pdfPassword).catch(() => null);
    }

    // A PDF (or image) with no pages at all: nothing to read, now or on any retry. A Word file with no text keeps its
    // own "no readable text" reason below.
    const empty = ocrSourceBytes ? noPagesProblem(pages.length) : null;
    if (empty) throw empty;

    const ocrPageNumbers = ocrSourceBytes ? pagesNeedingOcr(pages) : [];
    if (ocrPageNumbers.length) {
      await progress(
        args,
        "ocr",
        25,
        `Reading ${ocrPageNumbers.length} scanned page${ocrPageNumbers.length === 1 ? "" : "s"}…`,
        "extracting",
      );
      try {
        pages = await completePdfPagesWithOcr({
          accountId: args.accountId,
          resourceId: args.policyId,
          bytes: ocrSourceBytes as Uint8Array,
          password: args.pdfPassword,
          pages,
          pageNumbers: ocrPageNumbers,
          baiduWait: args.deferrable && !args.bundleOf ? args.baiduWait ?? "start" : undefined,
        });
      } catch (error) {
        // Baidu is still reading the scanned pages (or was not reached): this same job waits in the queue and reads the
        // document again a little later, picking up Baidu's reading then (lib/documents/ocr-baidu.ts background reading).
        // The household sees the document still being read.
        if (error instanceof BaiduReadingPending) {
          const stopped = await progress(args, "ocr", 25, `Reading ${ocrPageNumbers.length} scanned page${ocrPageNumbers.length === 1 ? "" : "s"}… This can take a few minutes.`, "extracting")
            .then(() => null, (e: unknown) => e);
          // Deleted meanwhile: the reading does not wait, and no staged copy is kept for it.
          if (stopped instanceof DocumentDeletedWhileReadingError) {
            await (await import("@/lib/documents/ocr-baidu")).abandonBaiduWait(error.state).catch(() => undefined);
            throw stopped;
          }
          throw new JobDeferral(baiduWaitDelayMs(error.state.runs), { baiduWait: error.state });
        }
        // The OCR service failed, not the file. With attempts left the job
        // retries; on the last one a readable text layer is still used (the
        // scanned pages are reported missing), and with none the document is
        // not called unreadable -- reading it simply has not finished.
        const failure = asServiceFailure(error, "OCR");
        const textLayer = pages.reduce((sum, p) => sum + p.text.trim().length, 0);
        if (!(failure instanceof TemporaryProcessingError) || attemptsLeft(args) || textLayer < 100) throw failure;
        await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "OCR_SERVICE_DEGRADED", error }).catch(() => undefined);
        pages = pages.map((page) => ocrPageNumbers.includes(page.pageNumber) ? { ...page, unreadable: true } : page);
        readInPart = true;
      }
    }
    pages = settlePictures(pages);

    // A page whose table text came out scrambled (labels before values, figures glued together) is read again from its
    // image, and its figures are used only when the two readings agree (lib/documents/layout-check.ts). A page they do
    // not agree on stays searchable, but no amount is read from it, and the document says it was read in part
    // (a household's new documents, 24 Oct: Prudential schedules).
    // Each page given is read again from its image; a page the two readings do not agree on is marked unchecked, and
    // only its lines with no amount are kept as its text, for the database, search and every reader alike.
    // keepUnread: a check that only tries to confirm figures not yet verified, where no image reader read the pages at all
    // (Baidu gave no text and the AI reader is switched off, OCR_AI_READER=off) leaves the pages as they were: nothing
    // gained, nothing lost, and the processing history says so. A check of a page whose table text looks scrambled never
    // keeps it: unread, that page is unchecked as before.
    const crossCheck = async (numbers: number[], keepUnread = false) => {
      if (!numbers.length || !ocrSourceBytes) return;
      await progress(args, "ocr", 26, `Checking ${numbers.length} table page${numbers.length === 1 ? "" : "s"} against the page image…`, "extracting").catch(() => undefined);
      const read = (pageNumbers: number[]) => completePdfPagesWithOcr({ accountId: args.accountId, resourceId: args.policyId, bytes: ocrSourceBytes!, password: args.pdfPassword,
        pages: pages.map((p) => (pageNumbers.includes(p.pageNumber) ? { ...p, text: "" } : p)), pageNumbers })
        .catch(async (error) => {
          await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "PAGE_CHECK_UNAVAILABLE", error }).catch(() => undefined);
          return null;
        });
      // The AI reader switched off: decided page by page. A page no image reader read (Baidu gave no text) keeps its text as
      // it was; only the pages Baidu read are checked against their image (Critic #435 H1: a mixed reply unchecked the unread
      // page and stripped its figures).
      if (keepUnread && !aiPageReaderOn()) {
        const kept = await crossCheckKeepingUnread(pages, numbers, await read(numbers));
        pages = kept.pages;
        if (kept.unread.length) await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "PAGE_CHECK_NOT_READ",
          error: `pages ${kept.unread.join(", ")}: no image reader read them (Baidu gave no text; the AI reader is switched off); kept as they were` }).catch(() => undefined);
      } else pages = await crossCheckPages(pages, numbers, read);
      // Why each page failed goes to the server-only processing history, never into the page text (Critic plan step 3).
      // With it, what kind of difference it was, in counts and fixed words only, so one run shows the cause (Critic plan
      // step 1); a page whose every figure line was confirmed is recorded too when the image printed a line the text did not.
      // Only a page that lost figures is recorded: a page whose every figure line was confirmed is not an error, and listing it
      // in the admin Errors list made a normal check look like a failure (DC, 24 Nov).
      for (const p of pages.filter((x) => numbers.includes(x.pageNumber) && (x.unchecked || x.partChecked) && (x.uncheckedWhy || x.checkLog))) {
        const outcome = p.unchecked ? "unchecked" : "some lines unchecked";
        await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "PAGE_CHECK_DISAGREED",
          error: [`page ${p.pageNumber}: ${outcome}`, p.uncheckedWhy, p.checkLog].filter(Boolean).join("; ") }).catch(() => undefined);
      }
    };
    await crossCheck(ocrSourceBytes && sniffed.format === "pdf" ? suspectPages(pages) : []);

    // Too little text, and scanned pages no reader looked at: the reading service is missing, not the file's text. It is
    // handled as the service failure it is (attempts, the one later re-read, then "a connection problem on our side,
    // nothing is wrong with the file"), never "no readable text, upload a clearer scan" or "retake the photo".
    if (pages.some((p) => p.notRead) && pages.reduce((sum, p) => sum + (p.notRead ? 0 : p.text.length), 0) < 100) {
      throw new TemporaryProcessingError("OCR unavailable: no reader looked at the scanned pages");
    }
    // Round 10: a photo the reader could not make out at all is explained as a
    // photo, with how to take it again.
    if (sniffed.format !== "pdf" && sniffed.format !== "docx" && pages.length && pages.every((p) => p.unreadable || !p.text.trim())) {
      console.warn(`Policy ${args.policyId}: the photo could not be read.`);
      throw new UserActionableProcessingError(UNREADABLE_PHOTO_MESSAGE);
    }
    if (pages.reduce((sum, p) => sum + p.text.length, 0) < 100) {
      console.warn(`Policy ${args.policyId}: not enough readable text after the text layer and OCR.`);
      throw new UserActionableProcessingError(UNREADABLE_DOCUMENT_MESSAGE);
    }
    // Round 10: what real uploads bring -- several policies in one file, pages
    // out of order, pages photographed sideways, figures a scan prints unclearly,
    // handwriting. Each is handled here, once, and told to the household.
    const messyNotes: string[] = fileNote ? [fileNote] : [];
    if (!args.bundleOf && ocrSourceBytes && sniffed.format === "pdf") {
      const segments = bundleSegments(pages);
      if (segments) {
        const parts = await readBundleParts(args, ocrSourceBytes, segments);
        const first = segments[0];
        pages = pages.filter((p) => p.pageNumber >= first.from && p.pageNumber <= first.to);
        messyNotes.push(`This file holds ${segments.length} separate policies, so DearPolicy read each one on its own: pages ${first.from}–${first.to} are read here, and ${parts.join("; ")}.`);
      }
    }
    for (const page of pages) if (page.turnedBy) messyNotes.push(`Page ${page.pageNumber} was ${page.turnedBy === 180 ? "upside down" : "sideways"} in the photo or scan; DearPolicy turned it upright to read it.`);
    if (pages.some((p) => p.legibility === "poor")) messyNotes.push("This is handwriting or hard to read: only parts of it could be read with confidence, so nothing in it is used as a policy fact.");
    // A transcribed table's broken columns are joined back into rows before anything reads it.
    pages = pages.map((p) => (p.extractionMethod === "ocr" ? { ...p, text: mendOcrRows(p.text) } : p));
    // A superscript note number typed after a figure ("S$150\u00b9") would be read as one more digit.
    pages = pages.map((p) => (apartFromFigures(p.text) === p.text ? p : { ...p, text: apartFromFigures(p.text), ...(p.lines ? { lines: p.lines.map((l) => ({ ...l, text: apartFromFigures(l.text), cells: l.cells.map(apartFromFigures), ...(l.rawCells ? { rawCells: l.rawCells.map(apartFromFigures) } : {}) })) } : {}) }));
    const settled = settleOcrFigures(pages);
    pages = settled.pages;
    messyNotes.push(...settled.notes);
    const order = printedOrder(pages);
    if (order) {
      const printed = pages.map((p) => order.indexOf(p.pageNumber) + 1);
      messyNotes.push(`The pages of this file are out of order: its pages ${pages.map((p) => p.pageNumber).join(", ")} are printed pages ${printed.join(", ")}. DearPolicy read them in their printed order; page numbers here are the file's own.`);
      pages = order.map((n) => pages.find((p) => p.pageNumber === n)!);
    }
    // Pages the reader could not transcribe even after its own retry: the
    // rest of the document is used, and the household is told which pages
    // are missing.
    // Scanned pages no reader looked at are said to be not read yet, never unreadable: nothing is known to be wrong
    // with them (#323 follow-up).
    const unreadableNote = [unreadablePagesNote(pages.filter((p) => p.unreadable && !p.notRead).map((p) => p.pageNumber)),
      notReadPagesNote(pages.filter((p) => p.notRead).map((p) => p.pageNumber))].filter(Boolean).join(" ") || null;

    const ocrCount = pages.filter((page) => page.extractionMethod === "ocr").length;
    await progress(
      args,
      "saving_text",
      27,
      `Text extracted from ${pages.length} page${pages.length === 1 ? "" : "s"}${ocrCount ? `, including ${ocrCount} scanned by OCR` : ""}. Saving searchable text…`,
      "extracting",
    );
    await query("DELETE FROM policy_pages WHERE policy_id=$1 AND account_id=$2", [args.policyId, args.accountId]);
    const withMethod = evidenceColumnsReady("policy_pages");
    for (const page of pages) {
      await query(
        withMethod
          ? `INSERT INTO policy_pages(account_id,policy_id,page_number,text,extraction_method) VALUES($1,$2,$3,$4,$5)
             ON CONFLICT(policy_id,page_number) DO UPDATE SET text=EXCLUDED.text,extraction_method=EXCLUDED.extraction_method`
          : `INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,$3,$4)
             ON CONFLICT(policy_id,page_number) DO UPDATE SET text=EXCLUDED.text`,
        withMethod
          ? [args.accountId, args.policyId, page.pageNumber, page.text, page.unreadable ? "unreadable" : page.unchecked ? "unchecked" : page.partChecked ? "part_checked" : page.extractionMethod ?? "native"]
          : [args.accountId, args.policyId, page.pageNumber, page.text],
      );
    }
    let evidencePages = pages.map((p) => ({ page_number: p.pageNumber, text: p.text, extraction_method: p.extractionMethod ?? "native" }));

    const quickReferenceRole = detectHighConfidenceReferenceRole(pages);
    if (quickReferenceRole) {
      await progress(args, "classifying", 39, "Recognised as a reference document. Personal-name AI analysis is not needed.", "extracting");
    } else {
      await progress(args, "classifying", 36, "Checking document type and selecting the strongest evidence pages…", "extracting");
      await progress(args, "ai_extraction", 42, "Reading a compact evidence sample from this document…", "extracting");
    }

    let raw: PolicyExtraction;
    try {
      // Only to choose which pages are read when the list of people runs past the first five; the names are not sent.
      const familyNames = (await familyMembersForAccount(args.accountId)).map((f) => f.display_name);
      raw = await extractPolicyStructure(pages, { accountId: args.accountId, policyId: args.policyId }, familyNames, () => messyNotes.push(LONG_LIST_NOTE));
    } catch (error) {
      // The reading service failed on a document whose text is readable.
      // With attempts left, the job retries. On the last attempt the
      // document is NOT failed: what code can read (its role, tables,
      // conditions and text search) is kept, nobody is guessed as insured,
      // and one later re-read is scheduled to finish the rest.
      const failure = asServiceFailure(error, "Policy reading");
      if (!(failure instanceof TemporaryProcessingError) || attemptsLeft(args)) throw failure;
      await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "READING_SERVICE_DEGRADED", error }).catch(() => undefined);
      // Round 9: a re-read that fails never erases what an earlier read of
      // this same document established (and verified): that reading is used
      // again, re-checked below against these pages. Only a document never
      // read before falls back to what plain code can read.
      // Too long even for the shorter sample: reading it again gives the same, so the card says what does help.
      if (replyCutShort(error)) messyNotes.push(LONG_LIST_NOTE);
      const previous = await previousReading(args);
      if (previous) raw = previous;
      else { raw = buildCodeOnlyExtraction(pages); readInPart = true; }
    }
    await progress(args, "verifying", 56, "Verifying extracted facts against the original PDF text…", "extracting");
    // Round 9: every name, figure, unit, date, person, number and role the
    // reading reports is re-found in the document's own pages (fact-check.ts);
    // what is not printed is not kept.
    // A page that could not be checked confirms nothing: its figures, names and dates are not re-found on it.
    let { extraction, dropped } = verifiedReading(raw, pages.filter((p) => !p.unchecked), { documentTitle, allPages: pages });
    // A page whose cover amounts the fact check could not re-find, with no visible sign of a scrambled table (a label
    // beside the next row's figure), is read again from its image too, once; a page the readings do not agree on is
    // left out and the reading checked again (Critic R175-2).
    if (ocrSourceBytes && sniffed.format === "pdf") {
      const failed = [...new Set(extraction.insuredPeople.flatMap((p) => p.coverages).filter((c) => !c.evidenceVerified && c.sourcePage).map((c) => Number(c.sourcePage)))]
        .filter((n) => pages.some((p) => p.pageNumber === n && p.extractionMethod !== "ocr" && !p.unreadable && !p.unchecked && !p.partChecked && /\d/.test(p.text))).slice(0, 6);
      if (failed.length) {
        await crossCheck(failed, true);
        const now = pages.filter((p) => (p.unchecked || p.partChecked) && failed.includes(p.pageNumber)).map((p) => p.pageNumber);
        // A page the image confirmed whose currency only the image prints is checked again in that currency (DC 11 Nov, b).
        if (now.length || pages.some((p) => failed.includes(p.pageNumber) && !p.unchecked && p.imageCurrency))
          ({ extraction, dropped } = verifiedReading(raw, pages.filter((p) => !p.unchecked), { documentTitle, allPages: pages }));
        if (now.length) {
          // What the catalogue and the evidence notes read is rebuilt too, so the newly unchecked pages give them no amount (Critic R176-1).
          evidencePages = pages.map((p) => ({ page_number: p.pageNumber, text: p.text, extraction_method: p.extractionMethod ?? "native" }));
          for (const p of pages.filter((x) => now.includes(x.pageNumber))) {
            await query(`UPDATE policy_pages SET text=$4${withMethod ? ",extraction_method=$5" : ""} WHERE policy_id=$1 AND account_id=$2 AND page_number=$3`,
              [args.policyId, args.accountId, p.pageNumber, p.text, ...(withMethod ? [p.unchecked ? "unchecked" : "part_checked"] : [])]);
          }
        }
      }
    }
    // A cover amount still held, or confirmed with no currency of its own, only because the document prints none is read in the household's own currency, after
    // the page image has had its say: a currency any page or image prints always decides (lib/documents/household-currency).
    if (extraction.insuredPeople.some((p) => p.coverages.some((c) => c.amount != null && (!c.evidenceVerified || !c.currency)))) {
      const householdCurrency = await householdCurrencyOf(args.accountId);
      // The household's other documents of the same policy decide too: a schedule that says US Dollar holds its bare
      // endorsement (Test engineer #526 F2).
      const relatedTexts = householdCurrency ? await relatedPolicyTexts(args.accountId, args.policyId, policyNumbersOf(extraction)).catch(() => null) : [];
      if (householdCurrency && relatedTexts) ({ extraction, dropped } = verifiedReading(raw, pages.filter((p) => !p.unchecked), { documentTitle, allPages: pages, householdCurrency, relatedTexts }));
    }
    // ... and the other way round: this document prints a currency, so another document of the same policy whose amounts
    // took the household's (another) currency gives them back until it is read again.
    {
      // A bare "$" names no currency: it is read in the household's own, so it never takes another document's amounts back.
      const named = pages.flatMap((p) => [...currenciesNamed(p.text), ...(p.imageCurrency ? [p.imageCurrency] : []), ...(p.imageCurrencies ?? [])]).filter((c) => c !== "$");
      if (named.length) await withdrawRelatedHouseholdCurrency(args.accountId, args.policyId, policyNumbersOf(extraction), named).catch(() => 0);
    }
    if (messyNotes.length) extraction.documentNotes = [...new Set([...extraction.documentNotes, ...messyNotes])];
    // Read again, a document keeps its earlier type unless this reading is personal proof of cover (DC 5 Nov).
    extraction.documentRole = await documentRoleOnReread(args, extraction, pages);
    // The number may be on a page that could not be read: that page has its own note.
    if (!extraction.documentRole && !extraction.policyNumber && !extraction.groupPolicyNumber && !pages.some((p) => p.unreadable || p.unchecked) && onlyNumberMissing(raw.documentRole, pages.map((p) => p.text).join("\n"), pages, extraction.insuredPeople.map((p) => p.name))) {
      messyNotes.push(NO_NUMBER_NOTE); extraction.documentNotes = [...new Set([...extraction.documentNotes, NO_NUMBER_NOTE])];
    }
    const noCover = NON_COVER_ROLES.has(extraction.documentRole ?? "");
    // The reading named people, and none of them is printed in the document:
    // nobody is linked by name. Like a reading that could not finish, the
    // document stays with the profile it was uploaded to, for review.
    // Every insured the reading named is an animal (a pet policy): no person is insured, so no one's cover is written, but the
    // document stays with the person it was uploaded for and its premium is theirs to pay (TE2 round 136 #1, TE2 on #1331).
    const petText = pages.map((p) => p.text).join("\n");
    const petOnly = raw.insuredPeople.length > 0 && extraction.insuredPeople.length === 0 && raw.insuredPeople.every((p) => nonPersonInsured(p.name, petText));
    const namedNobodyPrinted = !petOnly && raw.insuredPeople.some((p) => looksLikeActualPersonName(p.name)) && extraction.insuredPeople.length === 0
      && !REFERENCE_ROLES.has(extraction.documentRole ?? "");
    // Deterministic cross-check of names against the household: when exactly
    // one family member's full name is printed in the document, that is who
    // it names (linked for review, with no cover amounts confirmed).
    const family = await familyMembersForAccount(args.accountId);
    let linkedByPrintedName = false;
    if (namedNobodyPrinted) {
      const fullText = pages.map((p) => p.text).join("\n");
      const printed = family.filter((m) => personNamed(fullText, m.display_name));
      if (printed.length === 1) { extraction.insuredPeople = [{ name: printed[0].display_name, relationshipHint: null, coverages: [] }]; linkedByPrintedName = true; }
    }
    const documentDate = documentDateFrom(withPlainDates(pages), [extraction.startDate]);
    const authority = documentAuthority(extraction.documentRole, extraction.personalCoverageConfirmed);
    // An annual statement printing one person's own cover with its amount holds that cover: read for it like a schedule,
    // and its payments kept as payments (TE2 round 59 #2, insurance held in super). Stored on the reading for the pages
    // that list what intake reads (lib/documents/messy.ts noCoverReadingSql).
    const holdsCover = statementHoldsCover(extraction);
    // A schedule set aside keeps what lists it and brings it back when it is read again.
    const { COMING_KEY } = await import("@/lib/policies/coming-schedules"), { REPLACED_BY_KEY, REPLACED_FROM_KEY } = await import("@/lib/policies/earlier-schedules");
    const SET_ASIDE_KEYS = [COMING_KEY, REPLACED_BY_KEY, REPLACED_FROM_KEY].map((k) => `'${k}'`).join(",");

    await query(
      `UPDATE policies SET insurer=$1,product_name=$2,policy_number=$3,group_policy_number=$4,policy_type=$5,document_role=$6,
       personal_coverage_confirmed=$7,document_authority=$8,document_authority_label=$9,effective_date=$10,renewal_or_expiry_date=$11,
       page_count=$12,extracted_json=$13::jsonb || CASE WHEN extracted_json ? 'benefitTableReadingStarted' THEN jsonb_build_object('benefitTableReadingStarted', extracted_json->'benefitTableReadingStarted') ELSE '{}'::jsonb END
         || CASE WHEN extracted_json ? 'benefitTableProgress' THEN jsonb_build_object('benefitTableProgress', extracted_json->'benefitTableProgress') ELSE '{}'::jsonb END
         || coalesce((SELECT jsonb_object_agg(k.key,k.value) FROM jsonb_each(CASE WHEN superseded_at IS NOT NULL AND jsonb_typeof(extracted_json)='object' THEN extracted_json ELSE '{}'::jsonb END) k WHERE k.key IN (${SET_ASIDE_KEYS})),'{}'::jsonb),processing_status='indexing',processing_stage='organising',processing_progress=61,
       processing_message='Organising people, coverage and payment evidence…',updated_at=now()
       WHERE id=$14 AND account_id=$15`,
      [
        extraction.insurer, extraction.productName, extraction.policyNumber, extraction.groupPolicyNumber, extraction.policyType, extraction.documentRole,
        extraction.personalCoverageConfirmed, authority.level, authority.label, extraction.startDate || null, extraction.renewalOrExpiryDate || null,
        pages.length, JSON.stringify(holdsCover ? { ...extraction, [HOLDS_COVER_KEY]: true } : extraction), args.policyId, args.accountId,
      ],
    );
    if (evidenceColumnsReady("policies")) {
      await query(`UPDATE policies SET document_date=$3 WHERE id=$1 AND account_id=$2`, [args.policyId, args.accountId, documentDate]);
    }

    // A printed name the household matched to someone by hand (their link is user_declared, so it survives the
    // delete below) is matched to that person again by this read, so their cover is rebuilt instead of dropped.
    const handMatches = await householdNameMatches(args.accountId, args.policyId);
    // Clear generated data before rebuilding. Preserve explicit manual/upload links.
    await query(`DELETE FROM policy_members WHERE policy_id=$1 AND account_id=$2 AND source IN ('ai_name_match','scheme_reference_match','legacy_upload')`, [args.policyId, args.accountId]);
    const isPaymentDocument = PAYMENT_ROLES.has(extraction.documentRole ?? "");
    // Payment papers are never read for cover, except a statement that holds it (above).
    const skipCover = (isPaymentDocument && !holdsCover) || noCover;
    // A policy wording or other terms paper that names nobody stays with the person it was uploaded for, as their terms
    // only: never proof of cover (it holds no personal authority), and Home no longer asks whose it is (coordinator decision,
    // TE2 round 99 #2).
    // Terms only: a wording, summary, guide or rider paper (the roles chat reads as terms, inventory.ts referenceRoles). A
    // brochure, illustration, claim form or welcome letter is no terms paper and is not kept with the person this way (Critic LOW).
    const termsNamingNobody = referenceRoles.has(extraction.documentRole ?? "") && extraction.insuredPeople.length === 0;
    // A bill that prints its patient, who is another member of the family, is that person's and not the one's it was uploaded for.
    const patientIsAnother = extraction.documentRole === "medical_bill" && allNameOthers(extraction.insuredPeople.map((p) => p.name), family, args.familyMemberId);
    if (args.linkUploadMember && !patientIsAnother && (isPaymentDocument || noCover || readInPart || termsNamingNobody || petOnly || (namedNobodyPrinted && !linkedByPrintedName)) && !extraction.personalCoverageConfirmed) {
      const { notExcludedClause } = await import("@/lib/policies/member-exclusions");
      await query(
        `INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence)
         SELECT $1::uuid,$2::uuid,$3::uuid,'upload_hint',0.70 WHERE true${await notExcludedClause("$3::uuid", "$1::uuid", "$2::uuid")}
         ON CONFLICT(policy_id,family_member_id) DO NOTHING`,
        [args.policyId, args.familyMemberId, args.accountId],
      );
    }
    // A personal document's upload-profile link is regenerated below from what
    // this read found (it is only ever a fallback for an unmatched name), so a
    // re-read never leaves a stale one behind. Payment documents keep theirs.
    if (extraction.personalCoverageConfirmed) {
      await query(`DELETE FROM policy_members WHERE policy_id=$1 AND account_id=$2 AND source='upload_hint'`, [args.policyId, args.accountId]);
    }
    await query("DELETE FROM policy_detected_people WHERE policy_id=$1 AND account_id=$2", [args.policyId, args.accountId]);
    await query("DELETE FROM policy_coverages WHERE policy_id=$1 AND account_id=$2", [args.policyId, args.accountId]);
    await query("DELETE FROM policy_reference_coverages WHERE policy_id=$1 AND account_id=$2", [args.policyId, args.accountId]);
    await query("DELETE FROM premium_records WHERE source_document_id=$1 AND account_id=$2", [args.policyId, args.accountId]);

    for (const ref of extraction.referenceCoverages) {
      await query(
        `INSERT INTO policy_reference_coverages(account_id,policy_id,category,product_name,notes,source_page) VALUES($1,$2,$3,$4,$5,$6)`,
        [args.accountId, args.policyId, normalizeCoverageCategory(ref.category || ref.productName || "Other"), ref.productName, ref.notes, ref.sourcePage],
      );
    }

    const detected: { name: string; matchedMemberId: string | null }[] = [];
    // Names the household said are not in its family ("Not in my family"): never linked by upload profile, never flagged.
    const dismissed = await dismissedNameKeys(args.accountId, args.policyId);
    const uploadProfileLinks: string[] = [];
    // A partial match ("Mei Ling" for "Mei Ling Tan") only stands when no
    // other person printed on this document lands on the same profile: two
    // printed Mei Lings are never both folded into one profile.
    const matches = extraction.insuredPeople.map((person) => findFamilyMatchWithKind(person.name, family));
    const hitsPerMember = new Map<string, number>();
    for (const found of matches) if (found) hitsPerMember.set(found.member.id, (hitsPerMember.get(found.member.id) ?? 0) + 1);
    for (const [index, person] of extraction.insuredPeople.entries()) {
      const candidate = matches[index];
      const found = candidate && (candidate.kind === "exact" || hitsPerMember.get(candidate.member.id) === 1) ? candidate : null;
      let match = found?.member ?? null;
      let link: { source: "ai_name_match" | "upload_hint" | "user_declared"; confidence: number } = found?.kind === "partial"
        ? { source: "ai_name_match", confidence: 0.85 }
        : { source: "ai_name_match", confidence: 0.95 };
      // The household's own match wins over the automatic one (a name they moved from one person to another).
      const handMatch = preferHouseholdMatch(person.name, handMatches, family);
      if (handMatch) { match = handMatch; link = { source: "user_declared", confidence: 1.0 }; }
      // The printed name matched no profile, but the person uploaded this
      // document to a profile they chose, and it names exactly ONE insured
      // person: that choice is the link (flagged for review below). With
      // several named people nothing is guessed.
      // Never when the printed name may be someone else in the household: every word of it is one of another member's
      // own (a given name alone, uploaded to one member's profile, when another member carries that given name; TE #561).
      if (!match && args.linkUploadMember && extraction.personalCoverageConfirmed && extraction.insuredPeople.length === 1 && !dismissed.has(nameKey(person.name))
        && !family.some((member) => member.id !== args.familyMemberId && onlyTheirWords(person.name, member))
        // Nor when the insured's name only mentions them ("B/O Mei Tan", "Aiman bin Ahmad Faizal").
        && !namedOnlyThrough(person.name, family.find((member) => member.id === args.familyMemberId))
        // Nor when the document prints that chosen person as its employer, policyholder or payer: the insured is someone else.
        && !insuredIsAnother(evidencePages.map((p) => p.text).join("\n"), person.name, family.find((member) => member.id === args.familyMemberId))) {
        match = family.find((member) => member.id === args.familyMemberId) ?? null;
        if (match) { link = { source: "upload_hint", confidence: 0.70 }; uploadProfileLinks.push(`${person.name} (linked to ${match.display_name}, the profile it was uploaded to)`); }
      }
      await query(
        `INSERT INTO policy_detected_people(account_id,policy_id,detected_name,matched_family_member_id,confidence) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(policy_id,detected_name) DO UPDATE SET matched_family_member_id=EXCLUDED.matched_family_member_id,confidence=EXCLUDED.confidence`,
        [args.accountId, args.policyId, person.name, match?.id ?? null, match ? link.confidence : 0.60],
      );
      detected.push({ name: person.name, matchedMemberId: match?.id ?? null });
      if (match) {
        await syncInsuredPersonToMember({ accountId: args.accountId, sourcePolicyId: args.policyId, familyMemberId: match.id, detectedName: person.name, extraction, link });
      }
    }

    // Evidence for each coverage row: the passage, and whether the insured
    // person's printed name, the amount and the currency are all in it.
    try {
      const printedNames = new Map(detected.filter((d) => d.matchedMemberId).map((d) => [d.matchedMemberId as string, d.name]));
      // Only a completely read native personal schedule with one extracted
      // and matched insured can use the explicit-header evidence fallback.
      // OCR and uncertain page layouts retain their existing verification.
      const singleSchedule = extraction.documentRole === "personal_schedule" && extraction.personalCoverageConfirmed &&
        !!extraction.policyNumber && extraction.insuredPeople.length === 1 && detected.length === 1 && detected[0].matchedMemberId &&
        pages.every(p => p.extractionMethod === "native" && !p.unreadable && !p.notRead && !p.unmappedText && !p.unchecked && !p.partChecked)
        ? { memberId: detected[0].matchedMemberId, name: detected[0].name, contractNumber: extraction.policyNumber } : undefined;
      await annotateCoverageEvidence(args.accountId, args.policyId, evidencePages, printedNames, singleSchedule);
    } catch (error) { console.warn("Coverage evidence could not be written for policy " + args.policyId + ":", error instanceof Error ? error.message : error); }
    const matchedIds = [...new Set(detected.map((d) => d.matchedMemberId).filter((id): id is string => Boolean(id)))];
    const paymentSplit = paymentSplitNote(pages.map((p) => p.text).join("\n"));
    const unnamedPaymentTarget = matchedIds.length === 1 ? matchedIds[0] : (args.linkUploadMember && isPaymentDocument ? args.familyMemberId : null);
    const printedText = pages.map((p) => p.text).join("\n");
    for (const [paymentIndex, payment] of extraction.paymentRecords.filter((p) => p.amount != null && !p.insuredPersonName && premiumPrinted(p.amount, p.currency, printedText)).entries()) {
      if (!extraction.personalCoverageConfirmed && !["premium_receipt", "renewal_statement", "annual_statement"].includes(extraction.documentRole ?? "")) continue;
      const dedupeKey = premiumRecordDedupeKey([
        "payment", paymentIndex, unnamedPaymentTarget, payment.insurer ?? extraction.insurer, payment.productName ?? extraction.productName,
        payment.policyNumber ?? extraction.policyNumber, payment.amount, printedCurrencyCode(payment.currency), payment.frequency,
        payment.paymentDate || null, payment.periodStart || null, payment.periodEnd || null, payment.sourcePage,
      ]);
      await query(
        `INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,payment_date,period_start,period_end,source_document_id,source_page,notes,dedupe_key)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (source_document_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO UPDATE SET
           family_member_id=EXCLUDED.family_member_id, insurer=EXCLUDED.insurer, product_name=EXCLUDED.product_name,
           policy_number=EXCLUDED.policy_number, amount=EXCLUDED.amount, currency=EXCLUDED.currency, frequency=EXCLUDED.frequency,
           payment_date=EXCLUDED.payment_date, period_start=EXCLUDED.period_start, period_end=EXCLUDED.period_end,
           source_page=EXCLUDED.source_page, notes=EXCLUDED.notes`,
        [args.accountId, args.policyId, unnamedPaymentTarget, payment.insurer ?? extraction.insurer, payment.productName ?? extraction.productName,
          payment.policyNumber ?? extraction.policyNumber, payment.amount, printedCurrencyCode(payment.currency), payment.frequency, payment.paymentDate || null,
          payment.periodStart || null, payment.periodEnd || null, args.policyId, payment.sourcePage,
          [payment.notes, matchedIds.length > 1 ? "Shared/aggregate payment across linked insured people" : null].filter(Boolean).join(" · ") || null,
          dedupeKey],
      );
    }
    // A payment document listing several policies, each naming its own person, with no insured people of its own (an
    // "Annual Policy Statement"): each payment whose printed name is one household member is that member's premium, and
    // the document is linked to them (TE2 round 40 #1: three printed premiums were never counted).
    if (isPaymentDocument) {
      const { statementPaymentMembers } = await import("@/lib/policies/statement-payments");
      const { isExcluded, notExcludedClause } = await import("@/lib/policies/member-exclusions");
      const named = statementPaymentMembers({ payments: extraction.paymentRecords.filter((p) => premiumPrinted(p.amount, p.currency, printedText)),
        insuredNames: extraction.insuredPeople.map((p) => p.name), family, printedText, dismissed });
      for (const [index, { payment, member }] of named.entries()) {
        // A member the household removed from this document gets neither the link nor the premium (Critic, PR 987).
        if (await isExcluded(args.accountId, args.policyId, member.id)) continue;
        await query(
          `INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence)
           SELECT $1::uuid,$2::uuid,$3::uuid,'ai_name_match',0.90 WHERE true${await notExcludedClause("$3::uuid", "$1::uuid", "$2::uuid")}
           ON CONFLICT(policy_id,family_member_id) DO NOTHING`,
          [args.policyId, member.id, args.accountId],
        );
        const dedupeKey = premiumRecordDedupeKey([
          "statement_payment", index, member.id, payment.insurer ?? extraction.insurer, payment.productName ?? extraction.productName,
          payment.policyNumber ?? extraction.policyNumber, payment.amount, printedCurrencyCode(payment.currency), payment.frequency,
          payment.paymentDate || null, payment.periodStart || null, payment.periodEnd || null, payment.sourcePage,
        ]);
        await query(
          `INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,payment_date,period_start,period_end,source_document_id,source_page,notes,dedupe_key)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (source_document_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
          [args.accountId, args.policyId, member.id, payment.insurer ?? extraction.insurer, payment.productName ?? extraction.productName,
            payment.policyNumber ?? extraction.policyNumber, payment.amount, printedCurrencyCode(payment.currency), payment.frequency, payment.paymentDate || null,
            payment.periodStart || null, payment.periodEnd || null, args.policyId, payment.sourcePage, payment.notes || null, dedupeKey],
        );
      }
    }
    // A pet policy's premium is read as a personal policy's, for the person it was uploaded for.
    const premiumBasis = premiumBasisFor(extraction, printedText, matchedIds, petOnly);
    if (premiumBasis && extraction.premium.amount != null) {
      const target = matchedIds.length === 1 ? matchedIds[0] : petOnly && args.linkUploadMember ? args.familyMemberId : null;
      // Round 15: the printed total, its MediSave / cash split, and each rider's own premium (printedPremiumTable).
      const table = printedCurrencyCode(extraction.premium.currency) === "SGD" ? printedPremiumTable(printedText, extraction.premium.amount, extraction.productName) : { total: null, split: null, riders: [] };
      if (table.total != null) extraction.premium.amount = table.total;
      for (const rider of table.riders) {
        await query(
          `INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,notes,dedupe_key)
           VALUES($1,$2,$3,$4,$5,$6,$7,'SGD',$8,$9,$10,$11)
           ON CONFLICT (source_document_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO UPDATE SET family_member_id=EXCLUDED.family_member_id, amount=EXCLUDED.amount, notes=EXCLUDED.notes`,
          [args.accountId, args.policyId, target, extraction.insurer, rider.name, extraction.policyNumber, rider.amount, extraction.premium.frequency, args.policyId,
            "Rider premium printed on the schedule of " + (extraction.productName ?? "the policy"), premiumRecordDedupeKey(["rider_premium", target, rider.name, rider.amount])],
        );
      }
      const dedupeKey = premiumRecordDedupeKey([
        "current_premium", target, extraction.insurer, extraction.productName, extraction.policyNumber, extraction.premium.amount,
        printedCurrencyCode(extraction.premium.currency), extraction.premium.frequency,
      ]);
      await query(
        `INSERT INTO premium_records(account_id,policy_id,family_member_id,insurer,product_name,policy_number,amount,currency,frequency,source_document_id,notes,dedupe_key,period_start)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (source_document_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO UPDATE SET
           family_member_id=EXCLUDED.family_member_id, insurer=EXCLUDED.insurer, product_name=EXCLUDED.product_name,
           policy_number=EXCLUDED.policy_number, amount=EXCLUDED.amount, currency=EXCLUDED.currency, frequency=EXCLUDED.frequency,
           notes=EXCLUDED.notes, period_start=EXCLUDED.period_start`,
        [args.accountId, args.policyId, target, extraction.insurer, extraction.productName, extraction.policyNumber, extraction.premium.amount,
          printedCurrencyCode(extraction.premium.currency), extraction.premium.frequency, args.policyId,
          [premiumBasis === "rider" ? RIDER_OWN_PREMIUM_NOTE : premiumBasis === "renewal" ? RENEWAL_PREMIUM_NOTE : target ? "Extracted current premium from personalised policy document" : "Shared/aggregate premium across linked insured people", table.split].filter(Boolean).join(" · "),
          dedupeKey, premiumStartOnRecord(premiumBasis, renewalPremiumStart(printedText, extraction.premium.amount, extraction.premium.currency), new Date(), printedText)],
      );
    }

    // The MediSave and cash portions the notice prints, on every premium
    // record read from it (named or not).
    if (isPaymentDocument && paymentSplit) {
      // Never on a rider's own premium row: the page's MediSave figure is the plan's, and a rider row whose figure happens to
      // be larger would take it as its MediSave part (TE2 on #1334: a "(cash only)" rider).
      await query(`UPDATE premium_records SET notes=concat_ws(' · ',nullif(notes,''),$3::text) WHERE account_id=$1 AND source_document_id=$2
        AND coalesce(notes,'') NOT LIKE 'Rider premium printed on the schedule of %'`,
        [args.accountId, args.policyId, paymentSplit]);
    }
    if (extraction.policyNumber) await settleRiderPremiums(args.accountId, extraction.policyNumber);
    await linkRelatedReferenceDocuments(args.accountId, args.policyId, extraction.groupPolicyNumber);
    await linkLoosePages(args.accountId, args.policyId).catch((error) => console.warn("Loose pages could not be matched:", error instanceof Error ? error.message : error));

    // An amount worked out from a printed share is not one that "could not be checked word for word", and is no reason to
    // flag the document "Some details not used yet" (lib/documents/worked-out-share.ts): the message, the review flag and
    // its reason count only amounts a page should print. The line itself stays unconfirmed, as before.
    const unverifiedPrinted = unverifiedPrintedOf(extraction.insuredPeople.flatMap((p) => p.coverages));
    // An amount printed in an inflation-linked unit (UDIs, UF, UVR, UVA) is printed plainly, just not in money: it stays
    // unconfirmed, but the household is told that, not that it "could not be checked" with a re-read that cannot help
    // (lib/documents/index-unit.ts).
    const indexUnits = extraction.insuredPeople.flatMap((p) => p.coverages).filter((c) => !c.evidenceVerified).map((c) => indexUnitOf(c)).filter((u): u is string => Boolean(u));
    const uncheckable = Math.max(0, unverifiedPrinted - indexUnits.length);
    const unmatched = detected.filter((d) => !d.matchedMemberId && !dismissed.has(nameKey(d.name))).length;
    const unchecked = pages.filter((p) => p.unchecked).map((p) => p.pageNumber), partChecked = pages.filter((p) => p.partChecked).map((p) => p.pageNumber);
    const needsReview = Boolean((extraction.personalCoverageConfirmed && (unmatched > 0 || unverifiedPrinted > 0 || uploadProfileLinks.length > 0)) || namedNobodyPrinted || petOnly || unchecked.length || partChecked.length);
    const reasons = [
      unmatched ? `${unmatched} named insured ${unmatched === 1 ? "person is" : "people are"} not linked to a family profile` : null,
      uploadProfileLinks.length ? `The name on this document does not match a family profile, so it was linked to the profile it was uploaded to: ${uploadProfileLinks.join("; ")}. Check this is the right person` : null,
      unverifiedPrinted ? `${unverifiedPrinted} extracted coverage item${unverifiedPrinted === 1 ? "" : "s"} could not be source-verified` : null,
      unchecked.length ? `${unchecked.length === 1 ? "Page" : "Pages"} ${unchecked.join(", ")} could not be checked against the page image` : null,
      partChecked.length ? `Some amounts on ${partChecked.length === 1 ? "page" : "pages"} ${partChecked.join(", ")} could not be checked against the page image` : null,
      namedNobodyPrinted ? (linkedByPrintedName ? "The people this document was read as covering are not named in it; it was linked to the one family member whose name it prints. Check this is the right person"
        : "The people this document was read as covering are not named in it, so it was kept with the profile it was uploaded to. Check this is the right person") : null,
      petOnly ? "This document insures an animal, not a person, so its cover is not shown as anyone's own. It was kept with the profile it was uploaded to" : null,
    ].filter(Boolean).join("; ");
    await query(`UPDATE policies SET needs_review=$1,review_reason=$2 WHERE id=$3 AND account_id=$4`, [needsReview, reasons || null, args.policyId, args.accountId]);

    const chunks = chunkPages(pages);
    await query("DELETE FROM policy_chunks WHERE policy_id=$1 AND account_id=$2", [args.policyId, args.accountId]);
    // Re-reading a document must not leave the previous read's sentences in the
    // vector index, where they would go on answering questions about pages that
    // no longer exist.
    if (pineconeEnabled()) await deletePolicyPassages({ accountId: args.accountId, policyId: args.policyId })
      .catch((error) => console.warn("Pinecone cleanup failed for policy " + args.policyId + ":", error instanceof Error ? error.message : error));
    await progress(args, "indexing", 69, `Preparing ${chunks.length} search section${chunks.length === 1 ? "" : "s"}…`, "indexing");

    const configuredBatchSize = Number.parseInt(process.env.EMBED_BATCH_SIZE ?? "4", 10);
    const batchSize = Number.isFinite(configuredBatchSize) ? Math.min(Math.max(configuredBatchSize, 1), 12) : 4;
    if (pineconeEnabled()) {
      // Pinecone holds the vectors and does the embedding, so this stores each
      // passage once in Postgres -- still the one source of truth for the text
      // itself -- and sends the same text to Pinecone for semantic search.
      // Indexing is part of the upload the person is already waiting through,
      // never a separate command they have to know about.
      const stored: { chunkId: string; policyId: string; pageStart: number; pageEnd: number; heading: string | null; text: string }[] = [];
      for (const c of chunks) {
        const inserted = await query<{ id: string }>(
          `INSERT INTO policy_chunks(account_id,family_member_id,policy_id,page_start,page_end,heading,text)
           VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [args.accountId, args.familyMemberId, args.policyId, c.pageStart, c.pageEnd, c.heading, c.text],
        );
        const chunkId = inserted.rows[0]?.id;
        if (chunkId) stored.push({ chunkId, policyId: args.policyId, pageStart: c.pageStart, pageEnd: c.pageEnd, heading: c.heading, text: c.text });
      }
      try {
        await indexPolicyPassages({
          accountId: args.accountId, policyId: args.policyId, passages: stored,
          report: (indexed, total) => { void progress(args, "indexing", 70 + (indexed / Math.max(total, 1)) * 24,
            `Building semantic search index ${indexed} of ${total}…`, "indexing"); },
        });
      } catch (error) {
        // Semantic search improves on keyword search; it is not a precondition
        // for it. Every passage is already stored and findable, so record the
        // gap where the person can see it and let the upload finish.
        const detail = error instanceof Error ? error.message : "Unknown indexing error";
        console.warn("Pinecone indexing failed for policy " + args.policyId + ":", detail);
        await query(
          `UPDATE policies SET needs_review=true,
             review_reason=coalesce(nullif(review_reason,''),'') ||
               CASE WHEN coalesce(review_reason,'')='' THEN '' ELSE '; ' END ||
               'Semantic search could not be built for this document, so questions about it rely on keyword matching until it is re-analysed'
           WHERE id=$1 AND account_id=$2`,
          [args.policyId, args.accountId],
        ).catch(() => { /* Never let the note itself fail the upload. */ });
      }
    } else {
      // No vector database configured: the passages are still stored and still
      // findable by keyword, which is a worse answer, never a missing one.
      await progress(args, "indexing", 80, `Saving ${chunks.length} searchable section${chunks.length === 1 ? "" : "s"}…`, "indexing");
      for (const c of chunks)
        await query(
          `INSERT INTO policy_chunks(account_id,family_member_id,policy_id,page_start,page_end,heading,text) VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [args.accountId, args.familyMemberId, args.policyId, c.pageStart, c.pageEnd, c.heading, c.text],
        );
    }

    // Read the benefit rules now, once, while the user already expects to wait.
    // Every later question is then answered from the stored table without
    // reading this document again. A failure here leaves the document fully
    // usable: questions fall back to reading it at question time.
    // The benefit summary the finished document shows ("Ready. 4 benefit rules
    // read…"). Kept here because later progress messages overwrite the column.
    let benefitSummary: string | null = null;
    let benefitRulesFailed = false;
    // A renewal notice, premium receipt or annual statement states what is
    // PAID ("Less: MediSave deduction", "Total cash payable"), not what the
    // plan pays: its lines are premium records (above), never benefits.
    // Round 10: nor do letters, claim decisions, bills, screenshots or notes.
    if (skipCover) {
      const { replaceBenefitCatalog } = await import("@/lib/policies/benefit-catalog");
      await replaceBenefitCatalog(args.accountId, args.policyId, []).catch(() => undefined);
    } else try {
      await progress(args, "benefits", 82, "Reading the benefit rules page by page. This is the slow part, and it only happens once…", "indexing");
      const { catalogueDocument } = await import("@/lib/policies/catalog-builder");
      const stored = await catalogueDocument({
        accountId: args.accountId, policyId: args.policyId, productName: extraction.productName ?? null,
        pages: evidencePages,
        products: extraction.productsMentioned ?? [],
        report: (page, total) => { void progress(args, "benefits", 82 + Math.round((page / Math.max(1, total)) * 14),
          "Reading the benefit rules — page " + page + " of " + total + "…", "indexing"); },
      });
      const attention = await query<{ count: number }>(
        `SELECT count(*)::int AS count FROM policy_benefits WHERE account_id=$1 AND policy_id=$2 AND (formula_kind='none' OR (basis_inferred AND reviewed_at IS NULL))`,
        [args.accountId, args.policyId]).then(r => Number(r.rows[0]?.count ?? 0)).catch(() => 0);
      benefitSummary = stored + " benefit rule" + (stored === 1 ? "" : "s") + " read from this document"
        + (attention ? "; " + attention + " to confirm on the Benefits page" : "") + ".";
      await progress(args, "benefits", 96, benefitSummary, "indexing");
      // The other half of the contract. The benefit pass answers "how much";
      // this answers "unless" -- the exclusions, waiting periods, survival
      // periods and caps that live in prose and that a table parser walks
      // straight past. Read here, once, for the same reason.
      try {
        await progress(args, "conditions", 96, "Reading the exclusions and waiting periods…", "indexing");
        const { catalogueConditions } = await import("@/lib/policies/condition-catalog");
        const conditions = await catalogueConditions({
          accountId: args.accountId, policyId: args.policyId, productName: extraction.productName ?? null,
          pages: pages.map(page => ({ page_number: page.pageNumber, text: page.text })),
          report: (page, total) => { void progress(args, "conditions", 96,
            "Reading the exclusions and waiting periods — page " + page + " of " + total + "…", "indexing"); },
        });
        await progress(args, "conditions", 98, conditions + " policy condition" + (conditions === 1 ? "" : "s")
          + " read from this document.", "indexing");
      } catch { /* A document whose conditions cannot be read keeps its benefits. */ }
    } catch (error) {
      // Swallowing this silently told the person "Analysis complete" while the
      // document had in fact been read for nothing: every later question then
      // fell back to the slow path with no explanation. Record it so it shows
      // up as a document needing attention, and carry on — the document itself
      // is still fully usable.
      await query(
        `UPDATE policies SET needs_review=true,
           review_reason=coalesce(nullif(review_reason,''),'') ||
             CASE WHEN coalesce(review_reason,'')='' THEN '' ELSE '; ' END ||
             'DearPolicy could not finish reading this document''s benefit rules, so its amounts are not on the Benefits page yet'
         WHERE id=$1 AND account_id=$2`,
        [args.policyId, args.accountId],
      ).catch(() => { /* Never let the note itself fail the upload. */ });
      benefitRulesFailed = true;
      const { BENEFIT_READ_FAILURE_KEY, noteReadFailure } = await import("@/lib/policies/read-failures");
      await noteReadFailure(args.accountId, args.policyId, BENEFIT_READ_FAILURE_KEY, error);
      console.warn("Benefit cataloguing failed for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
    }

    // Round 5: each linked person's column of a multi-column table (plan
    // tier / person class), and a hospital plan's Portfolio cover from its
    // policy-year limit when the reading left none that can be shown.
    try {
      const { applyMemberTiers } = await import("@/lib/policies/member-tiers");
      await applyMemberTiers({
        accountId: args.accountId, policyId: args.policyId, text: pages.map((p) => p.text).join("\n"),
        people: detected.filter((d) => d.matchedMemberId).map((d) => ({ name: d.name, memberId: d.matchedMemberId as string,
          relationshipHint: extraction.insuredPeople.find((p) => p.name === d.name)?.relationshipHint ?? null })),
        policyType: extraction.policyType ?? null, productName: extraction.productName ?? null,
        personalCoverageConfirmed: extraction.personalCoverageConfirmed,
      });
    } catch (error) { console.warn("Member tiers could not be written for policy " + args.policyId + ":", error instanceof Error ? error.message : error); }
    await progress(args, "finalising", 97, "Final checks and portfolio update…", "indexing");
    // Read without its cover reading: the stored reason says "it will try again" only when a retry is really scheduled
    // (the last automatic retry, or one that could not be scheduled, says to use Read again instead).
    const retryScheduled = readInPart ? await scheduleDeferredRead(args) : false;
    await query(
      `UPDATE policies SET processing_status='ready',processing_stage='complete',processing_progress=100,
       processing_message=$3,
       processing_error=NULL,processing_completed_at=now(),updated_at=now()
       WHERE id=$1 AND account_id=$2`,
      // V1.1: the household sees that the document is ready and, when some
      // pages could not be read, what is unavailable -- not counts of
      // internal rules or tasks to confirm them (benefitSummary stays in
      // the progress history above for operators).
      // A document whose cover reading did not finish keeps its page notes after that lead (a page not read, pages not
      // checked, pages turned), so what is missing from it is still said (TE and Critic #323: the lead replaced them all).
      [args.policyId, args.accountId, readInPart
        ? withPageNotes(retryScheduled ? DOCUMENT_READ_IN_PART_MESSAGE : DOCUMENT_READ_IN_PART_FINAL_MESSAGE, [uncheckedPagesNote(pages.filter((p) => p.unchecked).map((p) => p.pageNumber), pages.filter((p) => p.partChecked).map((p) => p.pageNumber)), unreadableNote, readyNote(extraction, pages, messyNotes)])
        : [uncheckedPagesNote(pages.filter((p) => p.unchecked).map((p) => p.pageNumber), pages.filter((p) => p.partChecked).map((p) => p.pageNumber)) ?? (extraction.personalCoverageConfirmed && unverifiedPrinted
        ? ["Read in part.", uncheckable ? `${uncheckable} cover amount${uncheckable === 1 ? "" : "s"} could not be checked word for word against the document's pages, so ${uncheckable === 1 ? "it is" : "they are"} not shown as confirmed.` : null, indexUnits.length ? indexUnitSentence(indexUnits.length, indexUnits) : null].filter(Boolean).join(" ") : "Ready."), unreadableNote, readyNote(extraction, pages, messyNotes)].filter(Boolean).join(" ")],
    );
    if (readInPart) {
      await query(
        `UPDATE policies SET needs_review=true,review_reason=concat_ws('; ',nullif(review_reason,''),$3::text) WHERE id=$1 AND account_id=$2`,
        [args.policyId, args.accountId, retryScheduled ? "DearPolicy has not finished reading who this document covers and its cover amounts; it will try again automatically"
          : "DearPolicy could not finish reading who this document covers and its cover amounts; use Read again to try once more"],
      ).catch(() => undefined);
    }
    // Which kinds of problem this reading had, as codes and never what the document says (lib/reading-quality; never throws).
    await saveReportCard(args.accountId, args.policyId, () => readCard({ format: sniffed.format, pages, dropped, documentRole: extraction.documentRole, readInPart, listShortened: messyNotes.includes(LONG_LIST_NOTE),
      amountsNotConfirmed: extraction.personalCoverageConfirmed ? unverifiedPrinted : 0, peopleNotMatched: extraction.personalCoverageConfirmed ? unmatched : 0, namedNobodyPrinted }));
    if (benefitRulesFailed) await addReadingProblems(args.accountId, args.policyId, ["benefits_not_read"]);
    // The Coverage Ledger gains this document's rows the moment it is ready,
    // so the next payout question is a lookup rather than a read.
    try {
      // No status argument here: the document was already marked 'ready' just
      // above, and this progress() call previously passed "indexing" as the
      // status override, which flipped processing_status back from 'ready' to
      // 'indexing' -- and nothing after this step ever set it back. The Coverage
      // Ledger read (a background enhancement) would then leave every
      // successfully-processed document stuck showing as "processing" in the
      // UI forever, even though the analysis and the ledger rows were both
      // already done. Omitting the status here leaves it at 'ready' via the
      // COALESCE in progress().
      // The document is already 'ready' with its final stage and message
      // ("Ready. N benefit rules read…"); a progress() write here used to
      // leave it at stage 'finalising', 98% and "Reading the document into
      // your coverage ledger…" for good. Only keep the job lease alive.
      if (args.jobHeartbeat) await args.jobHeartbeat().catch(() => undefined);
      // With DEARPOLICY_BENEFIT_TABLE on (and its tables applied), the document is read once into the benefit table
      // instead, and the old ledger rows and seeded defaults are not made. Switched off, nothing below changes.
      const benefitTable = await import("@/lib/benefit-table/app");
      if (await benefitTable.benefitTableLive(args.accountId)) {
        if (!skipCover) await benefitTable.readIntoBenefitTable(args.accountId, args.policyId, { deadline: (await import("@/lib/jobs/function-time")).functionDeadline(startedAt), retry: benefitTable.tableReadingRetry(args) }).catch((error) => {
          console.warn("Benefit table reading failed for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
        });
      } else {
        const { readDocumentIntoLedger } = await import("@/lib/ledger/extract");
        // A payment document states premiums, not cover: nothing to read into the ledger.
        if (!skipCover) await readDocumentIntoLedger({ accountId: args.accountId, policyId: args.policyId }).catch((error) => {
          console.warn("Ledger reading failed for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
        });
        const { seedLedger } = await import("@/lib/ledger/store");
        await seedLedger(args.accountId);
        // Rows seeded from the benefit catalogue get the same evidence columns
        // (and inherit any conflict) as the rows they came from.
        await annotateLedgerEvidence(args.accountId, args.policyId);
        await markConflicts(args.accountId, args.policyId);
      }
    } catch (error) {
      console.warn("Coverage ledger update failed for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
    }
    // Round 10: the same schedule uploaded twice (a photo and a PDF), or last
    // year's schedule of the same policy, is not a second policy.
    await settleSameSchedule(args, extraction, pages).catch((error) => {
      console.warn("Duplicate check failed for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
    });
    const { bringInComing } = await import("@/lib/policies/coming-schedules");
    await bringInComing(args.accountId, settleStoredSchedule).catch((error) => {
      console.warn("Coming schedules not checked for policy " + args.policyId + ":", error instanceof Error ? error.message : error);
    });
    // Checkpoint 14i: "Policy ingest/extraction" was named as a required
    // telemetry call site (scripts/launch-check.ts's privacy_safe_
    // observability capability) -- processPolicy() is the SINGLE entry
    // point for OCR, extraction AND embeddings/indexing on a policy
    // document (see this function's own doc comment above), so one event
    // at its real success/failure boundary genuinely covers all three,
    // the same "one call = one event" convention every other Checkpoint
    // 14b/14i call site uses. Fire-and-forget, never awaited.
    void recordEvent({
      name: "rag.policy_ingest.completed",
      correlationId: resolveCorrelationId(undefined),
      status: "success",
      householdRef: pseudonymizeId(args.accountId),
      resourceRef: pseudonymizeId(args.policyId),
      extra: { pages: pages.length, chunks: chunks.length, needsReview, pineconeEnabled: pineconeEnabled() },
    });
    return { pages: pages.length, chunks: chunks.length, extraction, detectedPeople: detected, needsReview };
  } catch (error) {
    // Waiting for Baidu (background reading): not a failure. The job runner puts this job back in the queue.
    if (error instanceof JobDeferral) throw error;
    // Deleted while being read: nothing is recorded on the deleted document and nothing is retried or scheduled.
    // A failure after the deletion (a reading service failing mid-step) counts the same.
    if (error instanceof DocumentDeletedWhileReadingError) throw error;
    if (!await stillOnFile(args).catch(() => true)) throw new DocumentDeletedWhileReadingError();
    // policies.processing_error is household-readable (RLS SELECT): store the
    // fixed message only; the raw error goes to the service-only diagnostics
    // table (lib/diagnostics/processing-failures.ts).
    await recordProcessingFailure({ accountId: args.accountId, resourceType: "policy_document", resourceId: args.policyId, failureCode: "PROCESSING_FAILED", error });
    // V1.1: a temporary failure (provider timeout, rate limit, network) with
    // job attempts left is retried automatically by the durable queue
    // (lib/jobs/pipeline-worker.ts classifyPipelineError, bounded by
    // background_jobs.max_attempts). The household sees that reading
    // continues -- not a failure, and nothing to click. Every stage replaces
    // its own output, and model readings are cached by content, so the retry
    // neither duplicates facts nor pays for work already done.
    const willRetry = !(error instanceof UserActionableProcessingError)
      && classifyPipelineError(error) === "transient"
      && !!args.attempt && args.attempt.number < args.attempt.max;
    if (willRetry) {
      await query(
        `UPDATE policies SET processing_status='queued',processing_stage='retrying',processing_message=$1,processing_error=NULL,updated_at=now() WHERE id=$2 AND account_id=$3`,
        [DOCUMENT_READING_RETRY_MESSAGE, args.policyId, args.accountId],
      ).catch(() => undefined);
      void recordErrorEvent({ name: "rag.policy_ingest.retrying", correlationId: resolveCorrelationId(undefined), householdRef: pseudonymizeId(args.accountId), resourceRef: pseudonymizeId(args.policyId), error });
      throw error;
    }
    // A reason the person can act on (missing/wrong PDF password) is stored
    // verbatim so the UI can say what to do; every other failure keeps the
    // fixed message and its raw detail stays in the diagnostics table.
    // Round 5: a reading service that is still failing after the job's own
    // attempts is not an unreadable document. One later re-read is scheduled
    // and the household is told reading will continue.
    if (error instanceof TemporaryProcessingError && await scheduleDeferredRead(args)) {
      await query(
        `UPDATE policies SET processing_status='queued',processing_stage='retry_scheduled',processing_message=$1,processing_error=NULL,updated_at=now() WHERE id=$2 AND account_id=$3`,
        [DOCUMENT_READING_SERVICE_MESSAGE, args.policyId, args.accountId],
      ).catch(() => undefined);
      void recordErrorEvent({ name: "rag.policy_ingest.retry_scheduled", correlationId: resolveCorrelationId(undefined), householdRef: pseudonymizeId(args.accountId), resourceRef: pseudonymizeId(args.policyId), error });
      throw error;
    }
    // A household's monthly limit (or the provider's quota) stopped reading: a fixed reason that says so, not
    // "could not finish reading", whose advice (read again now, or upload a clearer copy) cannot help.
    const userReason = error instanceof UserActionableProcessingError && USER_ACTIONABLE_PROCESSING_ERRORS.has(error.message) ? error.message
      : error instanceof TemporaryProcessingError ? DOCUMENT_READING_SERVICE_MESSAGE : quotaStopReason(error) ?? DOCUMENT_READING_FAILED_MESSAGE;
    await query(
      `UPDATE policies SET processing_status='failed',processing_stage='failed',processing_message='Analysis stopped',processing_error=$1,
       processing_completed_at=now(),updated_at=now() WHERE id=$2 AND account_id=$3`,
      [userReason ?? POLICY_PROCESSING_FAILED_MESSAGE, args.policyId, args.accountId],
    ).catch(() => undefined);
    await saveReportCard(args.accountId, args.policyId, () => failedCard(format, userReason ?? POLICY_PROCESSING_FAILED_MESSAGE));
    void recordErrorEvent({
      name: "rag.policy_ingest.failed",
      correlationId: resolveCorrelationId(undefined),
      householdRef: pseudonymizeId(args.accountId),
      resourceRef: pseudonymizeId(args.policyId),
      error,
    });
    throw error;
  }
}

/** The reading's per-step progress update (used by tests). */
export const recordReadingProgress = progress;
/** The single later re-read's scheduler (used by tests). */
export const scheduleDeferredReadForTest = scheduleDeferredRead;
