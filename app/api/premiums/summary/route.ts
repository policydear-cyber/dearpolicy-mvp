import { NextResponse, type NextRequest } from "next/server";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { query } from "@/lib/db/client";
import { sharingReads } from "@/lib/db/once-per-request";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { countedPremiums, tableCoversByMember } from "@/lib/policies/counted-premiums";
import { notFullyRead, unownedNotFullyRead } from "@/lib/policies/not-fully-read";
import { asksToUpload, mayBeLockedUnowned } from "@/lib/policies/left-out-upload";

import { personApplications, personDocumentsRead } from "@/lib/policies/person-documents-read";
import { NO_PREMIUM_ROLES } from "@/lib/documents/paper-kinds";
import { householdCurrencyOf } from "@/lib/household/currency";
import { premiumDays } from "@/lib/policies/premium-end-passed";
import { withPremiumLapses } from "@/lib/policies/premium-lapse";
import { withPremiumLetters } from "@/lib/policies/premium-letter";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { heldForOthers } from "@/lib/policies/held-for-others";
import { unlinkedPremiums } from "@/lib/policies/unlinked-premiums";
import { homeCurrencyFirst } from "@/lib/policies/home-currency-first";
export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;
export const maxDuration = 60;

// How many answers this server instance has given: the first one pays for loading the code and the household's table.
let served = 0;

// What each person's cover costs, counted exactly as Home counts it (the same computation), so Payments and Home agree.
// Read only: no document is read and nothing is written here, unlike the dashboard's background work.
/** Marks that are a count of documents, not milliseconds: written as n_<name>, where a time is t_<name>. */
const COUNT_MARK = /^(?:checkedHere|printDiffers|keep_[a-z]+)$/;

export async function GET(request: NextRequest) { return sharingReads(() => summary(request)); }
async function summary(request: NextRequest) {
  try {
    const started = Date.now();
    const ctx = await requireHouseholdContext(request); const accountId = ctx.householdId;
    // Counted after sign-in, so a request that is refused never uses up the instance's "cold" answer.
    const first = served++ === 0;
    const afterAuth = Date.now();
    const family = await query<{ id: string; display_name: string; relationship: string }>(
      `SELECT f.id,f.display_name,f.relationship FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}
        ORDER BY CASE WHEN f.relationship='self' THEN 0 ELSE 1 END,f.created_at`, [accountId]);
    const afterFamily = Date.now();
    let covers: Awaited<ReturnType<typeof tableCoversByMember>> = null;
    // The table step broken down (import, live check, and each part of the load), to find what a cold answer still waits for.
    const marks: Record<string, number> = {};
    // Documents still being read: their policies are said to be being read, not "no premium could be confirmed" (TE2 on #1288).
    const waiting = new Set<string>();
    try { covers = await tableCoversByMember(accountId, marks, waiting); }
    catch (error) { console.warn("Benefit table unavailable for premiums:", error instanceof Error ? error.message : error); }
    const afterTable = Date.now();
    // Each person is counted at once (Promise.all keeps the family's order); the shared memo holds promises, so what they
    // share is still read once.
    const memo = { quotePaid: true as const };
    const counted = await Promise.all(family.rows.map(async (m) => {
      const premiums = await countedPremiums(accountId, { id: m.id, display_name: m.display_name, preferred_name: null, relationship: m.relationship }, covers ? covers.get(m.id) ?? [] : null, memo, waiting);
      // A person whose only unread documents wait for their password is told that, not "Upload a policy schedule…" (TE2 r60 #3).
      // Asked only where that upload row would show, so a person with premiums costs no extra query (Critic, PR 1096).
      const notRead = asksToUpload(premiums) ? await notFullyRead(accountId, m.id).then((r) => ({ count: r.count, locked: r.locked ?? 0, failed: r.neverRead ?? 0 })).catch(() => ({ count: 0, locked: 0, failed: 0 })) : { count: 0, locked: 0, failed: 0 };
      // Their read documents that could print a premium, where that row would show: the page says none of them confirmed
      // one, instead of "No premium found yet" beside documents on file (TE2 round 79 #5).
      const read = asksToUpload(premiums) ? await personDocumentsRead(accountId, m.id, NO_PREMIUM_ROLES).catch(() => 0) : 0;
      // Their applications whose cover has not started: the page says there is no premium yet, never asks for an upload (TE2 round 121 #3).
      const applications = asksToUpload(premiums) ? await personApplications(accountId, m.id, NO_PREMIUM_ROLES).catch(() => 0) : 0;
      // A counted premium whose policy's printed end has passed says so on its row (TE2 round 151 #2), and one whose cover has not started (round 190 #3). The figures are unchanged.
      const days = premiums.items.length ? await premiumDays(accountId, m.id, premiums.items, covers ? covers.get(m.id) ?? [] : null).catch(() => null) : null;
      const withEnds = days && (days.passed.size || days.starts.size) ? { ...premiums, items: premiums.items.map((i) => ({ ...i, ...(days.passed.has(i.id) ? { endPassed: days.passed.get(i.id) } : {}), ...(days.starts.has(i.id) ? { startsLater: days.starts.get(i.id) } : {}) })) } : premiums;
      return { id: m.id, display_name: m.display_name, relationship: m.relationship, premiums: withEnds, notRead, read, ...(applications ? { applications } : {}) };
    }));
    // A letter giving a policy's new premium from a printed day, quoted on that policy's row (TE2 round 164 #1).
    const lettered = await withPremiumLetters(accountId, counted, singaporeDay(new Date())).catch(() => counted);
    // A premium not received, with the day the policy ends without it, as Home says it (TE2 round 174 #2).
    const people = await withPremiumLapses(accountId, lettered, singaporeDay(new Date())).catch(() => lettered);
    // PDFs uploaded for no one that wait for their password: a person with nothing of theirs on file is told one may be
    // theirs, as Home says, never only "Upload a policy schedule…" (TE2 round 81 #4). Asked only where that row would show.
    // Totals in two or more currencies list the household's own first (TE2 round 142 #2); asked only when someone has two.
    const home = people.some((x) => x.premiums.totals.length > 1) ? await householdCurrencyOf(accountId) : null;
    const shown = home ? people.map((x) => ({ ...x, premiums: { ...x.premiums, totals: homeCurrencyFirst(x.premiums.totals, home) } })) : people;
    const unownedLocked = people.some((x) => mayBeLockedUnowned(x)) ? await unownedNotFullyRead(accountId).then((r) => r.locked ?? 0).catch(() => 0) : 0;
    // Policies linked to no one whose premium was read: in no person's total, so the page names them (TE2 round 176 #5).
    const holds = (await heldForOthers(accountId, singaporeDay(new Date())).catch(() => [])).filter((h) => h.premium && !h.ended);
    // One that a family member holds for someone else, a helper's, is quoted with its own premium line (TE2 round 203 #3).
    const held = holds.map((h) => ({ name: h.name, holder: h.holder, premium: h.premium!, open: h.open }));
    // Another policy of the same name keeps its own line.
    const unlinked = await unlinkedPremiums(accountId, new Set(holds.map((h) => h.policy))).catch(() => [] as string[]);
    const done = Date.now();
    // Where the time goes, for whoever measures the page (read from the response's Server-Timing header). Numbers only:
    // no name, figure or household id is written here.
    const timing = `auth;dur=${afterAuth - started}, family;dur=${afterFamily - afterAuth}, table;dur=${afterTable - afterFamily}, people;dur=${done - afterTable}, total;dur=${done - started}, ${first ? "cold" : "warm"};dur=0${Object.entries(marks).map(([step, ms]) => `, ${COUNT_MARK.test(step) ? "n" : "t"}_${step};dur=${Number(ms) || 0}`).join("")}`;
    console.info(`premiums/summary ${timing} people=${people.length}`);
    return NextResponse.json(maskShownText({ people: shown, unownedLocked, ...(unlinked.length ? { unlinked } : {}), ...(held.length ? { held } : {}) }), { headers: { "Server-Timing": timing } });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
