"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { useGuidedEntryMode } from "@/components/guided-entry-mode";

/** One illustrated policy question, repeated visually only while visible and motion is permitted. */
const QUESTION = {
  ask: "Mei broke her wrist at school. What does her policy say?",
  answer: <>Mei&rsquo;s <strong>Harbourline Family PA</strong> schedule lists a <strong>Fractures</strong> benefit of up to <strong className="landing-figure">S$2,000</strong> per accident, for an injury caused by an accident.</>,
  cite: "Harbourline Family PA Schedule 2026 · Table of benefits · page 2",
};
const ANSWER_DWELL_MS = 8000;

function LegacyLandingDemo() {
  const [ready, setReady] = useState(false);
  const [canAnimate, setCanAnimate] = useState(false);
  const [paused, setPaused] = useState(false);
  const [instant, setInstant] = useState(true);
  const [stage, setStage] = useState<"typing" | "send" | "question" | "result">("result");
  const [typed, setTyped] = useState("");
  const frame = useRef<number | null>(null);
  const dwell = useRef<number | null>(null);
  const generation = useRef(0);
  const chatFrame = useRef<HTMLDivElement>(null);
  const actionLabel = paused ? "Resume animation" : "Pause animation";
  const shortAction = paused ? "Resume" : "Pause";
  const cancelPlayback = useCallback((showAnswer: boolean = true) => {
    generation.current++;
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (dwell.current !== null) window.clearTimeout(dwell.current);
    frame.current = null;
    dwell.current = null;
    if (showAnswer) {
      setStage("result");
      setTyped("");
      setInstant(true);
    }
  }, []);
  useEffect(() => {
    setReady(true);
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const supported = "IntersectionObserver" in window;
    let visible = false;
    let running = false;
    const eligible = () => supported && visible && !media.matches && !paused && document.visibilityState === "visible";
    const begin = () => {
      cancelPlayback();
      if (!eligible()) { running = false; return; }
      running = true;
      setInstant(false);
      const run = generation.current;
      const duration = Math.min(2000, Math.max(650, QUESTION.ask.length * 24));
      let phase: "typing" | "send" | "question" = "typing";
      let phaseStart = performance.now();
      setStage("typing");
      const step = (now: number) => {
        if (generation.current !== run) return;
        if (!eligible()) { running = false; sync(); return; }
        const elapsed = now - phaseStart;
        if (phase === "typing") {
          setTyped(QUESTION.ask.slice(0, Math.floor(QUESTION.ask.length * Math.min(1, elapsed / duration))));
          if (elapsed >= duration) { phase = "send"; phaseStart = now; setStage("send"); }
        } else if (phase === "send" && elapsed >= 180) {
          phase = "question"; phaseStart = now; setTyped(""); setStage("question");
        } else if (phase === "question" && elapsed >= 240) {
          setStage("result"); setTyped(""); frame.current = null;
          // Give a person time to read the complete wording and highlighted source before repeating.
          dwell.current = window.setTimeout(() => {
            if (generation.current !== run) return;
            if (!eligible()) { running = false; sync(); return; }
            begin();
          }, ANSWER_DWELL_MS);
          return;
        }
        frame.current = requestAnimationFrame(step);
      };
      frame.current = requestAnimationFrame(step);
    };
    const sync = () => {
      setCanAnimate(supported && !media.matches);
      if (eligible()) { if (!running) begin(); }
      else { running = false; cancelPlayback(); }
    };
    const observer = supported && chatFrame.current ? new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      sync();
    }, { threshold: 0.08, rootMargin: "0px 0px -8% 0px" }) : null;
    if (observer && chatFrame.current) observer.observe(chatFrame.current);
    media.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      observer?.disconnect();
      media.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      cancelPlayback(false);
    };
  }, [paused, cancelPlayback]);

  return (
    <div className="landing-demo" data-testid="landing-demo" data-stage={stage} data-ready={ready ? "" : undefined} data-instant={instant ? "" : undefined}>
      <div className="landing-chat-frame" ref={chatFrame}>
        <div className="landing-demo-window-head"><span className="landing-demo-title"><Icon name="ask" /> <strong>Ask DearPolicy</strong></span>
          {ready && canAnimate ? <button type="button" className="landing-play-demo" aria-label={actionLabel} onClick={() => { if (!paused) cancelPlayback(); setPaused(!paused); }}><span className="landing-play-reserve" aria-hidden="true">Resume</span><span className="landing-play-label">{shortAction}</span></button>
            : <span className="landing-play-demo landing-play-placeholder" aria-hidden="true"><span className="landing-play-reserve">Resume</span><span className="landing-play-label">Pause</span></span>}
        </div>
        <div className="landing-chat-content">
          {/* The complete transcript remains accessible; visual looping never announces individual characters or repeats a live region. */}
          <div className="landing-chat" id="landing-demo-answer" role="group" aria-label="Illustrated policy answer">
            <p className="landing-bubble landing-bubble-you">{QUESTION.ask}</p>
            <div className="landing-bubble landing-bubble-dp">
              
              <p>{QUESTION.answer}</p>
              <p className="landing-cite"><Icon name="documents" /> {QUESTION.cite}</p>
            </div>
          </div>
          <div className="landing-chat-reserve" aria-hidden="true">
            <div className="landing-measure-chat">
              <p className="landing-measure-question">{QUESTION.ask}</p>
              <div className="landing-measure-answer"><p>{QUESTION.answer}</p><p className="landing-measure-cite"><Icon name="documents" /> {QUESTION.cite}</p></div>
            </div>
          </div>
        </div>
        <div className="landing-demo-composer" aria-hidden="true">
          <div className="landing-composer-reserve"><span>{QUESTION.ask}</span></div>
          <span className="landing-composer-text" data-testid="demo-typed-question">{stage === "typing" || stage === "send" ? typed : "What would you like to know?"}</span>
          <span className="landing-composer-send" data-sending={stage === "send" ? "" : undefined}>Send <Icon name="arrowRight" /></span>
        </div>
      </div>

    </div>
  );
}

type Excerpt = { card: string; icon: IconName; title: string; page: string; label: string; amount: string; condition: string };
type Question = { id: string; chip: string; ask: string; excerpt?: Excerpt; answer: React.ReactNode; cite: string };

// Fictional fixed-topic examples only in guided mode; no live lookup or claim assessment.
const GUIDED_QUESTIONS: Question[] = [
  { id: "life", chip: "Life sum assured", ask: "What life insurance sum assured is printed for Lin?",
    excerpt: { card: "life", icon: "heart", title: "Harbourline Life Protect", page: "Page 1", label: "Death sum assured", amount: "S$200,000", condition: "Printed death sum assured" },
    answer: <>Lin&rsquo;s fictional schedule states a <strong>death sum assured</strong> of <strong className="landing-figure">S$200,000</strong>. This is not a claim estimate.</>,
    cite: "Harbourline Life Protect · Policy schedule · page 1" },
  { id: "ci", chip: "Critical illness", ask: "What critical illness amount is printed for Wei?",
    excerpt: { card: "ci", icon: "pulse", title: "Harbourline CI Protect", page: "Page 1", label: "Critical illness", amount: "S$150,000", condition: "For critical illness named in the policy" },
    answer: <>Wei&rsquo;s fictional schedule states <strong className="landing-figure">S$150,000</strong> for critical illness named in the policy. This is not a claim estimate.</>,
    cite: "Harbourline CI Protect · Policy schedule · page 1" },
  { id: "accident", chip: "Personal accident", ask: "What personal accident limit is printed for Mei?",
    excerpt: { card: "accident", icon: "bandage", title: "Harbourline Family PA", page: "Page 2", label: "Personal accident sum insured", amount: "S$50,000", condition: "Printed personal accident sum insured" },
    answer: <>Mei&rsquo;s fictional schedule states a <strong className="landing-figure">S$50,000</strong> personal accident sum insured. The insurer decides any claim.</>,
    cite: "Harbourline Family PA · Policy schedule · page 2" },
  { id: "cancellation", chip: "Cancellation terms", ask: "What do these papers say about cancellation?",
    answer: <>We can&rsquo;t confirm cancellation terms from these fictional papers. That doesn&rsquo;t mean there are none. Check the policy wording or ask the insurer.</>,
    cite: "No confirmed source in this example" },
];

function GuidedLandingDemo() {
  const questions = GUIDED_QUESTIONS;
  const [pick, setPick] = useState(questions[0].id);
  const q = questions.find(x => x.id === pick) ?? questions[0];
  const excerpt = q.excerpt;
  const onKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const i = questions.findIndex(x => x.id === q.id);
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % questions.length
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + questions.length) % questions.length
      : e.key === "Home" ? 0 : e.key === "End" ? questions.length - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    setPick(questions[next].id);
    document.getElementById(`landing-q-${questions[next].id}`)?.focus();
  };
  return (
    <div className="landing-demo landing-guided-demo" data-testid="landing-demo" data-stage="result" data-instant="">
      <div className="landing-chat-frame">
        <div className="landing-demo-window-head"><span className="landing-demo-title"><Icon name="documents" /> <strong>Policy topics</strong></span></div>
        <div className="landing-chat-content">
          <div className="landing-chat" id="landing-demo-answer" role="tabpanel" aria-labelledby={`landing-q-${q.id}`} aria-live="polite">
            <p className="landing-bubble landing-bubble-you" key={`ask-${q.id}`}><span className="landing-demo-label">Topic</span>{q.ask}</p>
            <div className="landing-bubble landing-bubble-dp" data-silent={excerpt ? undefined : ""} key={`answer-${q.id}`}>
              <span className="landing-demo-label landing-demo-answer-label">What the policy says</span>
              <p>{q.answer}</p>
              <p className="landing-cite"><Icon name="documents" /> {q.cite}</p>
            </div>
          </div>
          <div className="landing-chat-reserve" aria-hidden="true">
            {questions.map(x => <div className="landing-measure-chat" key={x.id}>
              <p className="landing-measure-question"><span className="landing-demo-label">Topic</span>{x.ask}</p>
              <div className="landing-measure-answer"><span className="landing-demo-label landing-demo-answer-label">What the policy says</span><p>{x.answer}</p><p className="landing-measure-cite"><Icon name="documents" /> {x.cite}</p></div>
            </div>)}
          </div>
        </div>
      </div>
      <div className="landing-source-panel" aria-hidden="true">
        <div className="landing-source-label"><Icon name="documents" /> {excerpt ? "Policy page" : "Source check"}</div>
        <div className="landing-source-content">
          <div className="landing-source-reserve" aria-hidden="true">
            {questions.map(x => x.excerpt ? <div className="landing-measure-doc" data-card={x.excerpt.card} key={x.id}>
              <div className="landing-measure-head"><Icon name={x.excerpt.icon} /><span><b>{x.excerpt.title}</b><small>{x.excerpt.page}</small></span></div>
              <dl className="landing-measure-rows"><div className="landing-measure-row"><dt>{x.excerpt.label}</dt><dd>{x.excerpt.amount}</dd></div></dl>
              <p className="landing-measure-condition">{x.excerpt.condition}</p>
            </div> : <div className="landing-measure-missing" key={x.id}><Icon name="info" /><strong>No confirmed source</strong><span>Check the policy wording.</span></div>)}
          </div>
          {excerpt && <div key={q.id} className="landing-source-stack">
            <div className="landing-doc" data-card={excerpt.card} aria-hidden="true">
              <div className="landing-doc-head"><Icon name={excerpt.icon} /><span><b>{excerpt.title}</b><small>{excerpt.page}</small></span></div>
              <dl className="landing-doc-rows"><div className="landing-doc-row"><dt>{excerpt.label}</dt><dd>{excerpt.amount}</dd></div></dl>
              <p className="landing-doc-condition">{excerpt.condition}</p>
            </div>
          </div>}
          {!excerpt && <div className="landing-source-missing" key={q.id}><Icon name="info" /><strong>No confirmed source</strong><span>Check the policy wording.</span></div>}
        </div>
      </div>
      <div className="landing-demo-choices">
        <div className="landing-demo-picks" role="tablist" aria-label="Try a policy topic">
          {questions.map(x => <button key={x.id} type="button" role="tab" id={`landing-q-${x.id}`} aria-selected={x.id === q.id} aria-controls="landing-demo-answer"
            tabIndex={x.id === q.id ? 0 : -1} className="landing-pick" onClick={() => setPick(x.id)} onKeyDown={onKey}>{x.chip}</button>)}
        </div>
      </div>
    </div>
  );
}

export function LandingDemo() {
  const mode = useGuidedEntryMode();
  return mode === "legacy" ? <LegacyLandingDemo /> : <GuidedLandingDemo />;
}
