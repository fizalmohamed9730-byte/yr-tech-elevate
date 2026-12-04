# PRODUCTION DEPLOYMENT CHECKLIST — YR NOVATECH Internship Portal

**Date:** 2026-12-04
**Goal:** restore the student + admin + public workflows **without** resetting, deleting or rewriting
production data.

---

## 0. Current status

| Check | Result |
|---|---|
| `npx tsc --noEmit` | ✅ exit 0 |
| `npm run build` | ✅ exit 0 (`✓ built in 6.50s`) |
| Repo baseline commit | `660d05e DATABASE RECOVEEER` (working tree had uncommitted recovery changes) |
| Pristine backup | `C:\Users\USER\yr-novatech-recovery-backup` |
| Production site reachable | ✅ `https://www.yrnovatech.in` → 200 |
| Production Supabase host | ✅ `uhjowcyhbmvradwycpig.supabase.co` (same as local `.env`) |

---

## 1. Before you touch the database

- [ ] Supabase Dashboard → **Database → Backups** → confirm a recent backup exists (or take one).
- [ ] Record baseline counts (SQL editor, read-only):
  ```sql
  SELECT
    (SELECT count(*) FROM public.profiles)     AS profiles,
    (SELECT count(*) FROM public.internships)  AS internships,
    (SELECT count(*) FROM public.submissions)  AS submissions,
    (SELECT count(*) FROM public.submissions WHERE status='approved') AS approved,
    (SELECT count(*) FROM auth.users)          AS users;
  ```
  Save the output. After repair these numbers must not decrease.
- [ ] Confirm you are in project **`uhjowcyhbmvradwycpig`** (top-left project switcher).
- [ ] Do **not** run any `DROP`, `TRUNCATE`, `DELETE`, or “reset database” action.

---

## 2. Apply the schema repair (choose one)

### Option A — Supabase CLI (preferred, canonical)
```bash
# one-time
npx supabase login
npx supabase link --project-ref uhjowcyhbmvradwycpig
# review what will run
npx supabase db push --dry-run
# apply
npx supabase db push
```
> The repo migration `20260917000001` has been repaired (no destructive DELETE), so `db push`
> will no longer abort on `min(uuid)`.

### Option B — SQL Editor (no CLI / no DB password)
1. Open **Supabase Dashboard → SQL Editor**.
2. Paste the entire contents of:
   `supabase/scripts/PRODUCTION_CATCHUP_20261204.sql`
3. Run it once. It replays, in order:
   `20260916 → 20261204` (17 migrations + the new alignment migration).
4. If the editor reports an error, **stop** and copy the exact error. Do not re-run partial snippets
   blindly. The script is idempotent, so a clean re-run is safe after fixing the cause.

> The script is additive: `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`,
> `CREATE OR REPLACE FUNCTION`, `DROP POLICY IF EXISTS` + `CREATE POLICY`.
> The only destructive statement that existed (`DELETE … MIN(id)`) has been removed.

### What the repair adds (summary)
- `submissions.evidence_path`, `submissions.linkedin_url`
- `profiles.country`, `discovery_source`, `discovery_other`
- `internships.certificate_status`, `_revoked_at/_by/_reason`, `certificate_flow_version`,
  email-tracking columns
- `feedback.status` (+ approved-only public read policy)
- `projects.github_url`, `demo_url`, `image_url`
- tables `certificate_audit_log`, `app_settings`, `certificate_payments`
- RPCs `issue_certificate`, `revoke_certificate`, `reissue_certificate`, final `handle_new_user`
- private storage bucket `submissions` + evidence policies
- submission constraints (`task_no 1..10`, status check, unique `(internship_id, task_no)`)
- auto-confirm trigger + profile/role backfill for existing unconfirmed users

---

## 3. Verify the repair (read-only)

Run `supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql` in the SQL Editor.

- [ ] Section 1 (columns): every row `OK`
- [ ] Section 2 (tables): every row `OK`
- [ ] Section 3 (functions): every row `OK`
- [ ] Section 4: constraints include `1..10`, status check, unique `(internship_id, task_no)`;
      policies present for submissions/profiles/internships/projects/feedback/certificate_audit_log
- [ ] Section 5: `submissions` bucket exists with `public = false`
- [ ] Section 6: `users_without_profile = 0`, `orphan_profiles = 0`
- [ ] Baseline counts in §1 have not decreased

Then force PostgREST to reload (the script does this, but confirm):
```sql
NOTIFY pgrst, 'reload schema';
```

Quick anonymous sanity check from a terminal:
```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  "https://uhjowcyhbmvradwycpig.supabase.co/rest/v1/submissions?select=evidence_path&limit=1" \
  -H "apikey: <publishable-key>"
```
Expected: `200` (not `400`). Do not paste the service-role key anywhere.

---

## 4. Vercel / environment verification

The database fix alone restores the broken workflows; a redeploy is only required if you also deploy
the code changes in this pass.

- [ ] Vercel project: `9730-byte-github-io-yr-tech-elevate`
      (`prj_uruOEfm9FYln7YvqX7cV3J34WkRp`)
- [ ] Production env vars present and pointing at `uhjowcyhbmvradwycpig`:
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` (public/anon — safe in bundle)
  - `SUPABASE_URL`
  - `SUPABASE_SERVICE_ROLE_KEY` (server-only; never prefix with `VITE_`)
  - any email/Resend variables used by `-email.serverfn.ts`
- [ ] No `VITE_`-prefixed service-role key exists
- [ ] `grep -r "SERVICE_ROLE" dist/` returns nothing
- [ ] If deploying: `npm run build` → deploy `dist` (or connect the Git commit)
- [ ] Confirm the deployed bundle hash changes after deploy

> Note: the current production bundle already targets the correct project. The DB repair does not
> require a new deployment.

---

## 5. Post-deploy smoke tests

Run with a **disposable test account**, not a real student.

- [ ] Student: login → `/dashboard` loads identity, domain, internship code
- [ ] Student: task list shows existing submission statuses (not all “not submitted”)
- [ ] Student: submit a task with a URL → success, status `pending_review`
- [ ] Student: submit with a small JPG/PDF evidence → upload success, `evidence_path` saved
- [ ] Admin: `/admin` shows the submission; “Evidence file” opens a signed URL
- [ ] Admin: approve → student progress updates
- [ ] Admin: request resubmit → student sees feedback and can resubmit
- [ ] Admin: issue → revoke → reissue certificate; audit rows exist
- [ ] Public: `/` shows approved testimonials
- [ ] Public: `/projects` shows active projects
- [ ] Browser console/network: no `42703`, `PGRST202`, `PGRST205`
- [ ] Supabase logs: no repeated `permission denied` for student submissions

---

## 6. Rollback plan

There is no destructive change to roll back.

- If a migration statement fails, the catch-up script is idempotent: fix the cause and re-run.
- If a function behaves incorrectly, redeploy the previous function body from the corresponding
  earlier migration (all versions remain in git history).
- If data looks wrong, **restore from the Supabase backup taken in §1** — never repair by deleting.
- RLS is never disabled as part of this procedure.

---

## 7. Required access to finish verification

| Need | Status |
|---|---|
| Supabase SQL execution (owner) | **Required** — no service key / DB password / CLI login available to the agent |
| Supabase project membership | Required to open SQL Editor / Backups |
| Vercel project access | Required only if redeploying or auditing env |
| Disposable test student + admin | Required for authenticated end-to-end tests |
| Production URL | Known: `https://www.yrnovatech.in` |

Provide one of: an authenticated Supabase CLI session, the DB password, or run
`PRODUCTION_CATCHUP_20261204.sql` yourself and share the output of
`VERIFY_PRODUCTION_SCHEMA.sql`.

---

## 8. Definition of done

- [ ] `VERIFY_PRODUCTION_SCHEMA.sql`: all columns/tables/functions `OK`
- [ ] Counts unchanged (no data loss)
- [ ] Student task read/write/resubmit works
- [ ] Admin review works
- [ ] Certificate issue/revoke/reissue works with audit rows
- [ ] Public projects + testimonials render
- [ ] No schema-related errors in console/logs for 24h
