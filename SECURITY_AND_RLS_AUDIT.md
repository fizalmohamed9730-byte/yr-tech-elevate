# SECURITY AND RLS AUDIT — YR NOVATECH Internship Portal

**Date:** 2026-12-04
**Project:** `uhjowcyhbmvradwycpig`
**Method:** read-only anonymous REST probes, source review, migration policy review.
No account was created, no password was reset, no record was deleted, RLS was not disabled.

---

## 1. Verified controls

| Control | Result | Evidence |
|---|---|---|
| Anonymous cannot read `profiles` | ✅ PASS | `GET /rest/v1/profiles` → `200 []` |
| Anonymous cannot read `submissions` | ✅ PASS | `GET /rest/v1/submissions` → `200 []` |
| Anonymous can read `domains` | ✅ PASS (intended) | `GET /rest/v1/domains` → 6 rows |
| Service-role key not in client source | ✅ PASS | only `src/integrations/supabase/client.server.ts` references `SUPABASE_SERVICE_ROLE_KEY`; file is server-only |
| Service client disables session persistence | ✅ PASS | `persistSession:false`, `autoRefreshToken:false` |
| RLS enabled on core tables | ✅ PASS (from migrations) | `ENABLE ROW LEVEL SECURITY` on profiles/internships/submissions/projects/feedback/user_roles |
| Admin check uses `SECURITY DEFINER` `has_role()` | ✅ PASS (design) | avoids recursive RLS on `user_roles` |
| Student cannot self-approve submissions | ✅ PASS (design) | insert/update policies constrain status to `pending_review` |
| Production DB password / service key in repo | ✅ PASS | not found in tracked files; `.env*` and `.vercel` are gitignored |
| Publishable/anon key exposure | ℹ️ expected | anonymous keys are public by design; security depends on RLS |

> The publishable key is embedded in the production JS bundle, which is normal for Supabase.
> It is **not** a service-role key and cannot bypass RLS.

---

## 2. Intended RLS matrix (from migrations)

| Table | Student/intern | Admin | Public/anon |
|---|---|---|---|
| `profiles` | select/update own row | select/update all | none |
| `internships` | select own; limited update | all | none |
| `submissions` | select own; insert own as `pending_review`; update own from `resubmit/rejected/pending_review/pending` → `pending_review` | all | none |
| `user_roles` | select own | select/manage all | none |
| `projects` | read active | manage all | read active |
| `feedback` | insert own; read own | read/manage all | read `status='approved'` only |
| `announcements` | read active | manage | read active |
| `enquiries` | insert (public form) | read/manage | insert only |
| `certificate_audit_log` | none | select all | none |
| `storage.objects` (`submissions`) | insert/read own folder (`{uid}/...`) | read all | none |

> This matrix is the **intended** design reconstructed from migrations. It must be confirmed on the
> live database with `VERIFY_PRODUCTION_SCHEMA.sql` section 4 after the catch-up is applied.

---

## 3. Findings

### HIGH — `removeStudent` performs irreversible hard deletion
`src/routes/_authenticated/admin.tsx` (`removeStudent`):

```ts
if (!confirm("Permanently delete this student and all their data?")) return;
for (const i of interns) await db.from("submissions").delete().eq("internship_id", i.id);
await db.from("internships").delete().eq("student_id", studentId);
await db.from("profiles").delete().eq("id", studentId);
```

Risks:
- destroys submission history and evidence references permanently
- no soft-delete, no archive, no audit row
- one mis-click is unrecoverable
- directly conflicts with the recovery rule “never delete records/evidence”

**Recommendation:** replace with a soft-delete/archive (`profiles.archived_at`, `internships.status='cancelled'`),
or restrict the action to a server function that requires typed confirmation and writes an audit row.
Do not execute this function during recovery.

### MEDIUM — admin schema errors are silently converted to empty datasets
`admin.tsx` `safeQuery` treats `42703 / PGRST204 / PGRST205` as “not available” and returns `[]`.
This is exactly why a missing column looked like “no students / no submissions” instead of a visible
error. Operators cannot distinguish “empty” from “broken”.
**Recommendation:** keep the resilience, but surface a non-blocking banner (“Some data could not be
loaded: <dataset> — schema mismatch”) so the failure is observable.

### MEDIUM — `promote_to_admin` bootstrap condition
`promote_to_admin(p_email)` allows promotion when **no admin exists** or the caller is already admin.
This is a deliberate bootstrap, but if an environment ever has zero admins, the first registrant could
potentially promote themselves.
**Recommendation:** gate the “no admin yet” branch to a configured bootstrap email/env value, and
require a second factor for general promotion.

### MEDIUM — role resolution fails open to `intern`
`src/routes/_authenticated/route.tsx` defaults `role = "intern"` when the `user_roles` query fails or
returns nothing. It does **not** fail open to admin, so privilege escalation is not possible, but a
transient DB error silently downgrades an admin to intern.
**Recommendation:** show an explicit “role could not be verified, retry” state instead of defaulting.

### MEDIUM — storage bucket and policies unverified
`submissions` bucket is created by the missing `20261110000000`. Upload path is
`{uid}/{internshipId}/{taskNo}/{uuid}-{filename}` and the upload policy checks
`(storage.foldername(name))[1] = auth.uid()`. If the bucket is public or the policy is absent, evidence
could be exposed or uploads blocked.
**Recommendation:** after catch-up, confirm `storage.buckets.public = false` and policies:
- insert/select own folder for authenticated
- select all for admins (`has_role(uid,'admin')`)

### LOW — write-on-read in the dashboard
On load, if `offer_letter_code` is null the dashboard updates `internships.status='active'` and
`started_at`. This is a mutation triggered by a GET-like page load. It is not privilege escalation,
but it makes read behavior non-deterministic and can mask onboarding bugs.
**Recommendation:** move activation into the registration/trigger path only.

### LOW — certificate status probe swallows errors
`dashboard.tsx` wraps the certificate column select in `try/catch` and ignores errors, so a schema
mismatch silently shows “certificate: none”. Acceptable as a fallback, but should be logged visibly.

---

## 4. Authentication observations

- `/auth/v1/settings` → `mailer_autoconfirm: false`.
- The repo intends to auto-confirm students (Dec 3 migration installs a BEFORE INSERT trigger and
  backfills unconfirmed users), but **that trigger is not active in production** (its columns are
  absent too). Accounts created before confirmation was disabled may be stuck at
  `email_not_confirmed`, producing “Invalid login credentials”.
- The correct fix is the catch-up migration's `20261203000100` section (auto-confirm trigger +
  backfill of `email_confirmed_at` only where `NULL`). It does **not** reset passwords.
- Do not disable email confirmation globally; the trigger is scoped and reversible.

### Recommended post-repair auth check
```sql
SELECT count(*) FILTER (WHERE email_confirmed_at IS NULL) AS unconfirmed,
       count(*) AS total
FROM auth.users;

SELECT count(*) FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE p.id IS NULL;
```

---

## 5. Secrets handling

- `.env` and `yr.env` were inspected by **key name / host / length only**; values were never printed.
- Both point to the same project (`uhjowcyhbmvradwycpig`); no cross-environment leakage observed.
- `.vercel/.env.production.local` contains only CLI `[SENSITIVE]` placeholders — not evidence of bad
  production configuration.
- No service-role key was found in tracked source, so the audit could not run privileged SQL.

---

## 6. Security exit criteria

- [ ] RLS enabled on every public table; `VERIFY_PRODUCTION_SCHEMA.sql` section 4 reviewed
- [ ] `submissions` bucket is private; upload/read policies confirmed
- [ ] Student cannot set `approved`/`rejected`/`resubmit` directly
- [ ] Admin-only RPCs (`issue/revoke/reissue_certificate`, `promote_to_admin`) executable by
      `authenticated` only, not `anon`
- [ ] `removeStudent` replaced with soft-delete or removed from the UI
- [ ] Admin UI surfaces dataset-load failures instead of empty tables
- [ ] No service-role key in client bundle (`grep -r SERVICE_ROLE dist/` returns nothing)
