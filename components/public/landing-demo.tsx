"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";

/** One illustrated policy question, repeated visually only while visible and motion is permitted. */
const QUESTION = {
  ask: "Mei broke her wrist at school. What does her policy say?",
  answer: <>Mei&rsquo;s <strong>Harbourline Family PA</strong> schedule lists a <strong>Fractures</strong> benefit of up to <strong className="landing-figure">S$2,000</strong> per accident, for an injury caused by an accident.</>,
  cite: "Harbourline Family PA Schedule 2026 · Table of benefits · page 2",
};
const ANSWER_DWELL_MS = 8000;

export function LandingDemo() {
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
