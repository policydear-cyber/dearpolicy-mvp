"use client";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";

/** Simplified, explicitly illustrative product views using the same invented household and policies as LandingDemo.
 * They illustrate the Documents/Library, linked-person filter and SourceList concepts already in the app.
 * No data fetching, live account, fake interactive product controls, invented amounts or coverage verdicts. */
const SAMPLE = [
  { title: "Harbourline Family PA", person: "Mei", mark: "PA" },
  { title: "Harbourline HospitalCare", person: "Lin", mark: "HC" },
  { title: "Harbourline CI Protect", person: "Wei", mark: "CI" },
] as const;

function SampleDocuments() {
  return <div className="landing-product-library">
    <div className="landing-product-bar"><Icon name="documents" /><strong>Documents</strong></div>
    <div className="landing-product-library-head"><b>Library</b></div>
    <ul className="landing-product-rows" role="list">
      {SAMPLE.map(doc => <li key={doc.title}><span className="landing-product-file" data-mark={doc.mark}><Icon name="documents" /></span><span><b>{doc.title}</b><small>Linked to {doc.person}</small></span></li>)}
    </ul>
  </div>;
}

export function LandingProductPreview() {
  return <figure className="landing-product" aria-label="Illustrative DearPolicy product view using invented household details">
    <div className="landing-product-frame">
      <SampleDocuments />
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
      <p>See how it works</p>
      {ready && <div className="landing-outcome-buttons">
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
