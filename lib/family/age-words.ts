/**
 * How old someone is today, in words, from a YYYY-MM-DD date of birth: "34 years old", and for a baby under one
 * "7 weeks old" or "5 months old" (never "0 years old": TE2 round 91 #4). Null when there is no date, the date is in
 * the future or the age is not believable. Pure; dates only, no time zone.
 */
export function ageWords(dob: string | null | undefined, today: string | null | undefined): string | null {
  const parse = (s: string | null | undefined) => s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").map(Number) : null;
  const b = parse(dob), t = parse(today);
  if (!b || !t) return null;
  const [y, m, d] = b, [Y, M, D] = t;
  const years = Y - y - (M < m || (M === m && D < d) ? 1 : 0);
  if (years >= 130 || years < 0) return null;
  if (years >= 1) return `${years} ${years === 1 ? "year" : "years"} old`;
  const days = Math.round((Date.UTC(Y, M - 1, D) - Date.UTC(y, m - 1, d)) / 86_400_000);
  if (days < 0) return null;
  const months = (Y - y) * 12 + (M - m) - (D < d ? 1 : 0);
  if (months >= 2) return `${months} months old`;
  const weeks = Math.floor(days / 7);
  if (weeks >= 1) return `${weeks} ${weeks === 1 ? "week" : "weeks"} old`;
  // Born today is said as that, never "0 days old".
  return days === 0 ? "born today" : `${days} ${days === 1 ? "day" : "days"} old`;
}

/** The age beside a person's name in a page heading: "34" as ", age 34"; a baby under one in words, as Family says it
 * (", 3 weeks old"), never ", age 0" (TE2 round 150 #3). `babyAge` is the server's ageWords, sent only for a baby. */
export function headingAge(age: number | null | undefined, babyAge?: string | null): string {
  if (age === 0 && babyAge) return `, ${babyAge}`;
  return age != null ? `, age ${age}` : "";
}
