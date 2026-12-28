import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { SHARE_IMAGE, SITE_DESCRIPTION } from "@/lib/public-site/site";
import { PricingSection } from "@/components/public/pricing-section";
import { LandingDemo } from "@/components/public/landing-demo";
import { LandingReveal } from "@/components/public/landing-reveal";
import { LandingProductPreview, LandingOutcomes } from "@/components/public/landing-outcomes";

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
          <h1 id="landing-title">Your family&rsquo;s insurance. <span>In one clear place.</span></h1>
          <p className="landing-lead">
            Find your policies, what they say and the page behind an answer.
          </p>
          <div className="landing-actions">
            <Link className="button primary" href="/signup" data-testid="landing-sign-up">Start free</Link>
            <Link className="text-link landing-demo-link" href="#try-dearpolicy">See it in action <Icon name="arrowRight" /></Link>
          </div>
          <p className="landing-start-note">No card needed.</p>
        </div>
        <LandingProductPreview />
      </section>

      <section className="landing-moment" aria-labelledby="landing-moment">
        {/* Illustrative stock photo by Ketut Subiyanto, Pexels photo 4474043. */}
        <figure className="landing-family">
          <img src="/dearpolicy-family.webp" alt="A mother embraces her two children at home." width={1280} height={853} loading="lazy" />
        </figure>
        <div className="landing-moment-copy" data-reveal="">
          <p className="landing-kicker">When life happens</p>
          <h2 id="landing-moment">Know where to look.</h2>
          <p>The important question shouldn&rsquo;t begin with a pile of insurance papers.</p>
        </div>
      </section>

      <section className="landing-outcomes-section" aria-labelledby="landing-outcomes-title">
        <h2 id="landing-outcomes-title" data-reveal="">From paperwork to a clearer next step.</h2>
        <LandingOutcomes />
      </section>

      <section className="landing-proof" id="try-dearpolicy" aria-labelledby="landing-proof-title">
        <div className="landing-proof-head" data-reveal="">
          <h2 id="landing-proof-title">See a question answered.</h2>
          <p>Watch a question unfold. This walkthrough uses invented details.</p>
        </div>
        {/* The demo uses a made-up family and insurer. */}
        <figure className="landing-example" aria-label="Illustrative walkthrough with invented policy and family details, not a live policy lookup">
          <LandingDemo />
        </figure>
        <p className="landing-proof-caution">Your insurer decides whether a claim is paid.</p>
      </section>

      <p className="landing-guides-wrap"><Link className="text-link landing-guides" href="/learn">Understand insurance in plain English <Icon name="arrowRight" /></Link></p>

      <PricingSection />

      <section className="landing-section landing-cta" aria-labelledby="landing-start" data-reveal="">
        <h2 id="landing-start">Start with one policy</h2>
        <div className="landing-actions">
          <Link className="button landing-cta-button" href="/signup">Start free</Link>
          <span className="landing-signin"><Link className="text-link" href="/login">Sign in</Link></span>
        </div>
      </section>

      <ul className="landing-fineprint" role="list" aria-label="Good to know">
        {FINE_PRINT.map((item) => <li key={item.text}>{item.text}</li>)}
      </ul>
    </div>
  );
}
