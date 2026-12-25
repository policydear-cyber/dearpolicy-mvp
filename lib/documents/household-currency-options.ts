/** The household currency choices (lib/documents/household-currency): no imports, so the settings page can use them. */
/** The currencies a household can choose. "NONE" assumes no currency for a bare "$"; its label stays short enough to
 * read in a closed select at 390px (Critic + Test engineer, PR 816). */
export const HOUSEHOLD_CURRENCIES = ["SGD", "USD", "HKD", "AUD", "MYR", "GBP", "EUR", "PHP"] as const;
export type HouseholdCurrency = (typeof HOUSEHOLD_CURRENCIES)[number];
export const NO_HOUSEHOLD_CURRENCY = "NONE" as const;
export type HouseholdCurrencySetting = HouseholdCurrency | typeof NO_HOUSEHOLD_CURRENCY;

export const HOUSEHOLD_CURRENCY_LABELS: Record<HouseholdCurrencySetting, string> = {
  SGD: "Singapore dollar (S$)", USD: "US dollar (US$)", HKD: "Hong Kong dollar (HK$)", AUD: "Australian dollar (A$)",
  MYR: "Malaysian ringgit (RM)", GBP: "British pound (£)", EUR: "Euro (€)", PHP: "Philippine peso (₱)",
  NONE: "None (leave “$” as is)",
};


/** A stored or submitted setting, read strictly: anything else is not a setting. */
export function parseHouseholdCurrencySetting(value: unknown): HouseholdCurrencySetting | null {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  return v === NO_HOUSEHOLD_CURRENCY || (HOUSEHOLD_CURRENCIES as readonly string[]).includes(v) ? (v as HouseholdCurrencySetting) : null;
}

/** Said once on a page that shows some bare amounts in the household's currency (Coverage, Benefits). */
export const SOME_AMOUNTS_USE_SETTINGS = "Some amounts here use the currency from your account settings, where the document prints none.";
