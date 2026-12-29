# Policy wording drafts — CERTIFICATE FEE (2027 COHORT)

**STATUS: OWNER DECISIONS APPLIED TO LOCAL SOURCE (PHASE 2).**
The public pages under `src/routes/` and the dashboard payment panel have been
updated in the local working tree (29 December 2026) to match the confirmed
rules and owner decisions below. Production has not been deployed or migrated;
live publication still requires separate Phase 3 approval and an enabled,
configured payment system.

Prepared: 26 December 2026
Owner decisions recorded: 29 December 2026
Applies from: 1 January 2027 (IST) — the start of the ₹99 certificate-fee cohort

## Confirmed business rules these drafts reflect

1. Registration and internship participation are **always free**.
2. A one-time certificate fee of **₹99** applies **only** to students who register
   between **1 January 2027 and 31 December 2027** (IST calendar boundaries).
3. Students who registered before 1 January 2027, and students who register from
   1 January 2028 onward, keep a **free certificate** entitlement and never pay a
   certificate fee.
4. An admin-issued **100% waiver coupon** makes the certificate fee ₹0. When a
   valid coupon is redeemed, **no Cashfree order is created**.
5. A redeemed coupon's waiver is **permanent for that student's internship**.
   Coupon expiry, disabling, or a later reduction of the coupon's usage limit
   never revokes it.
6. A student who pays ₹99 is **never charged again** for the same certificate
   entitlement, including when a revoked certificate is re-issued.
7. Payment is collected by **Cashfree** and is treated as complete only after
   Cashfree confirms it to our server. Returning to the dashboard is not proof of
   payment.
8. Certificate issuance still requires **all required tasks for the selected
   duration to be approved**. The fee is a certificate fee, not a fee for
   applying, participating, or being guaranteed a certificate.

## Owner decisions recorded (29 December 2026)

- **No new profile-verification gate.** Paid eligibility remains cohort,
  ownership, approved required tasks, and verified payment (or valid waiver).
  Legacy and coupon-free entitlements are unaffected; no profile-verification
  field, status, audit trail, or predicate is added.
- **Tax-inclusive fee.** The ₹99 certificate fee includes applicable taxes.
  No separate GST invoice promise is published because the invoice/legal
  requirements are not yet confirmed.
- **Discretionary pre-issuance refunds.** A student who paid before issuance
  may request a refund; requests are reviewed case-by-case at YR NOVATECH's
  discretion and are not guaranteed. Duplicate and verified erroneous payments
  are reviewed manually and, once verified, refunded.
- **Reasonable-time refunds, no fixed SLA.** Complete requests are reviewed as
  soon as practicable. Approved refunds are submitted through Cashfree; the
  time for the amount to appear depends on the bank or card issuer. No fixed
  review or credit timeline is promised.
- **Legacy entitlements unchanged.** Students registered before 1 January 2027
  and students registering on or after 1 January 2028 pay no certificate fee.

## Files in this folder (one per public page)

| Draft file | Real page (local source updated in Phase 2 unless noted) |
| --- | --- |
| `faq.tsx.md` | `src/routes/faq.tsx` |
| `refund-policy.tsx.md` | `src/routes/refund-policy.tsx` |
| `terms-and-conditions.tsx.md` | `src/routes/terms-and-conditions.tsx` |
| `about.tsx.md` | `src/routes/about.tsx` |
| `internship.tsx.md` | `src/routes/internship.tsx` |
| `privacy-policy.tsx.md` | `src/routes/privacy-policy.tsx` (not modified in Phase 2) |

The `refund-policy.tsx.md` review record has been updated with the owner
decisions. The other draft files are retained as the original 26 December
review reference; where they differ from the updated local pages, the owner
decisions in this README and the updated local source govern.

## Editorial conventions used in the drafts

- `{COMPANY.name}` and `{COMPANY.email}` are placeholders for the existing
  constants already imported by those pages.
- Proposed text is plain prose. When pasting into TSX, escape apostrophes in JSX
  text if needed and wrap the organization name in the existing JSX expression.
- "Cashfree" means Cashfree Payments (Cashfree Payment Gateway). Confirm the
  exact legal entity name shown in Cashfree's own terms before publishing it as a
  contracting party.

## Remaining items requiring owner/legal sign-off before production publication

- [ ] Exact legal entity name/address for YR NOVATECH and the grievance/contact
      officer details required under Indian consumer/e-commerce rules.
- [ ] Whether a GST invoice is required for the tax-inclusive ₹99 fee and, if
      so, its format and delivery method. Public copy currently says only that
      the fee is inclusive of applicable taxes.
- [ ] Links to Cashfree's Privacy Policy and Terms and the exact contracting
      entity shown in Cashfree's own terms must be verified before publishing
      them as legal links or a contracting party.
- [ ] Production deployment, live Cashfree configuration and payment-system
      enablement must be approved and completed in Phase 3 before the updated
      wording is relied on publicly.

## Resolved by owner decisions

- [x] ₹99 is inclusive of applicable taxes.
- [x] Refund before issuance is discretionary and case-by-case, not guaranteed.
- [x] No fixed refund review or bank-credit SLA; approved refunds are submitted
      through Cashfree and bank/issuer posting time varies.
- [x] No new profile-verification gate.
- [x] "Last updated" and version numbers updated to December 2026 / Version 4.0
      on the updated policy pages.
