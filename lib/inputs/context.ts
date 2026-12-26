import { AsyncLocalStorage } from "node:async_hooks";

/** Which household a recorded request turned out to be for (lib/inputs/record.ts). Set by requireHouseholdContext() once
 * membership is checked, so the record never names a household the caller only claimed. */
export const recordedRequest = new AsyncLocalStorage<{ householdId?: string; notAnInput?: boolean }>();

/** For a request a page sends by itself (Coverage finishing the reading of documents on file): nobody put anything in. */
export function notAnInput(): void {
  const request = recordedRequest.getStore();
  if (request) request.notAnInput = true;
}
