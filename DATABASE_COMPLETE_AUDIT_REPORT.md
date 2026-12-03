# YR NOVATECH — Database & Authentication Complete Audit Report

**Date:** 2026-12-03
**Project:** `yr-tech-elevate-main` (TanStack Start + React 19 + Vite + Supabase + Vercel)
**Live Supabase project:** `https://uhjowcyhbmvradwycpig.supabase.co`
**Report status:** Code and migrations completed and locally tested. **Nothing was applied to production** — no production service-role key, database password, or Supabase access token was available.

---

## 1. Executive summary

Two separate faults were investigated:

| # | Reported symptom | Root cause | Status |
|---|---|---|---|
| 1 | Task submission fails with `submissions_task_no_check` violation | Production almost certainly still has an old `CHECK (task_no BETWEEN 1 AND 6)` (originally `1..5`), while the app now legitimately uses task numbers `1..10`. | Fix migration written and tested. Awaiting production apply. |
| 2 | Valid users see `Invalid login credentials` | A mix of (a) accounts whose email was never confirmed, (b) auth users with no `profiles` / `user_roles` rows, and (c) inconsistent email normalization between signup screens. Live signup/login itself works. | Auth migration + code fixes written and tested. Awaiting production apply. |

### Key evidence

- Migration history shows the task constraint was widened repeatedly: `1..5` → `1..6` → `1..10`. The `1..10` fix exists in the repo but was never confirmed in production.
- The live production auth settings report `"mailer_autoconfirm": false`.
- A disposable live signup was auto-confirmed and could log in immediately, including with an uppercase email. This proves the live auth stack and the existing DB auto-confirm trigger work.
- An older test account (`e2e1786269054744@test.local`) can authenticate but has **no** `profiles` or `internships` rows. This is a separate, real data-consistency problem.
- The deployed auth chunk already contains differentiated error strings (`Invalid email or password`, `Sign-in could not be completed`, `email_not_confirmed`). The blanket “every error is mapped to invalid credentials” hypothesis is **false**.
- A bug was also found in the repo’s canonical fresh-install file: `APPLY_ALL_FRESH_DATABASE.sql` created `profiles` without `country`, `discovery_source`, and `discovery_other`, while `handle_new_user()` referenced them. A fresh install therefore broke on the first signup. This has been fixed.

### What was delivered

1. `supabase/migrations/20261203000000_fix_submissions_task_no_constraint.sql`
2. `supabase/migrations/20261203000100_fix_auth_confirmation_and_profiles.sql`
3. Shared frontend task-number validation (`src/lib/tasks.ts` + dashboard guard).
4. Consistent email trim/lowercase on every auth entry point.
5. Safer auth error classification and dynamic redirect URLs.
6. Repair of `APPLY_ALL_FRESH_DATABASE.sql`.
7. This report with production deployment and rollback instructions.

---

## 2. Scope and verification honesty

### Verified with live evidence

- Live Supabase URL matches local `.env` and deployed client bundle.
- Live auth settings: email signup enabled, signup not disabled, `mailer_autoconfirm=false`.
- Live disposable signup + immediate login works.
- Uppercase-email login works.
- Old test account authenticates but lacks profile/internship data.
- Live deployed auth code contains differentiated error messages.

### Verified locally

- All migrations run cleanly on an isolated PostgreSQL 18 cluster.
- Task numbers `1..10` accepted; `0` and `11` rejected.
- Existing submissions preserved.
- Migration is idempotent.
- Legacy out-of-range rows preserved via `NOT VALID` fallback.
- Auth migration confirms unconfirmed users, backfills profiles/roles, and creates profile + internship for new users.
- Fresh database built from `APPLY_ALL_FRESH_DATABASE.sql` now handles first signup.
- `npx tsc --noEmit` passes.
- `npm run build` passes.

### NOT verified (no credentials / no access)

- Production schema was **not** queried directly. The exact production constraint definition remains inferred from the failure signature and migration history.
- No migration was applied to production.
- No real user password was available, so real-user login was not tested end-to-end.
- Production RLS policies, storage uploads, and Vercel environment variables were not exercised.
- Transactional email/SMTP deliverability was not tested.
- No browser E2E suite was run.

---

## 3. Error 1 — `submissions_task_no_check` violation

### 3.1 Failure signature

Submitting certain tasks (typically task 6 and above) produces:

```
new row for relation "submissions" violates check constraint "submissions_task_no_check"
```

### 3.2 Why it happens

The repository contains three generations of the same constraint:

| Migration | Constraint range |
|---|---|
| `20260623031350_...sql` (base table) | `task_no BETWEEN 1 AND 5` |
| `20261010000000_fix_submissions_task_no_range.sql` | `task_no BETWEEN 1 AND 10` |
| `20261015000000_audit_and_fix_task_submissions_resubmissions.sql` | re-asserts `1..10` |
| `APPLY_ALL_FRESH_DATABASE.sql` | `1..10` |

The frontend legitimately generates up to **10** tasks:

- Full Stack (3 months): 10 tasks
- AI/ML (3 months): 10 tasks
- Other domains/durations: 5–7 tasks

If production never applied the later migrations, the database still rejects `task_no > 6` even though the UI allows it. The frontend and database disagree, so the insert/upsert fails.

### 3.3 Fix

`20261203000000_fix_submissions_task_no_constraint.sql`:

1. Finds and drops **every** check constraint on `public.submissions` whose definition mentions `task_no` (name-independent, so `submissions_task_no_check`, `submissions_task_no_check1`, etc. are all handled).
2. Adds `CHECK (task_no >= 1 AND task_no <= 10)` as `NOT VALID` first — this can never fail because of legacy rows.
3. Validates the constraint only if no existing row is outside `1..10`. If legacy bad rows exist, the constraint stays `NOT VALID`: old rows are preserved, new/updated rows are still checked.
4. Reloads the PostgREST schema cache.

No rows are deleted, rewritten, or renumbered.

### 3.4 Local test evidence

Simulated production state first:

```sql
ALTER TABLE public.submissions ADD CONSTRAINT submissions_task_no_check
  CHECK (task_no BETWEEN 1 AND 6);
-- existing task_no values: 1 and 6
```

After running the migration:

| Test | Result |
|---|---|
| Constraint definition | `CHECK (((task_no >= 1) AND (task_no <= 10)))` |
| `convalidated` | `true` |
| Existing task rows `1` and `6` | preserved |
| Insert task `7` | accepted |
| Insert task `10` | accepted |
| Insert task `0` | rejected |
| Insert task `11` | rejected |
| Run migration a second time | succeeded, same final state |

Legacy-data fallback test (a row with `task_no = 0` already present):

| Test | Result |
|---|---|
| Migration result | succeeded; notice: `kept NOT VALID: 1 existing row(s) ...` |
| Existing `task_no = 0` row | preserved |
| New task `5` | accepted |
| New task `11` | rejected |

---

## 4. Error 2 — `Invalid login credentials`

### 4.1 What is actually happening

Supabase/GoTrue returns `invalid_credentials` for several distinct situations:

| Real situation | What the user sees | Correct handling |
|---|---|---|
| Wrong password | `Invalid email or password` | User retries / resets password |
| Account does not exist (e.g. lost in an earlier project/database recovery) | Often `Invalid email or password` | Sign up again or reset password |
| Email never confirmed | `email_not_confirmed` (newer GoTrue) or `invalid_credentials` (older behaviour) | Confirm the account / resend email |
| Auth user exists but no `profiles` row | Login may succeed, then dashboard is empty/broken | Backfill profile |
| Network / 5xx / rate limit | Generic failure | Retry / wait |

The live probe proved that **new** accounts work end-to-end, so the auth service itself is not broken.

### 4.2 Root causes addressed

1. **Unconfirmed legacy accounts.** `mailer_autoconfirm=false`, and older accounts may never have been confirmed. The migration confirms them.
2. **Missing profile/role rows.** Some auth users (including the known test account) have no `profiles` or `user_roles` row. The migration backfills them.
3. **Inconsistent email normalization.** Login normalized email, but `apply.tsx` and `admin-setup.tsx` did not. Mixed-case signups could produce hard-to-reproduce mismatches. All entry points now `trim().toLowerCase()`.
4. **Hardcoded redirect URLs.** Password reset and confirmation resend were pinned to `https://yrnovatech.in/auth`; they now use `window.location.origin`, so preview/local/deployed domains work consistently.
5. **Ambiguous error messages.** `email_not_confirmed` is now handled explicitly, as are rate-limit responses.

### 4.3 Important limitation

This migration cannot invent a password or restore an account that no longer exists. If a user still sees `Invalid email or password` **after** the migration:

- the password is genuinely different, or
- the account is not present in the current Supabase project.

In that case use **Forgot password** or Supabase Dashboard → Authentication → Users → Reset password. Do not claim the migration fixes wrong passwords.

### 4.4 Auth migration contents

`20261203000100_fix_auth_confirmation_and_profiles.sql`:

1. Ensures all `profiles` columns used by registration exist (`user_id`, `internship_id`, `duration`, `selected_domain`, `role`, `must_change_password`, `college`, `department`, `year`, `country`, `discovery_source`, `discovery_other`).
2. Ensures `internships.duration` and `certificate_flow_version` exist.
3. Replaces the legacy auto-confirm trigger with a safe version that writes **only** `email_confirmed_at`.
   - Current Supabase schemas define `auth.users.confirmed_at` as a generated column. Writing it from a trigger can raise `cannot insert a non-DEFAULT value into column confirmed_at`.
   - The old repository migrations wrote both columns; this migration removes that risk.
4. Retroactively sets `email_confirmed_at = now()` only where it is `NULL`.
5. Backfills `confirmed_at` only if it is a normal (non-generated) column.
6. Backfills missing `profiles` rows and `user_roles` rows for existing auth users. The backfill is exception-guarded so a schema drift warning cannot abort the auth fix.
7. Re-installs the definitive `handle_new_user()` and `on_auth_user_created` trigger, including lowercase email and safe UUID parsing.

**Security note:** this migration deliberately auto-confirms every new and existing account. That is consistent with the portal’s current “no email verification” product behaviour and the live setup. If real email verification is a requirement, do **not** run sections 2–3 of this migration; instead keep `mailer_autoconfirm=false` and use the resend/confirmation flow.

### 4.5 Local test evidence

| Test | Result |
|---|---|
| Unconfirmed user (`email_confirmed_at = NULL`) | became confirmed |
| Missing profile for existing auth user | profile created with lowercase email and correct full name |
| Missing role for existing auth user | `intern` role created |
| New auth user with `domain_id` metadata | auto-confirmed, profile created, internship created (`active`, correct duration) |
| New auth user email casing | stored/displayed lowercase in `profiles` |
| Triggers after migration | `on_auth_user_created`, `tr_auto_confirm_emails` |
| Run migration a second time | succeeded, no duplicate rows |
| Fresh DB from `APPLY_ALL_FRESH_DATABASE.sql` + both migrations | first signup succeeded |

---

## 5. Code changes

| File | Change |
|---|---|
| `src/lib/tasks.ts` | Added `MIN_TASK_NO = 1`, `MAX_TASK_NO = 10`, and `isValidTaskNo()` as the single frontend source of truth. |
| `src/routes/_authenticated/dashboard.tsx` | Rejects invalid task numbers before storage/DB writes; maps `23514` task-number errors to a clear message; fixed a pre-existing `StorageError.code` TypeScript error. |
| `src/routes/auth.tsx` | Explicit `email_not_confirmed` / rate-limit messages; normalization of forgot-password email; dynamic `window.location.origin` redirects for reset and resend. |
| `src/routes/apply.tsx` | Signup email is trimmed and lowercased; database/trigger registration errors show a friendly message instead of raw Postgres text. |
| `src/routes/admin-setup.tsx` | Email trimmed/lowercased; dynamic confirmation redirect added. |
| `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql` | Added the missing `country`, `discovery_source`, `discovery_other` columns so fresh installs no longer break on the first signup. |

Frontend and backend task-number rules now agree: **valid range is 1–10**, and out-of-range values are still rejected at both layers.

---

## 6. Production deployment instructions

> These steps require the project owner’s Supabase access. No credentials were present in the workspace, so none of this was executed against production.

### Step 0 — Back up first

In Supabase Dashboard:

1. **Database → Backups** — confirm a recent backup exists, or take one.
2. Optionally export the two affected tables from the SQL Editor:

```sql
copy (select * from public.submissions) to stdout with (format csv, header true);
copy (select id, email, email_confirmed_at, created_at from auth.users) to stdout with (format csv, header true);
```

### Step 1 — Apply the task-number migration

Open **SQL Editor**, paste and run the entire contents of:

`supabase/migrations/20261203000000_fix_submissions_task_no_constraint.sql`

Expected output includes `COMMIT`, and one of:

- `submissions_task_no_check validated (range 1..10).`
- `submissions_task_no_check kept NOT VALID: N existing row(s) have task_no outside 1..10...`

### Step 2 — Apply the auth migration

Run the entire contents of:

`supabase/migrations/20261203000100_fix_auth_confirmation_and_profiles.sql`

Expected output includes `COMMIT`. Informational `NOTICE: column ... already exists, skipping` messages are normal.

> Read section 4.4 first if you require real email verification. This migration auto-confirms accounts.

### Step 3 — Verify with read-only queries

```sql
-- 1. Task constraint must allow 1..10
SELECT conname, convalidated, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.submissions'::regclass AND contype = 'c';

-- 2. No task rows outside 1..10 (should return 0)
SELECT count(*) FROM public.submissions WHERE task_no < 1 OR task_no > 10;

-- 3. No unconfirmed users left (should return 0)
SELECT count(*) FROM auth.users WHERE email_confirmed_at IS NULL;

-- 4. No auth users without a profile (should return 0)
SELECT count(*) FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL;

-- 5. Trigger present
SELECT tgname FROM pg_trigger
WHERE tgrelid = 'auth.users'::regclass AND NOT tgisinternal;
```

### Step 4 — Deploy the frontend

Deploy the updated code (Vercel). The changes are backwards-compatible with the current database; they do not require the migrations to be live first, but the task-range fix is only effective once migration 1 is applied.

### Step 5 — Supabase Auth URL configuration

In **Authentication → URL Configuration**:

- **Site URL:** your canonical production URL (e.g. `https://yrnovatech.in`)
- **Redirect URLs:** add every real origin used by login/reset/confirmation, for example:
  - `https://yrnovatech.in/**`
  - `https://www.yrnovatech.in/**`
  - your Vercel preview domain(s), if used

The code now uses `window.location.origin`, so an origin missing from this allowlist will still be rejected by Supabase.

### Step 6 — Functional checks in production

1. Sign in with a known-good account.
2. Open a 3-month Full Stack or AI/ML internship and submit **task 10** (or the highest available task).
3. Confirm no `submissions_task_no_check` error and a `pending_review` row exists:

```sql
SELECT id, internship_id, task_no, status, submitted_at
FROM public.submissions
ORDER BY submitted_at DESC
LIMIT 10;
```

4. Sign out and back in.
5. Ask an affected user to try again; if still failing, use password reset.

### Step 7 — Clean up test accounts

Two disposable/local test accounts may exist in production:

- `probe1796130721431@test.local` (created during live auth probing)
- `e2e1786269054744@test.local` (pre-existing test account)

Delete them in **Authentication → Users** if they are not needed. The auth migration will give the second one a profile/role but will **not** create an internship, because no domain can be inferred safely.

---

## 7. Rollback

### Task-number migration

Only revert if you must return to the old behaviour. This fails if rows with `task_no` 7–10 exist, which is expected:

```sql
ALTER TABLE public.submissions DROP CONSTRAINT IF EXISTS submissions_task_no_check;
ALTER TABLE public.submissions
  ADD CONSTRAINT submissions_task_no_check CHECK (task_no BETWEEN 1 AND 6);
```

### Auth migration

The auth changes are additive. Recommended rollback is targeted, not bulk:

```sql
-- Stop auto-confirming future signups
DROP TRIGGER IF EXISTS tr_auto_confirm_emails ON auth.users;
```

Do **not** delete the backfilled `profiles` / `user_roles` rows; they represent real users and removing them recreates the original problem. To re-require confirmation for a specific account:

```sql
UPDATE auth.users SET email_confirmed_at = NULL WHERE email = 'user@example.com';
```

---

## 8. Test results summary

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | **Pass** |
| Production build | `npm run build` | **Pass** (Vite client + SSR) |
| Task migration, normal case | isolated PostgreSQL 18 | **Pass** |
| Task migration, legacy bad row | isolated PostgreSQL 18 | **Pass** (`NOT VALID` preserved data) |
| Task migration idempotency | run twice | **Pass** |
| Auth migration, unconfirmed user | isolated PostgreSQL 18 | **Pass** |
| Auth migration, missing profile/role | isolated PostgreSQL 18 | **Pass** |
| Auth migration, new signup trigger | isolated PostgreSQL 18 | **Pass** |
| Auth migration idempotency | run twice | **Pass** |
| Fresh DB + full setup | `APPLY_ALL_FRESH_DATABASE.sql` | **Pass** after fix |
| ESLint (targeted) | `npx eslint ...` | **Fails on pre-existing repo baseline** |

### ESLint note

The lint failure is not caused by these changes. The repository already fails on:

- CRLF vs LF `prettier/prettier` errors (an untouched file, `src/routes/index.tsx`, also fails), and
- many pre-existing `@typescript-eslint/no-explicit-any` / empty-block / hook-dependency findings in large route files.

The new code does not add a new lint category. Reformatting the whole repository was intentionally avoided to keep the diff reviewable and to avoid touching unrelated user work.

---

## 9. Remaining risks and manual actions

| Item | Action required |
|---|---|
| Apply migrations to production | Owner must run both SQL files in Supabase Dashboard. |
| Real-user login | Test with a real affected account; reset password if still failing. |
| Supabase redirect allowlist | Add production + preview origins. |
| Store/update Vercel env vars | Not changed by this work; verify `VITE_SUPABASE_URL` / anon key still point to the live project. |
| Legacy out-of-range submissions | If migration reports `NOT VALID`, inspect and correct rows manually: `SELECT id, internship_id, task_no FROM public.submissions WHERE task_no < 1 OR task_no > 10;` |
| Email verification policy | Decide whether auto-confirm is intended; the current live behaviour and code assume it is. |
| Test accounts | Delete `probe1796130721431@test.local` and optionally `e2e1786269054744@test.local`. |
| Accounts lost in earlier project recovery | Cannot be restored from this repo; users must re-register or be recreated manually. |

---

## 10. Deployment checklist

- [ ] Back up production (or confirm a recent backup).
- [ ] Run `20261203000000_fix_submissions_task_no_constraint.sql`.
- [ ] Run verification query: constraint is `1..10` and validated (or intentionally `NOT VALID`).
- [ ] Run `20261203000100_fix_auth_confirmation_and_profiles.sql`.
- [ ] Run verification queries: no unconfirmed users, no auth users without profiles.
- [ ] Deploy the frontend build to Vercel.
- [ ] Confirm Supabase Site URL and redirect allowlist.
- [ ] Submit a high-numbered task (e.g. task 10) and confirm success.
- [ ] Sign out/in with a real account.
- [ ] Delete disposable test accounts.
- [ ] Record the final production constraint definition and auth user counts.

---

## Appendix A — Exact production verification SQL

```sql
-- Constraint state
SELECT conname, convalidated, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.submissions'::regclass
  AND contype = 'c'
ORDER BY conname;

-- Out-of-range task audit
SELECT task_no, count(*) AS rows
FROM public.submissions
WHERE task_no < 1 OR task_no > 10
GROUP BY task_no;

-- Confirmation audit
SELECT count(*) AS unconfirmed
FROM auth.users
WHERE email_confirmed_at IS NULL;

-- Orphaned auth users
SELECT u.id, u.email, u.created_at
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL
ORDER BY u.created_at DESC;

-- Recent submissions after a production test
SELECT id, internship_id, task_no, status, submitted_at
FROM public.submissions
ORDER BY submitted_at DESC
LIMIT 10;
```

## Appendix B — Files created / modified

**Created**

- `supabase/migrations/20261203000000_fix_submissions_task_no_constraint.sql`
- `supabase/migrations/20261203000100_fix_auth_confirmation_and_profiles.sql`
- `DATABASE_COMPLETE_AUDIT_REPORT.md`

**Modified**

- `src/lib/tasks.ts`
- `src/routes/_authenticated/dashboard.tsx`
- `src/routes/auth.tsx`
- `src/routes/apply.tsx`
- `src/routes/admin-setup.tsx`
- `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql`

No production user, submission, certificate, or internship was deleted or modified by the fixes. One disposable auth account (`probe1796130721431@test.local`) was created during live diagnosis and is listed for cleanup in Step 7.
