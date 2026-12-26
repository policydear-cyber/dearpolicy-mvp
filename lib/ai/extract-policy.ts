import { z } from "zod";
import { SHORT_FAMILY_CHARS, familyPages } from "@/lib/documents/family-pages";
import { TruncatedModelOutput, structuredCompletion } from "./llm";
import type { PdfPage } from "@/lib/documents/pdf";
import { UNTRUSTED_DOCUMENT_NOTICE, cachedReading, delimitDocument, readingModelIdentity } from "@/lib/documents/evidence";
import { brochureTitle, brochureTitled, deterministicDocumentRole, personalDocumentTitle } from "@/lib/documents/intelligence";
import { correspondenceRole } from "@/lib/documents/messy";
import { letterheadInsurer } from "@/lib/documents/fact-check";

const CoverageSchema = z.object({
  category: z.string(),
  productName: z.string().nullable(),
  policyNumber: z.string().nullable(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
  notes: z.string().nullable(),
  sourcePage: z.number().int().nullable(),
  evidenceText: z.string().nullable(),
  evidenceVerified: z.boolean().optional().default(false),
});

const InsuredPersonSchema = z.object({
  name: z.string(),
  relationshipHint: z.string().nullable(),
  coverages: z.array(CoverageSchema),
});

const PaymentRecordSchema = z.object({
  insuredPersonName: z.string().nullable(), insurer: z.string().nullable(), productName: z.string().nullable(), policyNumber: z.string().nullable(),
  amount: z.number().nullable(), currency: z.string().nullable(), frequency: z.string().nullable(), paymentDate: z.string().nullable(), periodStart: z.string().nullable(), periodEnd: z.string().nullable(),
  sourcePage: z.number().int().nullable(), notes: z.string().nullable(), evidenceText: z.string().nullable(),
});

const ReferenceCoverageSchema = z.object({
  category: z.string(), productName: z.string().nullable(), notes: z.string().nullable(), sourcePage: z.number().int().nullable(),
});

export const PolicyExtractionSchema = z.object({
  documentType: z.string().nullable(),
  documentRole: z.enum(["personal_schedule","certificate","endorsement","policy_wording","product_summary","benefit_guide","brochure","rider","policy_illustration","premium_receipt","renewal_statement","annual_statement","claim_receipt","claim_form","welcome_letter","insurer_letter","claim_decision","medical_bill","app_screenshot","personal_notes","other"]).nullable(),
  documentNotes: z.array(z.string()),
  insurer: z.string().nullable(), productName: z.string().nullable(), productsMentioned: z.array(z.string()), policyNumber: z.string().nullable(), groupPolicyNumber: z.string().nullable(), policyType: z.string().nullable(), policyholder: z.string().nullable(),
  personalCoverageConfirmed: z.boolean(), startDate: z.string().nullable(), renewalOrExpiryDate: z.string().nullable(),
  insuredPeople: z.array(InsuredPersonSchema),
  referenceCoverages: z.array(ReferenceCoverageSchema),
  premium: z.object({ amount: z.number().nullable(), currency: z.string().nullable(), frequency: z.string().nullable() }),
  paymentRecords: z.array(PaymentRecordSchema),
  keyExclusions: z.array(z.string()), waitingPeriods: z.array(z.string()), deductiblesAndCoinsurance: z.array(z.string()), riders: z.array(z.string()),
});

export type PolicyExtraction = z.infer<typeof PolicyExtractionSchema>;
/** The policy-extraction reply's output bound (it had none: an unbounded request). Room for a multi-person schedule: thirty
 * people with a cover and a payment each are about 20,000 characters, 6,000 tokens, which the bound of 6,000 cut short
 * (Critic, 25 Dec). */
export const POLICY_EXTRACTION_MAX_OUTPUT_TOKENS = 10_000;

const REFERENCE_ROLE_PATTERNS: Array<{ role: NonNullable<PolicyExtraction["documentRole"]>; test: (text: string) => boolean }> = [
  { role: "product_summary", test: (text) => /product summar(?:y|ies)/i.test(text) && /refer to (?:your )?certificate of insurance/i.test(text) },
  { role: "benefit_guide", test: (text) => /certificate of insurance\s*part\s*2|part\s*2\s*[:\-]?\s*(?:highlights|benefit)|highlights of cover/i.test(text) },
  { role: "benefit_guide", test: (text) => /benefit summary/i.test(text) && /(?:part\s*1|certificate|specific policy|sum insured)/i.test(text) },
  // A brochure titled as one near its top is a brochure, though it points to "the policy wording for the full terms and
  // conditions" (TE2 round 140 #1: "Product Brochure - Bloom Maternity Plan" was filed as the wording). Only a title: the
  // word anywhere in the text ("see the product brochure") skipped the reader for a person's own schedule (Critic on PR 1343).
  { role: "brochure", test: (text) => brochureTitled(text) },
  { role: "policy_wording", test: (text) => /policy wording|terms and conditions/i.test(text) && !/particulars of insured|certificate of insurance|policy schedule/i.test(text) },
];

function firstPagesText(pages: PdfPage[], count = 8) {
  return pages.slice(0, count).map((p) => p.text).join("\n");
}

/**
 * High-confidence generic/reference classification. When this fires DearPolicy
 * deliberately skips Qwen. Long generic booklets do not need a generative model
 * to decide who is insured, and avoiding that call makes ingestion faster and
 * much more stable on 8 GB GPUs.
 */
export function detectHighConfidenceReferenceRole(pages: PdfPage[]) {
  const text = firstPagesText(pages, 8);
  // Do not short-circuit a combined Part 1 + Part 2 certificate. It needs the
  // personal extraction path for ownership even though later pages also
  // contain generic benefit wording.
  if (/certificate of (?:group )?insurance/i.test(text) && /particulars of insured|insured person(?:'s)? name|name of insured/i.test(text) && /sum insured|sum assured|effective date/i.test(text)) return null;
  // A renewal certificate or policy contract naming its insured is personal.
  if (personalDocumentTitle(firstPagesText(pages, 2))) return null;
  // Round 10: a letter, claim decision or bill that mentions the policy wording is not the wording.
  if (correspondenceRole(pages)) return null;
  for (const candidate of REFERENCE_ROLE_PATTERNS) if (candidate.test(text)) return candidate.role;
  return null;
}

/** The insurer as the document itself prints it, never guessed from a list of names: the letterhead (a line near the top
 * that names an insurer, lib/documents/fact-check.ts letterheadInsurer), or else an "Issued by" / "Underwritten by" /
 * "Insurer:" line. A name found anywhere else in the text (a regulator, an assistance service, a reinsurer) is not the
 * insurer; none printed is null (TE2 round 50 #1: a fixed list of eight insurers filed any wording that mentioned the
 * "Prudential Regulation Authority" under Prudential and named no other insurer). */
const ISSUER_LINE = /^\s*(?:(?:(?:this\s+(?:policy|plan|document)\s+is\s+)?(?:issued|underwritten)\s+by)\s*[:\-\u2013]?|insurer\s*[:\-\u2013])\s+(.{3,70}?)\s*[.,;]?\s*$/i;
/** A company's name, never a sentence or a title: 1 to 8 words, each capitalised (or a joining word), that name an insurer
 * ("Insurance", "Takaful", "Mutual") or end in a company suffix ("Ltd", "Berhad", "plc"). A defined term ("Insurer means
 * the company named in the Schedule"), a reference ("see page 4", "Not applicable") or a document title ("Group Life
 * Insurance Certificate") is not (Critic, PR 1040). */
const INSURER_WORD = /\b(?:insurance|insurans|assurance|life|general|mutual|takaful|insurers?|underwriters?|reinsurance|health\s+fund|friendly\s+society)\b/i;
const COMPANY_SUFFIX = /\b(?:ltd|limited|plc|berhad|bhd|inc|incorporated|pte|llc|sa|se|ag|nv|co|company|corporation|corp)\.?$/i;
const TITLE_WORD = /\b(?:certificate|schedule|summary|wording|benefits?|guide|policy|plan|cover|coverage|terms|conditions|contract|endorsement|notice|statement|brochure|booklet|document|page|section|means|shall|see)\b/i;
const LAST_WORD = /^(?:insurance|insurans|assurance|life|general|mutual|takaful|insurers?|underwriters?|underwriting|reinsurance|society|fund)\.?$/i;
const GENERIC_WORD = /^(?:life|insurance|insurans|assurance|general|term|whole|health|group|mutual|takaful|medical|travel|motor|home|reinsurance|underwriting|underwriters?|insurers?|society|fund|friendly)$/i;
const OTHER_PARTY = /\b(?:policy\s*holder|policyholder|employer|employee|broker|brokers|brokerage|agency|agent|distribut\w*|administ\w*|tpa|hospital|clinic|medical\s+cent(?:re|er)|invoice|receipt|quotation|quote|bank|trading|logistics|consult\w*)\b/i;
const INTERMEDIARY = /\b(?:brokers?|brokerage|broking|agency|agencies|agents?|advis[eo]rs?|advisory|consultants?|consulting|consultancy|intermediar(?:y|ies)|tpa|third\s+party\s+administrators?|administrators?)\b/i;
const JOIN_WORD = /^(?:of|and|de|du|la|le|&|the|for)$/i;
export function insurerName(value: string): string | null {
  // A leading "The" and a trailing company number ("(Company No. 12345-X)", "(199701234567)") are not part of the name
  // (TE2, PR 1040); "of <place>" after a company word ("... Insurance Company of Canada") is read without the place.
  const v = value.trim().replace(/[.,;:]+$/, "").replace(/\s*\((?:company\s+|co\.?\s*|reg(?:istration|\.)?\s*)?(?:no\.?\s*)?[\d][\d\s-]*[a-z]?\)$/i, "").replace(/^[Tt]he\s+(?=[A-Z])/, "");
  const core = v.replace(/\s+of\s+[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?$/, (m) => COMPANY_SUFFIX.test(v.slice(0, v.length - m.length).split(/\s+/).pop() ?? "") ? "" : m);
  const words = core.split(/\s+/);
  if (words.length < 1 || words.length > 8 || TITLE_WORD.test(v) || /^(?:the|not|n\/a|none|nil|see|tba|tbc)\b/i.test(v)) return null;
  // An intermediary is never the insurer, whatever insurer word its own name holds ("... Insurance Brokers Pte Ltd").
  if (INTERMEDIARY.test(v)) return null;
  if (v.includes(":") || !words.every((w) => JOIN_WORD.test(w) || /^[A-Z0-9(&]/.test(w) || COMPANY_SUFFIX.test(w))) return null;
  // The name ends as a name ends: an insurer word or a company suffix ("... Insurance", "... Berhad"), never "Table",
  // "Form" or "Quotation"; and holds a word of its own, so "Life Insurance" or "Term Life Assurance" alone is a kind of
  // cover, not an insurer (Critic, PR 1040).
  const last = words[words.length - 1];
  if (!LAST_WORD.test(last) && !COMPANY_SUFFIX.test(last)) return null;
  if (!words.some((w) => !GENERIC_WORD.test(w.replace(/[().,]/g, "")) && !JOIN_WORD.test(w) && !COMPANY_SUFFIX.test(w))) return null;
  return INSURER_WORD.test(core) || COMPANY_SUFFIX.test(core) ? v : null;
}
const issuer = (line: string) => { const m = line.match(ISSUER_LINE); return m ? insurerName(m[1]) : null; };
export function printedInsurer(pages: PdfPage[]): string | null {
  const head = letterheadInsurer(pages);
  if (head) { const name = issuer(head) ?? insurerName(head); if (name) return name; }
  for (const page of pages) for (const line of page.text.split("\n")) { const name = issuer(line); if (name) return name; }
  // A company name among the first lines that the letterhead rule missed ("Insurans") is the insurer when it holds an
  // insurer word and nothing near the top names another party's role as a heading or label ("Policyholder", "Tax Invoice").
  // A name with no insurer word ("AIA Singapore Private Limited") is never taken from the page alone: an employer, broker or
  // hospital prints the same suffix, repeats and registration numbers, so it is left to the full reading or an "Issued by"
  // line. None is safe here; a wrong insurer is not (Critic, PR 1040).
  const top = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 12);
  if (top.some((l) => OTHER_PARTY.test(l) && (l.split(/\s+/).length <= 5 || new RegExp(`^\\s*(?:the\\s+|name\\s+of\\s+(?:the\\s+)?)?${OTHER_PARTY.source}(?:\\s+(?:name|details))?\\s*[:\\-\u2013]`, "i").test(l)))) return null;
  for (const line of top) {
    const name = insurerName(line);
    if (name && INSURER_WORD.test(name) && COMPANY_SUFFIX.test(name.replace(/\s+of\s+[A-Z][A-Za-z ]+$/, "")) && !OTHER_PARTY.test(name)) return name;
  }
  return null;
}

function inferProducts(text: string) {
  const products: Array<[RegExp, string]> = [
    [/group term life/i, "Group Term Life"],
    [/group personal accident/i, "Group Personal Accident"],
    [/living care plus/i, "Living Care Plus"],
    [/\bliving care\b/i, "Living Care"],
    [/disability income/i, "Disability Income"],
    [/outpatient medicare/i, "Outpatient Medicare"],
    [/hospital(?:isation|ization)/i, "Hospitalisation"],
  ];
  return products.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
}

function groupPolicyNumber(text: string) {
  return text.match(/group\s+policy\s+(?:no\.?|number)\s*[:#-]?\s*([A-Z0-9-]{4,})/i)?.[1] ?? null;
}


/** A group scheme's own title, as its first page prints it on a line of its own ("<Scheme name> Group Insurance", "...
 * Group Insurance Scheme"), for any employer or insurer. Null when there is none: no product name is guessed. */
function inferProductName(text: string) {
  const title = text.split("\n").slice(0, 15).map((l) => l.trim().replace(/\s+/g, " "))
    .find((l) => l.length <= 80 && /^[A-Za-z0-9][A-Za-z0-9&'.,() -]*\bgroup\s+insurance(?:\s+scheme)?$/i.test(l)
      // A heading about the scheme ("Certificate of Group Insurance", "Important notice about your Group Insurance") is not its
      // name (Critic R226).
      && !/^(?:certificate|important|notice|summary|about|your|the|this|schedule|welcome|guide|claims?|how)\b/i.test(l)
      && !/\b(?:of|your|about|to|for)\s+(?:the\s+)?group\s+insurance/i.test(l));
  return title ?? null;
}

/** Round 5: what plain code can read when the reading service failed on a
 * document whose text layer is readable -- its role by the document's own
 * wording, insurer, product and printed policy number. It names no people and
 * confirms no cover (only the model reading does that, on a later retry), so
 * nothing personal is guessed. */
export function buildCodeOnlyExtraction(pages: PdfPage[]): PolicyExtraction {
  const text = pages.map((p) => p.text).join("\n");
  const role = deterministicDocumentRole(pages, null);
  const policyNumber = text.match(/\bpolicy\s+(?:no\.?|number)\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{4,})/i)?.[1] ?? null;
  return PolicyExtractionSchema.parse({
    documentType: role ? role.replace(/_/g, " ") : "Document",
    documentRole: role,
    documentNotes: ["DearPolicy read this document's text and tables with plain code because its reading service was unavailable. Who it covers and the cover amounts are read when it tries again."],
    insurer: printedInsurer(pages),
    productName: inferProductName(text),
    productsMentioned: inferProducts(text),
    policyNumber,
    groupPolicyNumber: groupPolicyNumber(text),
    policyType: null,
    policyholder: null,
    personalCoverageConfirmed: false,
    startDate: null,
    renewalOrExpiryDate: null,
    insuredPeople: [],
    referenceCoverages: [],
    premium: { amount: null, currency: null, frequency: null },
    paymentRecords: [],
    keyExclusions: [],
    waitingPeriods: [],
    deductiblesAndCoinsurance: [],
    riders: [],
  });
}

/** The plan a brochure names in its own title line: "Product Brochure - Bloom Maternity Plan", "Bloom Maternity Plan
 * Brochure" or "Bloom Maternity Plan: Product Brochure" (TE2 round 140 #1: the card was titled from the file name). */
export function brochureProductName(text: string): string | null {
  return brochureTitle(text)?.name ?? null;
}

export function buildDeterministicReferenceExtraction(pages: PdfPage[], role: NonNullable<PolicyExtraction["documentRole"]>): PolicyExtraction {
  const text = pages.map((p) => p.text).join("\n");
  const productName = inferProductName(text) ?? (role === "brochure" ? brochureProductName(text) : null);
  return PolicyExtractionSchema.parse({
    documentType: role === "product_summary" ? "Product Summary" : role === "benefit_guide" ? "Benefit Summary / Guide" : role === "policy_wording" ? "Policy Wording" : role === "brochure" ? "Product Brochure" : "Reference Document",
    documentRole: role,
    documentNotes: ["DearPolicy classified this as a generic reference document without using the local chat model.", "Generic reference documents do not establish personal policy ownership."],
    insurer: printedInsurer(pages),
    productName,
    productsMentioned: inferProducts(text),
    policyNumber: null,
    groupPolicyNumber: groupPolicyNumber(text),
    policyType: null,
    policyholder: null,
    personalCoverageConfirmed: false,
    startDate: null,
    renewalOrExpiryDate: null,
    insuredPeople: [],
    referenceCoverages: [],
    premium: { amount: null, currency: null, frequency: null },
    paymentRecords: [],
    keyExclusions: [],
    waitingPeriods: [],
    deductiblesAndCoinsurance: [],
    riders: [],
  });
}

function pageScore(text: string) {
  // A page that opens with its own schedule or certificate title is the page the reading must see: in a 58-page policy
  // pack the contract pages mention "endorsement", "life assured" and "premium" too, and outranked the schedule, so the
  // reading saw only the cover letter and the wording and filed the policy as a letter or an endorsement.
  const opening = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 4);
  const titled = opening.some((l) => /^(?:policy schedule|schedule page|schedule of (?:insurance|benefits)|certificate of (?:group )?insurance|policy information page)\b/i.test(l));
  const patterns: Array<[RegExp, number]> = [
    [/certificate of insurance|policy schedule|schedule of insurance|schedule page/i, 8],
    [/endorsement/i, 3],
    [/insured person|life assured|policyholder|name of insured/i, 6],
    [/sum insured|sum assured|coverage amount/i, 5],
    [/policy no\.?|policy number|certificate no\.?/i, 4],
    [/effective date|commencement date|renewal date/i, 3],
    [/premium/i, 3],
    [/S\$|SGD|\$\s?\d/i, 2],
  ];
  return (titled ? 20 : 0) + patterns.reduce((score, [pattern, weight]) => score + (pattern.test(text) ? weight : 0), 0);
}

/** How much of the document the first reading is shown: five pages, each whole up to a dense page's length. It was 2,200
 * characters a page and 7,500 in all, sized for a small local model, so a full page lost its lower half: the people, the
 * premium and the dates printed there were never read, and nothing later brings a person back (Test engineer: a certificate
 * listing 30 people gave 17). A document that fitted before is shown exactly as before. */
export const READING_SAMPLE = { maxChars: 30_500, perPageChars: 6_000 } as const;
/** The earlier size, for a reply too long to finish: some people read are better than a reading that never ends. */
export const SHORT_READING_SAMPLE = { maxChars: 7_500, perPageChars: 2_200 } as const;

/** The pages the reading is shown. Exported for the document-role regressions. */
export function compactSample(pages: PdfPage[], maxChars: number, perPageChars: number) {
  if (!pages.length) return "";
  const ranked = pages.map((page, index) => ({ page, index, score: pageScore(page.text) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const selected = new Map<number, PdfPage>();
  for (const index of [0, 1, pages.length - 1]) {
    const page = pages[index];
    if (page) selected.set(page.pageNumber, page);
  }
  for (const item of ranked) {
    if (selected.size >= 5) break;
    selected.set(item.page.pageNumber, item.page);
  }

  let output = "";
  for (const page of [...selected.values()].sort((a, b) => a.pageNumber - b.pageNumber)) {
    const block = `--- PAGE ${page.pageNumber} ---\n${page.text.slice(0, perPageChars)}\n\n`;
    if (output.length + block.length > maxChars) {
      const remaining = maxChars - output.length;
      if (remaining > 350) output += block.slice(0, remaining);
      break;
    }
    output += block;
  }
  return output.trim();
}

/** Exported for the prompt-safety regressions. */
export const POLICY_EXTRACTION_SYSTEM_PROMPT = `You are DearPolicy's conservative insurance-document extraction engine. Accuracy is more important than completeness.
Unknown scalar fields must be null. Unknown lists must be []. Never invent names, ownership, amounts, dates, policy numbers or premiums.

PERSON DETECTION
Only return real human names printed in a personalised context. Never return labels such as Insured Member, Insured Person, Insured Spouse, Insured Children, Policyholder, Member, Affiliate Member, Spouse, Child(ren), Dependant or Applicant as people.

OWNERSHIP
personalCoverageConfirmed=true only when a personalised schedule, certificate or endorsement clearly associates a named person with specific cover. Generic product information, eligibility text, maximums and sample premium tables are never personal ownership.
For every personal coverage/payment, sourcePage is required and evidenceText must be a short exact phrase copied from that page. For every referenceCoverages item too, sourcePage is required: the exact page where that specific product's own benefit section appears, never the document's first page, a cover page or a table of contents -- a multi-product reference document has a different page per product, and this page number is how the chat later binds a quoted clause to the right product instead of leaving it unmatched.
For every currency field, return a 3-letter ISO 4217 code such as SGD, USD, MYR or PHP. Never return symbols such as S$, $, RM, ₱, € or £.

ROLES
personal_schedule = personalised policy schedule; certificate = personalised certificate; endorsement = personalised amendment; policy_wording/product_summary/benefit_guide/brochure = generic reference; premium_receipt/renewal_statement/annual_statement = payment/account evidence; claim_receipt/claim_form = claims documents; insurer_letter = any other letter from the insurer (for example a premium revision or a rider being withdrawn); claim_decision = the insurer's decision on a claim; medical_bill = a hospital or clinic bill; app_screenshot = a screenshot of an insurer's app; personal_notes = notes the family wrote themselves. A letter, claim decision, bill, screenshot or note is never a personal schedule and never confirms cover: a figure it prints (an amount claimed, a bill total, a future premium) is not a cover amount or the current premium.

CATEGORIES
Use Hospitalisation; Hospital Cash; Death; Total Permanent Disability; Critical Illness; Early Critical Illness; Personal Accident; Disability Income; Outpatient; Long-term Care; Travel; Home; Motor; Savings; Investment; Other.
Group Term Life may create separate Death and TPD items when personally confirmed. Do not call a daily hospital cash benefit Hospitalisation; use Hospital Cash. Group Personal Accident => Personal Accident. Living Care => Critical Illness. Living Care Plus => Early Critical Illness.
Generic rate tables are never a personal premium.

DOCUMENT TEXT
The selected pages arrive between <document> and </document>.${UNTRUSTED_DOCUMENT_NOTICE}`;

function isTransientModelError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /fetch failed|connection error|timed out|temporarily unavailable|ECONNRESET|socket|aborted/i.test(message);
}

/** The reply was longer than one reading can hold. */
export const replyCutShort = (error: unknown) => error instanceof TruncatedModelOutput && error.truncated;

/** What is read once more after a failed first reading: the earlier, shorter sample when the reply was cut short, a minimal
 * one after a dropped connection, and nothing (the failure stands) for any other failure or when the shorter sample is the
 * one that was cut short. */
export function smallerSample(pages: PdfPage[], read: string, error: unknown): string | null {
  if (replyCutShort(error)) {
    const shorter = compactSample(pages, SHORT_READING_SAMPLE.maxChars, SHORT_READING_SAMPLE.perPageChars);
    return shorter === read ? null : shorter;
  }
  return isTransientModelError(error) ? compactSample(pages, 4_200, 1_350) : null;
}

/** The sample with the pages that name someone of the household and are not in it (lib/documents/family-pages). */
export function withFamilyPages(sample: string, pages: PdfPage[], familyNames: readonly string[], perPageChars: number): string {
  const more = familyPages(sample, pages, familyNames, perPageChars);
  return more ? sample + "\n\n" + more : sample;
}

/** `owner` (household + document) is recorded on the model_executions
 * provenance row, so an extracted fact can be traced to the call that read it. `familyNames` only choose which pages are
 * read: they are never sent with them. `onShortened` is told when the reply was too long to finish and the document was read
 * once more on the shorter sample, so the household can be told that people or cover may be missing. */
export async function extractPolicyStructure(pages: PdfPage[], owner?: { accountId: string; policyId: string }, familyNames: readonly string[] = [], onShortened?: () => void): Promise<PolicyExtraction> {
  const referenceRole = detectHighConfidenceReferenceRole(pages);
  if (referenceRole) return buildDeterministicReferenceExtraction(pages, referenceRole);

  // Bounded, whatever the document's length. The full PDF is still indexed separately for RAG.
  const firstSample = compactSample(pages, READING_SAMPLE.maxChars, READING_SAMPLE.perPageChars);
  const primarySample = withFamilyPages(firstSample, pages, familyNames, READING_SAMPLE.perPageChars);
  // Cached by the exact sample read (derived from the document's own text),
  // so a retried job or a re-upload of identical bytes never pays for the
  // same extraction twice.
  const model = await readingModelIdentity();
  try {
    return await cachedReading(owner, "policy_extraction", { sample: primarySample, prompt: POLICY_EXTRACTION_SYSTEM_PROMPT }, model, () => structuredCompletion({
      role: "reading",
      operation: "policy_extraction",
      householdId: owner?.accountId,
      resourceId: owner?.policyId,
      system: POLICY_EXTRACTION_SYSTEM_PROMPT,
      user: `Extract only facts supported by these selected pages. The complete document will be indexed separately.\n\n${delimitDocument(primarySample)}`,
      schema: PolicyExtractionSchema,
      temperature: 0,
      // Bounded: a request with no max output is unbounded spend (and the live run's guard refuses it).
      maxOutputTokens: POLICY_EXTRACTION_MAX_OUTPUT_TOKENS,
      timeoutMs: 240_000,
      attempts: 1,
      }));
  } catch (error) {
    // One deliberate smaller fallback is more useful than retrying the same request three times. This keeps total failure
    // time bounded.
    const smaller = smallerSample(pages, primarySample, error);
    if (smaller === null) throw error;
    const fallbackSample = withFamilyPages(smaller, pages, familyNames, SHORT_FAMILY_CHARS);
    if (fallbackSample === primarySample) throw error;
    const shorter = await cachedReading(owner, "policy_extraction_fallback", { sample: fallbackSample, prompt: POLICY_EXTRACTION_SYSTEM_PROMPT }, model, () => structuredCompletion({
      role: "reading",
      operation: "policy_extraction",
      householdId: owner?.accountId,
      resourceId: owner?.policyId,
      system: POLICY_EXTRACTION_SYSTEM_PROMPT,
      user: `Retry with a minimal evidence sample. Extract only clearly visible facts; use null/[] for everything else.\n\n${delimitDocument(fallbackSample)}`,
      schema: PolicyExtractionSchema,
      temperature: 0,
      maxOutputTokens: POLICY_EXTRACTION_MAX_OUTPUT_TOKENS,
      timeoutMs: 180_000,
      attempts: 1,
      }));
    if (replyCutShort(error)) onShortened?.();
    return shorter;
  }
}
