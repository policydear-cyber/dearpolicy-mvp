import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { SHARE_IMAGE, SITE_DESCRIPTION, publicGuidedEntryMode } from "@/lib/public-site/site";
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
const LEGACY_METADATA: Metadata = {
  title: "DearPolicy · Know what your insurance actually covers",
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION, url: "/", siteName: "DearPolicy", type: "website", images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION, images: [SHARE_IMAGE] },
};
export function generateMetadata(): Metadata {
  const mode = publicGuidedEntryMode();
  if (mode === "legacy") return LEGACY_METADATA;
  const description = mode === "guided"
    ? "Keep your family’s insurance documents together. Check selected policy facts and their source pages in the guided beta."
    : "Keep your family’s insurance documents together and link each one to the right person.";
  return {
    ...LEGACY_METADATA, description,
    openGraph: { title: "DearPolicy · Know what your insurance actually covers", description, url: "/", siteName: "DearPolicy", type: "website", images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title: "DearPolicy · Know what your insurance actually covers", description, images: [SHARE_IMAGE] },
  };
}

const OUTCOMES = [
  { title: "Save your policies", text: "Keep PDFs, scans and photos together.", icon: "folder" },
  { title: "Organise by person", text: "Link each policy to a family member.", icon: "family" },
  { title: "Check the source", text: "Ask a question and see the policy page.", icon: "documents" },
] as const;

// What a household should know before signing up, said once in small print rather than as a section of its own (the
// footer also says it is not financial advice and that the insurer decides what is paid).
const FINE_PRINT: Array<{ text: string }> = [
  { text: "We keep the currency shown. For \u201c$\u201d alone, we use the currency you choose at sign-up." },
];

export default function WelcomePage() {
  const mode = publicGuidedEntryMode(), guided = mode !== "legacy", unavailable = mode === "unavailable";
  return (
    <div className="landing" data-testid="landing">
      <LandingReveal />
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-text">
          <h1 id="landing-title">When your family needs answers.</h1>
          <p className="landing-lead">
            {unavailable ? "Keep your family’s policies together. Guided checks aren’t available right now." : guided ? "Keep your family’s policies together. Check selected facts and their source pages." : <>Find answers in your family&rsquo;s insurance policies.</>}
          </p>
          <div className="landing-actions">
            {unavailable ? <Link className="button primary" href="/login" data-testid="landing-sign-up">Sign in</Link> : <Link className="button primary" href="/signup" data-testid="landing-sign-up">{guided ? "Invited? Get started" : "Start free"}</Link>}
            <Link className="text-link landing-demo-link" href="#try-dearpolicy">Try the demo <Icon name="arrowRight" /></Link>
          </div>
          <p className="landing-start-note">{unavailable ? "Policy checks are temporarily unavailable." : guided ? "Guided beta. Open-ended chat and claim estimates aren’t available." : "No card needed."}</p>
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
        <h2 id="landing-proof-title">{guided ? "Try a sample policy topic" : "Try a sample question"}</h2>
        <p>{guided ? "Fictional examples, not a live policy lookup." : "Explore fictional policies."}</p>
        {/* The demo uses a made-up family and insurer. */}
        <figure className="landing-example" aria-label="Example questions and answers">
          <LandingDemo />
        </figure>
      </section>

      <section className="landing-section landing-how" aria-labelledby="landing-how">
        <h2 id="landing-how" data-reveal="">How DearPolicy helps</h2>
        <ul className="landing-steps" role="list">
          {OUTCOMES.map((item) => (
            <li key={item.title}>
              <Icon name={item.icon} />
              <h3>{item.title}</h3>
              <p>{guided && item.title === "Check the source" ? (unavailable ? "Open the original policy papers in Documents." : "Choose a listed topic and see the supporting policy page.") : item.text}</p>
            </li>
          ))}
        </ul>
        <Link className="text-link landing-guides" href="/learn">Insurance guides <Icon name="arrowRight" /></Link>
      </section>

      <PricingSection />

      <section className="landing-section landing-cta" aria-labelledby="landing-start" data-reveal="">
        <h2 id="landing-start">Start with one policy</h2>
        <div className="landing-actions">
          {unavailable ? <Link className="button landing-cta-button" href="/login">Sign in</Link> : <Link className="button landing-cta-button" href="/signup">{guided ? "Invited? Get started" : "Start free"}</Link>}
          <span className="landing-signin"><Link className="text-link" href="/login">Sign in</Link></span>
        </div>
      </section>

      {!unavailable && <ul className="landing-fineprint" role="list" aria-label="Good to know">
        {guided ? <li>Guided checks use the currency explicitly printed in the policy. If the currency or amount is unclear, it may not be confirmed.</li> : FINE_PRINT.map((item) => <li key={item.text}>{item.text}</li>)}
      </ul>}
    </div>
  );
}
