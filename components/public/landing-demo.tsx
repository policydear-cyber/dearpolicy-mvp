"use client";
import { useState } from "react";
import { Icon, type IconName } from "@/components/icons";

/**
 * A fictional example. Each answer cites its source and keeps the policy's conditions.
 * The first example is visible before the interactive tabs load.
 */
type Excerpt = { card: string; icon: IconName; title: string; page: string; label: string; amount: string };
type Question = { id: string; chip: string; ask: string; excerpt?: Excerpt; answer: React.ReactNode; cite: string };

const QUESTIONS: Question[] = [
  { id: "wrist", chip: "Broken wrist", ask: "Mei broke her wrist at school. Is she covered?",
    excerpt: { card: "accident", icon: "bandage", title: "Harbourline Family PA", page: "Page 2", label: "Fractures", amount: "up to S$2,000" },
    answer: <>Mei&rsquo;s <strong>Harbourline Family PA</strong> schedule lists a <strong>Fractures</strong> benefit of up to <strong className="landing-figure">S$2,000</strong> per accident, for an injury caused by an accident.</>,
    cite: "Harbourline Family PA Schedule 2026 · Table of benefits · page 2" },
  { id: "hospital", chip: "Days in hospital", ask: "What does Lin’s plan pay for each day in hospital?",
    excerpt: { card: "hospital", icon: "hospital", title: "Harbourline HospitalCare", page: "Page 3", label: "Hospital cash, from day 2", amount: "S$100 a day" },
    answer: <>Lin&rsquo;s <strong>Harbourline HospitalCare</strong> table lists <strong>Hospital cash</strong> of <strong className="landing-figure">S$100</strong> a day, from the second day in hospital, for up to 30 days a year.</>,
    cite: "Harbourline HospitalCare · Benefit table · page 3" },
  { id: "ci", chip: "Critical illness", ask: "How much is Wei’s critical illness cover?",
    excerpt: { card: "ci", icon: "pulse", title: "Harbourline CI Protect", page: "Page 1", label: "Critical illness", amount: "S$150,000" },
    answer: <>Wei&rsquo;s <strong>Harbourline CI Protect</strong> schedule lists <strong className="landing-figure">S$150,000</strong> for a critical illness named in the policy. Your insurer decides whether a claim is paid.</>,
    cite: "Harbourline CI Protect · Policy schedule · page 1" },
  { id: "dental", chip: "Dental", ask: "Does Mei’s plan cover a dental visit?",
    answer: <>None of Mei&rsquo;s documents mention dental treatment. That isn&rsquo;t the same as not covered: Harbourline can tell you.</>,
    cite: "Looked in: Harbourline Family PA Schedule 2026, all pages" },
];

export function LandingDemo() {
  const [pick, setPick] = useState(QUESTIONS[0].id);
  const q = QUESTIONS.find((x) => x.id === pick) ?? QUESTIONS[0];
  const excerpt = q.excerpt;
  // The tab pattern: one stop in the tab order, arrows (and Home/End) move between the questions and pick them.
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const i = QUESTIONS.findIndex((x) => x.id === q.id);
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % QUESTIONS.length
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + QUESTIONS.length) % QUESTIONS.length
      : e.key === "Home" ? 0 : e.key === "End" ? QUESTIONS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setPick(QUESTIONS[next].id);
    document.getElementById(`landing-q-${QUESTIONS[next].id}`)?.focus();
  };
  return (
    <div className="landing-demo" data-testid="landing-demo">
      <div className="landing-demo-picks" role="tablist" aria-label="Try a question">
        {QUESTIONS.map((x) => (
          <button key={x.id} type="button" role="tab" id={`landing-q-${x.id}`} aria-selected={x.id === q.id} aria-controls="landing-demo-answer"
            tabIndex={x.id === q.id ? 0 : -1} className="landing-pick" onClick={() => setPick(x.id)} onKeyDown={onKey}>{x.chip}</button>
        ))}
      </div>
      {/* One lasting live region: only what is inside it changes (keyed, so the entrance replays), so a screen reader
          announces each new answer. */}
      <div className="landing-chat" id="landing-demo-answer" role="tabpanel" aria-labelledby={`landing-q-${q.id}`} aria-live="polite">
        <p className="landing-bubble landing-bubble-you" key={`ask-${q.id}`}>{q.ask}</p>
        <div className="landing-bubble landing-bubble-dp" data-silent={excerpt ? undefined : ""} key={`answer-${q.id}`}>
          <p>{q.answer}</p>
          <p className="landing-cite"><Icon name="documents" /> {q.cite}</p>
        </div>
      </div>
      {excerpt && (
        <div key={q.id} className="landing-doc" data-card={excerpt.card} aria-hidden="true">
          <div className="landing-doc-head"><Icon name={excerpt.icon} /><span><b>{excerpt.title}</b><small>{excerpt.page}</small></span></div>
          <dl className="landing-doc-rows">
            <div className="landing-doc-row"><dt>{excerpt.label}</dt><dd>{excerpt.amount}</dd></div>
          </dl>
        </div>
      )}
    </div>
  );
}
