import Link from "next/link";
import { requireAdminOrNotFound } from "@/lib/admin/access";
import { readReadingProblems, REPORTS_SHOWN } from "@/lib/admin/reading-problems";
import { plural, shortId, when } from "@/lib/admin/format";
import { SettleReport, StartRecording } from "./forms";

export const dynamic = "force-dynamic";

const FILE_KINDS: Record<string, string> = { pdf: "PDF", scan: "Scan", photo: "Photo", word: "Word", unknown: "Not opened" };
const STATUS = { open: ["Open", "warn"], fixed: ["Fixed", "good"], closed: ["Nothing to fix", "info"] } as const;

/** Which kinds of reading problem affect the most households, so one general fix helps everyone, and what people told us
 * looks wrong (lib/admin/reading-problems.ts). */
export default async function AdminReadingPage() {
  await requireAdminOrNotFound();
  const view = await readReadingProblems().catch(() => null);
  return (
    <div className="page admin" data-testid="admin-reading">
      <header className="page-header compact"><div>
        <h1>Reading problems</h1>
        <p className="lead">What DearPolicy gets wrong when it reads documents, across every household. The top of the list is what to fix first.</p>
      </div></header>

      {!view ? <p className="admin-unavailable" role="status">Couldn’t load this just now. Try again.</p>
        : !view.started ? (
          <section className="admin-panel" aria-labelledby="start-h">
            <header className="admin-panel-head"><h2 id="start-h">Recording hasn’t started</h2></header>
            <p>Once it starts, every document read from then on leaves a short record of what went wrong, never what the document says. Notes people send from “Something wrong? Tell us” are kept here for 90 days.</p>
            <StartRecording />
          </section>
        ) : <>
          <section className="admin-panel admin-table-panel" aria-labelledby="problems-h">
            <header className="admin-panel-head"><h2 id="problems-h">Problems, by households affected</h2>
              <span className="muted">{view.documents ? `${view.clean.toLocaleString("en-GB")} of ${plural(view.documents, "document")} read with no problem` : ""}</span></header>
            {!view.documents ? <p className="admin-unavailable">No document has been read since recording started.</p>
              : !view.problems.length ? <p className="admin-ok">No problems recorded.</p>
              : <div className="admin-table-scroll"><table className="admin-table">
                <thead><tr><th scope="col">Problem</th><th scope="col" className="num">Households</th><th scope="col" className="num">Documents</th><th scope="col">Kind of file</th></tr></thead>
                <tbody>{view.problems.map((p) => <tr key={p.code}><td>{p.label}</td><td className="num">{p.households}</td><td className="num">{p.documents}</td>
                  <td>{p.fileKinds.map((k) => `${FILE_KINDS[k.kind] ?? k.kind} ${k.documents}`).join(", ")}</td></tr>)}</tbody>
              </table></div>}
          </section>

          <section className="section" aria-labelledby="reports-h">
            <div className="section-heading"><h2 id="reports-h">What people told us</h2><span className="muted">{view.openReports ? `${view.openReports} open` : ""}</span></div>
            {!view.reports.length ? <p className="admin-ok">Nothing reported.</p> : <div className="admin-settings">{view.reports.map((r) => (
              <article key={r.id} className="admin-panel" data-testid="admin-reading-report">
                <header className="admin-panel-head"><h3>{r.kind}</h3><span className={`admin-flag ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></header>
                {r.message ? <p>{r.message}</p> : <p className="muted">No note.</p>}
                <p className="admin-note">{when(r.createdAt)} · <Link className="admin-row-link" href={`/admin/households/${r.householdId}`}>Household {shortId(r.householdId)}</Link>{r.documentId ? ` · Document ${shortId(r.documentId)}` : ""}</p>
                <SettleReport id={r.id} status={r.status} />
              </article>
            ))}</div>}
            {view.reports.length >= REPORTS_SHOWN && <p className="admin-note">Showing the first {REPORTS_SHOWN}, open ones first.</p>}
            <p className="admin-note">Fixed tells the household to choose Read again. Notes are deleted after 90 days.</p>
          </section>

          <section className="section" aria-labelledby="layouts-h">
            <div className="section-heading"><h2 id="layouts-h">Masked layouts</h2></div>
            <p className="admin-note">{view.sharingHouseholds ? `${plural(view.sharingHouseholds, "household")} said yes. ${plural(view.layoutDocuments, "document")} kept, with every name and amount hidden.` : "No household has turned this on."}</p>
          </section>
        </>}
    </div>
  );
}
