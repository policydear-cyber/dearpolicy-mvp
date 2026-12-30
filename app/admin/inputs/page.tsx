import Link from "next/link";
import { requireAdminOrNotFound } from "@/lib/admin/access";
import { plural } from "@/lib/admin/format";
import { ENOUGH_TO_JUDGE, readInputs, SHOWN_DAYS, type ProblemLine } from "@/lib/admin/inputs";
import { StartRecording } from "../reading/forms";

export const dynamic = "force-dynamic";

const TREND = { up: "More often lately", down: "Less often lately", same: "About the same", few: "Too few to tell" } as const;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Fix({ fix }: { fix: ProblemLine["fix"] }) {
  if (!fix) return <span className="admin-flag warn">Found</span>;
  const [label, tone] = fix.state === "fixing" ? ["Being fixed", "info"]
    : fix.verdict === "rarer" ? [`Live, and rarer: ${percent(fix.before!)} to ${percent(fix.after!)}`, "good"]
      : fix.verdict === "not_rarer" ? [`Live, but not rarer: ${percent(fix.before!)} to ${percent(fix.after!)}`, "warn"] : ["Live, too early to tell", "info"];
  return <><span className={`admin-flag ${tone}`}>{label}</span><br /><span className="muted">{fix.what} Since {day(fix.since)}.</span></>;
}

function Problems({ rows }: { rows: ProblemLine[] }) {
  return <div className="admin-table-scroll"><table className="admin-table">
    <thead><tr><th scope="col">Problem</th><th scope="col" className="num">Households</th><th scope="col" className="num">Times</th><th scope="col">Lately</th><th scope="col">What’s being done</th></tr></thead>
    <tbody>{rows.map((p) => <tr key={p.key}><td>{p.label}</td><td className="num">{p.households}</td><td className="num">{p.times}</td><td>{p.times ? TREND[p.trend] : "Not seen"}</td><td><Fix fix={p.fix} /></td></tr>)}</tbody>
  </table></div>;
}

/** Every kind of thing people put in and how it went, the top problems, and what is being done (lib/admin/inputs.ts). */
export default async function AdminInputsPage() {
  await requireAdminOrNotFound();
  const view = await readInputs().catch(() => null);
  return (
    <div className="page admin" data-testid="admin-inputs">
      <header className="page-header compact"><div>
        <h1>How it’s going</h1>
        <p className="lead">Everything people put into DearPolicy in the last {SHOWN_DAYS} days, how it went, and what’s being fixed. Never what they typed or what their documents say.</p>
      </div></header>
      {!view ? <p className="admin-unavailable" role="status">Couldn’t load this just now. Try again.</p>
        : !view.started ? (
          <section className="admin-panel" aria-labelledby="start-h">
            <header className="admin-panel-head"><h2 id="start-h">Recording hasn’t started</h2></header>
            <p>Once it starts, every upload, question, correction and typed detail leaves a short record of how it went, never what it said. It also opens “Share feedback” for everyone signed in.</p>
            <StartRecording />
          </section>
        ) : <>
          <section className="admin-panel admin-table-panel" aria-labelledby="inputs-h">
            <header className="admin-panel-head"><h2 id="inputs-h">What people put in</h2></header>
            <div className="admin-table-scroll"><table className="admin-table">
              <thead><tr><th scope="col">Kind</th><th scope="col" className="num">Total</th><th scope="col" className="num">Went well</th><th scope="col">How it went</th></tr></thead>
              <tbody>
                {view.inputs.map((r) => <tr key={r.input}><td>{r.input}</td><td className="num">{r.total}</td><td className="num">{r.eligible ? percent(r.well / r.eligible) : ""}</td><td>{r.outcomes.length ? r.outcomes.map((o) => `${o.label} ${o.count}`).join(" · ") : <span className="muted">None yet</span>}</td></tr>)}
                <tr><td>“Something wrong?” reports</td><td className="num">{view.notes.reports}</td><td /><td><Link className="admin-row-link" href="/admin/reading">Read them</Link></td></tr>
                <tr><td>Feedback and suggestions</td><td className="num">{view.notes.feedback}</td><td /><td><Link className="admin-row-link" href="/admin/feedback">Read them</Link></td></tr>
              </tbody>
            </table></div>
          </section>
          <section className="admin-panel admin-table-panel" aria-labelledby="problems-h">
            <header className="admin-panel-head"><h2 id="problems-h">Top problems</h2><span className="muted">{view.problems.length ? `${plural(view.problems.length, "problem")}, most households first` : ""}</span></header>
            {view.problems.length ? <Problems rows={view.problems} /> : <p className="admin-ok">No problems in the last {SHOWN_DAYS} days.</p>}
          </section>
          {view.settled.length > 0 && <section className="admin-panel admin-table-panel" aria-labelledby="settled-h">
            <header className="admin-panel-head"><h2 id="settled-h">Worked on, and not seen in {SHOWN_DAYS} days</h2></header>
            <Problems rows={view.settled} />
          </section>}
          <p className="admin-note">A fix counts as rarer when the problem takes a smaller share of that kind of input than before. It needs at least {ENOUGH_TO_JUDGE} inputs since the fix.</p>
        </>}
    </div>
  );
}
