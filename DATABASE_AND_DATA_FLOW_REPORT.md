# DATABASE AND DATA-FLOW REPORT — YR NOVATECH Internship Portal

**Date:** 2026-12-04
**Project:** `uhjowcyhbmvradwycpig` (`https://uhjowcyhbmvradwycpig.supabase.co`)
**Scope:** schema inventory, relationships, status contract, RLS, storage, migration parity.

---

## 1. Core data model

```
auth.users (Supabase)
   │ 1:1
   ▼
public.profiles ──────────────► public.internships (via profiles.internship_id)
   │ 1:N                               │ 1:N
   ▼                                   ▼
public.user_roles              public.submissions  (unique: internship_id, task_no)
                                       │
                                       └─ evidence_path → storage bucket "submissions" (private)

public.domains ◄── internships.domain_id
public.projects ◄── project_domains ──► domains
public.project_submissions ──► projects / profiles
public.feedback, public.enquiries, public.announcements  (public-facing)
public.certificate_audit_log ──► internships (admin audit trail)
public.app_settings, public.certificate_payments (legacy payment flow, unused)
```

### Verification of relationships (from migrations)
- `profiles.id` = `auth.users.id` (PK/FK, cascade delete)
- `internships.student_id` → `auth.users(id)` (unique per student via `ON CONFLICT (student_id)`)
- `submissions.internship_id` → `internships(id)`
- `submissions` unique `(internship_id, task_no)` — one row per task per internship
- `certificate_audit_log.internship_id` → `internships(id)` (cascade)

---

## 2. Production schema state (measured, read-only)

### 2.1 Present
`profiles`, `internships`, `submissions`, `domains`, `user_roles`, `projects`,
`project_domains`, `project_submissions`, `feedback`, `announcements`, `enquiries`, `batches`.

### 2.2 Missing columns
| Table | Missing columns |
|---|---|
| `profiles` | `country`, `discovery_source`, `discovery_other` |
| `internships` | `certificate_status`, `certificate_revoked_at`, `certificate_revoked_by`, `certificate_revoke_reason`, `certificate_flow_version`, `certificate_email_sent`, `certificate_email_sent_at`, `certificate_email_error`, `certificate_resend_message_id`, `offer_letter_email_sent`, `offer_letter_email_sent_at`, `offer_letter_email_error`, `offer_letter_resend_message_id` |
| `submissions` | `evidence_path`, `linkedin_url`, `file_url` |
| `feedback` | `status` |
| `projects` | `image_url`, `github_url`, `demo_url` |

### 2.3 Missing tables
`app_settings`, `certificate_audit_log`, `certificate_payments`.

### 2.4 Missing functions
| Function | State |
|---|---|
| `revoke_certificate(uuid, text)` | missing (`PGRST202`) |
| `reissue_certificate(uuid)` | missing (`PGRST202`) |
| `issue_certificate(uuid)` | exists (pre-payment-removal version) |
| `promote_to_admin(text)` | exists |
| `handle_new_user()` | exists (version unknown; profile columns it writes are missing) |
| `recalc_internship_progress`, `protect_certificate_fields`, `certificate_required_task_count`, `is_september_2026_certificate_exempt` | not independently probed; covered by catch-up |

### 2.5 Storage
- Bucket `submissions` is **expected** to be private (`public = false`, 10 MB limit, jpeg/png/webp/pdf).
- Created by `20261110000000_task_submission_evidence.sql`, which is **missing**, so the bucket and
  its policies are probably missing too.
- Path contract (from `dashboard.tsx`):
  `{user.id}/{internshipId}/{taskNo}/{uuid}-{safeFileName}`
- Read policy required: uploader own folder **or** admin. Verify after repair.

---

## 3. Submission status contract (authoritative)

From `20261015000000_audit_and_fix_task_submissions_resubmissions.sql` and the application code:

| Status | Meaning | Who sets it |
|---|---|---|
| `pending_review` | Submitted, awaiting admin | student (insert/update) |
| `pending` | Legacy alias for awaiting review | legacy rows |
| `approved` | Accepted; counts toward progress/certificate | admin only |
| `rejected` | Not accepted | admin only |
| `resubmit` | Changes requested | admin only |

RLS intent:
- student **INSERT** only with `status = 'pending_review'`
- student **UPDATE** allowed from `resubmit` / `rejected` / `pending_review` / `pending`
  **to** `pending_review` — never to `approved`
- admin may set any status and write `feedback` / `reviewed_at`

Application code matches this contract (`dashboard.tsx` lines ~331, ~369; `admin.tsx` review handler).

---

## 4. Task numbering contract

- Task numbers are **1..10**.
- `submissions_task_no_check CHECK (task_no BETWEEN 1 AND 10)`.
- Task counts by domain/duration (`src/lib/tasks.ts`):
  - AI / Full-Stack: 1M = 5, 2M = 7, 3M = 10
  - other domains: 1M = 3, 2M = 4, 3M = 5
- `issue_certificate` / `reissue_certificate` recompute the required count inline from
  `domains.slug` + `internships.duration` (payment-free version).

---

## 5. Migration parity matrix

Applied state inferred from live probes (columns/tables/RPCs), not from
`supabase_migrations.schema_migrations` (no DB access).

| Migration | Evidence | Applied? |
|---|---|---|
| 20260611 base schema | core tables present | ✅ |
| 20260623…20260627 (offer letters, intern role, AI domain, duration) | early columns present | ✅ (mostly) |
| 20260701 projects/admin fix | `projects.github_url` missing → likely skipped/no-op | ⚠️ partial |
| 20260702 complete auth fix (`promote_to_admin`) | RPC exists | ✅ |
| 20260821 feedback table | `feedback` exists | ✅ |
| 20260821 project image | `image_url` missing | ❌ |
| 20260822 linkedin/domain RLS | `submissions.linkedin_url` missing | ❌ |
| 20260912 admin-only approval | `certificate_released_by/at` present | ✅ |
| 20260912 auto-unlock (`issue_certificate`) | RPC present | ✅ |
| **20260916 registration analytics** | `profiles.country` missing | ❌ |
| **20260917…20261203** | all later objects missing | ❌ |
| 20261203 task constraint | columns missing | ❌ |
| 20261204 project/submission alignment (new) | not yet applied | ❌ |

**Boundary:** production stops around **2026-09-12/13**. The first definitively unapplied migration is
**20260916000000**. This matches the abort point at **20260917000001**.

---

## 6. Data-flow traces

### 6.1 Student load (`/_authenticated/dashboard`)
1. `supabase.auth.getUser()` → user id.
2. `profiles.select(...)` — **safe column list** → works.
3. `internships.select(...)` — **safe column list** → works.
4. `internships.select("certificate_status, ...")` — **fails 42703**, error swallowed by `try/catch`,
   certificate defaults to `"none"`.
5. `submissions.select("..., evidence_path, ...")` — **fails 42703** → `setSubmissions([])`.
6. UI derives every task state from `submissionByNo` → all tasks render “not submitted”.

**Conclusion:** dashboard loads (name/domain visible) but the task area is empty by construction.

### 6.2 Student submit (`dashboard.tsx` ~1744-1862)
1. Optional evidence upload to bucket `submissions` (fails if bucket missing).
2. Build payload including `evidence_path`.
3. `UPDATE` or `UPSERT` on `(internship_id, task_no)`.
4. PostgREST → `42703 column submissions.evidence_path does not exist` → toast
   “Submission failed: …”.

**Conclusion:** no submission can be created or updated until the column and bucket exist.

### 6.3 Admin load (`/_authenticated/admin`)
`safeQuery` runs 10 parallel selects. The submissions select includes `evidence_path`;
it fails and `safeQuery` converts it to an empty array. Other selects that reference
`profiles.country/discovery_source`, `feedback.status`, `internships.certificate_status`
also fail the same way. The admin UI renders normal empty tables.

### 6.4 Review (`admin.tsx` ~814)
Updates `submissions` `status/feedback/reviewed_at` by id — works **only if a submission row exists**,
which it cannot until 6.2 is fixed.

### 6.5 Certificate release (`admin.tsx` ~680/709/734)
- `issue_certificate` exists but is the older version; it writes `certificate_status` and
  `certificate_audit_log`, both **missing** → runtime error.
- `revoke_certificate` / `reissue_certificate` do not exist → `PGRST202`.

### 6.6 Public site
- `/` testimonials: `.eq("status","approved")` → `42703` → early return → no testimonials.
- `/projects`: select includes `github_url`, `demo_url` → `42703` → “nothing published yet”.

---

## 7. Repair artefacts

| File | Purpose |
|---|---|
| `supabase/scripts/PRODUCTION_CATCHUP_20261204.sql` | Ordered, additive replay of the 17 missing migrations + new alignment migration. Destructive DELETE removed. |
| `supabase/scripts/VERIFY_PRODUCTION_SCHEMA.sql` | Read-only verification of columns/tables/functions/RLS/bucket + integrity counts. |
| `supabase/migrations/20261204000000_align_project_and_submission_columns.sql` | Guarantees `projects.*` and `submissions.*` columns exist regardless of prior `CREATE TABLE IF NOT EXISTS` behaviour. |
| `supabase/migrations/20260917000001_fix_full_stack_task_duplication.sql` | Repaired: no data deletion, duplicate detection only. |

---

## 8. Data preservation statement

- No `DROP TABLE`, `TRUNCATE`, `DELETE`, `ALTER COLUMN … DROP`, or data rewrite was executed or added.
- The catch-up script upgrades the schema **in place**; existing `profiles`, `internships`,
  `submissions`, `feedback`, `projects` rows and storage objects are untouched.
- Backfill statements in `20261203000100` only insert **missing** profile/role rows
  (`WHERE NOT EXISTS`), and only set `email_confirmed_at` where it is `NULL`.
- `20261009` only sets `certificate_status='issued'` for internships that already have a
  `certificate_code` — a consistency repair, not a data loss.
