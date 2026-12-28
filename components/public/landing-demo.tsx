"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";

/**
 * A fictional example. Each answer cites its source and keeps the policy's conditions.
 * The first example is visible before the interactive tabs load.
 */
type Excerpt = { card: string; icon: IconName; title: string; page: string; label: string; amount: string; condition: string };
type Question = { id: string; chip: string; ask: string; excerpt?: Excerpt; answer: React.ReactNode; cite: string };

const QUESTIONS: Question[] = [
  { id: "wrist", chip: "Broken wrist", ask: "Mei broke her wrist at school. What does her policy say?",
    excerpt: { card: "accident", icon: "bandage", title: "Harbourline Family PA", page: "Page 2", label: "Fractures", amount: "up to S$2,000", condition: "Per accident · injury caused by an accident" },
    answer: <>Mei&rsquo;s <strong>Harbourline Family PA</strong> schedule lists a <strong>Fractures</strong> benefit of up to <strong className="landing-figure">S$2,000</strong> per accident, for an injury caused by an accident.</>,
    cite: "Harbourline Family PA Schedule 2026 · Table of benefits · page 2" },
  { id: "hospital", chip: "Days in hospital", ask: "What does Lin’s plan pay for each day in hospital?",
    excerpt: { card: "hospital", icon: "hospital", title: "Harbourline HospitalCare", page: "Page 3", label: "Hospital cash, from day 2", amount: "S$100 a day", condition: "Up to 30 days a year" },
    answer: <>Lin&rsquo;s <strong>Harbourline HospitalCare</strong> table lists <strong>Hospital cash</strong> of <strong className="landing-figure">S$100</strong> a day, from the second day in hospital, for up to 30 days a year.</>,
    cite: "Harbourline HospitalCare · Benefit table · page 3" },
  { id: "ci", chip: "Critical illness", ask: "How much is Wei’s critical illness cover?",
    excerpt: { card: "ci", icon: "pulse", title: "Harbourline CI Protect", page: "Page 1", label: "Critical illness", amount: "S$150,000", condition: "For a critical illness named in the policy" },
    answer: <>Wei&rsquo;s <strong>Harbourline CI Protect</strong> schedule lists <strong className="landing-figure">S$150,000</strong> for a critical illness named in the policy. Your insurer decides whether a claim is paid.</>,
    cite: "Harbourline CI Protect · Policy schedule · page 1" },
  { id: "dental", chip: "Dental", ask: "Does Mei’s plan cover a dental visit?",
    answer: <>None of Mei&rsquo;s documents mention dental treatment. That isn&rsquo;t the same as not covered: Harbourline can tell you.</>,
    cite: "Looked in: Harbourline Family PA Schedule 2026, all pages" },
];

export function LandingDemo() {
  const [pick, setPick] = useState(QUESTIONS[0].id);
  const [ready, setReady] = useState(false);
  const [played, setPlayed] = useState(false);
  const [instant, setInstant] = useState(false);
  const [stage, setStage] = useState<"typing" | "send" | "question" | "result">("result");
  const [typed, setTyped] = useState("");
  const frame = useRef<number | null>(null);
  const generation = useRef(0);
  const chatFrame = useRef<HTMLDivElement>(null);
  const autoplayConsumed = useRef(false);
  const observer = useRef<IntersectionObserver | null>(null);
  const q = QUESTIONS.find((x) => x.id === pick) ?? QUESTIONS[0];
  const excerpt = q.excerpt;
  const actionLabel = stage === "result" ? "Replay walkthrough" : "Show answer";
  const shortAction = stage === "result" ? "Replay" : "Show answer";
  const choices = useRef<HTMLDetailsElement>(null);
  // A deterministic illustration, not a request to Ask or to any provider. The complete answer remains in
  // the accessible transcript; the animated composer is visual-only and never accepts input.
  const cancelPlayback = useCallback(() => {
    generation.current++;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setStage("result");
    setTyped("");
  }, []);
  const consumeAutoplay = useCallback(() => {
    autoplayConsumed.current = true;
    observer.current?.disconnect();
    observer.current = null;
  }, []);
  const play = useCallback((id: string) => {
    consumeAutoplay();
    cancelPlayback();
    const question = QUESTIONS.find(item => item.id === id);
    if (!question) return;
    setInstant(false);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setPlayed(true);
    const run = generation.current;
    const duration = Math.min(2000, Math.max(650, question.ask.length * 24));
    let phase: "typing" | "send" | "question" = "typing";
    let phaseStart = performance.now();
    setStage("typing");
    const step = (now: number) => {
      if (generation.current !== run) return;
      const elapsed = now - phaseStart;
      if (phase === "typing") {
        setTyped(question.ask.slice(0, Math.floor(question.ask.length * Math.min(1, elapsed / duration))));
        if (elapsed >= duration) { phase = "send"; phaseStart = now; setStage("send"); }
      } else if (phase === "send" && elapsed >= 180) {
        phase = "question"; phaseStart = now; setTyped(""); setStage("question");
      } else if (phase === "question" && elapsed >= 240) {
        setStage("result"); setTyped(""); frame.current = null;
        return;
      }
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [cancelPlayback, consumeAutoplay]);
  // A single visual walkthrough, only when the actual chat enters the viewport. Static complete
  // content is rendered on the server and retained for reduced motion, no script or no observer.
  useEffect(() => {
    setReady(true);
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onPreference = () => {
      if (media.matches) { consumeAutoplay(); cancelPlayback(); setPlayed(false); }
    };
    media.addEventListener("change", onPreference);
    if (media.matches) consumeAutoplay();
    else if (!autoplayConsumed.current && chatFrame.current && "IntersectionObserver" in window) {
      observer.current = new IntersectionObserver(entries => {
        if (autoplayConsumed.current || !entries.some(entry => entry.isIntersecting)) return;
        consumeAutoplay();
        if (!media.matches) play(QUESTIONS[0].id);
      }, { threshold: 0.08, rootMargin: "0px 0px -8% 0px" });
      observer.current.observe(chatFrame.current);
    }
    return () => {
      observer.current?.disconnect();
      observer.current = null;
      generation.current++;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      media.removeEventListener("change", onPreference);
    };
  }, [cancelPlayback, consumeAutoplay, play]);
  function select(id: string) {
    setPick(id);
    play(id);
  }
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    swipe.current = choices.current?.open && e.touches.length === 1 && !(e.target instanceof Element && e.target.closest("button, summary, a")) ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipe.current; swipe.current = null;
    if (!start || e.touches.length || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0], dx = t.clientX - start.x, dy = t.clientY - start.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    const i = QUESTIONS.findIndex(x => x.id === q.id);
    select(QUESTIONS[(i + (dx < 0 ? 1 : QUESTIONS.length - 1)) % QUESTIONS.length].id);
  };
  // The tab pattern: one stop in the tab order, arrows (and Home/End) move between the questions and pick them.
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const i = QUESTIONS.findIndex((x) => x.id === q.id);
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % QUESTIONS.length
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + QUESTIONS.length) % QUESTIONS.length
      : e.key === "Home" ? 0 : e.key === "End" ? QUESTIONS.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    // Automatic tabs must present the selected panel without noticeable delay. Deliberate
    // click/Enter/Space or Play/Replay still plays the visual walkthrough.
    consumeAutoplay();
    cancelPlayback();
    setInstant(true);
    setPick(QUESTIONS[next].id);
    document.getElementById(`landing-q-${QUESTIONS[next].id}`)?.focus();
  };
  return (
    <div className="landing-demo" data-testid="landing-demo" data-stage={stage} data-ready={ready ? "" : undefined} data-instant={instant ? "" : undefined} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => { swipe.current = null; }}>
      <div className="landing-chat-frame" ref={chatFrame}>
        <div className="landing-demo-window-head"><span className="landing-demo-title"><Icon name="ask" /> <strong>Ask DearPolicy</strong></span>
          {ready && played ? <button type="button" className="landing-play-demo" aria-label={actionLabel} onClick={() => stage === "result" ? play(q.id) : cancelPlayback()}><span className="landing-play-reserve" aria-hidden="true">Show answer</span><span className="landing-play-label">{shortAction}</span><Icon name="arrowRight" /></button>
            : <span className="landing-play-demo landing-play-placeholder" aria-hidden="true"><span className="landing-play-reserve">Show answer</span><span className="landing-play-label">Replay</span><Icon name="arrowRight" /></span>}
        </div>
        <div className="landing-chat-content">
      {/* One lasting live region announces each complete selected answer, not the visual typing or partial words. */}
      <div className="landing-chat" id="landing-demo-answer" role="tabpanel" aria-labelledby={`landing-q-${q.id}`} aria-live="polite">
        <p className="landing-bubble landing-bubble-you" key={`ask-${q.id}`}><span className="landing-demo-label">Question</span>{q.ask}</p>
        <div className="landing-bubble landing-bubble-dp" data-silent={excerpt ? undefined : ""} key={`answer-${q.id}`}>
          <span className="landing-demo-label landing-demo-answer-label">What the policy says</span>
          <p>{q.answer}</p>
          <p className="landing-cite"><Icon name="documents" /> {q.cite}</p>
        </div>
      </div>
      {/* Noninteractive, hidden grid sizing only: keep all four states the same height at any text size. */}
      <div className="landing-chat-reserve" aria-hidden="true">
        {QUESTIONS.map(x => <div className="landing-measure-chat" key={x.id}>
          <p className="landing-measure-question"><span className="landing-demo-label">Question</span>{x.ask}</p>
          <div className="landing-measure-answer"><span className="landing-demo-label landing-demo-answer-label">What the policy says</span><p>{x.answer}</p><p className="landing-measure-cite"><Icon name="documents" /> {x.cite}</p></div>
        </div>)}
      </div>
        </div>
        <div className="landing-demo-composer" aria-hidden="true">
          <div className="landing-composer-reserve">{QUESTIONS.map(x => <span key={x.id}>{x.ask}</span>)}</div>
          <span className="landing-composer-text" data-testid="demo-typed-question">{stage === "typing" || stage === "send" ? typed : played ? "Choose another question" : "Watch the question appear"}</span>
          <span className="landing-composer-send" data-sending={stage === "send" ? "" : undefined}>Send <Icon name="arrowRight" /></span>
        </div>
      </div>
      <div className="landing-source-panel" aria-hidden="true">
        <div className="landing-source-label"><Icon name="documents" /> {excerpt ? "Policy page" : "Source check"}</div>
        <div className="landing-source-content">
          <div className="landing-source-reserve" aria-hidden="true">
            {QUESTIONS.map(x => x.excerpt ? <div className="landing-measure-doc" data-card={x.excerpt.card} key={x.id}>
              <div className="landing-measure-head"><Icon name={x.excerpt.icon} /><span><b>{x.excerpt.title}</b><small>{x.excerpt.page}</small></span></div>
              <dl className="landing-measure-rows"><div className="landing-measure-row"><dt>{x.excerpt.label}</dt><dd>{x.excerpt.amount}</dd></div></dl>
              <p className="landing-measure-condition">{x.excerpt.condition}</p>
            </div> : <div className="landing-measure-missing" key={x.id}><Icon name="search" /><strong>No matching wording</strong><span>Check with the insurer.</span></div>)}
          </div>
        {excerpt && (
          <div key={q.id} className="landing-source-stack">
            <div className="landing-doc" data-card={excerpt.card} aria-hidden="true">
              <div className="landing-doc-head"><Icon name={excerpt.icon} /><span><b>{excerpt.title}</b><small>{excerpt.page}</small></span></div>
              <dl className="landing-doc-rows">
                <div className="landing-doc-row"><dt>{excerpt.label}</dt><dd>{excerpt.amount}</dd></div>
              </dl>
              <p className="landing-doc-condition">{excerpt.condition}</p>
            </div>
          </div>
        )}
        {!excerpt && <div className="landing-source-missing" key={q.id}><Icon name="search" /><strong>No matching wording</strong><span>Check with the insurer.</span></div>}
        </div>
      </div>
      <details className="landing-demo-choices" ref={choices}>
        <summary>Try another question</summary>
      <div className="landing-demo-picks" role="tablist" aria-label="Try a question">
        {QUESTIONS.map((x) => (
          <button key={x.id} type="button" role="tab" id={`landing-q-${x.id}`} aria-selected={x.id === q.id} aria-controls="landing-demo-answer"
            tabIndex={x.id === q.id ? 0 : -1} className="landing-pick" onClick={() => select(x.id)} onKeyDown={onKey}>{x.chip}</button>
        ))}
      </div>
      </details>
    </div>
  );
}
