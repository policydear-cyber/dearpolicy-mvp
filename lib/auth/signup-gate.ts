/**
 * Invite-only sign-up (launch readiness for an invite-only beta).
 *
 * Off by default: with DEARPOLICY_SIGNUP_MODE unset (or "open") anyone can create an account, exactly as before. With
 * DEARPOLICY_SIGNUP_MODE=invite, a NEW household is created only for an email that is invited:
 *   - listed in DEARPOLICY_INVITED_EMAILS (comma, semicolon, space or newline separated; an entry "@example.com" invites
 *     every address at that domain), or
 *   - on the invited list kept in the database and managed from the admin console (/admin/invites, sql/signup-invites.sql;
 *     same entry forms), or
 *   - holding a pending household invitation (not accepted, not revoked, not expired) from an active household.
 *
 * The gate sits where a household is created (lib/household/repo.ts ensureDefaultHousehold), not only on the sign-up
 * form, so an account made any other way (for example straight against the auth service) still gets no household and
 * so no access. A person who already belongs to a household is never affected.
 *
 * The email must also be PROVEN, by this code itself, whatever the auth service's "Confirm email" setting is: an
 * invited address (or any address at an invited domain) is worth nothing if anyone can type it. Proven means the person
 * came back through a link emailed to that address (app/api/auth/callback's code exchange); nothing else counts, not
 * even the auth service's own confirmation stamp, which "Confirm email" off sets at sign-up. A password sign-in or
 * sign-up is sent such a link instead.
 *
 * And the proof secures the account before a household is made (secureFirstProof): someone could have pre-registered
 * the invited address with a password of their own before its owner ever opened the link. So the first time an address
 * is proven, the password set before the proof is replaced and every other session is signed out, then the owner sets
 * their own password. If either step fails, no household is made.
 *
 * The mode itself is switched from the admin console (/admin/settings) and kept in the database (sql/site-settings.sql,
 * key signup_mode); DEARPOLICY_SIGNUP_MODE is the fallback while nothing is stored there (effectiveSignupMode).
 *
 * It fails closed: in invite mode, no email, an unproven email, an unreadable setting or an error while checking
 * invitations means no new household. Any value of DEARPOLICY_SIGNUP_MODE other than unset/"open" counts as invite-only,
 * and so does a stored switch that can't be read.
 */
import type { ScopedDbClient } from "@/lib/db/authz-client";
import { activePredicate } from "@/lib/lifecycle/scopes";

export class SignupClosedError extends Error {
  /** "not_invited": no invitation for this email. "unproven": invited, but the email is not yet proven to be theirs. */
  constructor(readonly reason: "not_invited" | "unproven" = "not_invited") {
    super(reason === "unproven" ? "Confirm your email first." : "DearPolicy is open by invitation only at the moment.");
    this.name = "SignupClosedError";
  }
}

/** What an invited person sees while their email is not yet proven: a link has been (or will be) emailed to them. */
export const CONFIRM_EMAIL_MESSAGE = "Check your email. We sent you a link to confirm your address. Opening it signs you in.";

/** The auth calls secureFirstProof needs, on the session the emailed link just opened. */
export type ProofAuth = {
  updateUser(attributes: { password: string; data?: Record<string, unknown> }): Promise<{ error: unknown }>;
  signOut(options: { scope: "others" }): Promise<{ error: unknown }>;
};

/**
 * Kept on the account from the moment its password is replaced until its owner chooses one (app/api/auth/update-password).
 * It only decides whether the app reminds them (app/api/household passwordUnset); the person can edit it, so nothing may
 * be allowed or refused by it.
 */
export const PASSWORD_UNSET = "password_unset";

/**
 * Run when an address is first proven by its emailed link, before its household is made (see the module note):
 * the password set before the proof is replaced by a random one nobody knows, and every other session is signed out.
 * Throws when either fails, so no household is made (fails closed). The owner then sets their own password.
 */
export async function secureFirstProof(auth: ProofAuth, randomPassword: () => string = defaultRandomPassword): Promise<void> {
  const rotated = await auth.updateUser({ password: randomPassword(), data: { [PASSWORD_UNSET]: true } }).catch((error: unknown) => ({ error }));
  if (rotated.error) throw new Error("Could not replace the password set before the address was proven.");
  const others = await auth.signOut({ scope: "others" }).catch((error: unknown) => ({ error }));
  if (others.error) throw new Error("Could not sign out the other sessions of this account.");
}

function defaultRandomPassword(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What a person sees when sign-up is closed to them. Says nothing about whether the email exists. */
export const SIGNUP_CLOSED_MESSAGE = "DearPolicy is open by invitation only at the moment. If you were invited, use the email address the invitation was sent to.";

export type SignupMode = "open" | "invite";

export function signupMode(env: Record<string, string | undefined> = process.env): SignupMode {
  const raw = env.DEARPOLICY_SIGNUP_MODE;
  if (raw == null || raw.trim() === "" || raw.trim().toLowerCase() === "open") return "open";
  return "invite";
}

export type SignupModeSource = "admin" | "vercel";
type QueryClient = Pick<ScopedDbClient, "query">;

/**
 * The switch set in the admin console: "open", "invite", null when none is stored (no table or no row), or "unreadable"
 * when the database couldn't be asked. The table is looked up first, so a database without it never runs a failing
 * statement (inside the household transaction a failed statement would abort the rest).
 */
export async function storedSignupMode(client: QueryClient): Promise<SignupMode | null | "unreadable"> {
  try {
    const present = await client.query<{ present: boolean }>(`select to_regclass('public.site_settings') is not null as present`, []);
    if (present.rows[0]?.present !== true) return null;
    const { rows } = await client.query<{ value: string }>(`select value from site_settings where key = 'signup_mode' limit 1`, []);
    if (!rows.length) return null;
    return rows[0].value === "open" ? "open" : "invite";
  } catch {
    return "unreadable";
  }
}

/**
 * The mode that applies now, and where it comes from. A switch stored from the admin console wins; with none stored,
 * DEARPOLICY_SIGNUP_MODE decides, as before. A stored switch that can't be read is invite only (fails closed). With no
 * database client only the Vercel setting can be read.
 */
export async function effectiveSignupMode(client: QueryClient | null, env: Record<string, string | undefined> = process.env): Promise<{ mode: SignupMode; source: SignupModeSource }> {
  const stored = client ? await storedSignupMode(client) : null;
  if (stored === "unreadable") return { mode: "invite", source: "admin" };
  if (stored) return { mode: stored, source: "admin" };
  return { mode: signupMode(env), source: "vercel" };
}

/** The invited addresses and "@domain" entries, lower-cased. */
export function invitedEntries(env: Record<string, string | undefined> = process.env): string[] {
  return String(env.DEARPOLICY_INVITED_EMAILS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function normalEmail(email: string | null | undefined): string | null {
  const e = String(email ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** True when the email is on the invited list itself (exact address, or an "@domain" entry for its whole domain). */
export function onInvitedList(email: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const e = normalEmail(email);
  if (!e) return false;
  const domain = e.slice(e.lastIndexOf("@"));
  return invitedEntries(env).some((entry) => entry === e || (entry.startsWith("@") && entry === domain));
}

/**
 * May a new household be created for this email? Always yes in open mode. In invite mode, only for an invited email;
 * any error while checking is a no.
 */
export async function mayCreateHousehold(
  email: string | null | undefined,
  client: Pick<ScopedDbClient, "query"> | null,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  return (await householdGate(email, true, client, env)) === "ok";
}

/** The gate itself: "ok", or why not. `proven` says whether the email is proven to be the person's (see above). */
export async function householdGate(
  email: string | null | undefined,
  proven: boolean,
  client: Pick<ScopedDbClient, "query"> | null,
  env: Record<string, string | undefined> = process.env,
): Promise<"ok" | "not_invited" | "unproven"> {
  return (await householdDecision(email, proven, client, env)).gate;
}

/**
 * The gate's answer together with the mode it decided under, so a caller that must do more in invite mode (the
 * first-proof password reset, secureFirstProof) follows the very same decision, stored switch included.
 */
export async function householdDecision(
  email: string | null | undefined,
  proven: boolean,
  client: Pick<ScopedDbClient, "query"> | null,
  env: Record<string, string | undefined> = process.env,
): Promise<{ gate: "ok" | "not_invited" | "unproven"; mode: SignupMode }> {
  const { mode } = await effectiveSignupMode(client, env);
  if (mode === "open") return { gate: "ok", mode };
  const invited = await isInvited(email, client, env);
  if (!invited) return { gate: "not_invited", mode };
  return { gate: proven === true ? "ok" : "unproven", mode };
}

async function isInvited(email: string | null | undefined, client: Pick<ScopedDbClient, "query"> | null, env: Record<string, string | undefined>): Promise<boolean> {
  const e = normalEmail(email);
  if (!e) return false;
  if (onInvitedList(e, env)) return true;
  if (!client) return false;
  if (await onStoredInviteList(e, client)) return true;
  try {
    const { rows } = await client.query(
      // Match the token-specific invitation check: a pending invitation is no admission from an inactive household.
      `select 1 from household_invitations i
         join accounts a on a.id = i.household_id and ${activePredicate("a")}
        where lower(i.email) = $1 and i.accepted_at is null and i.revoked_at is null and i.expires_at > now() limit 1`,
      [e],
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Free, public mail providers: an "@domain" invite for one of these would let anyone in, so it is refused when added
 * (lib/admin/invites.ts) and never matched by the stored list here. Lower-case; a domain matches itself and its sub-domains.
 */
export const PUBLIC_MAIL_DOMAINS = [
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.com.sg", "ymail.com", "rocketmail.com", "hotmail.com", "hotmail.sg", "outlook.com", "outlook.sg",
  "live.com", "live.com.sg", "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net",
  "mail.com", "yandex.com", "zoho.com", "qq.com", "163.com", "126.com", "fastmail.com", "tutanota.com", "hey.com", "singnet.com.sg", "pacific.net.sg",
];
/** True for "@gmail.com", "gmail.com" and the like (also sub-domains, and any yahoo./hotmail./outlook./live. country domain). */
export function isPublicMailDomain(domain: string): boolean {
  const d = domain.trim().toLowerCase().replace(/^@/, "");
  if (/^(yahoo|hotmail|outlook|live|gmx|yandex)\.[a-z.]+$/.test(d)) return true;
  return PUBLIC_MAIL_DOMAINS.some((p) => d === p || d.endsWith("." + p));
}

/** Second-level labels that registries hand out under a country code (com.sg, co.uk, gov.au …). */
const SHARED_SECOND_LEVEL = new Set(["com", "co", "net", "org", "gov", "edu", "ac", "or", "ne", "go", "gob", "mil", "nic", "per", "biz", "info", "ltd", "plc", "nom", "sch"]);

/**
 * True for a domain no single organisation owns: a bare top-level name ("com", "sg") or a country registry's shared
 * level ("com.sg", "co.uk", "gov.au"). Inviting "@" + one of these would let a whole country in.
 */
export function isPublicSuffixLike(domain: string): boolean {
  const labels = domain.trim().toLowerCase().replace(/^@/, "").split(".").filter(Boolean);
  if (labels.length <= 1) return true;
  return labels.length === 2 && /^[a-z]{2}$/.test(labels[1]) && SHARED_SECOND_LEVEL.has(labels[0]);
}

/**
 * The invited list kept in the database (sql/signup-invites.sql), managed from the admin console (/admin/invites): an
 * entry that isn't removed, for this exact address or "@" + its domain. The table is looked up first, so a database
 * without it never runs a failing statement (inside the household transaction a failed statement would abort the rest).
 * Any error is a no.
 */
async function onStoredInviteList(e: string, client: Pick<ScopedDbClient, "query">): Promise<boolean> {
  try {
    const present = await client.query<{ present: boolean }>(`select to_regclass('public.signup_invites') is not null as present`, []);
    if (present.rows[0]?.present !== true) return false;
    const domain = e.slice(e.lastIndexOf("@"));
    // A public mail domain or shared registry level never counts as an "@domain" invite, even if one got into the table some other way.
    const { rows } = await client.query(
      `select 1 from signup_invites where removed_at is null and (entry = $1 or entry = $2) limit 1`,
      [e, isPublicMailDomain(domain) || isPublicSuffixLike(domain) ? e : domain],
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}
