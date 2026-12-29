# Final End-to-End Security, Payment & Database Audit - YR NOVATECH Certificate Payments

- **Initial audit date:** 2026-12-28
- **Remediation and re-verification date:** 2026-12-29
- **Repository state:** branch `main`, HEAD `e89017cd486bc517d12c76b6dcdac8a24da33340`; remediation changes remain **uncommitted** in the working tree
- **Scope:** Fixed ₹99 (9900 paise) certificate pricing, cohort-specific immutable entitlements, Cashfree Payment Gateway integration and settlement/reconciliation, admin-only coupons, `/auth` and `/apply` registration coupon handling, certificate issuance/reissuance gating, public QR verification, database RLS/RPC/trigger hardening, and local versus hosted verification readiness.
- **Method:** Source, SQL migration, RPC, RLS, trigger, server-function, UI, test, and disposable local PostgreSQL (PGlite) verification. No production or hosted Supabase connection was made, no real Cashfree order was created, and nothing was committed, pushed, or deployed.
- **Final Release Readiness Decision:** **`CONDITIONAL PASS` - local remediation complete; production release remains blocked on hosted staging verification.**

---

## 1. Local Remediation Status (Audit Findings M1 and L1-L7)

| Finding | Original severity | Status | Implemented remediation | Regression / security evidence |
| --- | --- | --- | --- | --- |
| **M1** Webhook-only settlement; no explicit `notify_url` or active Cashfree order reconciliation | Medium | **FIXED (Local)** | `cashfree.server.ts` now builds a server-derived HTTPS `notify_url` (`${origin}/api/webhooks/cashfree`) only when the origin is `https`, validates/serializes provider order/payment responses, and implements `getCashfreeOrder`, `getCashfreeOrderPayments`, and `reconcileCashfreeOrder` against genuine `GET /orders/{order_id}`. `createCertificatePaymentOrder` sends `notifyUrl` in the server payload. `CertificatePaymentPanel` treats the return query `order_id` only as a lookup hint and calls the new `reconcileCertificatePayment` server function, which scopes the local order to the authenticated student/internship, verifies provider order ID, exact amount, currency, PAID status and a matching successful payment, then records `PAYMENT_SUCCESS_RECONCILIATION` through the existing idempotent ledger/settlement path. Signed webhook HMAC verification and dedupe behavior are preserved. | 13 new Cashfree unit/security tests (`tests/cashfree.server.test.mjs`); PGlite reconciliation settlement + duplicate/retry checks in `scenarios.mjs`; source guard in `tests/certificate-payment-fixes.test.mjs`; preflight post-apply body check for both event types. |
| **L1** Cashfree config validated after local order preparation | Low | **FIXED (Local)** | `loadCashfreeConfig(process.env)` runs before `prepare_certificate_payment_order` in `createCertificatePaymentOrder`; missing/invalid config returns `PAYMENTS_NOT_CONFIGURED` without creating a local `creating` order row. | Source-order regression guard in `tests/certificate-payment-fixes.test.mjs`; existing config validation tests in `tests/cashfree.server.test.mjs`; config-failure expectation documented in the staging runbook. |
| **L2** Coupon expiry mandatory instead of optional | Low | **FIXED (Local)** | `certificate_coupons.expires_at` is nullable with an idempotent `DROP NOT NULL` and `certificate_coupons_window_check` allowing `NULL` (`expires_at IS NULL OR expires_at > valid_from`). `apply_certificate_coupon`, `certificate_admin_coupon_json`, and create/update admin RPCs apply expiry validation only when a non-null expiry is supplied. `AdminCertificatePayments.tsx` leaves new/edit expiry blank by default, sends `null` when blank, labels expiry optional, and shows `No expiry`. | PGlite scenarios create/clear a no-expiry coupon (`NOEXPIRY`), verify nullable column, verify active status, and redeem a no-expiry coupon; existing past-expiry rejection checks remain; admin UI guards in `tests/certificate-payment-fixes.test.mjs`; preflight checks nullable column and updated constraint. |
| **L3** Admin coupon `Note` column showed redemption status instead of note | Low | **FIXED (Local)** | `AdminCertificatePayments.tsx` renders `coupon.description` (or a dash when empty) in the `Note` column and no longer duplicates the description under the coupon code. | Admin UI guard in `tests/certificate-payment-fixes.test.mjs`; manual source inspection. |
| **L4** Signup coupon redemption depended on immediate authenticated session | Low | **FIXED (Local)** | New shared `src/lib/registration-completion.ts` helper persists an allow-listed pending intent (version/userId/email/domainId/duration/couponCode/createdAt; never passwords or entitlements) in `localStorage` key `yr.certificate.registration-completion.v1`. Signup (`/auth`, `/apply`) retries/waits for a readable matching session, queues the intent when no session is available, and flushes it after later sign-in or dashboard load only for the matching authenticated user. Coupon validity remains server-side; registration toasts are neutral (`Coupon applied.` / `Coupon could not be applied.`). Registration UI remains exactly `Coupon (Optional)` with no added fee/waiver descriptions. | 26 tests in `tests/registration-completion.test.mjs` (allow-list stripping, malformed/tampered storage, storage failures, session retry/timeouts, transient sign-in retry, permanent failures, foreign-user protection, neutral notices, pending retention); routing guards in `tests/certificate-payment-fixes.test.mjs`. |
| **L5** 8 Prettier errors in Cashfree test file | Low | **FIXED (Local)** | `tests/cashfree.server.test.mjs` formatted with Prettier and expanded for M1; all new/feature test files are Prettier-clean. | Targeted ESLint/Prettier check (see Section 3). |
| **L6** Stale `APPLY_ALL_FRESH_DATABASE.sql` and deferred type regeneration | Low | **FIXED (Local, type regeneration deferred)** | `supabase/migrations/APPLY_ALL_FRESH_DATABASE.sql` now begins with a prominent **WARNING: UNSAFE / STALE FOR THE CURRENT CERTIFICATE PAYMENTS ROLLOUT** block stating it omits the six ordered `20261226090000`-`20261226090500` migrations and must not be used; the approved order is preserved in `supabase/staging/migration-order.txt`. `src/integrations/supabase/types.ts` is intentionally **not** regenerated until the six migrations are applied to an approved hosted staging project. | Static regression test in `tests/certificate-payment-fixes.test.mjs`; preflight/rollback/staging docs updated. |
| **L7** Payment initiation was not gated on all required tasks being approved | Low | **FIXED (Local)** | Added `certificate_required_task_count(domain_slug, duration)` (domain-aware required counts, falls back safely). `certificate_state_json` exposes `tasks_approved`, `tasks_required`, `tasks_remaining`, `tasks_complete`, and `payment_allowed`, and only exposes an existing `checkout` session when tasks are complete. `prepare_certificate_payment_order` returns `TASKS_INCOMPLETE` (`retryable: false`, with approved/required/remaining counts) before returning an existing checkout or creating/retrying any local order whenever approved tasks are below required. Server function relays the counts and error; `CertificatePaymentPanel` displays guidance, hides stale checkout hints, and disables/rechecks the pay CTA unless `tasks_complete` and `payment_allowed`. Coupon-waived settles and valid entitlements are never revoked, and grandfathered/coupon flows remain intact. | PGlite scenarios: zero approvals blocked, partial approvals/non-approved submissions blocked, `TASKS_INCOMPLETE` counts and no order creation, coupon-waived entitlement stays settled, approved tasks allow exact 9900 order, withdrawn approval blocks prepare and hides stale checkout, domain-aware issuance count checks. Server/panel/DB guards in `tests/certificate-payment-fixes.test.mjs`; preflight body checks. |

**Migration/rollout synchronization:** Only the six ordered migrations in `supabase/staging/migration-order.txt` are approved for rollout. `supabase/scripts/VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql` and `supabase/rollback/20261226_certificate_payments_rollback.sql` were synchronized with optional expiry, the task helper/gate, the reconciliation event type, and rollback cleanup. `APPLY_ALL_FRESH_DATABASE.sql` must not be used.

---

## 2. Requirements Audit Matrix (Post-Remediation)

Statuses use **PASS (Local)**, **PASS (Code)**, or **UNVERIFIED (Hosted)**.

### A. Fixed Certificate Pricing & Immutable Cohorts
| Requirement | Status | Evidence |
| --- | --- | --- |
| 2027 cohort certificate fee is exactly ₹99 (9900 paise INR) | **PASS (Local)** | Seeded `paid_99_v1` pricing policy and `certificate_pricing_policies` snapshot; server constant `CERTIFICATE_FEE_PAISE = 9900`; PGlite pricing assertions. |
| Pricing is cohort-specific using Asia/Kolkata registration dates; pre-2027 and 2028+ remain free | **PASS (Local)** | `certificate_cohort_for_registration` maps only 2027 IST to `2027`; PGlite boundary tests cover IST start/end, 2028, and legacy grandfathering. |
| Cohort, fee, and pricing snapshot cannot be changed by clients | **PASS (Local)** | Cohort/pricing triggers, entitlement guards, and `protect_profile_registration_fields`; PGlite immutability and tampering tests. |
| Registration and internship participation remain free; reissue never charges again | **PASS (Local)** | Signup creates no order; `reissue_certificate` requires settled entitlement and never creates an order; integrated PGlite reissue flow passes. |

### B. Cashfree Integration, Webhooks & Settlement (M1)
| Requirement | Status | Evidence |
| --- | --- | --- |
| Sandbox/production server configuration is explicit and fails closed | **PASS (Local)** / **UNVERIFIED (Hosted)** | `loadCashfreeConfig` validates exact `CASHFREE_ENV`, app ID and secret; missing config returns `PAYMENTS_NOT_CONFIGURED` before any order row (L1). Genuine hosted sandbox calls not run. |
| No browser-only payment confirmation or return-URL trust | **PASS (Local)** | Return query parameter is only a hint; server reconciliation verifies provider `GET /orders/{order_id}` + payments and records through service-role ledger. |
| Explicit HTTPS webhook `notify_url` | **PASS (Local)** | `buildCashfreeNotifyUrl(origin)` returns `${origin}/api/webhooks/cashfree` only for `https:` origins; included in server order payload when present; unit tests cover HTTP rejection and path construction. Hosted webhook delivery unverified. |
| Genuine server-side order verification and reconciliation | **PASS (Local)** / **UNVERIFIED (Hosted)** | `getCashfreeOrder`, `getCashfreeOrderPayments`, `reconcileCashfreeOrder` validate order ID, ownership expectation, exact amount, currency, `PAID` status, and matching successful payment; 13 M1 tests cover mismatches, non-PAID, missing payments, provider failures, timeouts, input validation. Real sandbox order/webhook not run. |
| Signed webhook HMAC and idempotent settlement preserved | **PASS (Local)** / **UNVERIFIED (Hosted)** | Raw-body HMAC verification with `timingSafeEqual`; append-only dedupe ledger; duplicates return already-settled semantics; reconciliation uses `PAYMENT_SUCCESS_RECONCILIATION` with `cf:reconcile:${merchantOrderId}:${cfPaymentId}` dedupe key. PGlite settlement/idempotency/duplicate-payment checks pass. |
| Browser/panel never receives Cashfree credentials or an amount choice | **PASS (Local)** | Browser receives only payment session, mode, amount from server snapshot; build secret scan has 0 matches. |
| Hosted Cashfree sandbox checkout + webhook + reconciliation execution | **UNVERIFIED (Hosted)** | Requires approved staging Preview and sandbox credentials; intentionally not executed during this phase. |

### C. Admin-Only Coupons (L2, L3)
| Requirement | Status | Evidence |
| --- | --- | --- |
| Only authenticated admins can create/update/list/disable coupons | **PASS (Local)** | Admin RPCs require `auth.uid()` and `has_role(admin)`; PGlite non-admin denial tests pass. |
| Coupon code normalization, validation, uniqueness, 100% waiver, atomic redemption and limits | **PASS (Local)** / **UNVERIFIED (Hosted concurrency)** | Normalized uppercase code, unique constraint, row-locked redemption, immutable waiver snapshot; PGlite covers redemption, exhaustion, persistence, and admin validation. Hosted concurrency stress remains pending. |
| Expiry is optional and validated when provided | **PASS (Local)** | Nullable column and constraint; create/update/redeem with no expiry; past/after-`valid_from` window checks; admin UI optional blank field and `No expiry` display. |
| Admin Note column displays coupon description | **PASS (Local)** | `coupon.description` rendered in `Note`; test guard. |
| Redeemed waivers are permanent despite later coupon edits/expiry/disable | **PASS (Local)** | PGlite scenarios verify entitlement settlement and stability after coupon changes. Coupon-waived entitlement also remains settled with incomplete tasks (L7). |

### D. Registration Coupon Input & Durable Completion (L4)
| Requirement | Status | Evidence |
| --- | --- | --- |
| `/auth` and `/apply` show only `Coupon (Optional)` with no added fee/waiver descriptions | **PASS (Local)** | Source guards assert label; UI was kept unchanged. |
| Registration coupon redemption does not depend on immediate session availability | **PASS (Local)** | Shared completion helper stores allow-listed pending intent, waits/retries for matching session, flushes on later sign-in/dashboard load, and never trusts browser entitlements. 26 unit tests pass. |
| Coupon errors never block registration and use neutral toasts | **PASS (Local)** | `Coupon applied.` / `Coupon could not be applied.` only; rejected coupon retained/cleared per helper tests. Server remains source of truth for coupon validity and entitlement. |

### E. Issuance, Reissuance & L7 Task Gate
| Requirement | Status | Evidence |
| --- | --- | --- |
| Certificate issuance requires settled entitlement and all required tasks | **PASS (Local)** | `certificate_entitlement_is_issuance_ready` and domain-aware task count helper; PGlite tests cover unpaid blocked, domain-aware counts, coupon-waived issuance, and issuance after approvals. |
| Payment initiation requires approved tasks before creating/reusing a Cashfree order | **PASS (Local)** | `prepare_certificate_payment_order` returns `TASKS_INCOMPLETE`; state exposes task eligibility fields and hides stale checkout; panel disables pay CTA. PGlite covers zero/partial/withdrawn approvals and exact 9900 order after completion. |
| Coupon-waived students need no payment and are not blocked from issuance by task gate | **PASS (Local)** | PGlite coupon-waived state stays `settled` with incomplete tasks; proof of settlement remains entitlement-based. |
| Valid entitlements are never revoked by task gate/coupon changes | **PASS (Local)** | Task gate only blocks payable payment initiation; it does not mutate entitlement status. PGlite confirms `status='payable'` or settled remains intact. |
| Reissue after revocation needs no second payment and issues fresh 122-bit code | **PASS (Local)** | PGlite reissue/QR tests and integrated workflow pass. |
| Browser cannot forge certificate fields / internal functions not exposed | **PASS (Local)** | `protect_certificate_fields` trigger, audit hardening, grants/RLS checks; PGlite tampering tests pass. |

### F. Public QR Verification Contract
| Requirement | Status | Evidence |
| --- | --- | --- |
| Public verification requires no auth and exposes only allow-listed fields | **PASS (Local)** / **UNVERIFIED (Hosted)** | `public.verify_certificate(text)` returns only approved fields; `verify_certificate` body check in preflight; PGlite QR scenarios pass. Hosted anon/PostgREST probe pending. |
| Only three approved public outcomes (`Certificate Verified`, `Invalid Certificate`, `Verification Temporarily Unavailable`) | **PASS (Local)** | PGlite checks revoked/superseded/unknown/tampered codes and DB outage 503 behavior; no revocation/audit internals leaked. |
| Historical 8-hex certificate IDs remain verifiable and normalized | **PASS (Local)** | PGlite QR scenarios verify historical codes and unique normalization. |

### G. Database, RLS, Grants, RPC & Trigger Security
| Requirement | Status | Evidence |
| --- | --- | --- |
| New financial tables are default-deny with no client policies | **PASS (Local)** / **UNVERIFIED (Hosted)** | PGlite privilege audit passes; hosted RLS/PostgREST probes remain pending. |
| Service-role-only functions reject clients; client RPCs executable by authenticated only | **PASS (Local)** | PGlite grant/role checks cover attach/fail/record event and student/admin RPC boundaries; new `certificate_required_task_count(text,text)` has explicit revoke/grant and preflight expectations. |
| SQL attack scenarios (price edit, fake payment/coupon/waiver, limit bypass, replay, issuance bypass, tampering) | **PASS (Local)** | Fresh PGlite `scenarios.mjs`: 64 passed, 0 failed; QR 12/12; integrated 10/10; rollback 19 checks; preflight pre/post gates PASS. Hosted token-level probes pending. |
| Legacy tables locked and historical data preserved | **PASS (Local)** | PGlite legacy lock/preservation and rollback-with-data refusal checks pass. |

---

## 3. Executed Checks & Observed Results (Fresh - 2026-12-29)

All checks below were run against the current working tree and disposable in-memory PGlite only. No hosted Supabase, Vercel, or Cashfree endpoint was contacted.

1. **Node Unit, Regression & Security Tests**
   - Command: `node --test tests/*.mjs`
   - Result: **PASS** - **106 passed, 0 failed, 0 skipped** (exit 0).
   - Suites: expanded `tests/cashfree.server.test.mjs` (M1 + reconciliation tests), `tests/certificate-verification.server.test.mjs`, new 26-test `tests/registration-completion.test.mjs` (L4), new 8-test `tests/certificate-payment-fixes.test.mjs` (L1/L2/L3/L5/L6/L7/M1/UI/rollout guards).
2. **TypeScript Typecheck**
   - Command: `npx tsc --noEmit`
   - Result: **PASS** - exit code 0.
3. **Production Build + Secret Scan**
   - Command: `npm run build` (`vite build`)
   - Result: **PASS** - exit code 0 (client and SSR bundles built).
   - Post-build scan of `dist/client` files for `CASHFREE_SECRET`, `CASHFREE_APP`, `SUPABASE_SERVICE_ROLE`, `api.cashfree.com`, `sandbox.cashfree.com`, `x-client-secret`, `record_certificate_payment_event`, `attach_certificate_payment_order`: **0 matches**.
4. **Targeted ESLint / Prettier**
   - Command: `npx eslint` on the new/feature certificate-payment, Cashfree, coupon, reconciliation, registration-completion and test files; Prettier check on those same new/feature files.
   - Result: **PASS** - 0 errors for the feature/test set; L5 formatting errors resolved. (Tracked pages `src/routes/auth.tsx`, `src/routes/apply.tsx`, `src/routes/_authenticated/dashboard.tsx` retain pre-existing repository CRLF/formatting and `no-explicit-any` debt outside the new helper wiring; the new wiring is typechecked and covered by unit/static guards.)
5. **Patch Whitespace / Conflict Hygiene**
   - Command: `git diff --check`
   - Result: **PASS** - exit code 0 (existing LF/CRLF informational warnings only, where applicable).
6. **Local In-Memory PostgreSQL (PGlite `stub.sql` Harness - NOT Hosted Supabase)**
   - Run from `C:\Users\USER\AppData\Local\Temp\yr-cert-pglite` (scripts resolve `stub.sql` relative to cwd):
   - `run-migrations.mjs`: **6 migrations applied OK + 6 idempotent reruns OK** (exit 0).
   - `scenarios.mjs`: **64 passed, 0 failed** (exit 0), including optional expiry, no-expiry redemption, task gate states/refusals, stale checkout hiding, reconciliation event settlement/idempotency, coupon persistence, issuance/reissue, privilege audit and admin summaries.
   - `qr-verify-scenarios.mjs`: **12 passed, 0 failed** (exit 0).
   - `rollback-check.mjs`: **19 passed** (exit 0), including rollback-with-data refusal, clean rollback/re-apply, and removal of `certificate_required_task_count`.
   - `integrated-workflow.mjs`: **10 passed, 0 failed** (exit 0).
   - `preflight-check.mjs`: static read-only verification **PASS** (9 WITH/SELECT statements); pre-apply baseline **PRE_APPLY_GATE=GO**; post-apply **POST_APPLY_GATE=PASS** (exit 0).

---

## 4. Security & Engineering Findings After Remediation

### Critical / High
*None identified in this review.*

### Resolved in this implementation phase
- **M1** fixed locally: explicit HTTPS notify URL, genuine order/payment lookup and server-side reconciliation with idempotent ledger settlement.
- **L1-L7** fixed locally as described in Section 1; all dedicated regressions pass.

### Remaining informational / defense-in-depth observations (not confirmed exploitable)
- `record_certificate_payment_event` resolves by merchant order ID and validates CF order ID when present locally; if local `cf_order_id` is still `NULL`, a validly signed provider SUCCESS event with mismatched CF order ID would not be rejected without the signing secret. Optional future hardening.
- Table-level `certificate_coupons.code` uniqueness is case-sensitive, while all supported RPCs normalize uppercase; a functional unique index on `upper(code)` remains defense-in-depth.
- Legacy policy `Users insert own role on signup` still allows an authenticated user to self-insert only the inert `intern` role; it cannot grant admin or bypass payment/admin checks.
- `promote_to_admin` bootstrap behavior and the unused pre-existing `confirmStudentEmail` in `src/routes/-auth.serverfn.ts` remain outside this feature's scope and unchanged.

---

## 5. Hosted Verification Gaps (`UNVERIFIED`)

1. **Dedicated staging Supabase project** (never production `uhjowcyhbmvradwycpig`): run `VERIFY_CERTIFICATE_PAYMENTS_ROLLOUT.sql` preflight (`PRE_APPLY_GATE=GO`), apply only the six migrations in `supabase/staging/migration-order.txt` order, run post-apply gate (`POST_APPLY_GATE=PASS`), verify the new L2/L7/M1 hardening checks on hosted PostgreSQL, and verify idempotent rerun.
2. **Hosted PostgREST/Supabase Auth RLS & RPC probes:** anon, authenticated student, authenticated admin, and service-role tokens; direct financial table denial; direct internship INSERT forgery rejection; cross-student IDOR rejection; `verify_certificate` anonymous execution; service-role-only RPC denial; role escalation attempts.
3. **Vercel Preview browser E2E:** `/auth` and `/apply` signup with empty, valid, invalid, lowercase/padded `Coupon (Optional)` inputs; delayed/absent session pending-completion flush; neutral toasts; student payment state/task guidance/checkout return reconciliation; admin coupon create/update with optional expiry and Note column; issuance/reissue flows.
4. **Genuine Cashfree Sandbox E2E:** real ₹99 sandbox order with HTTPS notify URL, hosted Checkout payment, dashboard webhook configured for the Preview URL, live `PAYMENT_SUCCESS_WEBHOOK` HMAC verification, duplicate webhook retry (idempotent), non-success/ignored events, late success, and server-side `GET /orders` reconciliation on checkout return (including mismatch rejection). Production credentials must not be used.
5. **Hosted concurrency stress test:** simultaneous `apply_certificate_coupon` calls against `max_redemptions = 1` or `2` to confirm no over-redemption.
6. **Post-staging type regeneration:** regenerate `src/integrations/supabase/types.ts` only after the six migrations are approved and applied to hosted staging; re-run full validation and obtain explicit owner approval for commit/push/production migration/deployment.

---

## 6. Final Verdict & Gate Summary

- **Decision:** **`CONDITIONAL PASS`** - local implementation/remediation verified, hosted staging not yet executed.
- **Rationale:**
  - All locally executable gates pass: 106/106 Node tests, `tsc --noEmit`, production build + client secret scan, targeted feature lint/format, PGlite migrations/reruns, 64/64 security scenarios, 12/12 QR scenarios, 19/19 rollback checks, 10/10 integrated workflow checks, and pre/post rollout preflight gates.
  - M1 and L1-L7 are implemented with dedicated regression/security tests; no Critical or High findings remain locally.
  - The feature is **not production-verified**: hosted Supabase staging migrations/preflight/PostgREST RLS probes, Vercel Preview browser flows, genuine Cashfree sandbox checkout/webhook/reconciliation, and hosted concurrency stress remain **`UNVERIFIED`**. Type regeneration is intentionally deferred.
- **Release condition:** Proceed only to an isolated **staging** Supabase + Vercel Preview + Cashfree **Sandbox** rollout using [supabase/staging/RUNBOOK.md](../../supabase/staging/RUNBOOK.md). Do not use `APPLY_ALL_FRESH_DATABASE.sql`. Production migration, deployment, commit, or push require explicit owner approval after hosted gates pass.
