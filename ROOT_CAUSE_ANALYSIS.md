# ROOT CAUSE ANALYSIS — YR NOVATECH Internship Portal

**Date:** 2026-12-04
**Verdict:** Schema drift between the deployed front-end and the production database, caused by an
aborted migration run. Not a React, auth-provider, or hosting failure.

---

## 1. Causal chain (verified)

```
Deployed bundle (www.yrnovatech.in)
   └─ queries submissions.evidence_path  ──────────────┐
   └─ queries internships.certificate_status           │
   └─ queries profiles.country/discovery_source        │  columns do not exist
   └─ queries feedback.status                          │  in production
   └─ queries projects.github_url / demo_url           │
                                                       ▼
                         PostgREST rejects whole query: 42703
                                                       │
                         supabase-js returns { data: null, error }
                                                       │
        ┌──────────────────────────────────────────────┼───────────────────────────┐
        ▼                                              ▼                           ▼
Student dashboard                              Admin dashboard              Public site
submissions = []                               submissions = []             testimonials = []
all tasks "not submitted"                      review queue empty           projects = empty
resubmit writes evidence_path → 42703           cannot review               (silently “nothing yet”)
→ "Submission failed"
```

For the student, this is self-reinforcing: the **read** fails (so nothing appears) and the
**write** also includes `evidence_path` (so nothing can be saved). The account, session, password,
internship row and profile row are all intact — which is why the user “logs in fine but sees
nothing”.

---

## 2. Primary root cause

**Production migrations from 2026-09-16 onward were never applied (or were rolled back).**

### Proof

| Object introduced by | Object | Live result |
|---|---|---|
| 20260916000000 | `profiles.country/discovery_source/discovery_other` | missing (`42703`) |
| 20260919000000 | `internships.certificate_status/_revoked_*` | missing |
| 20260919000000 | `certificate_audit_log` | missing (`PGRST205`) |
| 20260919000002 | `feedback.status` | missing |
| 20260917200000 | `app_settings` | missing |
| 20261110000000 | `submissions.evidence_path` | missing |
| 20261203000100 | `profiles.country` etc. (re-add) | missing |

### Why “the Dec 3 migrations were applied” did not fix it

The Dec 3 migration `20261203000100_fix_auth_confirmation_and_profiles.sql` explicitly runs:

```sql
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS discovery_source text,
  ...
```

Those columns are **still absent**, and `/auth/v1/settings` still reports
`mailer_autoconfirm: false` even though the same file installs an auto-confirm trigger.
Therefore the migration did not commit against this production project — most likely it was run
against a different environment, or the script errored and rolled back (it is wrapped in
`BEGIN … COMMIT`), or only part of it was executed.

This is why applying it “again” was not the answer: the run itself needs to be verified, not assumed.

---

## 3. Secondary root cause (the abort trigger)

`supabase/migrations/20260917000001_fix_full_stack_task_duplication.sql` ended with:

```sql
DELETE FROM public.submissions
WHERE id NOT IN (
  SELECT MIN(id)
  FROM public.submissions
  GROUP BY internship_id, task_no
);
```

Two independent defects:

1. **`min(uuid)` does not exist** in PostgreSQL. The statement raises
   `function min(uuid) does not exist`, aborting the migration run at this file.
   Every later migration in the same run is then skipped.
2. Even if it had run, it would have **permanently deleted real submission rows** (including
   evidence references) to “deduplicate”. That violates the recovery constraint that no
   submission or evidence may be deleted.

Because this file is dated **2026-09-17**, everything from **2026-09-16** (the analytics migration
immediately before it) onward is missing. The observed production schema matches this boundary
exactly.

**Repair applied:** the DELETE was replaced with a duplicate *detector* that raises a warning and
adds the unique constraint only when the table is clean. No rows are removed.

---

## 4. Why the symptoms look like “data loss” but are not

- `GET /rest/v1/submissions` as anon returns `[]` — expected under RLS, not evidence of deletion.
- The dashboard’s *profile* and *internship* selects avoid the missing columns, so the user sees
  their name, domain and internship code — which makes the empty task list look like data loss.
- `progress_percent` is stored on `internships`, so the header can show progress while the task
  cards are empty. The two are computed from different queries.
- Admin `safeQuery` suppresses schema errors (`42703`, `PGRST204`, `PGRST205`) by design, so a
  failed dataset renders as an ordinary empty table.

No evidence was found that rows were deleted from production. The rows are simply unreadable by the
current queries.

---

## 5. Contributing factor: a schema bug that would survive a correct migration run

`src/routes/projects.tsx` selects:

```
id, title, description, difficulty, active, github_url, demo_url, project_domains(...)
```

- `projects.github_url` is only created inside a `CREATE TABLE IF NOT EXISTS public.projects (...)`
  in `20260701_projects_and_admin_fix.sql`. When `projects` already exists from the base schema,
  the `IF NOT EXISTS` skips the whole definition, so the column is **never added**.
- `projects.demo_url` is **never created by any migration at all**.

So even a fully applied migration history would leave `/projects` broken. Fixed by
`20261204000000_align_project_and_submission_columns.sql`.

---

## 6. Contributing factor: the Dec 3 auth migration conflicts with the final policy

`20261203000100` re-introduces `certificate_flow_version` and writes `'payment_v1'` in
`handle_new_user()`, while `20261009000000_remove_certificate_payment_system.sql` deliberately
removed the payment flow and stopped writing that column. In migration order the Dec 3 file wins.

Impact today: low — every certificate function ignores `certificate_flow_version`. But it means the
“free certificate” policy is not reflected in the registration trigger. Recommended follow-up: make
`handle_new_user()` stop writing `certificate_flow_version` again (the catch-up script ends with the
payment-free version only if the Dec 3 file is not re-run afterwards; see the deployment checklist).

---

## 7. Fix strategy (ordered)

1. Take a Supabase backup.
2. Run `supabase/scripts/PRODUCTION_CATCHUP_20261204.sql` (ordered replay, destructive statement
   removed), **or** run `supabase db push` after authenticating the CLI.
3. Run `supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql`; every required object must report `OK`.
4. Hard-refresh the site (PostgREST schema cache is reloaded by `NOTIFY pgrst`).
5. Execute the student and admin smoke tests in `STUDENT_TASK_WORKFLOW_REPORT.md`.
6. Only then redeploy from Vercel if the bundle is older than the repo.

No data migration, no reset, no record deletion, no RLS disablement is required.

---

## 8. Confidence

| Claim | Confidence | Basis |
|---|---|---|
| Missing columns cause the blank submissions/tasks | **Certain** | Live `42703` on the exact columns the bundle selects/writes |
| Missing columns cause admin empty review queue | **Certain** | Same query, verified in bundle |
| Migration run aborted at `20260917000001` | **High** | Invalid `min(uuid)` + schema boundary at 2026-09-16/17 |
| Dec 3 migration did not commit to this project | **High** | Its columns and auth trigger effects are absent |
| No production rows were deleted | **Medium-High** | No deletion path found; rows hidden by failing queries/RLS. Requires owner SQL count to confirm |
| Storage bucket missing | **Medium** | Depends on `20261110000000`; cannot list buckets with anon key |
