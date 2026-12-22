/**
 * Round 7: text read from a scanned (image-only) page by OCR carries the
 * scanner's noise -- stray bars and quote marks, "$$50,000" for "S$50,000",
 * runs like "PE Ps eee ee". Shown as it was read, that is rubbish in front
 * of a household. Before a line from such a page is shown it is cleaned
 * here: noise tokens are dropped and a misread Singapore-dollar sign is
 * repaired only where the line is clearly about money. The figures and
 * words themselves are never changed; a line that is still mostly noise
 * after cleaning is not shown at all (null), and the caller says the page
 * was a scan that could not be read clearly.
 */
import { ISO_CODES } from "@/lib/format/currency";

const SHORT_WORDS = new Set(("a an as at be by do go if in is it me my no of on or so to up us we " +
  "and are but can day due for has her his its may max min nil not now off one our out per pay see she six ten the two who why yes you " +
  "ci pa gp icu tcm tpd ilp ghs gpa gtl hfmd sgd usd dob nric no. jan feb mar apr jun jul aug sep sept oct nov dec age").split(/\s+/));
const NOISE_CHARS = /[|“”‘’"'`~^_=*°«»<>{}\\]/g;
// A currency printed as a mark or a code, beside a figure or on its own ("₹24,500", "RM 1,200", "Rs. 18,250", "INR 12,345.00"),
// and a tax named with its rate ("GST @18%"): printed text, never scanner noise (TE2 on PR 1152: a digital "Premium: ₹24,500
// per annum (inclusive of GST @18%)" was called a scan and cleaned to "Premium: per annum (inclusive of", and "RM 1,200" lost its RM).
const CURRENCY = String.raw`(?:[A-Z]{1,3}\$|\p{Sc}|RM|Rs\.?|${ISO_CODES})`;
const MONEY_TOKEN = new RegExp(String.raw`^${CURRENCY}?\d[\d,]*(?:\.\d+)?%?$`, "u");
// On its own, only a currency written with letters ("RM", "Rs.", "INR", "S$"): a lone "$", "€" or "@" is text only beside a
// figure, which cleanScannedLine keeps (Critic on PR 1152: "Waiting period 30 days $ $ @" is still a scan).
const CURRENCY_TOKEN = new RegExp(String.raw`^(?:[A-Z]{1,3}\$|RM|Rs\.?|${ISO_CODES})$`, "u");
const TAX_TOKEN = /^(?:[CSI]?GST|SST|VAT|HST|PST|QST)$/;
const RATE_TOKEN = /^@?\d+(?:\.\d+)?%$/;

function tokenOk(token: string): boolean {
  const t = token.replace(/^[(\[]+|[)\],.;:!?]+$/g, "");
  if (!t) return false;
  if (MONEY_TOKEN.test(t) || CURRENCY_TOKEN.test(t) || TAX_TOKEN.test(t) || RATE_TOKEN.test(t)) return true; // numbers, money, currencies, tax rates
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(t)) return true;                 // dates
  if (/^[A-Z]{2,5}-[A-Z0-9-]{2,}$/.test(t)) return true;                       // policy numbers
  if (!/^[A-Za-z][A-Za-z-]*$/.test(t)) return false;
  if (SHORT_WORDS.has(t.toLowerCase())) return true;
  if (t.length <= 2) return false;
  if (/^(.)\1+$/i.test(t)) return false;                                       // "eee"
  if (t.length === 3) return SHORT_WORDS.has(t.toLowerCase()) || /[aeiouy]/i.test(t);
  if (!/[aeiouy]/i.test(t)) return false;                                      // "wsx", "trtl"
  return true;
}

/** Fraction of tokens that are noise. */
export function ocrNoiseShare(text: string): number {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (!tokens.length) return 0;
  return tokens.filter((t) => !tokenOk(t.replace(NOISE_CHARS, "")) || /[|“”]/.test(t)).length / tokens.length;
}

/** A line of a scanned page, cleaned for display; null when it is mostly noise. */
export function cleanScannedLine(text: string): string | null {
  let t = text.replace(/(^|[\s(])(?:\$\$|5\$|S5|SS)(?=\d)/g, "$1S$").replace(/(S\$\d{1,3}(?:,\d{3})*),(\d{2})(?![\d,])/g, "$1.$2").replace(/:\s*\./g, ": ").replace(/([A-Za-z])'(\d{4})\b/g, "$1 $2");
  // (Punctuation on its own -- " - ", " ; " -- is neither a word nor noise.)
  const raw = t.replace(NOISE_CHARS, " ").split(/\s+/).filter(Boolean);
  // A currency mark standing alone right before a figure ("₹ 5,00,000") is the figure's: kept with it, never left as a bare
  // amount (Critic on PR 1152). Any other token with no letter or digit is punctuation.
  const tokens = raw.flatMap((tok, i) => /[\p{L}\p{N}]/u.test(tok) ? [tok] : /^\p{Sc}$/u.test(tok) && /^\d/.test(raw[i + 1] ?? "") ? [tok + "\u0000"] : []);
  const kept = tokens.filter((tok) => tok.endsWith("\u0000") || tokenOk(tok));
  if (kept.length < 2 || kept.length / Math.max(1, tokens.length) < 0.5) return null;
  t = kept.join(" ").replace(/\u0000 /g, "").replace(/\s+([,.;:)])/g, "$1").replace(/^[,.;:\-\s]+|[,;:\-\s]+$/g, "").replace(/(?:\s+(?:[A-Za-z]|\d))+$/, "").trim();
  return t.length >= 6 ? t : null;
}

/** True when a line reads like OCR noise rather than printed text. */
export function looksScanned(text: string): boolean {
  // (A quotation's own marks -- “Overdue premium received: S$1,140.00” -- are not scanner noise.)
  const tokens = text.split(/\s+/).filter(Boolean).map((t) => t.replace(/^“(?=[\p{L}\p{N}])/u, "").replace(/(?<=[\p{L}\p{N}.%)])”$/u, "")).filter((t) => t && !/^[·•—–-]$/.test(t));
  const noisy = tokens.filter((t) => !tokenOk(t.replace(NOISE_CHARS, "")) || /[|“”]/.test(t)).length;
  return /[|]|\$\$\d|\b([A-Za-z])\1{2,}\b/.test(text) || (noisy >= 2 && noisy / Math.max(1, tokens.length) >= 0.3);
}
