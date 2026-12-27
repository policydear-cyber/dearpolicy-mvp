# The improvement loop

What people put into DearPolicy shows where it falls short. This is how those problems become fixes. The page an admin
sees is `/admin/inputs`; its counts come from `lib/admin/inputs.ts`.

## Rules

- **Counts and codes only.** Never read a household's questions, answers or documents to do this. The notes people chose
  to send (`/admin/reading`, `/admin/feedback`) are for the admin to read, not for this check.
- **A fix is a general rule.** Reproduce the problem with made-up documents or questions, from at least two invented
  insurers, before changing anything.
- **Nothing is fixed until the count says so.** A merged fix is "live". It worked only when the problem became rarer.

## One round

1. Read the counts for the last 30 days, ranked by households, then times. Read only; run each as it is:

   ```sql
   -- documents
   SELECT p AS problem, count(DISTINCT c.account_id) AS households, count(*) AS documents
     FROM reading_report_cards c, unnest(c.problems) p
    WHERE c.read_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC, 3 DESC;
   -- questions, corrections, typed details, refused uploads
   SELECT input, place, outcome, count(DISTINCT account_id) AS households, count(*) AS times
     FROM input_outcomes WHERE created_at > now() - interval '30 days' GROUP BY 1, 2, 3 ORDER BY 4 DESC, 5 DESC;
   SELECT p AS answer_problem, count(DISTINCT account_id) AS households, count(*) AS times
     FROM input_outcomes, unnest(problems) p WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 2 DESC, 3 DESC;
   ```

2. Take the top three that have no entry in `lib/inputs/fixes.ts`. Leave out what isn't ours to fix, such as a password
   nobody gave.
3. Hand each to whoever owns that area, with the code, the counts and the rules above. Add a `fixing` entry.
4. For each `live` entry with at least 10 non-cancelled inputs since, compare its share before and after. Cancelled attempts remain in total volume but never count as either a success or a problem. Not rarer: hand it back.
5. When a fix merges, its pull request changes the entry to `live` with that day's date.

A round with nothing new changes nothing and says nothing.
