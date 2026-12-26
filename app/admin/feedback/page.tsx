import Link from "next/link";
import { requireAdminOrNotFound } from "@/lib/admin/access";
import { FEEDBACK_SHOWN, readFeedback } from "@/lib/admin/feedback";
import { plural, shortId, when } from "@/lib/admin/format";
import { MarkFeedback, OpenFeedback } from "./forms";

export const dynamic = "force-dynamic";

/** What people wrote in "Share feedback" (lib/admin/feedback.ts). */
export default async function AdminFeedbackPage() {
  await requireAdminOrNotFound();
  const view = await readFeedback().catch(() => null);
  return (
    <div className="page admin" data-testid="admin-feedback">
      <header className="page-header compact"><div>
        <h1>Feedback</h1>
        <p className="lead">Ideas, problems and praise people sent from “Share feedback”.</p>
      </div></header>
      {!view ? <p className="admin-unavailable" role="status">Couldn’t load this just now. Try again.</p>
        : !view.open ? (
          <section className="admin-panel" aria-labelledby="open-h">
            <header className="admin-panel-head"><h2 id="open-h">Feedback isn’t open yet</h2></header>
            <p>Once it opens, everyone signed in sees “Share feedback” on every page. This also starts recording reading problems, if that hasn’t started.</p>
            <OpenFeedback />
          </section>
        ) : (
          <section className="section" aria-labelledby="notes-h">
            <div className="section-heading"><h2 id="notes-h">{view.unread ? `${view.unread} open` : "Nothing open"}</h2><span className="muted">{view.total ? `${plural(view.total, "note")} from ${plural(view.households, "household")}` : ""}</span></div>
            {!view.notes.length ? <p className="admin-ok">No feedback yet.</p> : <div className="admin-settings">{view.notes.map((n) => (
              <article key={n.id} className="admin-panel" data-testid="admin-feedback-note">
                <header className="admin-panel-head"><h3>{n.kind}</h3><span className={`admin-flag ${n.status === "open" ? "warn" : "good"}`}>{n.status === "open" ? "Open" : "Done"}</span></header>
                <p className="admin-words">{n.message}</p>
                <p className="admin-note">{when(n.createdAt)} · <Link className="admin-row-link" href={`/admin/households/${n.householdId}`}>Household {shortId(n.householdId)}</Link></p>
                <MarkFeedback id={n.id} status={n.status} />
              </article>
            ))}</div>}
            {view.total > FEEDBACK_SHOWN && <p className="admin-note">Showing the first {FEEDBACK_SHOWN}, open ones first.</p>}
            <p className="admin-note">Notes are deleted after 90 days.</p>
          </section>
        )}
    </div>
  );
}
