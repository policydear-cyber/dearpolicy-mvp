import { Fragment, useId, useRef } from "react";
import type { ChatAnswer, ChatCitation } from "@/types";
import { COVER_NOTE_ID } from "@/lib/chat/cover-note";
import { Icon } from "@/components/icons";
import { coverSheet } from "@/components/cover-kinds";
import { TERMS_LABEL, markless, mergeSamePerson, plainWords } from "@/lib/simple-chat/plain";

/** One checked statement of an answer, as the server sends it alongside the
 * prose (the Developer's answer-fields change). Only calculation and
 * benefit_terms statements carry amount, basis, conditions, asOf and source;
 * every other kind arrives as plain `text`. Mirrors AnswerStatement in the
 * Developer's PR #70 (types/index.ts); declared here until that lands. */
export type AnswerStatement = {
  id: string;
  kind: "calculation" | "benefit_terms" | "fact" | "uncertainty" | "not_found";
  /** Short plain sentence: no page references, no "not a payment" tail. */
  text: string;
  /** The checked sentence as the prose shows it today. */
  fullText: string;
  personName?: string | null;
  amount?: { text: string; currencyResolved: boolean; illustration: boolean } | null;
  basis?: string | null;
  conditions: string[];
  /** The amount is a premium the household pays (set by the server for a premium row's own card): never labelled as a
   * benefit that depends on the case. */
  charged?: boolean;
  /** ISO date the amount was printed. */
  asOf?: string | null;
  source?: { policyName: string; page: number | null; rowLabel?: string | null; footnote?: { marker: string; text: string } | null; note?: string | null; citationIds: string[] } | null;
  /** Amounts that are alternatives, never a total: the same id on each, kind "either_or", and the plain note saying so. */
  group?: { id: string; kind: "either_or"; note: string } | null;
  /** Rows of a printed figures table, cell by cell as printed (lib/simple-chat/printed-table.ts). `headers`: the page's own
   * column headings, only when they match the columns one to one; otherwise null, with `printedAbove` the heading lines
   * the page prints above the rows, as printed. */
  table?: PrintedTable | null;
};
export type PrintedTable = { headers: string[] | null; rows: string[][]; printedAbove: string[] };

/** A printed table, cells exactly as printed; headings only where the page prints one per column. */
function TableOf({ table }: { table: PrintedTable }) {
  return <div className="answer-table-wrap" data-testid="answer-table">
    {table.printedAbove.length ? <p className="answer-table-above">{table.headers ? "Printed above the headings: " : "Printed above these rows: "}{table.printedAbove.map((l, i) => <span key={i}>{i ? " · " : ""}“{l}”</span>)}</p> : null}
    <div className="policy-table-scroll"><table className="answer-table">
      {table.headers ? <thead><tr>{table.headers.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead> : null}
      <tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  </div>;
}
export type StructuredAnswer = ChatAnswer & { bottomLine?: string | null; statements?: AnswerStatement[] };

export const hasStatements = (answer: ChatAnswer | undefined): answer is StructuredAnswer =>
  !!answer && Array.isArray((answer as StructuredAnswer).statements) && (answer as StructuredAnswer).statements!.length > 0;

/** Whether the chat shows this answer as cards. A claim assessment keeps its own layout, and an answer that is out of
 * date (invalidated or withdrawn) never shows its statements or bottom line: only its prose under the out-of-date note. */
export const showsCards = (answer: ChatAnswer | undefined): answer is StructuredAnswer =>
  hasStatements(answer) && answer.mode !== "claim_assessment" && !answer.invalidated;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isoDate = (iso: string, long = false) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} ${(long ? LONG_MONTHS : MONTHS)[Number(m[2]) - 1]} ${m[1]}` : iso;
};
const pageRef = (page: number | null | undefined) => page == null ? "" : ` · p.${page}`;

/** For comparing two renderings of one sentence: markup, quotes, case, spacing and end punctuation do not count. */
const norm = (s: string) => s.replace(/[*_`#>]/g, "").replace(/[“”"‘’']/g, "").replace(/\s+/g, " ").trim().replace(/[.;:,!?]+$/, "").toLowerCase();

/** The content words of a sentence (amounts kept), for telling when one sentence only says another again in other words. */
const STOP = new Set("a an and are as at be by for from her his if in is it its of on or so the their this to was were with your you".split(" "));
const words = (s: string) => norm(s).split(/[^a-z0-9$,.%]+/).map((w) => w.replace(/[.,]+$/, "")).filter((w) => w && !STOP.has(w));
const NEGATION = /\b(not|no|never|none|nobody|nothing|dont|doesnt|didnt|isnt|arent|wasnt|werent|cant|cannot|wont|wouldnt|hasnt|havent|couldnt|shouldnt|mustnt|neither|nor)\b/;
const LIMITS = new Set("only unless except excluded exclusion without until after before".split(" "));
/** Whether most of `part`'s words are already in `whole`: a restatement, not new information. A figure (any word with
 * a digit) that `whole` does not have always makes it new. */
const restates = (part: string, whole: string, share = 0.7) => {
  const p = words(part), w = new Set(words(whole));
  if (p.some((x) => /\d/.test(x) && !w.has(x))) return false;
  // Nor is it when one says no or not and the other doesn't, or one carries a limit (only, unless, until…) the other lacks.
  const all = words(whole);
  if (NEGATION.test(p.join(" ")) !== NEGATION.test(all.join(" "))) return false;
  if ([...p.filter((x) => LIMITS.has(x) && !w.has(x)), ...all.filter((x) => LIMITS.has(x) && !p.includes(x))].length) return false;
  return p.length > 0 && p.filter((x) => w.has(x)).length / p.length >= share;
};

/** Sentences of the prose, split only at a full stop, ! or ? followed by a capital or an opening quote. */
const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z“"(])/).map((s) => s.trim()).filter(Boolean);

/** What a card or point says, beyond its short text: its own basis, conditions and any limit the source notes. */
/** Each line is shown once: a basis the card's sentence already states, or a note that repeats one of its conditions,
 * is not drawn twice. A point's source note (background, not a limit on an amount) stays in "Where this comes from". */
/** A condition's closing clause that only repeats the footer under every amount ("…; an illustration from the
 * document's terms, not a payment or an insurer's decision") is not drawn on each card. */
const withoutFooterClause = (c: string) => c.replace(/;\s*[^;]*\bnot a payment or an insurer[’']s decision\.?\s*$/i, ".");

/** A point's conditions are said as its conditions: under a sentence, a bare line ("Pays for at most 30 days of continuous
 * hospitalisation") reads as a claim of its own, with nothing saying what it limits (live 637c547). A card's conditions
 * sit under its figure and need no heading. */
function Qualifiers({ s, point = false, noNote = false }: { s: AnswerStatement; point?: boolean; noNote?: boolean }) {
  const said = norm(s.text);
  const conditions = (s.conditions ?? []).map(norm);
  // The settings-currency note reaches a card as its source's note or as its basis (lib/simple-chat/verify.ts): said once
  // under the cards, it is drawn on neither (live check of #731: the basis kept it on every card).
  const basis = s.basis && !said.includes(norm(s.basis)) && !restates(s.basis, s.text, 0.75) && !(noNote && norm(s.basis) === norm(SETTINGS_CURRENCY_NOTE)) ? s.basis : null;
  const note = !(noNote && norm(s.source?.note ?? "") === norm(SETTINGS_CURRENCY_NOTE)) && s.amount && s.source?.note && !conditions.some((c) => c === norm(s.source!.note!) || c.includes(norm(s.source!.note!))) ? s.source.note : null;
  return <>
    {basis ? <p className="answer-card-basis">{plainWords(markless(s, basis))}</p> : null}
    {point && s.conditions?.length ? <p className="answer-point-conditions-label" data-testid="answer-point-conditions-label">{s.conditions.length === 1 ? "Condition" : "Conditions"} from the document:</p> : null}
    {s.conditions?.length ? <ul className="answer-card-conditions">{s.conditions.map((c, i) => <li key={i}>{plainWords(markless(s, s.amount ? withoutFooterClause(c) : c))}</li>)}</ul> : null}
    {note ? <p className="answer-card-note" data-testid="answer-card-note">{plainWords(note)}</p> : null}
  </>;
}

/** Said once above a run of printed amounts, in place of a label on each card (components/answer-cards: manyPrinted). */
const PRINTED_NOTE_FROM = 3;
const PRINTED_NOTE = `${TERMS_LABEL}: these are the amounts your documents print. What is paid depends on what happened and each policy\u2019s terms.`;

/** The note a card carries when its currency is the household's own setting (lib/documents/household-currency.ts
 * HOUSEHOLD_CURRENCY_NOTE; simple:style-test pins that the two are the same words). */
export const SETTINGS_CURRENCY_NOTE = "Currency from your account settings.";
/** Said once under the cards when every amount card of an answer carries that note, in place of the same sentence under
 * each (Live tester, 13 Dec: a ten-card answer said it ten times). */
export const SETTINGS_CURRENCY_ONCE = "These amounts use the currency from your account settings, where the documents print none.";
/** Said once above the cards when every amount card of an answer is for the same person, in place of "For <name>" on each. */
/** Said once under the cards when only some cards carry the settings-currency note: which documents' amounts use it
 * (DC, 15 Dec: cluttered; a live premium answer said "Currency from your account settings." on five of eleven cards). The
 * card's chip names its document, so each card still says, by its document, whether the line covers it. */
export const settingsCurrencyFor = (documents: string[]) =>
  `Amounts from ${documents.length < 2 ? documents.join("") : `${documents.slice(0, -1).join(", ")} and ${documents[documents.length - 1]}`} use the currency from your account settings, where the documents print none.`;
export const onePersonLine = (name: string) => `Every amount below is for ${name}.`;
/** Whether a sentence may state an amount: any number in it (in any script's digits), or an amount in words ("nine
 * hundred dollars", "九百元"). A long unbroken run of digits is an identifier (a policy or phone number), not an amount,
 * unless a currency sign or code stands before it ("S$1000000": Critic).
 * It errs towards yes: the only cost of a yes is that every card keeps its own name and note (TE pr731 F1). */
const AMOUNT_WORDS = /\b(?:hundred|thousand|million|billion|lakh|crore|dollars?|cents?|ringgit|sen|rupiah|rupees?|baht|pesos?|pounds?|euros?|yen|yuan)\b|[\u5143\u5186\u4e07\u5343\u767e]/i;
export const mayStateAmount = (text: string) => /(?:[$\u00a3\u20ac\u00a5]|\b(?:[A-Z]{3}|RM|Rp|Rs)\$?)\s?\p{Nd}/u.test(text) || /\p{Nd}/u.test(text.replace(/(?<![\p{Nd},.])\p{Nd}{7,}(?![\p{Nd},.]*\p{Nd})/gu, " ")) || AMOUNT_WORDS.test(text);
/** From how many amount cards a line every card would repeat is said once for the answer. A lone card keeps its own. */
const SAY_ONCE_FROM = 2;

/** An amount card: whose it is, the figure, the condition it depends on, its own basis and conditions, and where it
 * comes from as a chip. Nothing that limits the amount moves off its card. */
function AmountCard({ s, openSource, quiet = false, noPerson = false, noNote = false }: { s: AnswerStatement; openSource: (id: string) => void; quiet?: boolean; noPerson?: boolean; noNote?: boolean }) {
  const a = s.amount!;
  // A benefit's printed terms are not worked out for this event: drawn quieter, never as a figure for the case.
  const printed = s.kind === "benefit_terms";
  // The sheet takes the colour of its kind of cover, as on Coverage and Home: read from the benefit's own name (the
  // sentence before any bracket or colon) and then its document's name. A colour is the kind only, never a verdict.
  const sheet = coverSheet(s.source?.policyName ?? "", s.text.split(/[(:]/)[0]);
  return <div className={`answer-card${printed ? " printed" : ""}`} data-testid="answer-card" data-card={sheet.card}>
    {s.personName && !noPerson ? <p className="answer-card-person" data-testid="answer-card-person">For {s.personName}</p> : null}
    <div className="answer-card-amount">
      <span className="answer-card-icon" aria-hidden="true"><Icon name={sheet.icon}/></span>
      <strong>{a.text}</strong>
      {/* Only what changes how to read this figure is labelled: a policy's terms (Critic R121-3) and a currency the
          document does not state (TE #101). "Illustration" and "printed amount" are not drawn under every figure; the
          footer says what every amount is. */}
      {(printed && !quiet && !s.charged) || !a.currencyResolved ? <small>{[printed && !quiet && !s.charged ? TERMS_LABEL : null, a.currencyResolved ? null : "Currency not stated"].filter(Boolean).join(" · ")}</small> : null}
    </div>
    {/* With no conditions[] from the server, the whole checked sentence stays on the card; it is never cut client-side. */}
    {!s.conditions?.length && s.fullText && norm(s.fullText) !== norm(s.text) ? <p className="answer-card-condition" data-testid="answer-card-condition">{markless(s, s.fullText)}</p> : null}
    <p className="answer-card-text">{markless(s, s.text)}</p>
    <Qualifiers s={s} noNote={noNote} />
    <div className="answer-chips">
      {s.source ? <button type="button" className="answer-chip-button" onClick={() => openSource(s.id)} aria-label={`Where this comes from: ${s.source.policyName}${s.source.page != null ? `, page ${s.source.page}` : ""}`}><span className="answer-chip">{s.source.policyName}{pageRef(s.source.page)}</span></button> : null}
      {s.asOf ? <span className="answer-chip muted">As printed {isoDate(s.asOf)}</span> : null}
    </div>
  </div>;
}

/** Where each card's figure comes from, one tap away: document, page, row, footnote, date and the quoted words. Nothing
 * here is left out of the answer; it is only moved below it. */
function WhereFrom({ statements, citations, sources, idFor, detailsRef }: { statements: AnswerStatement[]; citations: ChatCitation[]; sources?: React.ReactNode; idFor: (id: string) => string; detailsRef: React.RefObject<HTMLDetailsElement | null> }) {
  const sourced = statements.filter((s) => s.source);
  if (!sourced.length && !citations.length) return null;
  const byId = new Map(citations.map((c) => [c.chunkId, c]));
  return <details className="answer-where" data-testid="answer-where" ref={detailsRef}><summary>Where this comes from</summary>
    {sourced.map((s) => {
      const src = s.source!;
      const quotes = [...new Set((src.citationIds ?? []).map((id) => byId.get(id)?.excerpt?.replace(/\s+/g, " ").trim()).filter((e): e is string => !!e))];
      return <div className="answer-where-item" key={s.id} id={idFor(s.id)} tabIndex={-1}>
        <p><b>{s.amount?.text ?? s.text}</b> · {src.policyName}{src.page != null ? `, page ${src.page}` : ""}{src.rowLabel ? `, row “${src.rowLabel}”` : ""}.</p>
        {src.footnote ? <p>Footnote {src.footnote.marker}: <q>{src.footnote.text}</q></p> : null}
        {src.note ? <p>{src.note}</p> : null}
        {s.asOf ? <p>Printed on {isoDate(s.asOf, true)}. That does not confirm cover on a later date.</p> : null}
        {s.amount && !s.amount.currencyResolved
          ? <p>{/^\$/.test(s.amount.text.trim()) ? "The document prints a bare “$” and does not say which currency." : "The document does not say which currency."}</p>
          : null}
        {/* The page's own words are the proof, kept whole; a table row read off a page ("PLAN - MAX --- $100,000.00 21 Sep
            2020 ...") is hard to read, so it opens on request and the line above stays the plain answer. */}
        {quotes.length ? <details className="answer-where-words" data-testid="answer-where-words"><summary>Exact words on the page</summary>
          {quotes.map((q, i) => <blockquote key={i}>“{q}”</blockquote>)}</details> : null}
      </div>;
    })}
    {citations.length && sources ? <div className="answer-where-all"><b>All documents used</b>{sources}</div> : null}
  </details>;
}

/** The short answer: bottom line (only when the server marked a real outcome and it carries its qualifier), one card
 * per amount, other statements as short points, any sentence of the prose no statement covers, and the source detail
 * collapsed underneath. `prose` is the answer's own text (content, then details): the cards never drop any of it. */
export function AnswerCards({ answer, render, sources, prose = [], after, stepsFirst = false }: { answer: StructuredAnswer; render: (text: string) => string; sources?: React.ReactNode; prose?: string[]; after?: React.ReactNode; stepsFirst?: boolean }) {
  // The server's one line on documents not fully read is said last and quietly, after the answer and its next steps
  // (DC, 18 Nov 2026: a limitation never opens an answer).
  const coverNote = (answer.statements ?? []).find((s) => s.id === COVER_NOTE_ID) ?? null;
  const allStatements = (answer.statements ?? []).filter((s) => s !== coverNote);
  // Cards that say the same for several people are one card for all of them (nothing is dropped from what is said).
  const statements = mergeSamePerson(allStatements);
  const uid = useId();
  const where = useRef<HTMLDetailsElement>(null);
  const idFor = (id: string) => `where-${uid.replace(/[^a-zA-Z0-9_-]/g, "")}-${id}`;
  // A card's document chip opens its own source detail.
  const openSource = (id: string) => {
    if (where.current) where.current.open = true;
    const el = document.getElementById(idFor(id));
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    el?.focus({ preventScroll: true });
  };
  // An amount with no person is shown as its checked sentence, never as a nameless card.
  const asCard = (s: AnswerStatement) => !!s.amount && !!s.personName;
  const covered = allStatements.flatMap((s) => [s.fullText, s.text].filter((t): t is string => !!t).flatMap((t) => { const r = render(t); return [r, ...sentences(r)]; }).map(norm));
  const isCovered = (sentence: string) => { const n = norm(sentence); return !n || covered.includes(n); };
  // Only the server's bottomLine is shown; it carries its own qualifier. None is ever derived here.
  const bottomLine = answer.bottomLine?.trim() ? answer.bottomLine : null;
  const summary = answer.summary?.trim() ? render(answer.summary) : "";
  const showSummary = !bottomLine && summary && !isCovered(summary);
  const alreadyShown = new Set([...(showSummary ? sentences(summary) : []), ...(bottomLine ? sentences(render(bottomLine)) : [])].map(norm));
  // A sentence that only says the bottom line again in other words, says that drawn either/or amounts are alternatives,
  // or is one of the next steps shown under the answer, is not repeated.
  const eitherDrawn = statements.filter((s) => s.group?.kind === "either_or").length > 1;
  const steps = (answer.nextSteps ?? []).map((t) => norm(render(t)));
  // Against the bottom line a sentence is hidden only when it adds no word at all (Critic R48-1): "…if admitted",
  // "…subject to approval" or "…once discharged" all stay.
  const repeats = (s: string) => (!!bottomLine && restates(s, render(bottomLine), 1))
    || (eitherDrawn && /\b(alternatives?|never (added|both)|not a total)\b/i.test(s) && s.length < 90)
    // A sentence that adds anything to a step (a condition, a deadline, a warning) is kept.
    || steps.some((t) => t === norm(s) || restates(s, t, 0.8));
  const remaining = [...new Set(prose.map(render).flatMap(sentences).filter((s) => !isCovered(s) && !alreadyShown.has(norm(s)) && !repeats(s)))];
  // A point's sentence that the bottom line already says in bold is not said again underneath it.
  const pointText = (s: AnswerStatement) => {
    const full = render(s.amount ? s.fullText ?? s.text : s.text);
    const kept = sentences(full).filter((x) => !alreadyShown.has(norm(x)));
    return kept.length === sentences(full).length ? full : kept.join(" ");
  };
  // Many printed amounts at once (a "what am I covered for?" answer): the same two words under every one of ten cards read
  // as noise, and a flat sum looks doubtful (Live tester, 25 Nov). Say it once above them; a lone card keeps its own label.
  // Only when every amount card is printed terms: beside a figure worked out for this case, "the amounts your documents
  // print" would read as covering it too (Critic #595), so each printed card then keeps its own label.
  const cardStatements = statements.filter(asCard);
  // A premium is what the household pays, never an amount that depends on a claim: premium cards do not count towards
  // the note (live check, 12 Dec: a premium-only answer of ten cards opened with "Depends on your case").
  const manyPrinted = cardStatements.filter((s) => !s.charged).length >= PRINTED_NOTE_FROM && !statements.some((s) => s.amount && (s.kind !== "benefit_terms" || s.amount.illustration));
  // What every amount card of the answer would say in the same words is said once for the answer: whose the amounts are
  // (only when they are all one person's; with two people each card keeps its own name), and that the currency is the
  // household's setting (only when every card carries that note; otherwise each card that does keeps it on its figure).
  // An amount with no person is drawn as a sentence, not a card: a line worded for "every amount" would then claim it for
  // this person and this currency too (Critic, PR 731). With one in the answer, every card keeps its own lines.
  // The same holds for a figure written in any other text drawn under the line: a sentence point, the prose kept under
  // "Also in this answer", or a next step ("Tan Mei Ling's other plan pays S$900": TE pr731 F1). Whose that figure is, and
  // in what currency, is not known here, so nothing is said for "every amount".
  const looseAmount = statements.some((s) => !!s.amount && !asCard(s))
    || [...statements.filter((s) => !asCard(s)).flatMap((s) => [s.text, s.fullText ?? ""]), ...remaining, ...(answer.nextSteps ?? [])].some((t) => mayStateAmount(render(t)));
  const several = cardStatements.length >= SAY_ONCE_FROM && !looseAmount;
  // The same person by the name exactly as the server wrote it: two members whose names differ by a mark are two people.
  const onePerson = several && cardStatements.every((s) => (s.personName ?? "").trim() === (cardStatements[0].personName ?? "").trim()) ? cardStatements[0].personName! : null;
  const allSettingsCurrency = several && cardStatements.every((s) => {
    // A card's other note is its own and is never folded into the one line (Critic on #734).
    const own = norm(s.source?.note ?? ""), settings = norm(SETTINGS_CURRENCY_NOTE);
    return (own === "" || own === settings) && (own === settings || norm(s.basis ?? "") === settings);
  });
  // Two or more people: cards that follow one another for the same person are said to be that person's once, above them,
  // in place of "For <name>" on each (DC, 15 Dec: "UI still looks very cluttered"; live, a premium answer said "For Ong Pei
  // Lin Charmaine" on seven cards in a row). Only under the same guard as the lines above (no amount outside a card), and
  // only for cards with nothing between them: a point between two cards ends the run, so no heading ever reaches a line
  // that is not a card. An either/or block keeps its own lines.
  const runHead = new Map<string, string>(), inRun = new Set<string>();
  if (several && !onePerson) {
    const flat = (s: AnswerStatement) => asCard(s) && !(s.group?.kind === "either_or" && statements.filter((m) => m.group?.kind === "either_or" && m.group.id === s.group!.id).length >= 2);
    let run: AnswerStatement[] = [];
    const close = () => { if (run.length >= SAY_ONCE_FROM) { runHead.set(run[0].id, run[0].personName!.trim()); run.forEach((m) => inRun.add(m.id)); } run = []; };
    for (const s of statements) {
      const who = (s.personName ?? "").trim();
      if (!flat(s) || !who) { close(); continue; }
      if (run.length && (run[0].personName ?? "").trim() !== who) close();
      run.push(s);
    }
    close();
  }
  // Only some cards carry the settings note, all of each such document's cards carry it, and nothing else differs: said
  // once, naming those documents, under the same guard (no amount outside a card). A document with a card that does not
  // carry it keeps the note on its own cards, so the line never claims a figure printed in a stated currency.
  const settingsOnly = (s: AnswerStatement) => {
    const own = norm(s.source?.note ?? ""), settings = norm(SETTINGS_CURRENCY_NOTE);
    return (own === "" || own === settings) && (own === settings || norm(s.basis ?? "") === settings);
  };
  const settingsDocs = several && !allSettingsCurrency ? [...new Set(cardStatements.filter(settingsOnly).map((s) => s.source?.policyName ?? ""))]
    .filter((d) => d && cardStatements.filter((s) => s.source?.policyName === d).every(settingsOnly)) : [];
  const docsNote = cardStatements.filter((s) => settingsDocs.includes(s.source?.policyName ?? "")).length >= SAY_ONCE_FROM ? settingsDocs : [];
  const one = (s: AnswerStatement) => {
    if (asCard(s)) return <Fragment key={s.id}>{runHead.has(s.id) ? <p className="answer-card-person answer-person-run" data-testid="answer-person-run">For {runHead.get(s.id)}</p> : null}<AmountCard openSource={openSource} quiet={manyPrinted} noPerson={!!onePerson || inRun.has(s.id)} noNote={allSettingsCurrency || docsNote.includes(s.source?.policyName ?? "")} s={{ ...s, text: render(s.text), fullText: render(s.fullText ?? ""), basis: s.basis ? render(s.basis) : s.basis }} /></Fragment>;
    const text = markless(s, pointText(s));
    if (!text && !s.basis && !s.conditions?.length) return null;
    return <div key={s.id} className={`answer-point${s.kind === "uncertainty" ? " caution" : ""}`}>
      {s.table ? <p>{render(s.text)}</p> : text ? <p>{text}</p> : null}
      {s.table ? <TableOf table={s.table} /> : null}
      <Qualifiers point s={{ ...s, basis: s.basis ? render(s.basis) : s.basis }} />
    </div>;
  };
  // Either/or amounts are drawn as one block, joined by "or" and their note, at the place of the first of them: two
  // amounts for one person never sit side by side as if they added up.
  const blocks: React.ReactNode[] = [];
  const drawn = new Set<string>();
  for (const s of statements) {
    if (drawn.has(s.id)) continue;
    // The items of an overview's bottom line (lib/simple-chat/lead-list.ts), in order: one list, in normal weight.
    if (s.id.startsWith("lead-item-")) {
      const run: AnswerStatement[] = [];
      for (const m of statements.slice(statements.indexOf(s))) { if (!m.id.startsWith("lead-item-")) break; run.push(m); drawn.add(m.id); }
      blocks.push(<ul key={"list-" + s.id} className="answer-lead-list" data-testid="answer-lead-list">{run.map((m) => <li key={m.id}>{render(m.text)}</li>)}</ul>);
      continue;
    }
    const g = s.group?.kind === "either_or" ? s.group : null;
    const members = g ? statements.filter((m) => m.group?.kind === "either_or" && m.group.id === g.id) : [];
    if (!g || members.length < 2) { blocks.push(one(s)); drawn.add(s.id); continue; }
    members.forEach((m) => drawn.add(m.id));
    // The answer's own statement that these are alternatives heads the block (and is not drawn again); without one, the group's note does.
    const head = statements.find((u) => u.kind === "uncertainty" && !members.includes(u) && !blocks.some((b) => (b as { key?: string } | null)?.key === "g-" + u.id) && /\balternatives?\b|\bnot a total\b|\beither\b/i.test(u.text));
    if (head) { drawn.add(head.id); const at = blocks.findIndex((b) => (b as { key?: string } | null)?.key === head.id); if (at >= 0) blocks.splice(at, 1); }
    // A condition every option carries is said once, above them, not repeated on each card.
    const shared = (members[0].conditions ?? []).filter((c) => members.every((m) => (m.conditions ?? []).some((d) => norm(d) === norm(c))));
    const own = (m: AnswerStatement) => shared.length ? { ...m, conditions: (m.conditions ?? []).filter((c) => !shared.some((x) => norm(x) === norm(c))) } : m;
    // When the bottom line already says these are alternatives, the block's label is enough.
    const noteText = render(head ? head.text : g.note);
    const saidAbove = !!bottomLine && /\balternatives?\b|\beither\b/i.test(bottomLine);
    blocks.push(<div key={"g-" + g.id} className="answer-either" data-testid="answer-either" role="group" aria-label="Alternative amounts, not a total">
      <p className="answer-either-note"><b>Either / or</b>{saidAbove ? null : <> {noteText}</>}</p>
      {shared.length ? <p className="answer-either-shared" data-testid="answer-either-shared"><b>Both options:</b> {shared.map((c) => render(withoutFooterClause(c))).join(" ")}</p> : null}
      {members.map((m, i) => <Fragment key={m.id}>{i ? <div className="answer-either-or" aria-hidden="true"><span>or</span></div> : null}{one(own(m))}</Fragment>)}
    </div>);
  }
  // A figure worked out for this case (a stay, a bill, children) says once that it is not a payment; printed amounts need no note.
  const illustrations = statements.some((s) => s.amount?.illustration);
  return <div className="answer-cards">
    {bottomLine ? <p className="answer-bottom-line" data-testid="answer-bottom-line">{render(bottomLine)}</p> : null}
    {showSummary ? <p className="answer-point">{summary}</p> : null}
    {manyPrinted ? <p className="answer-cards-foot" data-testid="answer-printed-note">{PRINTED_NOTE}</p> : null}
    {onePerson ? <p className="answer-card-person" data-testid="answer-cards-person">{onePersonLine(onePerson)}</p> : null}
    {/* A question about what to do: the steps come before the amounts. */}
    {stepsFirst ? after : null}
    {blocks}
    {allSettingsCurrency ? <p className="answer-cards-foot" data-testid="answer-cards-currency">{SETTINGS_CURRENCY_ONCE}</p> : null}
    {docsNote.length ? <p className="answer-cards-foot" data-testid="answer-cards-currency-some">{settingsCurrencyFor(docsNote)}</p> : null}
    {/* What the prose says that no statement covers stays in view, in its own words. */}
    {remaining.length ? <div className="answer-remaining" data-testid="answer-remaining"><b>Also in this answer</b>{remaining.map((s, i) => <p key={i}>{s}</p>)}</div> : null}
    {/* What to do next sits with the answer, above the collapsed detail. */}
    {stepsFirst ? null : after}
    <div className="answer-more">
      <WhereFrom statements={statements} citations={answer.citations} sources={sources} idFor={idFor} detailsRef={where} />
    </div>
    {coverNote ? <p className="answer-cards-foot" data-testid="answer-cover-note">{render(coverNote.text)}</p> : null}
    {illustrations ? <p className="answer-cards-foot">Worked out from your documents, not a payment or an insurer&rsquo;s decision.</p> : null}
  </div>;
}
