"use client";
import Link from "next/link";
import { PlanCards } from "@/components/plan-cards";
import { documentsLabel, formatSgd, PAID_PLANS, PLANS } from "@/lib/plans/catalogue";

const free = PLANS.free;

export function PricingSection() {
  return (
    <section className="landing-section landing-pricing" aria-labelledby="landing-pricing" data-testid="landing-pricing">
      <h2 id="landing-pricing">Pricing</h2>
      <div className="landing-free">
        <div>
          <h3>Free</h3>
          <p className="landing-free-price">{formatSgd(free.priceMonthlySgd)} <span>per month</span></p>
          <p>{documentsLabel(free)} · {free.questionsPerMonth} enquiries a month</p>
          <p>For your whole family</p>
        </div>
        <Link className="button primary" href="/signup" data-testid="pricing-start-free">Start free</Link>
      </div>

      <details className="landing-pricing-details">
        <summary>Plus and Family <span>Coming soon</span></summary>
        <PlanCards planIds={PAID_PLANS} questionLabel="enquiries" action={(plan) =>
          <small data-testid={`pricing-soon-${plan.id}`}>Coming soon</small>} />
      </details>
      <details className="landing-pricing-details">
        <summary>Plan details</summary>
        <dl>
          <dt>What counts as a document?</dt>
          <dd>Each file you keep. Replaced, unreadable, and deleted files don&rsquo;t count.</dd>
          <dt>What happens at a limit?</dt>
          <dd>You keep what you have. Accepted enquiries count toward your monthly limit, which resets on the first of each month.</dd>
          <dt>Can I cancel?</dt>
          <dd>Yes, any time. You return to Free at the end of the paid period and keep your files.</dd>
        </dl>
      </details>
    </section>
  );
}
