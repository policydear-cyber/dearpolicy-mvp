/** Server-owned closed-beta safety switch. Absent or explicit 0 keeps the
 * existing product outside this beta; a malformed configured value holds chat.
 * Guided deployment/activation is a separate operator decision. */
import { classifyGuidedEntryMode } from "@/lib/release/guided-entry-mode";
export function guidedChatHeld(env: NodeJS.ProcessEnv = process.env): boolean {
  return classifyGuidedEntryMode(env.DEARPOLICY_BETA_GUIDED_FACTS) !== "legacy";
}
export function guidedFactsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return classifyGuidedEntryMode(env.DEARPOLICY_BETA_GUIDED_FACTS) === "guided";
}
export const GUIDED_CHAT_HELD = "Free-text Ask is not available in this beta. Choose a document fact instead.";
export const HISTORICAL_EXPORT_NOTICE = "Stored claim records and calculations are historical archive data, not verified current guidance, recommendations or claim decisions.";

export class GuidedLegacyFlowHeld extends Error {}
/** Authenticated API boundary in request-context. Preserve explicit owner
 * evidence DELETE entry for its owner-authenticated availability response,
 * chat cancellation/history deletion, and household export. */
export function legacyFlowHeld(pathname: string, method: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!guidedChatHeld(env)) return false;
  pathname=pathname.replace(/\/+$/,"");
  if (pathname === "/api/chat" && method === "POST") return true;
  if (method === "GET" && /^\/api\/chat\/(?:history|jobs)\/[^/]+$/.test(pathname)) return true;
  if (pathname === "/api/claims" || pathname.startsWith("/api/claims/"))
    return !(method === "DELETE" && /^\/api\/claims\/evidence\/[0-9a-fA-F-]{36}$/.test(pathname));
  return false;
}

/** Archive confirmation is not authentication. The export route still
 * requires owner, recent login, correct household, and ready/unexpired. */
export function archiveDownloadAcknowledged(ack: string | null, env: NodeJS.ProcessEnv = process.env): boolean {
  return !guidedChatHeld(env) || ack === "1";
}
