/**
 * What is being done about each problem on /admin/inputs. An entry is added in the pull request that starts or finishes
 * the fix, so the page can only say "live" once that code is. How to run the regular check: docs/improvement-loop.md.
 */
export type ProblemFix = {
  /** A key as rankedProblems() gives it, such as "reading.end_date" or "question.ask.not_found". */
  problem: string;
  /** One plain sentence for the admin page. */
  what: string;
  state: "fixing" | "live";
  /** The day (Singapore time) it entered that state, YYYY-MM-DD. */
  since: string;
  /** The pull request's number. */
  pr?: number;
};

export const PROBLEM_FIXES: readonly ProblemFix[] = [];
