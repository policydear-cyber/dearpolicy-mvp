import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { PolicySheet } from "@/components/policy-sheet";
import { SHARE_IMAGE, SITE_DESCRIPTION } from "@/lib/public-site/site";
import { PricingSection } from "@/components/public/pricing-section";
import { LandingDemo } from "@/components/public/landing-demo";
import { LandingReveal } from "@/components/public/landing-reveal";
import { LandingStory, LandingStoryStage } from "@/components/public/landing-story";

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
  openGraph: { title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION, url: "/", siteName: "DearPolicy", type: "website", images: [SHARE_IMAGE] },
  // A shared link shows the large preview (SHARE_IMAGE: logo and line on the page colour).
  twitter: { card: "summary_large_image", title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION, images: [SHARE_IMAGE] },
};

const OUTCOMES = [
  { title: "Save your policies", text: "Keep PDFs, scans and photos together." },
  { title: "Organise by person", text: "Link each policy to a family member." },
  { title: "Check the source", text: "Ask a question and see the policy page." },
];

// What a household should know before signing up, said once in small print rather than as a section of its own (the
// footer also says it is not financial advice and that the insurer decides what is paid).
const FINE_PRINT: Array<{ text: string }> = [
  { text: "We keep the currency shown. For \u201c$\u201d alone, we use the currency you choose at sign-up." },
];

export default function WelcomePage() {
  return (
    <div className="landing" data-testid="landing">
      <LandingReveal />
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-text">
          <h1 id="landing-title">When your family needs answers.</h1>
          <p className="landing-lead">
            Find answers in your family&rsquo;s insurance policies.
          </p>
          <div className="landing-actions">
            <Link className="button primary" href="/signup" data-testid="landing-sign-up">Start free</Link>
            <Link className="text-link landing-demo-link" href="#try-dearpolicy">Try the demo <Icon name="arrowRight" /></Link>
          </div>
          <p className="landing-start-note">No card needed.</p>
        </div>
        {/* Illustrative stock photo by Ketut Subiyanto, Pexels photo 4474043. */}
        <figure className="landing-family">
          <img src="/dearpolicy-family.webp" alt="A mother embraces her two children at home." width={1280} height={853} fetchPriority="high" />
        </figure>
      </section>

      <section className="landing-moment" aria-labelledby="landing-moment" data-reveal="">
        <h2 id="landing-moment">One less worry on a hard day.</h2>
        <p>
          Keep your policies together before you need them.
        </p>
      </section>

      <section className="landing-proof" id="try-dearpolicy" aria-labelledby="landing-proof-title">
        <h2 id="landing-proof-title">Try a sample question</h2>
        <p>Explore fictional policies.</p>
        {/* The demo uses a made-up family and insurer. */}
        <figure className="landing-example" aria-label="Example questions and answers">
          <LandingDemo />
        </figure>
      </section>

      <section className="landing-section landing-how" aria-labelledby="landing-how">
        <h2 id="landing-how" data-reveal="">How DearPolicy helps</h2>
        {/* On desktop, the illustration moves through the three outcomes as you scroll. */}
        <div className="landing-story" data-testid="landing-story">
          <LandingStoryStage />
          <ul className="landing-steps" role="list">
            {OUTCOMES.map((item) => (
              <li key={item.title}>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <LandingStory />
        <Link className="text-link landing-guides" href="/learn">Insurance guides <Icon name="arrowRight" /></Link>
      </section>

      <PricingSection />

      <section className="landing-section landing-cta" aria-labelledby="landing-start" data-reveal="">
        <div className="landing-cta-text">
          <h2 id="landing-start">Start with one policy</h2>
          <div className="landing-actions">
            <Link className="button landing-cta-button" href="/signup">Start free</Link>
            <span className="landing-signin"><Link className="text-link" href="/login">Sign in</Link></span>
          </div>
        </div>
        {/* A fan of policy sheets, drawn: one sheet per kind of cover is how Home shows a person's cover. */}
        <div className="landing-fan" aria-hidden="true">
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
