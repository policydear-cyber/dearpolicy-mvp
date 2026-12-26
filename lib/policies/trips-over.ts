import { endedTrips, mayRenewTravel, travelPaper, type Paper } from "@/lib/coverage/trip-ended";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import type { PolicyDate } from "@/lib/policies/policy-dates";

/** Policy dates and Life stages say of a trip what its card on Home says. A trip that is over is marked `tripOver`: the card
 * reads "Ended 4 Oct 2026", so the list beside it no longer asks "Ended?". A short travel plan that may be renewed (a
 * half-yearly multi-trip plan) loses `shortTerm`: it is asked "Renewed?", as a yearly one is, never "Ended?" (TE2 on #1569).
 * One small query, and only when a short term has passed. */
export async function withTripsOver(accountId: string, policies: PolicyDate[]): Promise<PolicyDate[]> {
  const asked = (p: PolicyDate) => p.state === "renewal_due" && !!p.shortTerm && !p.maturesOnEnd;
  if (!policies.some(asked)) return policies;
  const papers = (await query<Paper>(
    `SELECT id::text AS id,policy_type,product_name,policy_number,document_role,insurer,effective_date::text AS effective_date,renewal_or_expiry_date::text AS renewal_or_expiry_date
       FROM policies WHERE account_id=$1 AND ${activePredicate()} AND id=ANY($2::uuid[])`, [accountId, [...new Set(policies.flatMap((p) => p.documentIds))]])).rows;
  const over = endedTrips(policies, papers), byId = new Map(papers.map((p) => [p.id, p]));
  return policies.map((p) => {
    if (!asked(p)) return p;
    const own = p.documentIds.flatMap((id) => byId.get(id) ?? []);
    if (own.some((d) => travelPaper(d) && over.has(d.id))) return { ...p, tripOver: true as const };
    if (own.some(travelPaper) && mayRenewTravel(p, own)) { const { shortTerm: _short, ...rest } = p; return rest; }
    return p;
  });
}
