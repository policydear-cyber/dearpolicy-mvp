import { NextResponse, type NextRequest } from "next/server";
import { requireHouseholdContext, routeErrorResponse } from "@/lib/auth/request-context";
import { createUserSupabaseClient } from "@/lib/db/authz-client";
import { PAYMENT_RECORDS_SQL } from "@/lib/policies/payment-records-sql";
import { maskShownText } from "@/lib/chat/identity-numbers";
import { foldStatedPremiums, type PaymentRow } from "@/lib/policies/one-payment-row";
import { singaporeToday } from "@/lib/policies/record-when";

export const runtime = "nodejs";
export const ROUTE_AUTH = "household-member" as const;

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireHouseholdContext(request);
    const result = await createUserSupabaseClient(ctx.userId, (client) =>
      client.query<PaymentRow>(
        PAYMENT_RECORDS_SQL,
        [ctx.householdId],
      ),
    );
    // Product names and notes are shown: ID numbers in them are masked, as on every other screen.
    // A schedule's stated premium and the receipt for it are one payment, listed once (lib/policies/one-payment-row.ts).
    return NextResponse.json(maskShownText({ records: foldStatedPremiums(result.rows, singaporeToday()) }));
  } catch (error) {
    return routeErrorResponse(error);
  }
}
