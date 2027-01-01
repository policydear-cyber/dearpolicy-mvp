"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import type { LearnSearchEntry } from "@/lib/learn/content";

/**
 * Library search: filters the static index in the page, as you type. No network, nothing stored or sent.
 * A word matches when it appears in the entry, or is one typing slip away from one of its longer words
 * (so a misspelt scheme or term name still finds its article).
 */

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** True when a and b differ by at most one insertion, deletion, substitution or adjacent-letter swap. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, slips = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++slips > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++;
    else if (i + 1 < a.length && j + 1 < b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; }
    else { i++; j++; }
  }
  return slips + (a.length - i) + (b.length - j) <= 1;
}

/** Small everyday words a household types ("my dad died", "medisave for parents") that carry no topic. */
const STOPWORDS = new Set(["a", "an", "the", "my", "our", "his", "her", "their", "i", "me", "we", "is", "are", "was", "it", "of", "for", "to", "in", "on", "and", "or", "do", "does", "did", "how", "what", "can", "with", "at"]);

// Only recover a complete, single-term question that otherwise found nothing.
// Never drop "work" globally (it matters for disability guides), or guess from definitions.
function glossaryQuestion(entries: LearnSearchEntry[], query: string): LearnSearchEntry[] {
  const text = query.trim().toLowerCase().replace(/\s+/g, " ");
  const term = /^how does (?:my |a |an |the )?([a-z]{5,}) work[?.]?$/.exec(text)?.[1]
    ?? /^what does (?:my |a |an |the )?([a-z]{5,}) mean[?.]?$/.exec(text)?.[1];
  if (!term) return [];

  const matches = entries.filter((entry) => {
    if (!entry.href.startsWith("/learn/terms#")) return false;
    const title = entry.title.toLowerCase();
    if (title === term) return true;
    // A single substitution could change a real word ("impatient" to "inpatient").
    // Of equal-length one-slip matches, only an adjacent swap changes two letters.
    return term.length >= 7 && title.length === term.length && oneSlip(term, title)
      && [...term].filter((letter, i) => letter !== title[i]).length === 2;
  });
  return matches.length === 1 ? matches : [];
}

export function searchLearn(entries: LearnSearchEntry[], query: string, max = 8): LearnSearchEntry[] {
  const all = words(query);
  const content = all.filter((w) => !STOPWORDS.has(w));
  // A query made only of small words ("what is") still searches as typed.
  const wanted = content.length ? content : all;
  if (!wanted.length) return [];
  const scored = entries.map((entry) => {
    const hay = entry.text.toLowerCase();
    const titleHay = entry.title.toLowerCase();
    const tokens = words(entry.text);
    let score = 0;
    for (const w of wanted) {
      if (hay.includes(w)) score += titleHay.includes(w) ? 3 : 1;
      else if (w.length >= 5 && tokens.some((t) => t.length >= 5 && oneSlip(w, t))) score += 1;
      else return { entry, score: 0 };
    }
    return { entry, score };
  });
  const ranked = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map((s) => s.entry);
  return ranked.length || max < 1 ? ranked : glossaryQuestion(entries, query);
}

function resultSummary(typed: boolean, count: number): string {
  if (!typed) return "";
  if (count === 0) return "No guides or terms found.";
  if (count === 8) return "Showing 8 matches. Refine your search if needed.";
  return count === 1 ? "Showing 1 match." : `Showing ${count} matches.`;
}

export function LearnSearch({ entries }: { entries: LearnSearchEntry[] }) {
  const [query, setQuery] = useState("");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const results = searchLearn(entries, query);
  const typed = query.trim().length > 0;
  return (
    <div className="learn-search" role="search">
      <label htmlFor={id}>Search the library</label>
      <input ref={input} id={id} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="For example: deductible, rider" autoComplete="off" data-testid="learn-search" />
      <div role="status" className={typed && results.length ? "note" : "sr-only"}>{resultSummary(typed, results.length)}</div>
      <div>
        {typed ? (results.length ? (
          <ul className="learn-results" data-testid="learn-results">
            {results.map((r) => (
              <li key={r.href}><Link href={r.href}><strong>{r.title}</strong><span>{r.group}</span></Link></li>
            ))}
          </ul>
        ) : (
          <div className="learn-empty" data-testid="learn-no-results">
            <p>No guides or terms found. Try a shorter search, such as “deductible”.</p>
            <button type="button" className="button secondary" onClick={() => {
              setQuery("");
              input.current?.focus();
            }}>Clear search</button>
            <Link className="text-link" href="/chat">Ask DearPolicy about your documents</Link>
          </div>
        )) : null}
      </div>
    </div>
  );
}
