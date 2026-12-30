"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";

/** Illustrative lifestyle photography and an abridged policy excerpt; no household records or claim decision. */
export function LandingProductPreview({ guided = false }: { guided?: boolean }) {
  if (guided) return <figure className="landing-product landing-outcome-hero" data-hero-variant="care" aria-label="Illustrative policy excerpt with invented details">
    <img className="landing-outcome-hero-photo" src="/dearpolicy-hero-care.webp" alt="" width={1200} height={800} fetchPriority="high" />
    <div className="landing-hero-proof">
      <div className="landing-hero-proof-head"><span className="landing-hero-proof-icon"><Icon name="pulse" /></span><div><strong>Critical illness</strong><small>Illustration · invented details</small></div></div>
      <div className="landing-hero-proof-value"><strong>Named illnesses</strong><span>in the policy</span></div>
      <p className="landing-hero-proof-condition">As listed in the schedule.</p>
      <div className="landing-hero-proof-source"><Icon name="documents" /><span>Harbourline CI Protect<br /><b>Policy schedule · Page 1</b></span></div>
    </div>
  </figure>;
  return <figure className="landing-product landing-outcome-hero" data-hero-variant="care" aria-label="Illustrative policy excerpt with invented details">
    <img className="landing-outcome-hero-photo" src="/dearpolicy-hero-care.webp" alt="" width={1200} height={800} fetchPriority="high" />
    <div className="landing-hero-proof">
      <div className="landing-hero-proof-head"><span className="landing-hero-proof-icon"><Icon name="hospital" /></span><div><strong>Hospital cash</strong><small>Illustration · invented details</small></div></div>
      <div className="landing-hero-proof-value"><strong>From day 2</strong><span>in hospital</span></div>
      <p className="landing-hero-proof-condition">Up to 30 days a year.</p>
      <div className="landing-hero-proof-source"><Icon name="documents" /><span>Harbourline HospitalCare<br /><b>Benefit table · Page 3</b></span></div>
    </div>
  </figure>;
}

const OUTCOMES = [
  { title: "One less thing to look for", text: "Keep your insurance documents together.", kind: "library", photo: "/dearpolicy-organised.webp" },
  { title: "For the people you look after", text: "Link each document to the right family member.", kind: "person", photo: "/dearpolicy-family-care.webp" },
  { title: "Know what to ask next", text: "Read the exact wording before speaking to your insurer.", kind: "source", photo: "/dearpolicy-prepared.webp" },
] as const;

export function LandingOutcomes() {
  const track = useRef<HTMLUListElement>(null);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const pendingRef = useRef<number | null>(null);
  const [pending, setPending] = useState<number | null>(null);
  const controlIndex = pending ?? index;

  useEffect(() => { setReady(true); }, []);

  const offsets = () => {
    const el = track.current;
    if (!el) return [];
    const first = el.children[0] as HTMLElement | undefined;
    return Array.from(el.children, child => (child as HTMLElement).offsetLeft - (first?.offsetLeft ?? 0));
  };
  function clearPending() {
    if (pendingRef.current === null) return;
    pendingRef.current = null;
    setPending(null);
  }
  function choose(next: number) {
    const el = track.current;
    if (!el) return;
    const target = Math.min(OUTCOMES.length - 1, Math.max(0, next));
    const offset = offsets()[target];
    if (offset === undefined) return;
    if (Math.abs(el.scrollLeft - offset) <= 1) {
      clearPending();
    } else {
      pendingRef.current = target;
      setPending(target);
    }
    el.scrollTo({ left: offset, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  function onScroll() {
    const el = track.current;
    if (!el) return;
    const positions = offsets();
    const nearest = positions.reduce((best, offset, i) => Math.abs(offset - el.scrollLeft) < Math.abs(positions[best] - el.scrollLeft) ? i : best, 0);
    setIndex(nearest);
    const target = pendingRef.current;
    if (target !== null && Math.abs(positions[target] - el.scrollLeft) <= 1) clearPending();
  }
  function onKey(e: React.KeyboardEvent<HTMLUListElement>) {
    if (e.target !== e.currentTarget) return;
    const current = pendingRef.current ?? index;
    const next = e.key === "ArrowRight" ? current + 1 : e.key === "ArrowLeft" ? current - 1 : e.key === "Home" ? 0 : e.key === "End" ? OUTCOMES.length - 1 : undefined;
    if (next === undefined) return;
    e.preventDefault();
    choose(next);
  }

  return <div className="landing-outcome-carousel" role="region" aria-roledescription="carousel" aria-label="Explore what DearPolicy helps you do" aria-description="Illustrative lifestyle scenes">
    <div className="landing-outcome-controls">
      {ready && <div className="landing-outcome-buttons">
        <div className="landing-outcome-dots" role="group" aria-label="Choose an outcome">{OUTCOMES.map((item, i) => <button type="button" key={item.kind} aria-controls="landing-outcome-track" aria-pressed={index===i} aria-label={`Show outcome ${i+1}: ${item.title}`} onClick={() => choose(i)}><span /></button>)}</div>
        <span aria-live="polite" aria-atomic="true">{index + 1} of {OUTCOMES.length}</span>
        <button type="button" aria-controls="landing-outcome-track" aria-label="Previous outcome" aria-disabled={controlIndex === 0} onClick={() => choose((pendingRef.current ?? index) - 1)}><Icon name="arrowRight" /></button>
        <button type="button" aria-controls="landing-outcome-track" aria-label="Next outcome" aria-disabled={controlIndex === OUTCOMES.length - 1} onClick={() => choose((pendingRef.current ?? index) + 1)}><Icon name="arrowRight" /></button>
      </div>}
    </div>
    <ul id="landing-outcome-track" className="landing-steps" ref={track} role="list" aria-label="What you can do with DearPolicy" tabIndex={0} onScroll={onScroll} onKeyDown={onKey} onPointerDown={clearPending} onWheel={clearPending}>
      {OUTCOMES.map((item, i) => <li key={item.title} className="landing-outcome-slide" data-outcome={item.kind}>
        {/* Original generated illustrative lifestyle photography, not actual customers or outcomes. */}
        <figure className="landing-outcome-photo"><img src={item.photo} alt="" width={900} height={600} loading="lazy" decoding="async" draggable={false} /></figure>
        <div className="landing-outcome-content">
          <div className="landing-outcome-copy"><span className="landing-outcome-count">0{i + 1}</span><h3>{item.title}</h3><p>{item.text}</p></div>
        </div>
      </li>)}
    </ul>
  </div>;
}
