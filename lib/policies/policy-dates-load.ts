import { COVER_START_SQL, coverStartsLater } from "@/lib/coverage/cover-starts-later";
import { printedDay } from "@/lib/benefit-table/dates";
import { maturityDay, maturityDayCame } from "@/lib/policies/printed-ended";
import { coverMaturesOn, printedMaturityOn } from "@/lib/policies/maturity-date";
import { STILL_READING } from "@/lib/benefit-table/person-reading";
import { createHash } from "node:crypto";
import { query } from "@/lib/db/client";
import { oncePerRequest } from "@/lib/db/once-per-request";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { loadPolicyInventory } from "@/lib/policies/inventory";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { ENDS_SOON_DAYS, inDateOrder, dayOf, dayText, householdPolicyDates, printedProductName, renewalPapersOf, sharingDocuments, type DatedCover, type PaymentRecord, type PolicyDate } from "@/lib/policies/policy-dates";
import { documentName, normalizedIdentifier } from "@/lib/policies/document-name";
import { applyPersonEnds } from "@/lib/policies/person-end-dates";
import { letterDay, namesEveryone, printedEarlyEnd } from "@/lib/policies/early-policy-end";
import { withJobEnds } from "@/lib/policies/ends-with-job";
import { personCoverEnds, personEndedDocumentIds, type PersonCoverEnd } from "@/lib/policies/person-cover-end";
import { lapseNoticesFor } from "@/lib/policies/lapse-notice";
import { namesToldApart } from "@/lib/policies/same-name";
import type { PersonCover, TableRow } from "@/lib/benefit-table/assemble";
import { forSchoolYear, printedLifetimeTerm, wholeLifeByPremium, printedYearlyRenewal } from "@/lib/policies/lifetime-term";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";
import { OF_SEP, PAGE_END, PAGE_WORD } from "@/lib/documents/page-of";
import { partialCopy } from "@/lib/policies/premium-page-missing";
import { documentsSaying, widened } from "@/lib/db/page-search";
import { printedPolicyEnd, PRINTED_END_SQL } from "@/lib/policies/printed-ended";
import { REFERENCE_ROLES } from "@/lib/documents/intelligence";
import { referenceRoles } from "@/lib/policies/inventory";
import { notRenewedKey, notRenewedReady, notRenewedRows } from "@/lib/policies/not-renewed";
import { inForceDocumentIds, inForceForDates, withoutEarlierSchedules } from "@/lib/policies/renewed-earlier";

/** What an insurer's letter is filed as. */
const EARLY_END_ROLES = ["other", "insurer_letter"];
const isoDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
/** The policy runs until the sooner day the insurer's letter gives. */
function endsEarlier(p: PolicyDate, to: { on: string; sentence: string; source: PolicyDate["source"] }, today: number): void {
  const day = dayOf(to.on)!, daysLeft = day - today;
  Object.assign(p, { state: daysLeft <= ENDS_SOON_DAYS ? "ends_soon" : "until", endsOn: to.on, endsText: dayText(day), daysLeft, source: to.source, endsEarly: to.sentence, sooner: p.sooner.filter((s) => (dayOf(s.endsOn) ?? day) < day) });
  delete p.nextTerm;
}

/** One person's policy dates from stored documents, readings, premium records and the household's "I didn't renew it"
 * answers (lib/policies/policy-dates.ts). No model call. `member` null: the household's first person. */
/** The page's key for a policy: a hash of its inventory key, so a policy number never travels as an id (and the ID-number
 * mask can never change it). `contractKeys` maps it back on the server. */
export const pageKey = (contractKey: string) => createHash("sha256").update(contractKey).digest("hex").slice(0, 24);
type TablePerson = { covers: PersonCover[]; rows: TableRow[] };
type LoadedPolicyDates = { memberId: string | null; policies: PolicyDate[]; /** Policies left out because every document is still being read. */ reading?: number; answersReady: boolean; contractKeys: Map<string, string>;
  /** The person's own benefit-table covers and rows, when the table is live (the Life stages page reads these too). */
  table: TablePerson | null; /** A not-yet-started renewal's document -> the schedule in force (inForceForDates). */ inForceDoc?: Map<string, string>; name: string | null; displayName: string | null; /** Who the person is to the household, as stored. */ relationship?: string | null; dateOfBirth: string | null };
/** Read once in a request (lib/db/once-per-request.ts): callers only read what it gives. */
export const loadPolicyDates = (accountId: string, memberId: string | null, opts: { /** Only this person's own papers: no end carried from a co-insured person (the carry itself reads the other person this way). */ ownOnly?: boolean } = {}): Promise<LoadedPolicyDates> =>
  oncePerRequest(["policy dates", accountId, memberId, !!opts.ownOnly], () => readPolicyDates(accountId, memberId, opts)).then((loaded) => ({ ...loaded }));
async function readPolicyDates(accountId: string, memberId: string | null, opts: { ownOnly?: boolean }): Promise<LoadedPolicyDates> {
  const people = (await query<{ id: string; display_name: string; preferred_name: string | null; relationship: string; date_of_birth: string | null }>(
    `SELECT id,display_name,preferred_name,relationship,date_of_birth::text AS date_of_birth FROM family_members WHERE account_id=$1 AND ${activePredicate()} ORDER BY created_at`, [accountId])).rows;
  const member = people.find((p) => p.id === memberId) ?? (memberId ? undefined : people[0]);
  if (!member) return { memberId: null, policies: [], answersReady: false, contractKeys: new Map(), table: null, name: null, displayName: null, dateOfBirth: null };
  const inventory = await loadPolicyInventory(accountId, [member]);
  const contracts = inventory.contracts.filter((c) => c.ownerId === member.id);
  // The person's own cover lines and their printed dates, from the benefit table when it is live.
  let covers: DatedCover[] = [], table: TablePerson | null = null;
  // Documents still being read (the Coverage page's "still being read", lib/benefit-table/person-reading.ts).
  const waiting = new Set<string>();

  const today = singaporeDay(new Date());
  try {
    const { benefitTableLive, appDb } = await import("@/lib/benefit-table/app");
    if (await benefitTableLive(accountId)) {
      const { tableFor } = await import("@/lib/benefit-table/service");
      const built = await tableFor(appDb, accountId);
      const person = built.table.people.find((p) => p.id === member.id);
      for (const d of built.documents ?? []) if (STILL_READING.has(d.state)) waiting.add(d.id);
      table = person ? { covers: person.covers, rows: person.rows } : null;
      // A renewal that has not started yet dates the policy by the schedule in force (TE2 round 52 #1).
      covers = inForceForDates(person?.covers, today, dayOf).map((c) => ({ documentId: c.source.documentId, name: c.cover || c.product || "", startDate: c.startDate ?? null, endDate: c.endDate ?? null, page: c.source.page ?? null }));
    }
  } catch (error) { console.warn("Benefit table unavailable for policy dates:", error instanceof Error ? error.message : error); }
  const payments = (await query<PaymentRecord>(
    `SELECT pr.policy_id::text AS policy_id,pr.source_document_id::text AS source_document_id,pr.family_member_id::text AS family_member_id,pr.insurer,pr.policy_number,
            pr.payment_date::text AS payment_date,pr.period_start::text AS period_start,pr.period_end::text AS period_end,pr.created_at::text AS created_at
       FROM premium_records pr WHERE pr.account_id=$1 AND (pr.family_member_id IS NULL OR pr.family_member_id=$2)`, [accountId, member.id])).rows;
  const answers = new Set((await notRenewedRows(accountId, [member.id])).map((r) => notRenewedKey(r.contract_key, r.ends_on)));
  const contractKeys = new Map(contracts.map((c) => [pageKey(c.id), c.id]));
  // A document that prints more than one of the person's policies (a yearly statement, a portfolio summary) can't be
  // answered for as a whole: "I didn't renew it" would take its other, current policies off Home too (Critic MED-3).
  const numbersOn = new Map<string, Set<string>>();
  for (const c of table?.covers ?? []) {
    const n = normalizedIdentifier(c.policyNumber);
    if (n) numbersOn.set(c.source.documentId, new Set([...(numbersOn.get(c.source.documentId) ?? []), n]));
  }
  // Or, with no benefit table or no policy numbers read on it, two of the person's contracts share a document (MED-6).
  const shared = sharingDocuments(contracts);
  // A policy whose documents store no product name is named from its file name (documentName); when its reading prints a
  // product, that is the name instead, so a file name never names a policy here (TE F4, DC 18 Nov: no file names).
  const named = (table?.covers ?? []).map((c) => ({ documentId: c.source.documentId, product: c.product, policyNumber: c.policyNumber, riderOf: c.riderOf }));
  for (const c of contracts) {
    if (c.documents.some((d) => (d as { product_name?: string | null }).product_name?.trim())) continue;
    const printed = printedProductName(c, named);
    // With no product printed anywhere, it is named by insurer and kind, as a made-up file name is: never from the file
    // name a person gave it, which can hold anything (TE F4b, DC 18 Nov: no file names).
    const first = c.documents[0] as unknown as Parameters<typeof documentName>[0] | undefined;
    c.name = printed ?? (first ? documentName({ ...first, original_filename: "" }) : c.name);
  }
  // Two policies named alike are each named with their own printed policy number (TE2 round 102 #1).
  namesToldApart(contracts.map((c) => ({ name: c.name, numbers: c.documents.map((d) => d.policy_number) }))).forEach((name, i) => { contracts[i].name = name; });
  const datedCovers = inForceForDates(table?.covers, today, dayOf);
  // A renewal's earlier schedule is the same policy as its latest one: listed once (value audit, 16 Dec).
  const dated = withoutEarlierSchedules(householdPolicyDates(contracts.map((c) => ({ ...c, renewalPapers: renewalPapersOf(c, inventory.documents) })), covers, payments, today, answers), datedCovers).map((p) => ({ ...p, key: pageKey(p.key),
    ...(shared.has(p.key) || p.documentIds.some((id) => (numbersOn.get(id)?.size ?? 0) > 1) ? { severalPolicies: true } : {}) }))
    // A policy whose every document is still being read has had nothing looked for yet: it is never "End date not printed"
    // on Home or "No end, premium or maturity date was found" on Life stages (TE2 round 109 #1, #3). Documents says it is
    // being read, and Life stages' unread-uploads note takes over when it is all there is.
;
  // After its printed end date, the insurer's own page on file saying the policy has ended or matured ends it (TE2 round
  // 107 #2: a maturity letter, "The policy has now ended.", while Home showed Death "Covered" and asked "Renewed?"). It is
  // quoted as printed and taken off current cover as "I didn't renew it" is. Only the policy's own documents, or a
  // document of this person printing its number and no other policy's; never a policy several documents share.
  // A page saying the policy was cancelled (from the start, or on a date) ends it whatever end date its schedule prints, so
  // every policy is looked at for that; only a passed one ends on "has ended / matured" (TE2 round 128).
  // A policy still being read is looked at too: the insurer's letter saying it was surrendered or cancelled is already on
  // file, and its premium must not count while its schedule is read (TE2 on PR 1351).
  const passed = dated.filter((p) => !p.severalPolicies && p.state !== "ended");
  const endPassed = (p: (typeof dated)[number]) => p.state === "renewal_due" || p.state === "not_renewed";
  const numbersOf = (c: (typeof contracts)[number] | undefined) => new Set((c?.documents ?? []).map((d) => normalizedIdentifier(d.policy_number)).filter((n): n is string => !!n && n.length >= 5));
  const allNumbers = contracts.map(numbersOf);
  type EndRow = { id: string; policy_number: string | null; document_role: string | null; insurer: string | null; product_name: string | null; family: string[]; page_number: number; text: string };
  let endRows: EndRow[] = [];
  if (passed.length) {
    const rows = endRows = (await printedEndDocuments(accountId).then((ids) => !ids.length ? { rows: [] as EndRow[] } : query<EndRow>(
      `SELECT d.id::text AS id,d.policy_number,d.document_role,d.insurer,d.product_name,ARRAY(SELECT f.display_name::text FROM family_members f WHERE f.account_id=d.account_id AND ${activePredicate("f")}) AS family,pg.page_number,pg.text FROM policies d JOIN policy_pages pg ON pg.policy_id=d.id AND pg.account_id=d.account_id
        WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL
          AND (d.family_member_id=$2 OR EXISTS (SELECT 1 FROM policy_members pm WHERE pm.policy_id=d.id AND pm.account_id=d.account_id AND pm.family_member_id=$2))
          AND d.id=ANY($3::uuid[])
        ORDER BY d.id,pg.page_number`, [accountId, member.id, ids])).catch(() => ({ rows: [] as EndRow[] }))).rows;
    for (const p of passed) {
      const own = numbersOf(contracts.find((c) => c.id === contractKeys.get(p.key)));
      const ids = [...new Set(rows.map((r) => r.id))].filter((id) => {
        if (p.documentIds.includes(id)) return true;
        const n = normalizedIdentifier(rows.find((r) => r.id === id)?.policy_number ?? null);
        return !!n && own.has(n) && allNumbers.filter((set) => set.has(n)).length === 1;
      });
      for (const id of ids) {
        const end = printedPolicyEnd(rows.filter((r) => r.id === id).map((r) => ({ page: r.page_number, text: r.text ?? "" })));
        // A maturity the insurer prints with its date, on a day that has come, ends a policy whose own papers print no
        // end date (an endowment whose schedule shows no term: TE2 on #1363, its premium kept counting). Never a policy
        // that prints an end date still to come: there the two papers disagree, and nothing is ended.
        const maturedDay = end?.matured && !end.cancelled ? maturityDay(end.maturedOn) : null;
        // Nothing of the policy may be dated after that maturity (a later schedule or payment: the papers disagree).
        const laterThan = (iso: string | null | undefined) => { const d = iso ? printedDay(iso.slice(0, 10)) : null; return d != null && maturedDay != null && d > maturedDay; };
        const laterPaper = maturedDay != null && (inventory.documents.some((d) => d.id !== id && p.documentIds.includes(d.id) && laterThan(d.effective_date))
          || payments.some((r) => ((r.policy_id && p.documentIds.includes(r.policy_id)) || (r.source_document_id && p.documentIds.includes(r.source_document_id))) && (laterThan(r.payment_date) || laterThan(r.period_start))));
        const maturedNoDate = p.state === "no_date" && maturedDay != null && maturityDayCame(end?.maturedOn, today) && !laterPaper;
        if (!end || (!endPassed(p) && !end.cancelled && !maturedNoDate)) continue;
        // Only a letter or notice cancels an in-force policy: a wording, summary, guide, brochure, illustration or form
        // states rules, not what happened to this policy (Critic, PR 1311).
        const role = rows.find((r) => r.id === id)?.document_role ?? "";
        if (!endPassed(p) && (REFERENCE_ROLES.has(role) || referenceRoles.has(role))) continue;
        p.state = "ended"; p.endedPrinted = { ...end, documentId: id };
        break;
      }
    }
  }
  // A letter saying the policy ended on a day that has come, before the end date its schedule prints: it paid the claim it
  // was for (TE2 round 158). Only a letter read whole (early-policy-end.ts), of a policy known to have started by that day,
  // and nothing else of the policy may be dated after it or say that it runs on (Critic on #1474).
  for (const p of dated.filter((x) => !x.severalPolicies && x.state !== "ended")) {
    const started = printedDay((p.startedOn ?? "").slice(0, 10)), own = numbersOf(contracts.find((c) => c.id === contractKeys.get(p.key)));
    if (started == null) continue;
    // The policy's own names, from its schedule or certificate: a rider's letter carries the same number.
    const products = [...new Set([p.name, ...inventory.documents.filter((d) => p.documentIds.includes(d.id) && !EARLY_END_ROLES.includes(d.document_role ?? "") && d.document_role !== "endorsement").map((d) => d.product_name ?? "")])].filter((n) => n.trim());
    for (const id of new Set(endRows.map((r) => r.id))) {
      const mine = endRows.filter((r) => r.id === id), number = normalizedIdentifier(mine[0].policy_number);
      if (!EARLY_END_ROLES.includes(mine[0].document_role ?? "") || !number || number.length < 5 || !own.has(number) || allNumbers.filter((set) => set.has(number)).length !== 1) continue;
      const end = printedEarlyEnd(mine.map((r) => ({ text: r.text ?? "" })), { number: mine[0].policy_number, insurer: mine[0].insurer, products, people: mine[0].family });
      if (!end || end.day < started) continue;
      // A day still to come: the policy runs until then, not until the later day its schedule prints (TE2 round 211 #1). What was
      // sent after this letter is what may take it back, so the letter's own date is what other papers are held to.
      const ahead = end.day > today;
      if (ahead ? !["until", "ends_soon", "no_date"].includes(p.state) || end.day >= (dayOf(p.endsOn) ?? Infinity) : !maturityDayCame(end.on, today)) continue;
      // The same once that day has come: a letter or schedule sent in between took it back then and still does.
      const since = Math.min(letterDay(mine.map((r) => ({ text: r.text ?? "" }))) ?? (ahead || end.ahead ? -Infinity : end.day), end.day);
      // A letter that names one insured person of several may end that person's part only (Critic on #1599).
      if (end.insured && !namesEveryone(end.insured, (await query<{ name: string }>(
        `SELECT DISTINCT f.display_name::text AS name FROM policy_members pm JOIN family_members f ON f.id=pm.family_member_id AND f.account_id=pm.account_id AND ${activePredicate("f")}
          WHERE pm.account_id=$1 AND pm.policy_id::text=ANY($2::text[]) AND pm.policy_id::text<>$3`, [accountId, p.documentIds, id])).rows.map((x) => x.name))) continue;
      const after = (iso: string | null | undefined) => { const d = iso ? printedDay(iso.slice(0, 10)) : null; return d != null && d > end.day; };
      const same = (n: string | null | undefined) => normalizedIdentifier(n ?? null) === number;
      if (payments.some((r) => (same(r.policy_number) || p.documentIds.includes(r.policy_id ?? "") || p.documentIds.includes(r.source_document_id ?? "")) && (after(r.payment_date) || after(r.period_start)))) continue;
      const others = (await query<{ id: string; policy_number: string | null; document_role: string | null; effective_date: string | null; text: string | null }>(
        `SELECT d.id::text AS id,d.policy_number,d.document_role,d.effective_date::text AS effective_date,pg.text FROM policies d LEFT JOIN policy_pages pg ON pg.policy_id=d.id AND pg.account_id=d.account_id
          WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.superseded_at IS NULL AND d.id::text<>$2 AND (d.policy_number IS NOT NULL OR d.id::text=ANY($3::text[])) ORDER BY d.id,pg.page_number`, [accountId, id, p.documentIds])).rows
        .filter((d) => same(d.policy_number) || p.documentIds.includes(d.id));
      if ([...new Set(others.map((d) => d.id))].some((other) => {
        const pages = others.filter((d) => d.id === other), text = pages.map((d) => ({ text: d.text ?? "" }));
        const from = printedDay((pages[0].effective_date ?? "").slice(0, 10));
        if (after(pages[0].effective_date) || (from != null && from > Math.max(since, started))) return true;
        if (![...EARLY_END_ROLES, "endorsement"].includes(pages[0].document_role ?? "")) return false;
        const sent = letterDay(text);
        if (sent != null && sent < since) return false;
        // Any other letter of this policy, unless it is older or says the same, keeps it on: it may say the end was wrong
        // in words no list holds ("Your policy has not ended.", "That letter was wrong."; Critic on #1474).
        return !printedEarlyEnd(text, { number: pages[0].policy_number, insurer: mine[0].insurer, products, people: mine[0].family });
      })) continue;
      if (ahead) { endsEarlier(p, { on: isoDay(end.day), sentence: [end.sentence, ...(end.dayLine ? [end.dayLine] : [])].join(" "), source: { documentId: id, page: mine.find((r) => (r.text ?? "").includes(end.on))?.page_number ?? 1 } }, today); break; }
      p.state = "ended"; p.endedPrinted = { sentences: [end.sentence, ...(end.dayLine ? [end.dayLine] : [])], matured: false, early: true, ...(end.cancelled ? { cancelled: true } : {}), documentId: id };
      break;
    }
  }
  // The insurer's own notice that the policy lapsed or was terminated (a separate letter, standing: no later paper says it
  // was reinstated) ends it too, whatever end date its schedule prints: a lapsed policy is no current cover and no current
  // cost (TE2 round 144: the premium kept counting and the tile said "Covered"). Only a notice printing the number of one
  // policy of this person, and no other's; the notice proves only the lapse it prints.
  const open = dated.filter((p) => !p.severalPolicies && p.state !== "ended");
  if (open.length && await lapseNoticeOnFile(accountId, member.id)) {
    for (const n of await lapseNoticesFor(accountId, member.id).catch(() => [])) {
      const num = normalizedIdentifier(n.policy_number);
      // Its own sentence is quoted on Home: with none found, nothing is ended.
      if (!n.sentence) continue;
      if (!num || num.length < 5 || allNumbers.filter((set) => set.has(num)).length !== 1) continue;
      const hit = open.filter((p) => p.state !== "ended" && numbersOf(contracts.find((x) => x.id === contractKeys.get(p.key))).has(num));
      if (hit.length !== 1) continue;
      // Nothing of this policy may be dated after the lapse: a later schedule, renewal or payment says it came back,
      // however that was worded, and an old notice kept on file never hides a policy in force (Critic on #1363). A lapse
      // date that can't be read as one day proves nothing here: the Home line stays, the policy is not ended.
      const lapsedDay = printedDay(n.printed.replace(/,/g, "").replace(/\s+/g, " ").trim());
      if (lapsedDay == null) continue;
      const after = (iso: string | null | undefined) => { const d = iso ? printedDay(iso.slice(0, 10)) : null; return d != null && d > lapsedDay; };
      const ownIds = new Set(hit[0].documentIds);
      const sameNumber = inventory.documents.filter((d) => d.id !== n.id && (ownIds.has(d.id) || normalizedIdentifier(d.policy_number) === num));
      if (sameNumber.some((d) => after(d.effective_date))) continue;
      if (payments.some((r) => ((r.policy_id && ownIds.has(r.policy_id)) || (r.source_document_id && ownIds.has(r.source_document_id)) || normalizedIdentifier(r.policy_number) === num || sameNumber.some((d) => d.id === r.policy_id || d.id === r.source_document_id))
        && (after(r.payment_date) || after(r.period_start)))) continue;
      hit[0].state = "ended";
      hit[0].endedPrinted = { sentences: [n.sentence], matured: false, cancelled: true, ...(n.kind === "surrendered" ? { surrendered: true } : n.kind ? {} : { lapsed: true }), documentId: n.id };
    }
  }
  // One schedule linked to two people is one policy: the insurer's notice that it lapsed, was cancelled, surrendered or
  // matured may be linked to only one of them (the payer), and it ends the policy for the other too (their Home tile and
  // Life stages still showed it in force). Carried only through a document linked to both that prints the policy's own
  // number, a number no other policy of this person prints; the other person's reading applies every guard of its own.
  // Never through a scheme's document (it prints a group number): one member leaving a scheme ends nothing for another.
  const carryTo = opts.ownOnly ? [] : dated.filter((p) => !p.severalPolicies && p.state !== "ended");
  if (carryTo.length) {
    const shared = (await query<{ id: string; policy_number: string | null; other: string }>(
      `SELECT DISTINCT d.id::text AS id,d.policy_number,pm.family_member_id::text AS other FROM policies d
         JOIN policy_members pm ON pm.policy_id=d.id AND pm.account_id=d.account_id AND pm.family_member_id<>$2 AND pm.source<>'scheme_reference_match'
        WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.id::text=ANY($3::text[]) AND d.policy_number IS NOT NULL AND d.group_policy_number IS NULL`,
      [accountId, member.id, [...new Set(carryTo.flatMap((p) => p.documentIds))]]).catch(() => ({ rows: [] as { id: string; policy_number: string | null; other: string }[] }))).rows
      .filter((x) => { const n = normalizedIdentifier(x.policy_number); return !!n && n.length >= 5 && allNumbers.filter((set) => set.has(n)).length === 1; });
    const maySay = shared.length ? await printedEndMembersOwn(accountId).catch(() => new Set<string>()) : new Set<string>();
    for (const other of [...new Set(shared.map((x) => x.other))].filter((o) => maySay.has(o) && people.some((x) => x.id === o))) {
      const theirs = (await loadPolicyDates(accountId, other, { ownOnly: true }).catch(() => null))?.policies ?? [];
      for (const q of theirs.filter((x) => x.state === "ended" && x.endedPrinted && !x.severalPolicies)) {
        const through = new Set(shared.filter((x) => x.other === other && q.documentIds.includes(x.id)).map((x) => x.id));
        const hit = carryTo.filter((p) => p.state !== "ended" && p.documentIds.some((id) => through.has(id)));
        if (hit.length !== 1) continue;
        hit[0].state = "ended"; hit[0].endedPrinted = q.endedPrinted;
      }
      // The same of a policy the letter ends on a day still to come.
      for (const q of theirs.filter((x) => x.endsEarly && x.endsOn && !x.severalPolicies)) {
        const through = new Set(shared.filter((x) => x.other === other && q.documentIds.includes(x.id)).map((x) => x.id));
        const hit = carryTo.filter((p) => p.state !== "ended" && p.documentIds.some((id) => through.has(id)));
        if (hit.length !== 1 || hit[0].endsEarly || !["until", "ends_soon", "no_date"].includes(hit[0].state) || dayOf(q.endsOn)! >= (dayOf(hit[0].endsOn) ?? Infinity)) continue;
        endsEarlier(hit[0], { on: q.endsOn!, sentence: q.endsEarly!, source: q.source }, today);
      }
    }
  }
  const policies = dated.filter((p) => !stillBeingRead(p, waiting));
  // How many are left out for that: Life stages says they are being read, never "No policies on file" (TE2 on #1287).
  const reading = dated.length - policies.length;
  // A policy printing no end date may print its term in words ("Cover: whole life"): said as printed, never "no date found"
  // with an upload ask (TE2 round 74 #3). One query, only when some policy prints no end date.
  const undatedIds = [...new Set(policies.filter((p) => p.state === "no_date").flatMap((p) => p.documentIds))];
  if (undatedIds.length) {
    const pages = (await query<{ policy_id: string; text: string }>(
      "SELECT policy_id::text AS policy_id,text FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[]) AND text ~* '(whole[[:space:]-]+(of[[:space:]-]+)?life|lifetime|for[[:space:]]+life|for[[:space:]]+the[[:space:]]+rest[[:space:]]+of|for[[:space:]]+as[[:space:]]+long[[:space:]]+as|renew|anniversary|(policy|plan|product|insurance|cover)[[:space:]]+type|type[[:space:]]+of[[:space:]]+(policy|plan|insurance|cover)|expir|period[[:space:]]+of|(term|endowment)[[:space:]]+(life|insurance|assurance|policy|plan)|(cover|coverage|policy|plan|insurance)[^\n]{0,30}[[:space:]](end|ends|to|until|till|ceases?|stops?|term|period|terminates?))'",
      [accountId, undatedIds]).catch(() => ({ rows: [] as { policy_id: string; text: string }[] }))).rows;
    // Every page of a document that prints a lapse anywhere: printedPolicyLapse also reads its other pages (a page saying it
    // is still in force, or was reinstated, takes the lapse back).
    const lapsePages = (await query<{ policy_id: string; page_number: number; text: string }>(
      "SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id IN (SELECT DISTINCT policy_id FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[]) AND text ~* 'laps') ORDER BY policy_id,page_number",
      [accountId, undatedIds]).catch(() => ({ rows: [] as { policy_id: string; page_number: number; text: string }[] }))).rows;
    for (const p of policies) {
      if (p.state !== "no_date") continue;
      const term = printedLifetimeTerm(pages.filter((r) => p.documentIds.includes(r.policy_id)).map((r) => r.text), p.severalPolicies ? null : p.name);
      if (term) p.lifeTerm = term;
      if (term === "Whole life" && !p.severalPolicies && pages.some((r) => p.documentIds.includes(r.policy_id) && wholeLifeByPremium(r.text))) p.premiumsForLife = true;
      // Or a yearly renewal day with no year ("renews yearly on 1 August"; TE2 round 84 #2), said as printed.
      const yearly = term ? null : printedYearlyRenewal(pages.filter((r) => p.documentIds.includes(r.policy_id)).map((r) => r.text));
      if (yearly) p.renewsYearly = yearly;
      // Or its own document prints that it lapsed ("Status: Lapsed on 3 September 2026"; TE2 round 86 #1), as Premiums
      // reads it: said as printed, never "End date not printed". Each document read on its own, and only a document of
      // this one policy (a file of several policies may print another's lapse).
      if (!p.severalPolicies) {
        const lapses = p.documentIds.map((id) => printedPolicyLapse(lapsePages.filter((r) => r.policy_id === id).map((r) => ({ page: r.page_number, text: r.text }))));
        const days = [...new Set(lapses.map((l) => l?.date ?? null).filter((d): d is string => !!d))];
        if (lapses.some(Boolean) && days.length === 1) { p.lapsed = `Lapsed on ${dayText(Math.floor(Date.parse(days[0]) / 86_400_000))}`; delete p.lifeTerm; delete p.renewsYearly; }
      }
    }
  }
  // A policy still printing no date (no term in words either) whose one document stops short of its own "Page x of N":
  // the date may be on a page not on file, so it says which pages are, never "End date not printed" (TE2 round 93 #5).
  const shortIds = policies.filter((p) => p.state === "no_date" && !p.lifeTerm && !p.renewsYearly && p.documentIds.length === 1).map((p) => p.documentIds[0]);
  if (shortIds.length) {
    const marks = (await query<{ policy_id: string; page_number: number; text: string }>(
      `SELECT policy_id::text AS policy_id,page_number,
              array_to_string(ARRAY(SELECT 'Page '||m[1]||' of '||m[2] FROM regexp_matches(text,'\\m${PAGE_WORD}\\s+(\\d{1,3})${OF_SEP}(\\d{1,3})${PAGE_END}','gi') AS m),E'\\n') AS text
         FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[]) ORDER BY policy_id,page_number`,
      [accountId, shortIds]).catch(() => ({ rows: [] as { policy_id: string; page_number: number; text: string }[] }))).rows;
    for (const p of policies) {
      if (p.state !== "no_date" || p.lifeTerm || p.renewsYearly || p.documentIds.length !== 1) continue;
      const pages = marks.filter((r) => r.policy_id === p.documentIds[0]);
      const part = pages.length ? partialCopy(pages) : null;
      if (part) p.pagesOnFile = part;
    }
  }
  // A last date the page prints as the maturity date ("Maturity Date: 1 July 2034"): the plan matures then, as printed
  // (TE2 round 98 #2). One query, only for policies with a printed end still to come, or one passed that the household is
  // asked about (or answered): a matured endowment is asked whether it matured, never whether it was renewed (TE2 round 107 #3).
  const maturable = (p: PolicyDate) => !!p.endsOn && (p.state === "until" || p.state === "ends_soon" || p.state === "renewal_due" || p.state === "not_renewed");
  const datedIds = [...new Set(policies.filter(maturable).flatMap((p) => p.documentIds))];
  if (datedIds.length) {
    const pages = (await query<{ policy_id: string; text: string }>(
      "SELECT policy_id::text AS policy_id,text FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[]) AND text ~* 'matur'",
      [accountId, datedIds]).catch(() => ({ rows: [] as { policy_id: string; text: string }[] }))).rows;
    for (const p of policies) {
      if (!maturable(p)) continue;
      if (printedMaturityOn(pages.filter((r) => p.documentIds.includes(r.policy_id)).map((r) => r.text), p.endsOn)) p.maturesOnEnd = true;
    }
  }
  // Cover bought for one school year ("Cover is for the school year"): the school buys the next one, so the household is asked
  // whether it ended, never for proof that they renewed it (TE2 round 191 #5).
  const schoolYear = (p: PolicyDate) => !!p.periodTerm && !p.shortTerm && !p.maturesOnEnd && !!p.startedOn && (p.state === "renewal_due" || p.state === "not_renewed");
  const yearIds = [...new Set(policies.filter(schoolYear).flatMap((p) => p.documentIds))];
  if (yearIds.length) {
    const pages = (await query<{ policy_id: string; text: string }>(
      "SELECT policy_id::text AS policy_id,text FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[]) AND text ~* '(school|academic)[[:space:]]+(year|term)'",
      [accountId, yearIds]).catch(() => ({ rows: [] as { policy_id: string; text: string }[] }))).rows;
    for (const p of policies) if (schoolYear(p) && pages.some((r) => p.documentIds.includes(r.policy_id) && forSchoolYear(r.text))) { p.shortTerm = true; p.schoolYear = true; p.startedText = dayText(dayOf(p.startedOn)!); }
  }
  // Or a cover of the policy has its checked maturity date on that last day: Life stages says it matures then, so Home does.
  const maturing = (table?.covers ?? []).map((c) => ({ documentId: c.source.documentId, maturityDate: c.maturityDate ?? null }));
  for (const p of policies) {
    if (p.maturesOnEnd || !maturable(p)) continue;
    if (coverMaturesOn(maturing, p.documentIds, p.endsOn, dayOf)) p.maturesOnEnd = true;
  }
  // A certificate of a plan that has started may start this person's cover later (TE2 round 198 #2): "Cover from ... until".
  const running = (p: PolicyDate) => !!p.endsOn && !p.startsText && !p.severalPolicies && (p.state === "until" || p.state === "ends_soon");
  const runningIds = [...new Set(policies.filter(running).flatMap((p) => p.documentIds))];
  if (runningIds.length) {
    const pages = (await query<{ policy_id: string; effective_date: string | null; dates: boolean; text: string | null }>(
      `SELECT p.id::text AS policy_id,p.effective_date::text AS effective_date,p.document_role IN ('personal_schedule','schedule','certificate') AS dates,
              (SELECT string_agg(w.text,E'\\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $3) AS text
         FROM policies p WHERE p.account_id=$1 AND p.id = ANY($2::uuid[]) AND ${activePredicate("p")}`, [accountId, runningIds, COVER_START_SQL]).catch(() => ({ rows: [] as { policy_id: string; effective_date: string | null; dates: boolean; text: string | null }[] }))).rows;
    for (const p of policies) if (running(p)) {
      const days = pages.filter((r) => r.dates && p.documentIds.includes(r.policy_id)).map((r) => coverStartsLater(r.text, r.effective_date));
      const day = days.length && days.every((d) => d != null) ? Math.min(...(days as number[])) : null;
      if (day != null && day > today && day < dayOf(p.endsOn)!) p.startsText = dayText(day);
    }
  }
  // Last, once the policy's own dates are settled: a letter that ends only this person's cover, while the policy goes on for
  // the others (TE2 round 156 #1, #2). Never while reading another person's list for the carry above.
  const name = member.preferred_name?.trim() || member.display_name;
  const ends = opts.ownOnly || !policies.length ? new Map() : await personCoverEnds(accountId, today).catch(() => new Map());
  const listed = ends.size ? applyPersonEnds(policies, ends, { id: member.id, name }, today).sort(inDateOrder) : policies;
  // Cover that stops with the job, quoted from its own certificate (TE2 round 172 #3).
  if (!opts.ownOnly) await withJobEnds(accountId, listed).catch(() => undefined);
  return { memberId: member.id, policies: listed, reading, answersReady: await notRenewedReady(), contractKeys, table, inForceDoc: inForceDocumentIds(table?.covers, datedCovers),
    name, displayName: member.display_name, relationship: member.relationship ?? null, dateOfBirth: member.date_of_birth ?? null };
}

/** The documents of a person's policies the household said it did not renew (still with no renewal evidence after that
 * date), or that the insurer's own page says have ended or matured (state "ended"): Home's cards and Premiums leave them
 * out of current cover and cost. Empty, with no further reads, when neither is on file for this person. */
export async function notRenewedDocumentIds(accountId: string, memberId: string): Promise<Set<string>> {
  // And the papers whose cover the insurer's letter ended for this person alone (person-cover-end.ts): the policy goes on
  // for the others, so it is taken off this person's cover only, never out of the premiums.
  const [{ ids }, own] = await Promise.all([endedDocuments(accountId, memberId), personEndedDocumentIds(accountId, memberId, singaporeDay(new Date())).catch(() => new Set<string>())]);
  return own.size ? new Set([...ids, ...own]) : ids;
}
/** notRenewedDocumentIds for everyone in the household it may name any for, with the papers ended for that person alone
 * (`own`: the policy goes on for the others) apart from those whose policy is over. A few queries when nothing has ended. */
export async function notRenewedByPerson(accountId: string): Promise<Map<string, { policy: Set<string>; own: Set<string> }>> {
  const out = new Map<string, { policy: Set<string>; own: Set<string> }>();
  const of = (id: string) => out.get(id) ?? out.set(id, { policy: new Set(), own: new Set() }).get(id)!;
  for (const id of new Set([...(await notRenewedRows(accountId)).map((r) => r.family_member_id), ...await printedEndMembers(accountId)])) of(id).policy = (await endedDocuments(accountId, id)).ids;
  for (const [documentId, ends] of await personCoverEnds(accountId, singaporeDay(new Date())).catch(() => new Map<string, PersonCoverEnd[]>()))
    for (const e of ends) if (e.passed && !out.get(e.memberId)?.policy.has(documentId)) of(e.memberId).own.add(documentId);
  return out;
}
/** notRenewedDocumentIds, and which of those documents belong to a policy the insurer printed was cancelled: Premiums
 * says why its premium is left out, never "no premium could be confirmed" (TE2 on PR 1311). */
export async function endedDocuments(accountId: string, memberId: string): Promise<{ ids: Set<string>; cancelled: Set<string>; surrendered?: Set<string>; lapsed?: Set<string>; matured?: Set<string>; ended?: Set<string> }> {
  if (!(await notRenewedRows(accountId, [memberId])).length && !(await printedEndMembers(accountId)).has(memberId)) return { ids: new Set(), cancelled: new Set() };
  const { policies } = await loadPolicyDates(accountId, memberId);
  // Never one person's own end on a policy that goes on for others: its premium is still paid (person-end-dates.ts).
  const gone = policies.filter((p) => (p.state === "not_renewed" || p.state === "ended") && !p.personEnd);
  // A surrender is said as one (TE2 round 144), a lapse notice as one, a cancellation as one.
  const printed = (kind: "cancelled" | "surrendered" | "lapsed") => new Set(gone.filter((p) => p.state === "ended" && p.endedPrinted?.cancelled
    && (p.endedPrinted.surrendered ? "surrendered" : p.endedPrinted.lapsed ? "lapsed" : "cancelled") === kind).flatMap((p) => p.documentIds));
  // One the insurer says matured, ended or was not renewed is said too, never dropped from the total in silence (TE2 round 151).
  const over = (matured: boolean) => new Set(gone.filter((p) => p.state === "ended" && !!p.endedPrinted && !p.endedPrinted.cancelled && !!p.endedPrinted.matured === matured).flatMap((p) => p.documentIds));
  return { ids: new Set(gone.flatMap((p) => p.documentIds)), cancelled: printed("cancelled"), surrendered: printed("surrendered"), lapsed: printed("lapsed"), matured: over(true), ended: over(false) };
}
/** The household's people with a document whose page may say a policy ended or matured (printedPolicyEnd decides): one
 * read for the household, so Premiums reads further only for them (r10 query budget). */
export async function printedEndMembers(accountId: string): Promise<Set<string>> {
  const own = await printedEndMembersOwn(accountId);
  if (!own.size) return own;
  // And the people who share a document with one of them: a notice linked only to the payer ends the policy for a
  // co-insured person too (loadPolicyDates carries it).
  const co = await query<{ m: string }>(
    `SELECT DISTINCT b.family_member_id::text AS m FROM policy_members a JOIN policy_members b ON b.policy_id=a.policy_id AND b.account_id=a.account_id AND b.family_member_id<>a.family_member_id
      WHERE a.account_id=$1 AND a.family_member_id::text=ANY($2::text[]) AND a.source<>'scheme_reference_match' AND b.source<>'scheme_reference_match'`, [accountId, [...own]]).catch(() => ({ rows: [] as { m: string }[] }));
  return new Set([...own, ...co.rows.map((x) => x.m).filter(Boolean)]);
}
/** printedEndMembers, without the people who only share a document with one of them. */
const printedEndMembersOwn = (accountId: string): Promise<Set<string>> => oncePerRequest(["printed ends", accountId], () => readPrintedEndMembersOwn(accountId));
/** The household's documents with a page that may say a policy ended or matured: every page is searched once for the answer. */
const printedEndDocuments = (accountId: string): Promise<string[]> => oncePerRequest(["printed end documents", accountId], async () =>
  (await query<{ id: string }>(`SELECT x.id::text AS id FROM (${documentsSaying(2)}) x`, [accountId, widened(PRINTED_END_SQL), PRINTED_END_SQL])).rows.map((x) => x.id));
async function readPrintedEndMembersOwn(accountId: string): Promise<Set<string>> {
  const said = await printedEndDocuments(accountId);
  const r = await query<{ m: string }>(
    `SELECT m FROM (SELECT d.id,d.family_member_id::text AS m FROM policies d WHERE d.account_id=$1 AND d.family_member_id IS NOT NULL
         UNION SELECT pm.policy_id,pm.family_member_id::text FROM policy_members pm WHERE pm.account_id=$1) x
       JOIN policies d ON d.id=x.id AND d.account_id=$1
      WHERE ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL
        AND (d.id=ANY($2::uuid[]) OR (d.document_role IN ('other','insurer_letter') AND EXISTS (SELECT 1 FROM policy_pages pg
              WHERE pg.policy_id=d.id AND pg.account_id=d.account_id AND pg.page_number<=3 AND pg.text ~* $3)))`, [accountId, said, LAPSE_NOTICE_SQL]);
  return new Set(r.rows.map((x) => x.m).filter(Boolean));
}
/** For SQL: a notice or letter worth reading with lapseNoticeOf (a cheap first pass; the rule decides). */
const LAPSE_NOTICE_SQL = "laps|terminated|surrendered|cancell?ed";
/** Whether the person has a notice or an insurer's letter that may say a policy lapsed or was terminated. */
async function lapseNoticeOnFile(accountId: string, memberId: string): Promise<boolean> {
  const r = await query<{ x: number }>(
    `SELECT 1 AS x FROM policies d WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL AND d.document_role IN ('other','insurer_letter')
        AND EXISTS (SELECT 1 FROM policy_members pm WHERE pm.policy_id=d.id AND pm.account_id=d.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
        AND EXISTS (SELECT 1 FROM policy_pages pg WHERE pg.policy_id=d.id AND pg.account_id=d.account_id AND pg.page_number<=3 AND pg.text ~* $3) LIMIT 1`, [accountId, memberId, LAPSE_NOTICE_SQL]).catch(() => ({ rows: [] as { x: number }[] }));
  return r.rows.length > 0;
}
/** A policy printing no date whose every document is still being read: nothing has been looked for in it yet. Pure. */
export function stillBeingRead(p: Pick<PolicyDate, "state" | "documentIds">, waiting: ReadonlySet<string>): boolean {
  return p.state === "no_date" && p.documentIds.length > 0 && p.documentIds.every((id) => waiting.has(id));
}
