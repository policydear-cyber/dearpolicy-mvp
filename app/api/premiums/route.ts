import { NextResponse, type NextRequest } from "next/server";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { PAYMENT_RECORDS_SQL } from "@/lib/policies/payment-records-sql";
import { maskShownText } from "@/lib/chat/identity-numbers";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    const result = await createUserSupabaseClient(ctx.userId, (client) =>
      client.query(
        PAYMENT_RECORDS_SQL,
        [ctx.householdId],
      ),
    );
    // Product names and notes are shown: ID numbers in them are masked, as on every other screen.
    return NextResponse.json(maskShownText({ records: result.rows }));
  } catch (error) {
    return routeErrorResponse(error);
  }
}
