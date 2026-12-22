import Link from "next/link";
import { notFound } from "next/navigation";
import { privacyNoticeVisible } from "@/lib/privacy/notice-status";

/**
 * The terms of use for the invite-only beta, in plain English. Public (middleware.ts OPEN_PATHS), so a person can read
 * them before signing up. DRAFT: the passages marked "To confirm" are DC's to settle (who runs the service, which law
 * applies, contact). Static text only: it reads nothing from the database and calls no service. It is published with the
 * privacy notice, on the same switch (lib/privacy/notice-status.ts): until then the page is "not found" unless the draft
 * preview is on, and nothing links to it.
 */
export const dynamic = "force-dynamic";
export const metadata = { title: "Terms · DearPolicy" };

/** A passage DC still has to confirm, shown plainly so nobody mistakes the draft for the final text. */
function ToConfirm({ children }: { children: React.ReactNode }) {
  return <mark className="to-confirm" data-to-confirm="true">To confirm: {children}</mark>;
}

export default function TermsPage() {
  if (!privacyNoticeVisible()) notFound();
  return (
    <div className="page" style={{ maxWidth: 720, paddingTop: 48 }} data-testid="terms-of-use">
      <div className="eyebrow">TERMS OF USE · BETA DRAFT</div>
      <h1>Using DearPolicy</h1>
      <p className="lead">
        These terms are the agreement between you and DearPolicy when you use the service. Please read them with our <Link href="/privacy">privacy notice</Link>.
      </p>
      <p className="field-hint">Last updated: <ToConfirm>the date these terms are published.</ToConfirm></p>

      <section className="section">
        <h2>Who we are</h2>
        <p>
          DearPolicy is run by <ToConfirm>the name of the business or person operating DearPolicy, and the country it is based in.</ToConfirm>{" "}
          You can reach us at <ToConfirm>a contact email address.</ToConfirm>
        </p>
      </section>

      <section className="section">
        <h2>What DearPolicy does, and does not do</h2>
        <ul>
          <li>DearPolicy reads the insurance documents you upload and explains what they say: who is covered, for what, and how to claim.</li>
          <li><strong>It is not financial advice.</strong> It does not recommend buying, keeping or cancelling any policy.</li>
          <li><strong>It does not decide claims.</strong> Your insurer decides what is paid, under the policy&rsquo;s own terms.</li>
          <li>Reading a document can go wrong. Check anything important against the document itself, or ask your insurer, before you rely on it.</li>
        </ul>
      </section>

      <section className="section">
        <h2>Your documents</h2>
        <ul>
          <li>What you upload stays yours. You let us store it and read it only to run DearPolicy for your household.</li>
          <li>Upload only documents you are allowed to share, for yourself and the people in your household.</li>
        </ul>
      </section>

      <section className="section">
        <h2>Your account</h2>
        <ul>
          <li>Keep your sign-in to yourself. The household owner decides who joins the household. People who join can see the household&rsquo;s documents and ask questions about them.</li>
          <li>Do not try to reach another household&rsquo;s information, overload the service, or use it to break the law.</li>
          <li>We may pause or close an account that does.</li>
        </ul>
      </section>

      <section className="section">
        <h2>Deleting your household</h2>
        <p>
          The household owner can delete the whole household from the app at any time, and download a copy first.
          How deletion works, and what is kept afterwards, is set out in the <Link href="/privacy">privacy notice</Link>.{" "}
          To close your own sign-in, <ToConfirm>how to ask us to close it.</ToConfirm>
        </p>
      </section>

      <section className="section">
        <h2>No warranty</h2>
        <p>
          DearPolicy is a beta and still changing. We provide it as it is, without any promise that it is complete, error-free or always available.{" "}
          <ToConfirm>the limit on our liability, as the applicable law allows.</ToConfirm>
        </p>
      </section>

      <section className="section">
        <h2>Changes and the law</h2>
        <p>
          <ToConfirm>which law governs these terms and where disputes are heard.</ToConfirm>{" "}
          <ToConfirm>how we tell you about a change to these terms before it applies.</ToConfirm>
        </p>
      </section>

      <p style={{ marginTop: 24 }}><Link href="/">Back to DearPolicy</Link></p>
    </div>
  );
}
