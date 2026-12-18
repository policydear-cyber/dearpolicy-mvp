"use client";
import { useEffect } from "react";
import { Icon, type IconName } from "@/components/icons";
import { PolicySheet } from "@/components/policy-sheet";

/**
 * The landing page's scroll story (DC, 18 Dec: a page whose scrolling plays one story). One drawn scene stays on screen
 * while the three outcomes scroll past it, and the scene follows them: a messy pile of a made-up family's policies
 * (scene 0) is gathered into one place (1), each policy goes to the person it covers (2), and a question about one of
 * them is answered from it with its page (3). The scene is decoration (aria-hidden): the outcomes beside it say the same
 * thing in words. It reads no session or data and calls nothing (scripts/public-site/auth-boundary-test.ts).
 *
 * Nothing depends on the script. Without it, or for a visitor who asks for reduced motion, the page shows the finished
 * scene (3) beside an ordinary list: the scene only moves once LandingStory has set data-story and data-scene, and the
 * hiding rules also need the landing's data-motion="on" (landing-reveal.tsx), which is only set when motion is allowed.
 */

// Six policies of the made-up Tan family (the same family and insurer as the hero's demo). Positions are in hundredths
// of the scene's width (x) and height (y): m = messy pile, g = gathered in one place, p = with its person.
type Sheet = { person: 1 | 2 | 3; card: string; icon: IconName; title: string; m: [number, number, number]; g: [number, number]; p: [number, number]; asked?: true };
const SHEETS: Sheet[] = [
  { person: 1, card: "ci", icon: "pulse", title: "Critical illness", m: [6, 30, -16], g: [10, 15], p: [8, 21] },
  { person: 1, card: "death", icon: "heart", title: "Life", m: [31, 8, 11], g: [40, 15], p: [11, 29] },
  { person: 2, card: "hospital", icon: "hospital", title: "Hospital", m: [58, 26, -7], g: [70, 15], p: [40, 21] },
  { person: 2, card: "death", icon: "heart", title: "Life", m: [16, 52, 21], g: [10, 47], p: [43, 29] },
  { person: 3, card: "hospital", icon: "hospital", title: "Hospital", m: [66, 54, -22], g: [40, 47], p: [71, 21] },
  { person: 3, card: "accident", icon: "bandage", title: "Accident", m: [40, 36, 14], g: [70, 47], p: [74, 29], asked: true },
];
const PEOPLE: Array<{ person: 1 | 2 | 3; name: string; x: number }> = [{ person: 1, name: "Wei", x: 19 }, { person: 2, name: "Lin", x: 51 }, { person: 3, name: "Mei", x: 82 }];

/** The drawn scene. Its default (no data-scene) is the finished one: each policy with its person, and the answer. */
export function LandingStoryStage() {
  return (
    <div className="landing-story-pin">
      <div className="landing-story-stage" aria-hidden="true">
        <span className="landing-story-madeup">Made-up family</span>
        <div className="landing-story-tray"><b>The Tan family</b><small>6 policies</small></div>
        {PEOPLE.map((p) => <b key={p.name} className="landing-story-name" data-person={p.person} style={{ left: `${p.x}%` }}>{p.name}</b>)}
        {SHEETS.map((s, i) => (
          <div key={i} className="landing-story-sheet" data-person={s.person} data-asked={s.asked ? "" : undefined}
            style={{ "--i": i, "--mx": s.m[0], "--my": s.m[1], "--mr": `${s.m[2]}deg`, "--gx": s.g[0], "--gy": s.g[1], "--px": s.p[0], "--py": s.p[1] } as React.CSSProperties}>
            <PolicySheet card={s.card} icon={s.icon} title={s.title} />
          </div>
        ))}
        <div className="landing-story-chat">
          <p className="landing-story-q">Mei broke her wrist. Is she covered?</p>
          <div className="landing-story-a">
            <p>Mei&rsquo;s <strong>Harbourline Family PA</strong> lists <strong>Fractures</strong>: up to <strong className="landing-figure">S$2,000</strong> per accident, for an injury caused by an accident.</p>
            <p className="landing-cite"><Icon name="documents" /> Table of benefits · page 2</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Plays the story: the scene shows the last outcome whose heading has passed a line on the screen (on a phone, where the
 * scene is held below the words, a little above the scene), or the messy pile before the first one has. Runs only when the visitor allows
 * motion.
 */
export function LandingStory() {
  useEffect(() => {
    const story = document.querySelector<HTMLElement>("[data-testid='landing-story']");
    if (!story || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const steps = Array.from(story.querySelectorAll<HTMLElement>(".landing-steps > li"));
    if (!steps.length) return;
    const phone = window.matchMedia("(max-width: 720px)");
    const pin = story.querySelector<HTMLElement>(".landing-story-pin");
    let frame = 0;
    const update = () => {
      frame = 0;
      // On a phone the scene is held at the foot of the screen: an outcome counts once it has fully risen above it.
      const line = phone.matches && pin ? pin.getBoundingClientRect().top - 160 : window.innerHeight * 0.62;
      let scene = 0;
      steps.forEach((li, i) => { const h = li.querySelector("h3") ?? li; if (h.getBoundingClientRect().top < line) scene = i + 1; });
      const value = String(scene);
      if (story.dataset.scene !== value) story.dataset.scene = value;
      steps.forEach((li, i) => { if (i + 1 === scene) li.dataset.active = ""; else delete li.dataset.active; });
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    story.dataset.story = "on";
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
      delete story.dataset.story; delete story.dataset.scene;
    };
  }, []);
  return null;
}
