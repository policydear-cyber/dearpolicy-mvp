/**
 * Every kind of thing a household puts into DearPolicy, and how it can go. Fixed codes only: a record never holds a
 * question, an answer, a name, an amount, a policy number or wording from a document.
 */
export const INPUTS = { question: "Questions", document: "Uploads", correction: "Corrections", detail: "Details typed in", claim_paper: "Claim papers" } as const;
export type InputKind = keyof typeof INPUTS;

export const OUTCOMES = { answered: "Answered", not_found: "Not in their documents", asked_back: "Asked for more first", saved: "Saved", refused: "Not accepted", failed: "Didn’t work", cancelled: "Cancelled" } as const;
export type InputOutcome = keyof typeof OUTCOMES;
/** Not a problem on their own. Asking for one missing fact is how a good answer often starts. */
export const WENT_WELL: readonly InputOutcome[] = ["answered", "asked_back", "saved"];

/** Which part of DearPolicy it was put into. */
export const PLACES = {
  ask: "Ask", upload: "Upload", family: "Family member", household: "Household details", benefit: "A benefit", figure: "A document’s figure", cover: "What a policy covers",
  person: "Who a document is for", document: "A document’s details", renewal: "A policy’s end date", evidence: "Claim papers",
} as const;
export type InputPlace = keyof typeof PLACES;

/** What was wrong with an answer that was given. */
export const ANSWER_PROBLEMS = {
  amount_removed: "The checks took an amount out of the answer",
  wording_removed: "The checks took a sentence out of the answer",
  earlier_answer_replaced: "The person corrected an earlier answer",
} as const;
export type AnswerProblem = keyof typeof ANSWER_PROBLEMS;

export const KEEP_INPUT_RECORDS_DAYS = 180;
