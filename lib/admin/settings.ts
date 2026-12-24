/**
 * The admin console's "Site settings" page (/admin/settings): how the site is switched right now, in plain words, with
 * the Vercel setting that changes each one. Sign-up mode is switched right here (lib/admin/site-switches.ts); the rest
 * live in Vercel, and a change there needs a redeploy.
 *
 * Every status is worked out by the same functions the app itself uses, so the page can't disagree with what the site
 * does. A secret's value is never read or shown: only names, on/off, counts and, for the two allow-lists, the addresses.
 */
import { randomUUID } from "node:crypto";
import { adminEmails } from "@/lib/admin/access";
import { invitedEntries, signupMode, type SignupMode, type SignupModeSource } from "@/lib/auth/signup-gate";
import { billingConfig } from "@/lib/billing/stripe";
import { planLimitsEnforced } from "@/lib/billing/household-plan";
import { figureCheckMode } from "@/lib/benefit-table/guard-flag";
import { truthy } from "@/lib/launch/guards";

export const VERCEL_PROJECT_URL = "https://vercel.com/dear-policy/dearpolicy-mvp";
export const VERCEL_ENV_URL = `${VERCEL_PROJECT_URL}/settings/environment-variables`;
export const VERCEL_DEPLOYMENTS_URL = `${VERCEL_PROJECT_URL}/deployments`;
export const REPO_URL = "https://github.com/policydear-cyber/dearpolicy-mvp";

export type Tone = "good" | "warn" | "neutral";
export type SettingRow = {
  id: string;
  label: string;
  status: string;
  tone: Tone;
  /** What it means for people using the site, in one line. */
  meaning: string;
  /** How to change it. */
  change: string;
  /** Vercel setting names involved. */
  settings: string[];
  /** Addresses on an allow-list, when the row has one. */
  list?: string[];
  /** A switch the page offers in place, when the row has one. */
  control?: { kind: "signup"; mode: SignupMode };
};
export type SettingGroup = { id: string; title: string; rows: SettingRow[] };
export type LiveVersion = { commit: string | null; message: string | null; environment: string | null; branch: string | null };

type Env = NodeJS.ProcessEnv;

export function liveVersion(env: Env = process.env): LiveVersion {
  const clean = (v: string | undefined) => (v ?? "").trim() || null;
  const sha = clean(env.VERCEL_GIT_COMMIT_SHA);
  return {
    commit: sha && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.toLowerCase() : null,
    message: clean(env.VERCEL_GIT_COMMIT_MESSAGE)?.split("\n")[0].slice(0, 160) ?? null,
    environment: clean(env.VERCEL_ENV),
    branch: clean(env.VERCEL_GIT_COMMIT_REF),
  };
}

/** `signup` is the mode in force (lib/auth/current-signup-mode.ts); without it only the Vercel setting is read. */
export function siteSettings(env: Env = process.env, signup?: { mode: SignupMode; source: SignupModeSource }): SettingGroup[] {
  const mode = signup?.mode ?? signupMode(env);
  const setHere = signup?.source === "admin";
  const invited = invitedEntries(env);
  const admins = [...adminEmails(env)].sort();
  const payments = billingConfig(env) != null;
  const paymentsAsked = /^(1|true|on|yes)$/i.test(env.DEARPOLICY_BILLING?.trim() ?? "");
  const limits = planLimitsEnforced(env);
  // A brand-new household is on no test list, so this says whether the check runs for everyone.
  const forNewHousehold = figureCheckMode(env, randomUUID());
  const checkSwitched = truthy(env.DEARPOLICY_IMAGE_FIGURE_CHECK) || truthy(env.DEARPOLICY_FIGURE_GUARDS);

  return [
    {
      id: "access", title: "Who can get in",
      rows: [
        {
          id: "signup", label: "Sign-up", tone: mode === "invite" ? "good" : "warn",
          status: mode === "invite" ? "Invite only" : "Open to anyone",
          meaning: mode === "invite"
            ? "Only invited email addresses can create an account. People already in a household are not affected."
            : "Anyone with an email address can create an account and upload documents.",
          change: (mode === "invite" ? "Use the switch below. It takes effect at once, with no redeploy." : "Use the switch below. It takes effect at once, with no redeploy. Invite people on the Invites page first.")
            + (setHere ? " The Vercel setting DEARPOLICY_SIGNUP_MODE is ignored now that this switch has been used." : " Until you use it, the Vercel setting DEARPOLICY_SIGNUP_MODE decides."),
          settings: ["DEARPOLICY_SIGNUP_MODE"], control: { kind: "signup", mode },
        },
        {
          id: "invited", label: "Invited in Vercel", tone: "neutral",
          status: invited.length ? `${invited.length} ${invited.length === 1 ? "entry" : "entries"}` : "None",
          meaning: "Addresses (or @domain for a whole company) invited through Vercel. You can also invite people on the Invites page, with no redeploy.",
          change: "Edit DEARPOLICY_INVITED_EMAILS in Vercel, then redeploy. Easier: use the Invites page.",
          settings: ["DEARPOLICY_INVITED_EMAILS"], list: invited,
        },
        {
          id: "admins", label: "Admin console access", tone: admins.length ? "good" : "warn",
          status: `${admins.length} ${admins.length === 1 ? "address" : "addresses"}`,
          meaning: "Only these signed-in, confirmed addresses can open this console. Everyone else gets \"page not found\".",
          change: "Edit ADMIN_EMAILS (comma separated) in Vercel, then redeploy.",
          settings: ["ADMIN_EMAILS"], list: admins,
        },
      ],
    },
    {
      id: "plans", title: "Plans and payments",
      rows: [
        {
          id: "payments", label: "Payments", tone: payments ? "good" : "neutral",
          status: payments ? "Taking payments" : paymentsAsked ? "Switched on, but not fully set up" : "Off",
          meaning: payments
            ? "People can upgrade to a paid plan through Stripe."
            : paymentsAsked
              ? "DEARPOLICY_BILLING is on, but a Stripe key or price is missing, so no payment can be taken."
              : "Nobody can pay yet. The pricing page says paid plans are coming soon.",
          change: "Set DEARPOLICY_BILLING to on, with the Stripe keys and four price ids, in Vercel, then redeploy.",
          settings: ["DEARPOLICY_BILLING"],
        },
        {
          id: "limits", label: "Plan limits", tone: limits ? "good" : "neutral",
          status: limits ? "Enforced" : "Not enforced",
          meaning: limits
            ? "Each household is held to its plan's document and question limits."
            : "Every household can upload and ask without limits. Plan usage still shows their plan.",
          change: limits ? "Delete DEARPOLICY_PLAN_LIMITS in Vercel, then redeploy." : "Set DEARPOLICY_PLAN_LIMITS to on in Vercel, then redeploy.",
          settings: ["DEARPOLICY_PLAN_LIMITS"],
        },
      ],
    },
    {
      id: "reading", title: "Reading safety switches",
      rows: [
        {
          id: "figure-check", label: "Amount checker", tone: forNewHousehold ? "good" : checkSwitched ? "neutral" : "warn",
          status: forNewHousehold === "image" ? "Page-image check, every household"
            : forNewHousehold === "guards" ? "Text check, every household"
            : checkSwitched ? "Not on for new households" : "Off",
          meaning: "Checks each amount read from a document against the page before it is shown. Turning it off is the rollback if it misbehaves.",
          change: "To roll back the page-image check, delete DEARPOLICY_IMAGE_FIGURE_CHECK in Vercel, then redeploy.",
          settings: ["DEARPOLICY_IMAGE_FIGURE_CHECK", "DEARPOLICY_FIGURE_GUARDS_ALLOW_PRODUCTION", "DEARPOLICY_FIGURE_GUARDS_ALL_ACCOUNTS"],
        },
        {
          id: "ocr", label: "Scanned-page reader route",
          tone: "neutral",
          status: ocrRoute(env.BAIDU_OCR_VIA),
          meaning: "How scanned pages reach the outside text reader. If scans start failing to read, switching to direct is the rollback.",
          change: "Set BAIDU_OCR_VIA to off in Vercel, then redeploy. Delete it to go back.",
          settings: ["BAIDU_OCR_VIA"],
        },
      ],
    },
  ];
}

function ocrRoute(raw: string | undefined): string {
  const v = (raw ?? "").trim();
  if (!v) return "Default";
  return /^(0|off|false|direct|none)$/i.test(v) ? "Direct" : "Custom route";
}
