# Policy wording drafts — CERTIFICATE FEE (2027 COHORT)

**STATUS: DRAFT FOR REVIEW ONLY. NONE OF THIS IS PUBLISHED.**
No file under `src/routes/` has been edited for policy wording. These drafts are
reference text for the owner/legal reviewer to approve, edit and then paste into
the real pages in a separate approved change.

Prepared: 26 December 2026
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

## Files in this folder (one per public page)

| Draft file | Real page (not modified) |
| --- | --- |
| `faq.tsx.md` | `src/routes/faq.tsx` |
| `refund-policy.tsx.md` | `src/routes/refund-policy.tsx` |
| `terms-and-conditions.tsx.md` | `src/routes/terms-and-conditions.tsx` |
| `about.tsx.md` | `src/routes/about.tsx` |
| `internship.tsx.md` | `src/routes/internship.tsx` |
| `privacy-policy.tsx.md` | `src/routes/privacy-policy.tsx` |

Each file lists the exact current wording to replace, the proposed replacement,
and reviewer questions.

## Editorial conventions used in the drafts

- `{COMPANY.name}` and `{COMPANY.email}` are placeholders for the existing
  constants already imported by those pages.
- Proposed text is plain prose. When pasting into TSX, escape apostrophes in JSX
  text if needed and wrap the organization name in the existing JSX expression.
- "Cashfree" means Cashfree Payments (Cashfree Payment Gateway). Confirm the
  exact legal entity name shown in Cashfree's own terms before publishing it as a
  contracting party.

## Open items requiring owner/legal sign-off before publishing

- [ ] Exact legal entity name/address for YR NOVATECH and the grievance/contact
      officer details required under Indian consumer/e-commerce rules.
- [ ] Whether ₹99 is inclusive of applicable taxes, and whether a GST invoice
      must be issued.
- [ ] Refund approval authority and service level (draft proposes 7 business days
      for approval and 5–10 business days for crediting after Cashfree processes
      the refund; bank timelines can vary).
- [ ] Confirmed policy for a student who pays ₹99 but never completes the tasks
      (see `refund-policy.tsx.md`).
- [ ] Links to Cashfree's Privacy Policy and Terms must be verified before
      publishing.
- [ ] The public pages must not be switched to this wording before 1 January
      2027 unless the owner decides to announce the upcoming fee earlier, and the
      live payment system / Cashfree production configuration must be enabled
      first. **Until then, the existing "completely free" wording stays live.**
- [ ] Final "Last updated" date, version numbers, and whether Google AdSense
      consent wording needs an accompanying update.
