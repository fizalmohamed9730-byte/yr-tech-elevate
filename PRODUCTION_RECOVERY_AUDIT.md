# PRODUCTION RECOVERY AUDIT — YR NOVATECH Internship Portal

**Date:** 2026-12-04
**Application:** TanStack Start + React 19 + TypeScript + Vite 7 + Supabase + Vercel
**Production site:** https://www.yrnovatech.in
**Production Supabase project:** `uhjowcyhbmvradwycpig` (`https://uhjowcyhbmvradwycpig.supabase.co`)
**Source of truth:** `C:\Users\USER\Downloads\yr-tech-elevate-main\yr-tech-elevate-main`
**Pristine backup:** `C:\Users\USER\yr-novatech-recovery-backup`

---

## 1. Executive summary

The site is **not** broken because of a login bug, a React rendering bug, or a Vercel deployment bug.
It is broken because **the production database schema is far behind the deployed application code**.

The deployed JavaScript bundle on `www.yrnovatech.in` selects and writes columns that **do not exist**
in the production database. PostgREST rejects the entire query with PostgreSQL error `42703`
(`column ... does not exist`). The UI then receives `data = null` and renders empty states:

- students see **no submissions / no task history / no progress**
- every task submission and resubmission **fails** (the write payload also contains the missing column)
- admins see **no submissions to review**
- the public **projects page** silently shows “nothing published yet”
- public **testimonials** never render
- certificate **revoke / reissue** is impossible because the RPCs are missing

This was verified **read-only against the live project** and against the deployed production bundle.
No production content was modified.

---

## 2. Verified evidence (read-only, live)

### 2.1 The deployed bundle targets the same Supabase project

The production bundle `/assets/index-BY8BKHwR.js` on `www.yrnovatech.in` contains exactly one
Supabase host: `uhjowcyhbmvradwycpig.supabase.co` — identical to local `.env` / `yr.env`.
There is **no dev/prod project mismatch**.

The production bundle also contains the exact queries that are failing:

```js
// dashboard
.from("submissions").select("id, task_no, status, project_url, github_url, drive_url, evidence_path, notes, feedback, submitted_at, reviewed_at")

// admin
select("id, internship_id, task_no, status, project_url, github_url, drive_url, evidence_path, notes, feedback, submitted_at, reviewed_at")

// dashboard certificate probe
select("certificate_status, certificate_revoked_at, certificate_revoke_reason")
```

### 2.2 Live PostgREST probes (anonymous publishable key, read-only)

| Probe | HTTP | Result |
|---|---|---|
| `GET /auth/v1/settings` | 200 | `mailer_autoconfirm: false` |
| `GET /rest/v1/domains` | 200 | 6 domains present |
| `GET /rest/v1/submissions` | 200 | `[]` (RLS correctly hides rows) |
| `GET /rest/v1/profiles` | 200 | `[]` (RLS correctly hides rows) |
| `submissions?select=evidence_path` | **400** | `42703 column submissions.evidence_path does not exist` |
| `profiles?select=country` | **400** | `42703 column profiles.country does not exist` |
| `profiles?select=discovery_source` | **400** | `42703 column profiles.discovery_source does not exist` |
| `feedback?select=status` | **400** | `42703 column feedback.status does not exist` |
| `internships?select=certificate_status` | **400** | `42703 column internships.certificate_status does not exist` |
| `internships?select=certificate_flow_version` | **400** | `42703` |
| `projects?select=github_url` | **400** | `42703` |
| `projects?select=demo_url` | **400** | `42703` |
| `projects?select=image_url` | **400** | `42703` |
| `certificate_audit_log?select=*` | **404** | `PGRST205` table missing |
| `app_settings?select=*` | **404** | `PGRST205` table missing |
| `certificate_payments?select=*` | **404** | `PGRST205` table missing |
| `POST /rpc/revoke_certificate` | **404** | `PGRST202` function missing |
| `POST /rpc/reissue_certificate` | **404** | `PGRST202` function missing |
| `POST /rpc/issue_certificate` | 401 | exists, but **older/pre-payment-removal version** |
| `POST /rpc/promote_to_admin` | 401 | exists |

> Note: an initial RPC probe using `{}` returned a misleading 404. PostgREST returns
> `PGRST202` when argument names do not match, even if the function exists. The table above
> uses the real signatures and reports the corrected result.

### 2.3 Production is a *partial* migration state, not a total wipe

Base objects and some early migrations are present (`profiles`, `internships`, `submissions`,
`domains`, `projects`, `feedback`, `issue_certificate`, `promote_to_admin`).
Everything from the **2026-09-16 registration analytics migration onward** is absent, which is
exactly the range that contains the columns, tables and RPCs above.

---

## 3. Findings by severity

### CRITICAL

| ID | Finding | Impact |
|---|---|---|
| C1 | `submissions.evidence_path` missing | **All** student task reads and writes fail. This is the direct cause of “my tasks show as not submitted”, “submission failed”, and admin “no submissions”. |
| C2 | Production migrations after 2026-09-16 never applied | Entire feature set (certificate lifecycle, discovery analytics, feedback approval, evidence uploads) is non-functional. |
| C3 | `20260917000001_fix_full_stack_task_duplication.sql` contains invalid + destructive SQL | `MIN(uuid)` does not exist in PostgreSQL → statement errors → migration batch aborts at this file. The same statement would have deleted submission history. **Repaired in this pass.** |

### HIGH

| ID | Finding | Impact |
|---|---|---|
| H1 | `internships.certificate_status/_revoked_*` missing | Certificate state/revocation UI cannot load or operate. |
| H2 | `revoke_certificate` / `reissue_certificate` RPCs missing | Admin cannot revoke or reissue a certificate; `reissue_certificate` also missing for the “revoked” flow. |
| H3 | `certificate_audit_log` table missing | No audit trail; revoke/reissue code would fail even if RPC existed. |
| H4 | `profiles.country/discovery_source/discovery_other` missing | Admin discovery analytics query fails; registration analytics lost. |
| H5 | `feedback.status` missing | Homepage testimonials never render; admin feedback moderation query fails. |
| H6 | `projects.github_url` / `demo_url` missing (and `demo_url` never created by any migration) | Public `/projects` query always fails and shows an empty portfolio. |

### MEDIUM

| ID | Finding | Impact |
|---|---|---|
| M1 | `projects.image_url` missing | Image support absent; harmless but part of the contract. |
| M2 | `submissions.linkedin_url` missing | Task 1 LinkedIn field contract incomplete. |
| M3 | `app_settings` / `certificate_payments` tables missing | Legacy payment flow objects absent; current code no longer needs them, but the audit/verification contract expects them. |
| M4 | Storage bucket `submissions` unverified | Evidence uploads depend on a private bucket + policies created by `20261110000000`; if that migration is missing, the bucket is missing too. |
| M5 | Dec 3 “auto-confirm + profile backfill” migration effects are absent | `mailer_autoconfirm` is still `false`; the auto-confirm trigger and profile backfill did not land. Accounts created before confirmation was disabled may still be unconfirmed. |

### LOW

| ID | Finding | Impact |
|---|---|---|
| L1 | Silent failure handling in admin `safeQuery` | A failed dataset renders as an empty table with no operator-visible warning. |
| L2 | `_authenticated` route defaults missing role to `intern` | A failed role read can mis-route a user instead of surfacing an error. |
| L3 | `useAuth` has a 1s fallback and possible stale `loading` closure | Rare auth flicker; not the root cause. |

---

## 4. What was changed in this recovery pass

All changes are additive and reviewable (`git diff`):

1. **Repaired** `supabase/migrations/20260917000001_fix_full_stack_task_duplication.sql`
   - removed the invalid/destructive `DELETE … MIN(id)` block
   - replaced it with a duplicate **detector** that only warns; no rows deleted
   - unique constraint added only when no duplicates exist
2. **Added** `supabase/migrations/20261204000000_align_project_and_submission_columns.sql`
   - `projects.github_url`, `projects.demo_url`, `projects.image_url`
   - `submissions.linkedin_url`, `submissions.evidence_path`
   - explicit projects RLS policies + `NOTIFY pgrst`
3. **Added** `supabase/scripts/PRODUCTION_CATCHUP_20261204.sql`
   - an ordered replay of the 17 missing migrations (2026-09-16 → 2026-12-04)
   - header explains backup + run steps
4. **Added** `supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql`
   - read-only catalog verification of columns, tables, functions, constraints, RLS, bucket, integrity counts
5. **Verified** `npx tsc --noEmit` → exit 0
6. **Verified** `npm run build` → see build result recorded in the deployment checklist

**No production data was read, written, deleted or migrated by this pass.**

---

## 5. What still requires manual Supabase/Vercel access

| Item | Why blocked | Who can do it |
|---|---|---|
| Apply `PRODUCTION_CATCHUP_20261204.sql` | No service-role key, no DB password, Supabase CLI not authenticated (`LegacyPlatformAuthRequiredError`) | Project owner in Supabase SQL Editor (or an authenticated `supabase db push`) |
| Confirm migration history in `supabase_migrations.schema_migrations` | Requires DB access | Owner |
| Verify storage bucket `submissions` privacy/policies | Requires storage admin or SQL | Owner |
| Inspect Vercel deployment/env for the live build | Vercel CLI token invalid (`The specified token is not valid`) | Owner (Vercel dashboard) |
| Authenticated end-to-end student/admin test | No disposable test account; tests must not mutate production | Owner provides a test account or isolated staging project |

---

## 6. Exit criteria for “recovered”

- [ ] `VERIFY_PRODUCTION_SCHEMA.sql` reports `OK` for every required column/table/function
- [ ] A real student loads `/dashboard` and sees their existing submissions, statuses and progress
- [ ] A real student can submit a task with evidence and see it become `pending_review`
- [ ] Admin `/admin` lists submissions and can approve/reject/resubmit
- [ ] Admin can issue, revoke and reissue a certificate; audit rows are written
- [ ] `/projects` shows active projects (or a legitimate empty state)
- [ ] Homepage testimonials render for approved feedback
- [ ] No `42703`, `PGRST205` or `PGRST202` errors in browser console / Supabase logs
