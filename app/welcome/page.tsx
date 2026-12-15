import type { Metadata } from "next";
import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import { PolicySheet } from "@/components/policy-sheet";
import { SITE_DESCRIPTION } from "@/lib/public-site/site";
import { PricingSection } from "@/components/public/pricing-section";
import { LandingDemo } from "@/components/public/landing-demo";
import { LandingReveal } from "@/components/public/landing-reveal";

/**
 * The public landing page: what a signed-out visitor sees at "/" (middleware.ts serves this page there; the address
 * bar keeps "/"). Static text only: it reads no session, household, document or chat data and calls no service.
 *
 * Wording follows the marketing plan's rules (/mnt/project-files/marketing/PLAN.md, section 3): no promised payouts,
 * no accuracy figures, never "advice", no endorsement or security claims, and the example uses a made-up family and
 * a made-up insurer.
 */
export const metadata: Metadata = {
  title: "DearPolicy · Know what your insurance actually covers",
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION, url: "/", siteName: "DearPolicy", type: "website" },
};

// The page sells what changes for a family, not features (DC, 15 Dec: "sells the outcomes and feelings, rather than
// features"). Kept short (DC, 18 Nov: "too many words"): one line per outcome. The hero's demo is the proof.
const OUTCOMES: Array<{ title: string; text: string }> = [
  { title: "All your family\u2019s policies in one place", text: "No more digging through drawers and emails for the right paper. Any insurer, in English: PDFs, scans or photos." },
  { title: "Clear on whose policy is whose", text: "Each policy sits with the person it covers, so Mei\u2019s cover stays Mei\u2019s." },
  { title: "Calm when something happens", text: "Ask in plain words when it matters, and see what the policy lists, with the page it came from." },
];

// What a household should know before signing up, said once in small print rather than as a section of its own (the
// footer also says it is not financial advice and that the insurer decides what is paid).
const FINE_PRINT: Array<{ text: string }> = [
  { text: "Amounts keep the currency your document prints. If it shows only \u201c$\u201d, DearPolicy reads it in the currency you choose when you sign up." },
  { text: "Pages it couldn\u2019t read are named, so you know where to look." },
];

export default function WelcomePage() {
  return (
    <div className="landing" data-testid="landing">
      <LandingReveal />
      <section className="landing-hero" aria-labelledby="landing-title">
        <h1 id="landing-title">Know what your insurance actually covers.</h1>
        <div className="landing-hero-text">
          <p className="landing-lead">
            Peace of mind about your family&rsquo;s insurance. Ask in plain words and get answers from your own policies,
            with the page each answer came from.
          </p>
          <div className="landing-actions">
            <Link className="button primary" href="/signup" data-testid="landing-sign-up">Create an account</Link>
          </div>
          <p className="landing-start-note">Every account starts on Free, with no card needed.</p>
        </div>
        {/* The live thing: questions about a made-up family and insurer, answered from the drawn document they come from. */}
        <figure className="landing-example" aria-label="Example questions and answers, using a made-up family and insurer">
          <figcaption>Made-up family and insurer</figcaption>
          <LandingDemo />
        </figure>
      </section>

      <section className="landing-section landing-how" aria-labelledby="landing-how">
        <h2 id="landing-how" data-reveal="">What changes for your family</h2>
        <ul className="landing-steps" role="list">
          {OUTCOMES.map((item, i) => (
            <li key={item.title} data-reveal="">
              <StepPicture step={i} />
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
        <p className="landing-how-line" data-reveal="">
          How it works: upload your documents, link each one to a person, then ask. New to insurance?{" "}
          <Link className="text-link" href="/learn">Read the free guides <Icon name="arrowRight" /></Link>
        </p>
      </section>

      <PricingSection />

      <section className="landing-section landing-cta" aria-labelledby="landing-start" data-reveal="">
        <div className="landing-cta-text">
          <h2 id="landing-start">Get clear on your family&rsquo;s cover</h2>
          <div className="landing-actions">
            <Link className="button landing-cta-button" href="/signup">Create an account</Link>
            <span className="landing-signin">Already have one? <Link className="text-link" href="/login">Sign in</Link></span>
          </div>
        </div>
        {/* A fan of policy sheets, drawn: one sheet per kind of cover is how Home shows a person's cover. */}
        <div className="landing-fan">
          <PolicySheet card="ci" icon="pulse" title="Critical illness" />
          <PolicySheet card="death" icon="heart" title="Death" />
          <PolicySheet card="hospital" icon="hospital" title="Hospital stay" />
        </div>
      </section>

      <ul className="landing-fineprint" role="list" aria-label="Good to know">
        {FINE_PRINT.map((item) => <li key={item.text}>{item.text}</li>)}
      </ul>
    </div>
  );
}

/** Drawn pictures for the three steps, made of the same policy sheets as the rest of the product. Decoration only. */
function StepPicture({ step }: { step: number }) {
  if (step === 0) return <div className="landing-step-pic landing-pic-upload" aria-hidden="true">
    <span className="landing-pic-tray"><Icon name="upload" /></span>
    <PolicySheet card="hospital" icon="hospital" title="Schedule" />
    <PolicySheet card="accident" icon="bandage" title="Renewal" />
  </div>;
  if (step === 1) return <div className="landing-step-pic landing-pic-people" aria-hidden="true">
    {[["Wei", "ci", "pulse"], ["Lin", "hospital", "hospital"], ["Mei", "accident", "bandage"]].map(([name, card, icon], i) => (
      <span key={name} className="landing-pic-person" data-person={i + 1}>
        <b>{name}</b>
        <PolicySheet card={card} icon={icon as IconName} title="" />
      </span>
    ))}
  </div>;
  return <div className="landing-step-pic landing-pic-ask" aria-hidden="true">
    <span className="landing-pic-q">Is Mei covered?</span>
    <span className="landing-pic-a"><i /><i /><span className="landing-pic-cite"><Icon name="documents" />page 2</span></span>
  </div>;
}
