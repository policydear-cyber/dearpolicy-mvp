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

// Kept short on purpose (DC, 18 Nov: "too many words"): one line per step, one line per limit. The hero example is the proof.
const STEPS: Array<{ title: string; text: string }> = [
  { title: "Upload your documents", text: "Any insurer, in English. PDFs, scans or photos." },
  { title: "Link each one to a person", text: "Mei\u2019s policy stays Mei\u2019s." },
  { title: "Ask in plain words", text: "Answers show the page they came from." },
];

const LIMITS: Array<{ icon: IconName; text: string }> = [
  { icon: "documents", text: "Amounts keep the currency your document prints. If it shows only \u201c$\u201d, DearPolicy reads it in the currency you choose when you sign up." },
  { icon: "fileOff", text: "Pages it couldn\u2019t read are named, so you know where to look." },
  { icon: "info", text: "It isn\u2019t financial advice and doesn\u2019t sell insurance. Your insurer decides what is paid." },
];

export default function WelcomePage() {
  return (
    <div className="landing" data-testid="landing">
      <LandingReveal />
      <section className="landing-hero" aria-labelledby="landing-title">
        <h1 id="landing-title">Know what your insurance actually covers.</h1>
        <div className="landing-hero-text">
          <p className="landing-lead">
            Ask plain questions about your family&rsquo;s policies. DearPolicy answers from your own documents and shows
            the page it used.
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
        <h2 id="landing-how" data-reveal="">How it works</h2>
        <ol className="landing-steps">
          {STEPS.map((step, i) => (
            <li key={step.title} data-reveal="">
              <StepPicture step={i} />
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-section landing-limits" aria-labelledby="landing-limits">
        <div className="landing-limits-head" data-reveal="">
          <h2 id="landing-limits">Honest about limits</h2>
          <p className="landing-learn">New to insurance? <Link className="text-link" href="/learn">Read the free guides <Icon name="arrowRight" /></Link></p>
        </div>
        <ul className="landing-grid">
          {LIMITS.map((item) => (
            <li key={item.text} data-reveal="">
              <span className="landing-icon" aria-hidden="true"><Icon name={item.icon} /></span>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <PricingSection />

      <section className="landing-section landing-cta" aria-labelledby="landing-start" data-reveal="">
        <div className="landing-cta-text">
          <h2 id="landing-start">See what your own policies say</h2>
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
