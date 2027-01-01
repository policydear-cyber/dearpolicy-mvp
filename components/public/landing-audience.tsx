"use client";

import { useState, type ReactNode } from "react";
import styles from "./landing-audience.module.css";

type Audience = "personal" | "professional";

// Private proposed catalogue; future published pricing must come from an approved version.
const PROPOSED_PRICES = Object.freeze({ individual: 20, agencyBase: 200, seat: 8 });

function clearIncompatibleAudienceFragment(next: Audience) {
  const hash = window.location.hash;
  const personalAnchors = ["#landing-title", "#landing-moment", "#landing-outcomes-title", "#try-dearpolicy", "#landing-proof-title", "#landing-faq-title", "#landing-pricing", "#landing-start"];
  const professionalAnchors = ["#professional-title", "#professional-outcomes", "#professional-outcomes-title", "#professional-pricing", "#professional-pricing-title", "#professional-agency", "#professional-seats", "#professional-total"];
  const incompatible = next === "professional" ? personalAnchors : professionalAnchors;
  if (incompatible.includes(hash)) {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }
}

function agencyMonthlyTotal(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 1 && count <= 10000
    ? PROPOSED_PRICES.agencyBase + PROPOSED_PRICES.seat * count
    : null;
}

export function LandingAudience({ children }: { children: ReactNode }) {
  const [audience, setAudience] = useState<Audience>("personal");
  const professional = audience === "professional";
  const selectAudience = (next: Audience) => {
    if (next === audience) return;
    clearIncompatibleAudienceFragment(next);
    setAudience(next);
  };
  return (
    <>
      <div className={styles.switchWrap}>
        <div className={styles.switch} role="group" aria-label="Choose audience">
          <button type="button" aria-pressed={!professional} onClick={() => selectAudience("personal")}>Personal</button>
          <button type="button" aria-pressed={professional} onClick={() => selectAudience("professional")}>Agents &amp; agencies</button>
        </div>
      </div>
      {professional ? <ProfessionalLanding /> : children}
    </>
  );
}

function ProfessionalLanding() {
  const [seats, setSeats] = useState("30");
  const total = agencyMonthlyTotal(seats);
  return (
    <div className={`landing ${styles.professional}`} data-testid="professional-landing">
      <section className={styles.hero} aria-labelledby="professional-title">
        <div>
          <p className={styles.label}>DearPolicy for insurance professionals</p>
          <p className={styles.status}>Professional subscriptions aren’t open yet. Existing account links are personal.</p>
          <h1 id="professional-title"><span className={styles.wide}>Better service.<span>More closed deals.</span></span><span className={styles.mobile}>Less paperwork.<span>More client time.</span></span></h1>
          <p className={styles.lead}>Designed to help organise client policies in one place, spend less time searching documents and more time with the people who trust you.</p>
          <div className={styles.actions}>
            <a className={styles.cta} href="#professional-pricing"><span className={styles.wide}>Explore proposed plans</span><span className={styles.mobile}>See proposed plans</span></a>
            <a className={styles.secondary} href="#professional-outcomes">See how it could help</a>
          </div>
          <p className={styles.mobile}>Preview only. Accounts are personal.</p>
          <p className={styles.note}>For independent agents and agency teams</p>
        </div>
        <figure className={styles.photo}>
          <img src="/dearpolicy-adviser.webp" alt="Illustration of an insurance adviser reviewing information with two clients" width={1536} height={1024} />
          <figcaption>Be ready for every client conversation.</figcaption>
        </figure>
      </section>
      <section className={styles.outcomes} id="professional-outcomes" aria-labelledby="professional-outcomes-title">
        <p className={styles.mobile}>A client asks</p>
        <p className={styles.label}>What professional plans aim to offer</p>
        <h2 id="professional-outcomes-title"><span className={styles.wide}>Less paperwork.<br />More time for people.</span><span className={styles.mobile}>“Is my hospital stay covered?”</span></h2>
        <p className={styles.mobile}>With the proposed workspace, you could find the hospital benefit across a client’s policies and show them the exact limits in context.</p>
        <div className={styles.outcomeGrid}>
          <article><small>Organise</small><h3>Know who needs you.</h3><p>Keep policies and enquiries organised by client.</p></article>
          <article><small>Respond</small><h3>Answer with confidence.</h3><p>Find factual policy details and their sources without hunting through PDFs.</p></article>
          <article><small>Grow</small><h3>Make every meeting count.</h3><p>Prepare for client reviews and uncover questions worth discussing.</p></article>
        </div>
      </section>
      <section className={styles.pricing} id="professional-pricing" aria-labelledby="professional-pricing-title">
        <p className={styles.label}>Proposed monthly pricing</p>
        <h2 id="professional-pricing-title"><span className={styles.wide}>One adviser or a whole agency.</span><span className={styles.mobile}>Proposed plans</span></h2>
        <p>Both plans are proposed with unlimited documents and enquiries. Pricing is indicative; no GST is charged.</p>
        <div className={styles.planGrid}>
          <article className={styles.plan}>
            <span className={styles.mobile}>Proposed pricing</span>
            <h3>Individual agent</h3>
            <p>For the independent insurance professional.</p>
            <p className={styles.price}>S${PROPOSED_PRICES.individual} <span>/ month</span></p>
            <ul><li>Unlimited documents and enquiries</li><li>Your own client workspace</li><li>Policy-grounded answers</li></ul>
            <a className={styles.mobile} href="#professional-agency">Estimate agency costs ↓</a>
          </article>
          <article id="professional-agency" className={`${styles.plan} ${styles.featured}`}>
            <h3>Agency<span className={styles.mobile}> estimate</span></h3>
            <p>For directors managing a team of advisers.</p>
            <p className={styles.agencyRate}>S${PROPOSED_PRICES.agencyBase} <span>/ month base</span><br />+ S${PROPOSED_PRICES.seat} <span>/ agent seat / month</span></p>
            <ul><li>Everything in individual</li><li>Proposed team and seat management</li><li>Proposed client assignment and permissions</li></ul>
            <div className={styles.calculator}>
              <label htmlFor="professional-seats">Number of agent seats</label>
              <input id="professional-seats" name="seats" type="text" inputMode="numeric" value={seats} onChange={event => setSeats(event.target.value)} aria-invalid={total === null} aria-describedby="professional-total" />
              <div className={styles.total}><span>Indicative monthly total</span><output id="professional-total" htmlFor="professional-seats" aria-live="polite">{total === null ? "Enter 1–10,000 whole seats" : `S$${total.toLocaleString("en-SG")}`}</output></div>
            </div>
          </article>
        </div>
      </section>
    </div>
  );
}
