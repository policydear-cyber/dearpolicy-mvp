import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { SHARE_IMAGE, SITE_DESCRIPTION } from "@/lib/public-site/site";
import { PricingSection } from "@/components/public/pricing-section";
import { LandingDemo } from "@/components/public/landing-demo";
import { LandingReveal } from "@/components/public/landing-reveal";
import { LandingAudience } from "@/components/public/landing-audience";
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

export default function WelcomePage() {
  return (
    <LandingAudience>
    <div className="landing" data-testid="landing">
      <LandingReveal />
      <section className="landing-hero" data-hero-variant="care" aria-labelledby="landing-title">
        <div className="landing-hero-text">
          <h1 id="landing-title">Finally, you can talk to <span>your policies.</span></h1>
          <p className="landing-lead">
            Understand your insurance in plain English.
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
      </section>

      <p className="landing-guides-wrap"><Link className="text-link landing-guides" href="/learn">Explore insurance basics <Icon name="arrowRight" /></Link></p>

      <section className="landing-section landing-faq" aria-labelledby="landing-faq-title">
        <h2 id="landing-faq-title">Before you start</h2>
        <div className="landing-faq-list">
          <details><summary>Can I organise insurance for my whole family?</summary><p>Yes. Link the policies you add to the people they belong to, so you can find the right document.</p></details>
          <details><summary>What if our policies are from different insurers?</summary><p>Keep policy documents from different insurers together. No insurer-account connection is needed.</p></details>
          <details><summary>How can DearPolicy help with a claim?</summary><p>DearPolicy can help you find the relevant terms in your documents. Claim approval and payment are determined by your insurer.</p></details>
          <details><summary>How do I know where an answer comes from?</summary><p>When an answer is supported by your documents, you can check the policy and page it comes from. If a detail is unclear, confirm it with your insurer.</p></details>
          <details><summary>Who can see the policies I add?</summary><p>The household owner chooses whom to invite. Household members can view shared documents and ask questions.</p></details>
        </div>
      </section>

      <PricingSection />

      <section className="landing-section landing-cta" aria-labelledby="landing-start" data-reveal="">
        <h2 id="landing-start">Start with one policy</h2>
        <div className="landing-actions">
          <Link className="button landing-cta-button" href="/signup">Start free</Link>
          <span className="landing-signin"><Link className="text-link" href="/login">Sign in</Link></span>
        </div>
      </section>

    </div>
    </LandingAudience>
  );
}
