"use client";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icons";

/**
 * The landing page's one live thing: pick a question about a made-up family's policies, and the document it is answered
 * from comes to the front of the pile, the row the answer uses is marked, and the answer is written from that row with
 * its page. Static and made-up (the Tan family, the insurer "Harbourline"): it reads no session or data and calls
 * nothing (scripts/public-site/auth-boundary-test.ts). Without script the first question shows, fully drawn.
 *
 * The answers follow docs/copy.md: "lists" and "up to", every condition kept, never "you will get"; one answer shows what
 * DearPolicy says when the documents are silent, which is not the same as "not covered".
 */
type Sheet = { id: string; card: string; icon: IconName; insurer: string; title: string; whose: string; page: string; rows: Array<[string, string]> };
type Question = { id: string; chip: string; ask: string; sheet: string; row: number | null; answer: React.ReactNode; cite: string; silent?: boolean };

const SHEETS: Sheet[] = [
  { id: "pa", card: "accident", icon: "bandage", insurer: "Harbourline", title: "Family PA", whose: "Mei", page: "Table of benefits · page 2",
    rows: [["Accidental death", "S$50,000"], ["Fractures", "up to S$2,000"], ["Medical expenses", "up to S$1,500"], ["Mobility aids", "up to S$500"]] },
  { id: "ci", card: "ci", icon: "pulse", insurer: "Harbourline", title: "CI Protect", whose: "Wei", page: "Policy schedule · page 1",
    rows: [["Critical illness", "S$150,000"], ["Early stage", "S$37,500"], ["Premium", "S$1,284 a year"]] },
  { id: "hosp", card: "hospital", icon: "hospital", insurer: "Harbourline", title: "HospitalCare", whose: "Lin", page: "Benefit table · page 3",
    rows: [["Hospital cash, from day 2", "S$100 a day"], ["Hospital cash days", "up to 30 a year"], ["Intensive care", "S$200 a day"], ["Surgery", "up to S$10,000"]] },
];

const QUESTIONS: Question[] = [
  { id: "wrist", chip: "Broken wrist", ask: "Mei broke her wrist at school. Is she covered?", sheet: "pa", row: 1,
    answer: <>Mei&rsquo;s <strong>Harbourline Family PA</strong> schedule lists a <strong>Fractures</strong> benefit of up to <strong className="landing-figure">S$2,000</strong> per accident, for an injury caused by an accident.</>,
    cite: "Harbourline Family PA Schedule 2026 · Table of benefits · page 2" },
  { id: "hospital", chip: "Days in hospital", ask: "What does Lin’s plan pay for each day in hospital?", sheet: "hosp", row: 0,
    answer: <>Lin&rsquo;s <strong>Harbourline HospitalCare</strong> table lists <strong>Hospital cash</strong> of <strong className="landing-figure">S$100</strong> a day, from the second day in hospital, for up to 30 days a year.</>,
    cite: "Harbourline HospitalCare · Benefit table · page 3" },
  { id: "ci", chip: "Critical illness", ask: "How much is Wei’s critical illness cover?", sheet: "ci", row: 0,
    answer: <>Wei&rsquo;s <strong>Harbourline CI Protect</strong> schedule lists <strong className="landing-figure">S$150,000</strong> for a critical illness named in the policy. Your insurer decides whether a claim is paid.</>,
    cite: "Harbourline CI Protect · Policy schedule · page 1" },
  { id: "dental", chip: "Dental", ask: "Does Mei’s plan cover a dental visit?", sheet: "pa", row: null, silent: true,
    answer: <>None of Mei&rsquo;s documents mention dental treatment. That isn&rsquo;t the same as not covered: Harbourline can tell you.</>,
    cite: "Looked in: Harbourline Family PA Schedule 2026, all pages" },
];

const INTO_VIEW: ScrollIntoViewOptions = { inline: "start", block: "nearest" };

export function LandingDemo() {
  const [pick, setPick] = useState(QUESTIONS[0].id);
  const q = QUESTIONS.find((x) => x.id === pick) ?? QUESTIONS[0];
  // The asked-about sheet is the front one; the others keep their order behind it. The sheets stay in the same order in
  // the page, so moving one to the front is a transition, not a new element.
  const behind = SHEETS.filter((s) => s.id !== q.sheet).map((s) => s.id);
  const place = (id: string) => id === q.sheet ? "front" : behind[0] === id ? "back" : "middle";
  // The tab pattern: one stop in the tab order, arrows (and Home/End) move between the questions and pick them.
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const i = QUESTIONS.findIndex((x) => x.id === q.id);
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % QUESTIONS.length
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + QUESTIONS.length) % QUESTIONS.length
      : e.key === "Home" ? 0 : e.key === "End" ? QUESTIONS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setPick(QUESTIONS[next].id);
    // Focus the new question and bring it fully into view: on a phone the row scrolls sideways and snaps, and only a
    // "start" target lands on a snap point ("nearest" is pulled back by the snap; Test engineer, PR 841).
    const tab = document.getElementById(`landing-q-${QUESTIONS[next].id}`);
    tab?.focus();
    tab?.scrollIntoView(INTO_VIEW);
  };
  return (
    <div className="landing-demo" data-testid="landing-demo">
      <div className="landing-demo-picks" role="tablist" aria-label="Try a question">
        {QUESTIONS.map((x) => (
          <button key={x.id} type="button" role="tab" id={`landing-q-${x.id}`} aria-selected={x.id === q.id} aria-controls="landing-demo-answer"
            tabIndex={x.id === q.id ? 0 : -1} className="landing-pick" onClick={(e) => { setPick(x.id); e.currentTarget.scrollIntoView(INTO_VIEW); }} onKeyDown={onKey}>{x.chip}</button>
        ))}
      </div>
      <div className="landing-pile" aria-hidden="true" data-silent={q.silent ? "" : undefined}>
        {SHEETS.map((s) => (
          <div key={s.id} className="landing-doc" data-card={s.card} data-place={place(s.id)}>
            <div className="landing-doc-head"><Icon name={s.icon} /><span><b>{s.insurer} {s.title}</b><small>For {s.whose} · {s.page}</small></span></div>
            <dl className="landing-doc-rows">
              {s.rows.map(([label, figure], r) => (
                <div key={label} className="landing-doc-row" data-marked={s.id === q.sheet && r === q.row ? "" : undefined}><dt>{label}</dt><dd>{figure}</dd></div>
              ))}
            </dl>
            <div className="landing-doc-lines"><i /><i /><i /></div>
          </div>
        ))}
      </div>
      {/* One lasting live region: only what is inside it changes (keyed, so the entrance replays), so a screen reader
          announces each new answer. */}
      <div className="landing-chat" id="landing-demo-answer" role="tabpanel" aria-labelledby={`landing-q-${q.id}`} aria-live="polite">
        <p className="landing-bubble landing-bubble-you" key={`ask-${q.id}`}>{q.ask}</p>
        <div className="landing-bubble landing-bubble-dp" data-silent={q.silent ? "" : undefined} key={`answer-${q.id}`}>
          <p>{q.answer}</p>
          <p className="landing-cite"><Icon name="documents" /> {q.cite}</p>
        </div>
      </div>
    </div>
  );
}
