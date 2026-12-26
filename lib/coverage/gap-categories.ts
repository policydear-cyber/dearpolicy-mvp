/** The main kinds of cover a household usually considers. Home lists those not found for the person as gaps (DC 17 Nov:
 * "show the user what insurance gaps they do not have, so they can consider getting them"). Add-ons of these (Hospital
 * Cash, Early Critical Illness) and covers only some households need (home, motor, savings) are never called gaps. */
export const GAP_CATEGORIES = ["Hospitalisation", "Death", "Critical Illness", "Total Permanent Disability", "Personal Accident", "Disability Income", "Travel"] as const;
