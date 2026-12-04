# STUDENT TASK WORKFLOW REPORT — YR NOVATECH Internship Portal

**Date:** 2026-12-04
**Focus:** what a student experiences, exactly where it breaks, and how to verify the repair.

---

## 1. Expected workflow (as designed)

```
Register (/apply)
  → auth.users + profiles + user_roles + internships row
  → auto sign-in
  → /dashboard

Dashboard
  → load profile + internship
  → load submissions for internship
  → render tasks 1..N with status from submissions
  → student opens a task, adds GitHub / project / drive URLs + optional evidence
  → INSERT/UPSERT submission with status = pending_review
  → progress card updates

Admin
  → sees pending_review submissions
  → approve / reject / request resubmit (+ feedback)
  → progress recalculates; certificate unlocks when required count approved
```

---

## 2. Actual production behaviour and failure point

| Step | Result in production | Cause |
|---|---|---|
| Sign in | Works (session established) | — |
| Profile load | Works | profile select avoids missing columns |
| Internship load | Works | internship select avoids missing columns |
| **Submission history load** | **Empty** | select includes `evidence_path` → `42703` |
| Task cards | All show “not submitted” | UI derives state from the empty submission list |
| Progress | Header may show a value, tasks empty | `progress_percent` lives on `internships`, not `submissions` |
| **Submit / resubmit** | **Fails** | write payload includes `evidence_path` → `42703` |
| Evidence upload | Likely fails | bucket `submissions` probably missing (migration `20261110` absent) |
| Admin review queue | Empty | admin submissions select includes `evidence_path` |
| Approve/reject | N/A — nothing to click | depends on a submission row |

**Key point:** the student account, internship, and any historical rows are **not** deleted. They are
unreadable because the query references a column that does not exist.

---

## 3. Exact code locations (for reviewers)

| File | Line(s) | What it does |
|---|---|---|
| `src/routes/_authenticated/dashboard.tsx` | 207 | submissions read with `evidence_path` |
| `src/routes/_authenticated/dashboard.tsx` | 1773-1781 | resubmission update payload with `evidence_path` |
| `src/routes/_authenticated/dashboard.tsx` | 1799-1809 | upsert fallback payload with `evidence_path` |
| `src/routes/_authenticated/dashboard.tsx` | 1831-1841 | first-time insert payload with `evidence_path` |
| `src/routes/_authenticated/dashboard.tsx` | 1757-1760 | upload to bucket `submissions` |
| `src/routes/_authenticated/admin.tsx` | 285 | admin submissions select with `evidence_path` |
| `src/routes/_authenticated/admin.tsx` | 311 | certificate status probe |
| `src/routes/_authenticated/admin.tsx` | 292 | discovery analytics select (missing profile columns) |
| `src/routes/_authenticated/admin.tsx` | 291 | feedback select (missing `status`) |
| `src/routes/projects.tsx` | 73 | `PROJECT_SELECT` includes `github_url`, `demo_url` |
| `src/routes/index.tsx` | 255 | testimonials select on `feedback.status` |

---

## 4. What the repair does for the student

1. `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS evidence_path` → reads and writes succeed.
2. `ALTER TABLE submissions ADD COLUMN IF NOT EXISTS linkedin_url` → Task 1 contract complete.
3. Create private bucket `submissions` + upload/read policies → evidence upload works.
4. Restore `submissions_task_no_check (1..10)`, status check, and unique
   `(internship_id, task_no)` → upserts match the intended row.
5. Restore student RLS for insert/update to `pending_review` only → resubmission works without
   allowing self-approval.
6. Restore `profiles.country/discovery_source/discovery_other` → registration analytics and admin
   discovery view work.
7. Restore `internships.certificate_status/_revoked_*` → certificate tab reflects real state.
8. Restore `revoke_certificate` / `reissue_certificate` and `certificate_audit_log` → admin
   certificate lifecycle works.

After repair, the **existing** submissions become visible again automatically; no re-submission is
needed for historical work.

---

## 5. Post-repair smoke test (manual, non-destructive where possible)

> These tests must be run with a disposable test account, **not** a real student account, and must
> not touch live evidence files. Where a real account is used, only read paths are exercised.

### 5.1 Student read test
1. Sign in as the test student.
2. Open `/dashboard`.
3. Expect:
   - name, domain, internship code render
   - task list shows the correct number of tasks for domain + duration
   - any existing submissions show their real status (approved / rejected / resubmit / pending)
   - progress matches approved-task count
4. Browser console / network: no `42703` on `submissions`, `internships`, `profiles`.

### 5.2 Student write test (test account only)
1. Open task 1, fill the required URL field(s).
2. Submit without evidence → expect success toast and status `pending_review`.
3. Submit again with a small JPG/PDF → expect upload success and `evidence_path` persisted.
4. Sign in as admin → the submission appears in the review queue with an “Evidence file” link.
5. Request resubmit with feedback → student sees `resubmit` + feedback.
6. Student updates and resubmits → status returns to `pending_review`.
7. Admin approves → progress increments; certificate unlocks at the required count.
8. Confirm the student **cannot** set status `approved` directly (RLS).

### 5.3 Data preservation checks
Run in SQL editor (read-only):
```sql
SELECT count(*) FROM public.submissions;
SELECT count(*) FROM public.submissions WHERE evidence_path IS NOT NULL;
SELECT count(*) FROM public.internships;
SELECT count(*) FROM public.profiles;
```
Compare before/after the repair. Counts must be equal or greater; **no decreases**.

### 5.4 Certificate test
1. Admin issues a certificate for an eligible internship.
2. Expect `certificate_code` set, `certificate_status = 'issued'`, one `certificate_audit_log` row.
3. Admin revokes with a reason → status `revoked`, audit row `revoked`.
4. Admin reissues → new code, status `issued`, audit row `reissued`.
5. Student certificate tab reflects the current state; verification page resolves the code.

---

## 6. Known workflow edge cases

| Case | Expected behaviour |
|---|---|
| Student has no internship row | dashboard shows a clear “no internship” state, not a crash |
| Student has an internship but zero submissions | tasks show “not submitted”, submits are allowed |
| Duplicate submissions exist for `(internship_id, task_no)` | repair **warns** and skips the unique constraint; requires manual review. No rows deleted. |
| Evidence file > 10 MB or wrong MIME | rejected client-side and by bucket policy |
| Certificate required count not met | `issue_certificate` raises a clear “X of Y approved” error |
| Admin deletes a student | existing `removeStudent` hard-deletes submissions/internship/profile — see SECURITY_AND_RLS_AUDIT.md. Not executed in this pass. |

---

## 7. Status summary

| Workflow | Before repair | After repair (expected) |
|---|---|---|
| Login | ✅ works | ✅ |
| Dashboard identity/internship | ✅ works | ✅ |
| Task history | ❌ empty | ✅ visible |
| Task submit | ❌ fails | ✅ works |
| Evidence upload | ❌ likely fails | ✅ works (after bucket verify) |
| Resubmission | ❌ fails | ✅ works |
| Admin review | ❌ empty queue | ✅ works |
| Progress | ⚠️ partial | ✅ consistent |
| Certificate issue | ❌ runtime error | ✅ after functions restored |
| Certificate revoke/reissue | ❌ RPC missing | ✅ after functions restored |
| Public projects | ❌ empty | ✅ |
| Public testimonials | ❌ empty | ✅ |
