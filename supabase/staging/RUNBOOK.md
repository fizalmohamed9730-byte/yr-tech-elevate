# Certificate payments / issuance / QR verification — isolated staging runbook

Status: **prepared locally, NOT executed.** No hosted staging or production
project has been created, linked, migrated or deployed by this repository's
tooling. All steps below require explicit owner approval and credentials that
are intentionally absent from the workspace.

## Non-negotiable safeguards

- Production Supabase ref is **`uhjowcyhbmvradwycpig`**. Never link, push,
  apply SQL to, or point staging env values at it.
- `supabase/config.toml` stays on the production ref and must not be edited for
  staging. Use `prepare-staging-workdir.mjs` to create a separate workspace
  outside the repo and pass `--workdir` to the Supabase CLI.
- Use a dedicated staging Supabase project (or an owner-approved isolated
  staging branch) and a Vercel **Preview** environment. Never reuse production
  service-role keys or Cashfree production credentials.
- Never use `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql`; it is stale and
  omits the six `2026122609*` migrations.
- Apply only the six migrations in the order listed in `migration-order.txt`:
  1. `20261226090000_certificate_pricing_and_entitlements.sql`
  2. `20261226090100_certificate_payment_orders_and_events.sql`
  3. `20261226090200_certificate_coupon_and_payment_rpcs.sql`
  4. `20261226090300_certificate_backfill_legacy_entitlements.sql`
  5. `20261226090400_certificate_issuance_gate_and_security_hardening.sql`
  6. `20261226090500_public_certificate_verification.sql`
- Secrets go only into hosting environment variables or an untracked local
  `.env.local`. Never put server secrets in `VITE_*`, commits, chat or logs.
- Stop and fix forward on any unexpected preflight `FAIL`, partial migration
  history, duplicate `certificate_code`, or Supabase/Cashfree error.

## 1. Prepare the isolated Supabase CLI workspace

Requires Node.js only; no network call, login, link or database access.

```powershell
# Replace with the 20-char ref of the dedicated staging project.
$STAGING_REF = "<staging-project-ref>"
node supabase/staging/prepare-staging-workdir.mjs `
  --project-ref $STAGING_REF `
  --workdir "$env:TEMP\yr-tech-supabase-staging-$STAGING_REF"
```

The helper rejects the production ref, refuses repository/root destinations,
copies only the six scoped migrations, and writes a generated
`supabase/config.toml` into that external workdir. The repository's
`supabase/config.toml` is untouched.

## 2. Read-only preflight on staging (before any migration)

Open the staging project's SQL editor (or use an owner-approved read-only
connection as `postgres`) and run the entire file:

`supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql`

Record all rows. Before applying, require:

- Section 1 `1_BASELINE`: no `FAIL` rows (tables `profiles`, `internships`,
  `submissions`, `domains`, `user_roles`; required columns; `has_role`,
  `auth.uid()`, `auth.role()`).
- Section 2 `2_DATA`: `duplicate_non_null_certificate_code = PASS`
  (0 duplicate groups). `unique_index_on_certificate_code = WARN` is expected
  before `90400`; `historical_code_format_compatibility` should be `PASS`
  (any `WARN` requires owner review of nonconforming historical codes).
- Section 3 `3_MIGRATION_HISTORY`: all six versions `NOT_APPLIED`.
- Section 4 `4_PRE_APPLY_DRIFT`: all new-only objects `ABSENT`.
- Section 9: `PRE_APPLY_GATE=GO` (`status = GO`). If it returns `NO_GO` or
  `HOLD`, do not apply migrations; resolve the cause with the owner.

Performing this staging preflight is mandatory before production preflight and
before sandbox testing. The same script is read-only and is also the script to
run against production later (separately approved, after staging passes).

## 3. Apply the six migrations to staging only

```powershell
# Operator shell only: set a staging-scoped Supabase access token and DB password
# through the CLI's normal secure mechanism. Do not commit or echo them.
$WORKDIR = "$env:TEMP\yr-tech-supabase-staging-$STAGING_REF"
.\node_modules\.bin\supabase.cmd link --project-ref $STAGING_REF --workdir "$WORKDIR"
.\node_modules\.bin\supabase.cmd migration list --workdir "$WORKDIR"
.\node_modules\.bin\supabase.cmd db push --workdir "$WORKDIR" --dry-run
.\node_modules\.bin\supabase.cmd db push --workdir "$WORKDIR"
```

Confirm the linked ref and dry-run list show only the six `2026122609*`
migrations before executing `db push`. If the CLI cannot be used, execute the
six files manually in SQL editor/`psql`, one at a time, in the order in
`migration-order.txt`, stopping on the first error. Do not wrap unrelated
migrations or `APPLY_ALL_FRESH_DATABASE.sql` into the rollout.

## 4. Post-apply verification on staging

Re-run `supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql` in the SQL
editor and require:

- Section 3: all six versions `APPLIED`.
- Section 5 `5_POST_APPLY_TABLES`: every row `PASS` (tables/columns present).
- Section 6 `6_POST_APPLY_FUNCTIONS`: every row `PASS` (SECURITY DEFINER,
  `search_path=public`, and exact `authenticated` / `anon` / `service_role`
  execute grants).
- Section 7 `7_POST_APPLY_HARDENING`: every row `PASS` (triggers enabled,
  default-deny RLS on new financial tables, hardened audit log, legacy
  `certificate_payments` / `app_settings` locked down, unique/partial indexes
  and constraints present, safe public verifier body, 122-bit issuance/reissue
  body, insert-forgery guard, nullable coupon expiry with the no-expiry window
  constraint, task-eligibility fields and payment gate in the student state
  body, `TASKS_INCOMPLETE` payment-initiation gate, and both webhook and
  server-reconciliation success event types).
- Section 8 `8_POST_APPLY_DATA`: every row `PASS` (entitlements backfilled for
  every internship, legacy settled free, 2027 cohort correct, seed pricing
  exact).
- Section 9: `POST_APPLY_GATE=PASS` (`status = PASS`). The pre-apply gate is
  expected to read `HOLD` once all six migrations are recorded as applied.

Also verify the real hosted RLS/RPC boundary with the staging anon and student
tokens (or PostgREST equivalents):

- `public.verify_certificate(code)` with the publishable key returns only
  `Certificate Verified` (with allow-listed certificate fields), `Invalid
  Certificate`, or an error mapped by the app to
  `Verification Temporarily Unavailable`; revoked/superseded/unknown codes
  return exactly `{"result":"Invalid Certificate"}`.
- `anon` cannot read any of the new financial tables, `certificate_audit_log`,
  or execute `issue_certificate`, `revoke_certificate`,
  `reissue_certificate`, coupon/payment/admin RPCs.
- A student cannot INSERT forged `certificate_code` / `certificate_status` /
  `certificate_issued_at` values into `internships`.
- Only `service_role` can call `attach_certificate_payment_order`,
  `fail_certificate_payment_order_creation` and
  `record_certificate_payment_event`.

## 5. Preview app + Cashfree sandbox configuration

Set these in the **Vercel Preview** environment (names and rules in
`env.example`): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SITE_URL` (the preview origin),
`CASHFREE_ENV=sandbox`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`. Redeploy the
preview from an approved local commit (commit/push/deploy still require
explicit approval).

In the Cashfree sandbox dashboard configure the webhook URL as
`https://<preview-domain>/api/webhooks/cashfree` with the subscribed payment
events and API version `2025-01-01` (pinned in code; changing it is a separate
reviewed decision).

## 6. Sandbox smoke-test checklist

Use only controlled staging test accounts and sandbox payments:

1. Register a test student with a pre-2027 registration timestamp (or existing
   staging legacy fixture) → entitlement is settled `legacy_free`; admin
   issues/QR verifies with no payment.
2. Register a 2027 test student → ₹99 (9900 paise) payable. With zero or only
   some required tasks approved, confirm the payment panel disables payment and
   `prepare_certificate_payment_order` returns `TASKS_INCOMPLETE` without
   creating any order (`tasks_approved` / `tasks_required` /
   `tasks_remaining`, `payment_allowed: false`). After all required tasks are
   approved for that domain/duration, confirm payment is allowed but issuance
   is still blocked (`CERTIFICATE_FEE_NOT_SETTLED`).
3. Create a staging coupon as admin twice: once with an expiry and once with
   expiry left blank (optional), and verify the admin Note column shows the
   coupon description. Redeem a valid coupon as the 2027 student (including a
   no-expiry coupon) → entitlement settled `coupon`, payable 0, no
   payment-order row; issuance succeeds without payment and the QR code
   verifies publicly. A coupon-waived student remains settled even if their
   tasks are incomplete.
4. As a separate 2027 student with all required tasks approved, prepare an
   order (9900 paise INR), open Cashfree sandbox checkout, pay successfully.
   Confirm the order carries the server-derived HTTPS `notify_url`
   (`https://<origin>/api/webhooks/cashfree`) only when the origin is HTTPS,
   `/api/webhooks/cashfree` records a signed `PAYMENT_SUCCESS_WEBHOOK`,
   entitlement settles `cashfree_payment`, order is `paid`, and duplicate
   webhook delivery is idempotent. Also verify the checkout return flow calls
   server-side reconciliation (`GET /orders/{order_id}` + payments lookup,
   `PAYMENT_SUCCESS_RECONCILIATION` ledger event) and never trusts the browser
   return URL as proof of payment; reconciliation must be idempotent with the
   webhook and reject amount/currency/ownership/payment mismatches.
5. Confirm an invalid-signature webhook is rejected; non-success events do not
   settle; attaching a session for the wrong amount/order is rejected.
   Confirm a missing Cashfree configuration returns `PAYMENTS_NOT_CONFIGURED`
   before any local order row is created.
6. Issue a certificate → new code matches `^YRNT-CERT-[0-9A-F]{32}$`; open
   `/verify?certificate=<code>` in a logged-out browser → `Certificate
   Verified` with safe fields only. Verify a legacy 8-hex code still works.
7. Revoke → old code returns only `Invalid Certificate` with no revocation
   wording; reissue → fresh 32-hex code verifies, old code stays invalid, no
   extra charge is created.
8. Tampered/unknown code → only `Invalid Certificate`. Simulate a verification
   backend timeout/outage → `Verification Temporarily Unavailable` with HTTP 503
   and generic JSON only.
9. Check browser devtools/network and rendered DOM for internal fields,
   revocation reasons, emails, student IDs, audit data or secrets.

## 7. Evidence, stop point, and teardown

- Save preflight/apply/preflight outputs (with secrets redacted), sandbox
  order/webhook IDs and screenshots outside production data stores.
- Do not proceed to production while any staging check fails or any
  prerequisite in the final audit report is open.
- Staging teardown/reset is the owner's responsibility. On a fresh staging
  project with no financial rows, the guarded rollback
  `supabase/rollback/20261226_certificate_payments_rollback.sql` may be used
  only after owner approval; once any financial row exists, do not delete it.
- No part of this runbook has been executed against any hosted project.
