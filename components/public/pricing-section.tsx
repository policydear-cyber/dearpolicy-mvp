"use client";
import Link from "next/link";
import { PlanCards } from "@/components/plan-cards";
import { useGuidedEntryMode } from "@/components/guided-entry-mode";
import { documentsLabel, formatSgd, PAID_PLANS, PLANS } from "@/lib/plans/catalogue";

const free = PLANS.free;
const GUIDED_SIGNUP_PATH = "/signup";

export function PricingSection() {
  const mode = useGuidedEntryMode(), guided = mode !== "legacy";
  return (
    <section className="landing-section landing-pricing" aria-labelledby="landing-pricing" data-testid="landing-pricing">
      <h2 id="landing-pricing">Pricing</h2>
      <div className="landing-free">
        <div>
          <h3>Free</h3>
          <p className="landing-free-price">{formatSgd(free.priceMonthlySgd)} <span>per month</span></p>
          <p>{documentsLabel(free)}{mode === "unavailable" ? null : guided ? " · Selected policy topics" : <> · {free.questionsPerMonth} enquiries a month</>}</p>
          <p>For your whole family</p>
        </div>
        {mode === "legacy" ? <Link className="button primary" href="/signup" data-testid="pricing-start-free">Start free</Link>
          : mode === "guided" ? <Link className="button primary" href={GUIDED_SIGNUP_PATH} data-testid="pricing-start-free">Invited? Get started</Link>
          : <Link className="button primary" href="/login" data-testid="pricing-start-free">Sign in</Link>}
      </div>

      <details className="landing-pricing-details">
        <summary>Plus and Family <span>Coming soon</span></summary>
        {guided ? <p>Paid plans aren’t available in the guided beta.</p> : <PlanCards planIds={PAID_PLANS} questionLabel="enquiries" action={(plan) =>
          <small data-testid={`pricing-soon-${plan.id}`}>Coming soon</small>} />}
      </details>
      <details className="landing-pricing-details">
        <summary>Plan details</summary>
        <dl>
          <dt>What counts as a document?</dt>
          <dd>Each file you keep. Replaced, unreadable, and deleted files don&rsquo;t count.</dd>
          <dt>What happens at a limit?</dt>
          <dd>{guided ? "You keep the documents already on file." : "You keep what you have. Accepted enquiries count toward your monthly limit, which resets on the first of each month."}</dd>
          {!guided && <><dt>Can I cancel?</dt>
          <dd>Yes, any time. You return to Free at the end of the paid period and keep your files.</dd></>}
        </dl>
      </details>
    </section>
  );
}
