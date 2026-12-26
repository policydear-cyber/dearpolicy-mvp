/**
 * Searching every page of a household for a phrase, which Home waited for several times over (live check, 26 Dec: 6.3 s).
 * Two things make it slow, and neither changes what is found:
 * - a counted stretch: "policy[^.]{0,60}ended" takes 570 ms on 1,400 pages where "policy[^.]*ended" takes 85 ms. The phrase
 *   without its counts is looked for first, so only a page that has it is searched with them. Every page the counted phrase
 *   matches, the wide one matches too;
 * - reading on: one page is enough to know a document says it, so each document is left at its first.
 */
import { activePredicate } from "@/lib/lifecycle/scopes";

const COUNTED = /(\[\^(?:\.|\n|\\n)\])\{0,\d+\}/g;
/** The phrase with "up to N characters" as "any number of them". Pure. */
export const widened = (phrase: string) => phrase.replace(COUNTED, "$1*");
/** The condition and its two values: `searchFor("pg.text", 3)` reads $3 (widened) and then $4 (the phrase itself).
 * PostgreSQL keeps conditions of one cost in the order written. */
export const searchFor = (column: string, first: number) => `(${column} ~* $${first} AND ${column} ~* $${first + 1})`;
/** SELECT: the household's ($1) documents with a page that says it; `first` as in searchFor. */
export const documentsSaying = (first: number) => `SELECT said_in.id FROM policies said_in CROSS JOIN LATERAL (
    SELECT 1 FROM policy_pages said WHERE said.policy_id=said_in.id AND said.account_id=said_in.account_id AND ${searchFor("said.text", first)} LIMIT 1) found
   WHERE said_in.account_id=$1 AND ${activePredicate("said_in")}`;
