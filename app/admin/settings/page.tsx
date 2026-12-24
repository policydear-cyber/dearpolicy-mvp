import { requireAdminOrNotFound } from "@/lib/admin/access";
import { currentSignupMode } from "@/lib/auth/current-signup-mode";
import { SignupSwitch } from "./signup-switch";
import { REPO_URL, VERCEL_DEPLOYMENTS_URL, VERCEL_ENV_URL, liveVersion, siteSettings } from "@/lib/admin/settings";

export const dynamic = "force-dynamic";

/** How the site is switched right now, in plain words, and where each switch is changed. Sign-up is switched here. */
export default async function AdminSettingsPage() {
  await requireAdminOrNotFound();
  const signup = await currentSignupMode().catch(() => undefined);
  const groups = siteSettings(process.env, signup);
  const live = liveVersion();

  return (
    <div className="page admin" data-testid="admin-settings">
      <header className="page-header compact"><div>
        <h1>Site settings</h1>
        <p className="lead">How DearPolicy is switched right now. Sign-up is switched here and changes at once; the rest are changed in Vercel and take effect after a redeploy.</p>
      </div></header>

      <div className="admin-actions">
        <a className="button primary" href={VERCEL_ENV_URL} target="_blank" rel="noreferrer">Open settings in Vercel</a>
        <a className="button secondary" href={VERCEL_DEPLOYMENTS_URL} target="_blank" rel="noreferrer">Redeploy or roll back</a>
      </div>

      <section className="admin-panel admin-version" aria-labelledby="ver-h" data-testid="admin-version">
        <header className="admin-panel-head"><h2 id="ver-h">Live version</h2>
          {live.commit ? <a className="admin-row-link" href={`${REPO_URL}/commit/${live.commit}`} target="_blank" rel="noreferrer"><code>{live.commit.slice(0, 7)}</code></a> : <span className="muted">Not known here</span>}
        </header>
        <p className="admin-note">{live.message ?? "The change this version was built from isn’t known outside Vercel."}{live.environment ? ` · ${live.environment}` : ""}</p>
        <p className="admin-note">If a release makes things worse, open &ldquo;Redeploy or roll back&rdquo;, pick the last good deployment and choose Instant Rollback.</p>
      </section>

      {groups.map((g) => (
        <section key={g.id} className="section" aria-labelledby={`${g.id}-h`}>
          <div className="section-heading"><h2 id={`${g.id}-h`}>{g.title}</h2></div>
          <div className="admin-settings">
            {g.rows.map((r) => (
              <article key={r.id} className="admin-panel admin-setting" data-testid={`setting-${r.id}`}>
                <header className="admin-panel-head"><h3>{r.label}</h3><span className={`admin-flag ${r.tone === "neutral" ? "info" : r.tone}`}>{r.status}</span></header>
                <p>{r.meaning}</p>
                {r.list && r.list.length > 0 && <ul className="admin-chips">{r.list.map((e) => <li key={e}>{e}</li>)}</ul>}
                <p className="admin-note"><b>To change:</b> {r.change}</p>
                {r.control?.kind === "signup" && <SignupSwitch mode={r.control.mode} />}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
