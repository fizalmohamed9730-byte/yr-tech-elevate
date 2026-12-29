# YR NOVATECH - Certificate Fee, Coupons & Cashfree Payments

**Final implementation report - 29 December 2026**

> **STATUS:** Implemented, remediated for audit findings M1 and L1-L7, and verified locally on branch `main` (HEAD `e89017c`) as of 29 December 2026. **Nothing has been committed, pushed, deployed, or applied to production. No production or hosted staging credentials were used, and no real Cashfree order was created.**
>
> Supersedes the 26-27 December report and its duplicated SQL appendices. The source-of-truth SQL is the six migration files and rollback/preflight scripts listed below; embedded SQL copies were intentionally removed so this report cannot drift from the approved migration order.

**Final staging readiness decision:** **`CONDITIONAL PASS` - local implementation and remediation gates pass; hosted staging verification is still required before production approval.** See Section 8.

---

## 1. What was built

- **Pricing:** Registration and internship participation are free. A one-time **₹99 (9900 paise INR)** certificate fee applies only to students who register between **1 January 2027 and 31 December 2027 IST** (`2026-12-31T18:30:00Z` inclusive to `2027-12-31T18:29:59Z`). All other cohorts are legacy/free with 0 paise.
- **Immutable entitlements:** One entitlement per internship; student, cohort, pricing policy, list amount, discount, payable/paid amounts and settlement source are server-derived and protected by triggers/guards.
- **Coupons:** Admin-only creation/update/list/disable of normalized, unique, 100% waiver coupons with optional expiry (`expires_at` nullable; validated only when supplied), maximum redemptions, and atomic row-locked redemption. Redeemed waivers are permanent snapshots on the entitlement and are never revoked by later coupon edits/disable/expiry/usage-limit changes.
- **Registration:** `/auth` and `/apply` keep only the neutral `Coupon (Optional)` input. Coupon application is best-effort after signup, never blocks registration, and now survives missing/lagged immediate sessions via a durable allow-listed pending intent flushed after later sign-in or dashboard load.
- **Cashfree payments:** Server-only Cashfree REST integration; local order intent created from the authenticated student's payable entitlement with exact 9900 paise/INR; explicit server-derived HTTPS `notify_url`; raw-body HMAC webhook verification; idempotent append-only event ledger; genuine server-side `GET /orders/{order_id}` + payments verification on checkout return with `PAYMENT_SUCCESS_RECONCILIATION` settlement.
- **Issuance/reissue:** Certificate issuance requires a settled entitlement and all domain/duration-appropriate approved internship tasks. Reissue after revocation issues a fresh 122-bit (32-hex) code from the full UUID without any additional payment or coupon.
- **Task-gated payment initiation (L7):** A payable student cannot prepare or reuse a Cashfree order until all required tasks are approved. Coupon-waived/legacy settled entitlements remain valid and are never revoked by the task gate.
- **Public QR verification:** `public.verify_certificate(code)` and `/verify` expose only the three approved public outcomes (`Certificate Verified` with allow-listed certificate fields, `Invalid Certificate`, or `Verification Temporarily Unavailable`) and never expose revocation reasons, audit data, student PII or internals.
- **Hardened database boundary:** Default-deny RLS with no client policies on the seven new financial tables plus audit log restrictions, explicit role grants, service-role-only settlement/order-attach/fail RPCs, trigger protections against client-forged certificate/profile fields, and lock-down of legacy payment/audit tables.

---

## 2. Audit Remediation Implemented (M1 and L1-L7)

| Finding | Status | Implementation summary | Regression/security tests |
| --- | --- | --- | --- |
| **M1** Webhook-only settlement, no explicit `notify_url` or active provider reconciliation | **FIXED (Local)** | `cashfree.server.ts`: `buildCashfreeNotifyUrl`, order/payment detail parsers, GET request helper, `getCashfreeOrder`, `getCashfreeOrderPayments`, `reconcileCashfreeOrder`. Server payload includes HTTPS `notifyUrl` only when origin is HTTPS. New `reconcileCertificatePayment` server function takes browser `order_id` only as a hint, verifies local order ownership (student+internship), validates provider order ID/amount/currency/PAID status and a matching successful payment, then writes `PAYMENT_SUCCESS_RECONCILIATION` through the existing service-role ledger with dedupe key `cf:reconcile:${merchantOrderId}:${cfPaymentId}`. `CertificatePaymentPanel` calls reconciliation on return and polls state only. Webhook HMAC and idempotency preserved. | 13 new tests in `tests/cashfree.server.test.mjs`; PGlite reconciliation settlement + duplicate/retry + `PAYMENT_SUCCESS_RECONCILIATION` checks; static server guard test; preflight post-apply check. |
| **L1** Config validation after local order preparation | **FIXED (Local)** | `loadCashfreeConfig(process.env)` runs before `prepare_certificate_payment_order`; missing/invalid config returns `PAYMENTS_NOT_CONFIGURED` and leaves no orphaned `creating` order row. | Static order guard in `tests/certificate-payment-fixes.test.mjs`; config unit tests; runbook check. |
| **L2** Mandatory coupon expiry | **FIXED (Local)** | `certificate_coupons.expires_at` nullable; idempotent `DROP NOT NULL` and window check `expires_at IS NULL OR expires_at > valid_from`; create/update/apply/json RPCs validate expiry only when supplied. Admin UI defaults expiry blank, labels it optional, sends `null`, and displays `No expiry`. | PGlite optional-expiry create/clear/redeem and past-expiry rejection checks; UI static guard; preflight column + constraint checks. |
| **L3** Wrong `Note` column content | **FIXED (Local)** | `AdminCertificatePayments.tsx` renders `coupon.description` (or dash) in `Note`; removed duplicate description under coupon code. | UI static guard in `tests/certificate-payment-fixes.test.mjs`. |
| **L4** Signup coupon dependent on immediate session | **FIXED (Local)** | New `src/lib/registration-completion.ts`: allow-listed pending intent persistence under `yr.certificate.registration-completion.v1` (no passwords or entitlement claims); waits/retries for expected authenticated session; queues when unavailable; flushes after later matching sign-in or dashboard load; foreign-user protection; neutral coupon notices only (`Coupon applied.` / `Coupon could not be applied.`). Server remains source of truth for coupon validity/entitlement. Registration UI unchanged. | 26 tests in `tests/registration-completion.test.mjs`; routing/UI guards in `tests/certificate-payment-fixes.test.mjs`. |
| **L5** 8 Prettier errors in Cashfree tests | **FIXED (Local)** | Formatted `tests/cashfree.server.test.mjs` and new test files. | Targeted ESLint/Prettier pass for feature/test set. |
| **L6** Stale fresh-database snapshot / deferred types | **FIXED (Local; type regen deferred)** | `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql` carries a prominent **UNSAFE / STALE** warning and is excluded from rollout; six-migration order preserved in `supabase/staging/migration-order.txt`; `types.ts` left untouched until approved hosted staging migrations. | Static guard in `tests/certificate-payment-fixes.test.mjs`; runbook references. |
| **L7** Payment initiation not task-gated | **FIXED (Local)** | Added `certificate_required_task_count(domain_slug, duration)`; task count helper uses domain-aware counts with safe fallback. `certificate_state_json` exposes `tasks_approved`, `tasks_required`, `tasks_remaining`, `tasks_complete`, `payment_allowed` and only exposes an existing `checkout` when tasks are complete. `prepare_certificate_payment_order` returns `TASKS_INCOMPLETE` (`retryable:false`, counts) before reusing/creating orders. Server fn relays counts; panel shows guidance, hides stale checkout hints, and disables/rechecks pay CTA. Existing issuance rules and valid grandfathered/coupon entitlements preserved. | PGlite zero/partial/withdrawn task checks, counts, no order creation, coupon-waived stability, approved-task exact 9900 order, domain-aware issuance, stale checkout hidden; server/panel/DB guards; preflight body checks. |

---

## 3. Migration Requirements & Rollout Artifacts

### Approved migration order (apply only these six, in filename order)

Listed in `supabase/staging/migration-order.txt`:

| # | Migration file | Purpose |
| --- | --- | --- |
| 1 | `20261226090000_certificate_pricing_and_entitlements.sql` | Pricing policy seed, cohorts, nullable optional-expiry coupons, entitlements, redemption ledger, guards, default-deny RLS. |
| 2 | `20261226090100_certificate_payment_orders_and_events.sql` | Payment order/event schema, unique merchant/CF IDs, one-open-order partial index, append-only/immutability triggers, RLS/grants. |
| 3 | `20261226090200_certificate_coupon_and_payment_rpcs.sql` | `certificate_required_task_count` helper, `certificate_state_json` task eligibility fields/stale-checkout hiding, student/admin coupon & payment RPCs, optional expiry validation, L7 `TASKS_INCOMPLETE` gate, service-role attach/fail/record event RPCs (accepts `PAYMENT_SUCCESS_WEBHOOK` and `PAYMENT_SUCCESS_RECONCILIATION`), ledger idempotency. |
| 4 | `20261226090300_certificate_backfill_legacy_entitlements.sql` | Idempotent legacy entitlement backfill and rollout sanity checks. |
| 5 | `20261226090400_certificate_issuance_gate_and_security_hardening.sql` | Task helper/idempotent guard, entitlement issuance-readiness helper, certificate field/profile trigger protections, hardened tamper-proof audit log, legacy table lock-down, 122-bit full-UUID issuance/reissue generators. |
| 6 | `20261226090500_public_certificate_verification.sql` | Minimal allow-listed `public.verify_certificate(text)` contract. |

### Supporting artifacts
- **Read-only rollout preflight/post-apply gate:** `supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql` - synchronized with six versions, optional expiry, task helper/gate/state fields, reconciliation event type, reconciliation body check, and rollout gates.
- **Pre-live rollback:** `supabase/rollback/20261226_certificate_payments_rollback.sql` - synchronized to six migrations, includes dropping `certificate_required_task_count(text,text)`, refuses rollback when financial data exists.
- **Public verification rollback:** `supabase/rollback/20261226090500_public_certificate_verification_rollback.sql`.
- **Staging tooling/docs:** `supabase/staging/RUNBOOK.md`, `migration-order.txt`, `config.template.toml`, `env.example`, `prepare-staging-workdir.mjs`.
- **Do NOT use** `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql` for this rollout; it is stale and explicitly marked unsafe.
- **Types:** `src/integrations/supabase/types.ts` is intentionally not regenerated yet; do so only after hosted staging migrations are approved/applied.

---

## 4. Files Changed / Created (Feature Scope)

### New feature files
- Client/server modules: `src/lib/cashfree.server.ts`, `src/lib/cashfree-checkout.ts`, `src/lib/cashfree-constants.ts`, `src/lib/certificate-fee.ts`, `src/lib/certificate-verification.ts`, `src/lib/certificate-verification.server.ts`, `src/lib/registration-completion.ts`.
- Server functions/API/UI: `src/routes/-certificate-payments.serverfn.ts`, `src/routes/api/webhooks/cashfree.ts`, `src/routes/api/verify-certificate.ts`, `src/routes/verify.tsx`, `src/components/certificate/CertificatePaymentPanel.tsx`, `src/components/certificate/CertificateVerification.tsx`, `src/components/admin/AdminCertificatePayments.tsx`.
- Database/rollout: the six `supabase/migrations/2026122609*.sql` files, two rollback scripts, `supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql`, and `supabase/staging/*`.
- Tests: `tests/cashfree.server.test.mjs`, `tests/certificate-verification.server.test.mjs`, `tests/registration-completion.test.mjs`, `tests/certificate-payment-fixes.test.mjs`.
- Docs: `docs/certificate-payments/FINAL_REPORT.md`, `docs/certificate-payments/FINAL_SECURITY_AUDIT.md`.

### Modified files touched by this feature (alongside pre-existing unrelated working-tree edits preserved)
- `src/routes/auth.tsx` (L4 helper wiring; registration UI `Coupon (Optional)` preserved), `src/routes/apply.tsx` (L4 helper wiring + session handling), `src/routes/_authenticated/dashboard.tsx` (pending completion flush + panel wiring), `src/routes/_authenticated/admin.tsx` (admin panel integration), `src/routes/-verify-internship.serverfn.ts` (public QR verification), `src/routes/api/...` as listed, and `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql` (unsafe warning only).
- Pre-existing unrelated working-tree changes (e.g. footer/company/pdf/theme/routeTree/contact/internship/sitemap/auth-admin portions) were preserved and not intentionally altered.

---

## 5. Local Verification Results (29 December 2026)

All results are fresh local runs against the current working tree; PGlite is disposable in-memory PostgreSQL, **not** hosted Supabase.

| Gate | Command | Result |
| --- | --- | --- |
| Node tests (unit, regression, security) | `node --test tests/*.mjs` | **PASS - 106 passed, 0 failed, 0 skipped** |
| TypeScript | `npx tsc --noEmit` | **PASS - exit 0** |
| Production build | `npm run build` | **PASS - exit 0** (client + SSR built) |
| Client secret scan | scan all 71 `dist/client` files for Cashfree/service-role/RPC markers | **PASS - 0 matches** |
| Targeted ESLint/Prettier (feature + test files) | `npx eslint` on payment/Cashfree/coupon/reconciliation/registration-completion components + tests | **PASS - exit 0** |
| Whitespace/conflict hygiene | `git diff --check` | **PASS - exit 0** (only pre-existing LF/CRLF informational warnings) |
| PGlite migrations | `run-migrations.mjs` | **PASS - 6 applied + 6 idempotent reruns** |
| PGlite security scenarios | `scenarios.mjs` | **PASS - 64 passed, 0 failed** |
| PGlite QR verification | `qr-verify-scenarios.mjs` | **PASS - 12 passed, 0 failed** |
| PGlite rollback | `rollback-check.mjs` | **PASS - 19 passed** |
| PGlite integrated workflow | `integrated-workflow.mjs` | **PASS - 10 passed, 0 failed** |
| Rollout preflight/post-apply gate | `preflight-check.mjs` | **PASS - static read-only (9 statements), PRE_APPLY_GATE=GO, POST_APPLY_GATE=PASS** |

Notes:
- PGlite scripts run from `C:\Users\USER\AppData\Local\Temp\yr-cert-pglite` because `stub.sql` is cwd-relative.
- Tracked pages `src/routes/auth.tsx`, `src/routes/apply.tsx`, and `src/routes/_authenticated/dashboard.tsx` retain pre-existing repository CRLF/formatting and `no-explicit-any` debt outside the new wiring; they are typechecked and covered by tests/source guards rather than claimed as lint-clean.
- New/feature files are Prettier-clean.

---

## 6. Security Controls Verified Locally

- Exact ₹99 (9900 paise INR) 2027 pricing; IST boundaries; legacy/free grandfathering; immutable cohort/entitlement snapshots.
- Cross-student IDOR denial; anon and non-admin RPC denial; default-deny RLS; explicit execute grants; service-role-only attach/fail/event RPCs.
- Coupon admin-only creation/update/validation; optional no-expiry coupons; atomic redemption with `FOR UPDATE`; exhaustion/disable/expiry behavior; permanent waiver snapshots.
- Registration coupon pending intent strips passwords/entitlements; foreign-user flush protection; neutral toasts; registration UI unchanged.
- Cashfree order creation server-only with config-before-prepare; explicit HTTPS notify URL; return URL never trusted; reconciliation requires genuine provider `GET /orders/{order_id}` + payments match; idempotent webhook/reconciliation ledger with duplicate-payment detection.
- Task-gated payment initiation (`TASKS_INCOMPLETE`) with state fields and stale-checkout hiding; coupon/legacy entitlements unaffected; issuance still requires settled entitlement + approved tasks.
- Certificate insertion forgery blocked; audit log read-only/admin-only; fresh 122-bit reissue; public QR only three approved outcomes and allow-listed fields; historical 8-hex IDs normalized and verifiable.

---

## 7. Production Configuration Requirements (names only; never commit values)

Server-only (no `VITE_` prefix): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` (`sandbox` for staging / `production` only after approval). Public build-time: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, optional `VITE_SITE_URL`. The server derives a trusted origin from the request/`VITE_SITE_URL` and only sends an HTTPS `notify_url` when that origin is HTTPS. No `VITE_*` value may contain a secret. `.env` currently holds only public Supabase/Vite values; `.env.local` only `VERCEL_OIDC_TOKEN`.

---

## 8. Deployment Status, Hosted Gaps & Final Decision

**Not executed / remains unverified (hosted):**
1. Dedicated staging Supabase project: preflight `PRE_APPLY_GATE=GO`, apply six migrations in order, post-apply `POST_APPLY_GATE=PASS`, idempotent rerun.
2. Hosted PostgREST/Supabase Auth RLS/RPC token probes (anon/student/admin/service-role), direct-table denial, forgery/IDOR attempts.
3. Vercel Preview browser E2E: signup with empty/valid/invalid coupons and delayed session, pending completion flush, neutral toasts, task-gated panel, checkout return reconciliation, admin coupons with optional expiry/Note column, issuance/verification.
4. Genuine Cashfree Sandbox order/checkout/webhook/reconciliation, including HTTPS notify URL delivery, duplicate delivery, invalid signature, non-success events, late success, mismatch rejection.
5. Hosted concurrency stress for coupon redemption limits.
6. Regenerate `src/integrations/supabase/types.ts` after approved hosted staging migration.

**Final staging readiness decision:** **`CONDITIONAL PASS`**. Local implementation, remediations M1/L1-L7, tests, build, lint, and PGlite gates pass. Proceed only to isolated **staging** Supabase + Vercel Preview + Cashfree **Sandbox** following `supabase/staging/RUNBOOK.md`. Production migration, deployment, commit, or push remains blocked pending explicit owner approval after hosted staging verification. No production/hosted changes or real Cashfree orders were performed in this phase.
