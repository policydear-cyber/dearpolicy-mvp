import { AsyncLocalStorage } from "node:async_hooks";

/** Which household a recorded request turned out to be for (lib/inputs/record.ts). Set by requireHouseholdContext() once
 * membership is checked, so the record never names a household the caller only claimed. */
export const recordedRequest = new AsyncLocalStorage<{ householdId?: string }>();
