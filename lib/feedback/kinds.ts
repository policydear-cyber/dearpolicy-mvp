/** What a person can send from "Share feedback" (components/feedback.tsx), in the order the form offers it. */
export const FEEDBACK_KINDS = { idea: "An idea", problem: "Something isn’t working", like: "Something I like" } as const;
export type FeedbackKind = keyof typeof FEEDBACK_KINDS;
export const FEEDBACK_KIND_CODES = Object.keys(FEEDBACK_KINDS) as [FeedbackKind, ...FeedbackKind[]];
export const FEEDBACK_MAX = 2000;
/** The form and the privacy notice both say so. */
export const KEEP_FEEDBACK_DAYS = 90;
