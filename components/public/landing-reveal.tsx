"use client";
import { useEffect } from "react";

/**
 * Scroll entrances for the landing page. Parts marked `data-reveal` rise in, a little after each other, the first time
 * they come into view. Content is never hidden unless this has run: the page sets `data-motion="on"` only from here, and
 * only when the visitor has not asked for reduced motion, so without script (or with motion off) everything is simply
 * there. Calls no service and reads nothing (scripts/public-site/auth-boundary-test.ts).
 */
export function LandingReveal() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>("[data-testid='landing']");
    if (!root || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const parts = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    // Anything already on screen when the page opens is shown at once (the hero has its own entrance).
    const fold = window.innerHeight;
    for (const el of parts) if (el.getBoundingClientRect().top < fold * 0.9) el.dataset.in = "";
    root.dataset.motion = "on";
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = ""; io.unobserve(e.target); }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    for (const el of parts) if (!("in" in el.dataset)) io.observe(el);
    return () => io.disconnect();
  }, []);
  return null;
}
