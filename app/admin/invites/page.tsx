import Link from "next/link";
import { requireAdminOrNotFound } from "@/lib/admin/access";
import { readInvites } from "@/lib/admin/invites";
import { plural, shortId, when } from "@/lib/admin/format";
import { AddInviteForm, CopyLink, RemoveInviteButton } from "./invite-forms";

export const dynamic = "force-dynamic";

const SIGNUP_URL = "https://dearpolicy.com/signup";

/** Who may create an account while sign-up is invite only: add and remove invited addresses, no redeploy needed. */
export default async function AdminInvitesPage() {
  await requireAdminOrNotFound();
  const view = await readInvites().catch(() => null);
  const current = view?.invites.filter((i) => !i.removedAt) ?? [];
  const removed = view?.invites.filter((i) => i.removedAt) ?? [];
  // Sign-ins can't be read on a database without Supabase Auth: then the column is left out rather than "can't tell" on every row.
  const knowsSignups = current.some((i) => i.accounts != null);

  return (
    <div className="page admin" data-testid="admin-invites">
      <header className="page-header compact"><div>
        <h1>Invites</h1>
        <p className="lead">Who can create an account while sign-up is invite only. Changes take effect at once.</p>
      </div></header>

      {!view && <p className="admin-unavailable" role="status">The invite list couldn&rsquo;t be read just now.</p>}
      {view && (
        <>
          <div className={`admin-callout ${view.mode === "invite" ? "good" : "info"}`} role="status" data-testid="admin-signup-mode">
            <strong>{view.mode === "invite" ? "Sign-up is invite only." : "Sign-up is open to anyone right now."}</strong>{" "}
            {view.mode === "invite"
              ? "Only the addresses below (and any in Vercel) can create an account."
              : <>This list starts to count once sign-up is invite only. <Link className="admin-row-link" href="/admin/settings">How to switch</Link></>}
          </div>

          <section className="admin-panel admin-invite-panel" aria-labelledby="add-h">
            <header className="admin-panel-head"><h2 id="add-h">Invite someone</h2><CopyLink url={SIGNUP_URL} /></header>
            {!view.stored && <p className="admin-unavailable" role="status">The invite list isn&rsquo;t set up in the database yet, so invites can&rsquo;t be added here. Addresses in Vercel still work.</p>}
            <AddInviteForm disabled={!view.stored} />
            <p className="admin-note">DearPolicy doesn&rsquo;t email them. Send them the sign-up link yourself; they must sign up with the invited address.</p>
          </section>

          {view.stored && (
            <section className="section" aria-labelledby="list-h">
              <div className="section-heading"><h2 id="list-h">Invited</h2><span className="admin-count">{plural(current.length, "invite")}</span></div>
              <div className="admin-panel admin-table-panel"><div className="admin-table-scroll"><table className="admin-table admin-invite-table" data-testid="admin-invite-list">
                <thead><tr><th>Invited</th>{knowsSignups && <th>Signed up?</th>}<th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {current.map((i) => (
                    <tr key={i.entry}>
                      <td className="admin-email">{i.domain ? <>Everyone at <b>{i.entry.slice(1)}</b></> : i.entry}<span className="admin-sub">Invited {when(i.addedAt)}</span></td>
                      {knowsSignups && <td className="admin-signed">
                        {i.accounts == null ? <span className="muted">Can&rsquo;t tell</span>
                          : i.domain ? (i.accounts ? <span className="admin-flag good">{plural(i.accounts, "account")}</span> : <span className="admin-flag info">No one yet</span>)
                          : i.householdId ? <Link className="admin-row-link" href={`/admin/households/${i.householdId}`}>Yes · {shortId(i.householdId)}</Link>
                          : i.accounts ? <span className="admin-flag good">Yes</span> : <span className="admin-flag info">Not yet</span>}
                      </td>}
                      <td><RemoveInviteButton entry={i.entry} /></td>
                    </tr>
                  ))}
                  {!current.length && <tr><td colSpan={knowsSignups ? 3 : 2} className="admin-empty-row">No one is invited here yet.</td></tr>}
                </tbody>
              </table></div></div>
              <p className="admin-note">Removing an invite stops a new sign-up. Someone who already has an account keeps it; delete the account to remove them.</p>
              {removed.length > 0 && (
                <details className="admin-chart-table">
                  <summary>Removed ({removed.length})</summary>
                  <table className="admin-table"><tbody>{removed.map((i) => <tr key={i.entry}><td className="admin-email">{i.entry}</td><td>Removed {when(i.removedAt)}</td></tr>)}</tbody></table>
                </details>
              )}
            </section>
          )}

          <section className="section" aria-labelledby="vercel-h">
            <div className="section-heading"><h2 id="vercel-h">Also invited in Vercel</h2><span className="admin-count">{plural(view.vercelEntries.length, "entry", "entries")}</span></div>
            {view.vercelEntries.length
              ? <ul className="admin-chips">{view.vercelEntries.map((e) => <li key={e}>{e}</li>)}</ul>
              : <p className="admin-note">None. This older list (DEARPOLICY_INVITED_EMAILS) needs a redeploy to change, so use the list above instead.</p>}
          </section>
        </>
      )}
    </div>
  );
}
