# DRAFT — `src/routes/refund-policy.tsx` wording review

**Status:** owner decisions applied to the local `src/routes/refund-policy.tsx`
in Phase 2 (29 December 2026); not yet deployed to production. This file is
retained as the review record. See `README.md` for the confirmed rules, owner
decisions and remaining legal items. This is the most sensitive page: it must
match the actual payment/refund operation (Cashfree, manual review and refunds
through the Cashfree dashboard at launch) and should be approved by the owner
(ideally with legal review) before production publication.

## A. Meta + header

Current title/description (head):

> `Refund & Cancellation Policy | YR NOVATECH`
>
> "Refund and Cancellation Policy for YR NOVATECH - the internship program is
> completely free, no payments are collected, and no refunds apply."

Proposed:

- title: `Refund & Cancellation Policy | YR NOVATECH` (unchanged)
- description: "Refund and Cancellation Policy for YR NOVATECH - registration and
  participation are free; a ₹99 certificate fee applies only to students who
  register between 1 January 2027 and 31 December 2027, with clear refund rules
  for duplicate, erroneous or unused payments."
- og:description: "Registration and participation are free. A ₹99 certificate
  fee applies only to students registering between 1 January 2027 and
  31 December 2027. See how refunds work."
- Badge: `Last updated: [PUBLICATION DATE]` • `Version 4.0`

Current header subtitle:

> YR NOVATECH does not charge for its internship program, so no payments are
> collected and no refunds or cancellation charges apply.

Proposed:

> Registration and internship participation are always free. A one-time
> certificate fee of ₹99 applies only to students who register between
> 1 January 2027 and 31 December 2027. This policy explains that fee, when it is
> waived, and when a refund may apply.

## B. Quick summary highlights (4 cards)

| Current | Proposed title | Proposed description |
| --- | --- | --- |
| No Fees / "Registration, participation and certification are completely free." | **Free to Register** | "Registration and participation are always free. Most students also receive the certificate free." |
| No Payment / "No payment step, UPI ID or transaction reference is ever required." | **₹99 Only for 2027 Registrants** | "A one-time ₹99 certificate fee applies only to students who register between 1 Jan 2027 and 31 Dec 2027." |
| No Refunds Needed / "Because nothing is charged, there is nothing to refund." | **Coupons Waive It Fully** | "A valid 100% waiver coupon makes the fee ₹0. No payment order is created when it is applied." |
| Clear Answers / "Questions about this policy are always welcome by email or contact form." | **Clear Refund Rules** | "Duplicate, erroneous, or eligible unused payments are refunded through Cashfree to the original payment method." |

## C. Section 1 — Overview (replace paragraph)

> This Refund & Cancellation Policy explains how the {COMPANY.name} internship
> program is priced and how refunds work. Registration and internship
> participation are completely free. A one-time certificate fee of ₹99 (Indian
> Rupees Ninety-Nine) applies only to students who register between 1 January
> 2027 and 31 December 2027 (Indian Standard Time). Students who registered
> before 1 January 2027, and students who register on or after 1 January 2028,
> receive their certificate free of charge. Where a fee applies, it can be
> waived completely with a valid coupon issued by {COMPANY.name}. Payments, when
> due, are collected securely through Cashfree Payments; {COMPANY.name} does not
> receive or store your card, UPI or bank credentials.

## D. Section 2 — Pricing (replace the whole section)

> **Who pays the certificate fee**
>
> | Registration date (IST) | Certificate fee |
> | --- | --- |
> | Before 1 January 2027 | Free — no certificate fee |
> | 1 January 2027 to 31 December 2027 | ₹99 one-time, unless a valid 100% waiver coupon is applied |
> | On or after 1 January 2028 | Free — no certificate fee |
>
> The fee is charged at most once per certificate entitlement, after all
> required tasks for your selected duration have been approved. Once paid, it
> covers that certificate for its lifetime, including any re-issue after a
> revocation if the certificate is later cancelled by {COMPANY.name}. You will
> never be asked to pay a second time for the same certificate.
>
> If you apply a valid 100% waiver coupon, the payable amount becomes ₹0 and no
> payment order is created. The waiver is saved permanently against your
> internship. It is not affected if the coupon later expires, is disabled, or
> its usage limit is reached or reduced.
>
> Payment is accepted only through the Cashfree checkout opened from your
> account dashboard. {COMPANY.name} will never ask you to transfer money to a
> personal UPI ID or bank account, and will never ask for your OTP, UPI PIN,
> CVV, or card password. Any request for such a payment that claims to come from
> {COMPANY.name} is not authorised by us. The ₹99 fee is inclusive of
> applicable taxes; no separate GST invoice promise is currently published
> pending owner/legal confirmation of invoice requirements.

## E. Section 3 — Cancellation (replace section, and add a refund eligibility section before it or after it)

Proposed Cancellation section:

> You may stop participating at any time. There is no cancellation charge, and
> stopping before you pay the certificate fee leaves nothing owed. The
> certificate fee is for issuing the certificate; it is not a fee for applying
> or participating. Once a certificate has already been issued, cancelling
> participation does not create a refund by itself.

Proposed new section — **Refunds** (replaces the old "No refunds apply" idea):

> Refunds are processed to the original payment method through Cashfree
> Payments, the payment gateway used for the certificate fee. We do not make
> cash refunds or refunds to a different UPI ID, card or bank account. You can
> request a refund in these cases:
>
> 1. **Duplicate payment.** If more than one successful payment is confirmed for
>    the same certificate entitlement, the extra payment is refunded. Our
>    records show all successful payments for your entitlement, and duplicate
>    payments are flagged for manual review.
> 2. **Erroneous or unrecognised payment.** If an amount is debited but no
>    certificate payment order was successfully completed for your account
>    (for example, a failed checkout where money left your account), the bank or
>    payment gateway normally reverses it automatically. If it is not reversed,
>    contact us with the payment details and we will raise it with Cashfree.
> 3. **Paid before a certificate was issued.** If you paid the ₹99 certificate
>    fee and a certificate has not yet been issued to you, you may request a
>    refund before issuance. These requests are reviewed case-by-case at
>    {COMPANY.name}'s discretion; a refund before issuance is not guaranteed.
>    (Owner decision: discretionary pre-issuance review.)
>
> **When a refund is not due.** A payment is not refundable merely because you
> did not complete the internship tasks, received an unfavourable review or
> feedback, decided not to continue, or no longer want the certificate after it
> has been issued. If a certificate is revoked by {COMPANY.name} due to our own
> error, you are entitled to a free re-issue — not a reduced entitlement — and
> if you prefer a refund instead of re-issue before a replacement certificate
> has been issued, contact us.
>
> **How to request a refund.** Email {COMPANY.email} from your registered email
> address (or use the contact form) with: your full name, internship ID or
> certificate code, the order ID / payment reference, the amount, and the reason
> for the request. Do not send your card number, UPI PIN, OTP or password. We
> may ask for reasonable details to verify the payment.
>
> **Review and refund timelines.** {COMPANY.name} aims to review complete
> refund requests as soon as practicable. Approved refunds are submitted
> through Cashfree Payments. After Cashfree processes a refund, the amount is
> returned to the original payment method, and the time it takes to appear
> depends on your bank or card issuer. We do not promise a fixed review or
> credit timeline. Refunds are subject to the original payment's successful
> settlement with Cashfree. (Owner decision: reasonable time, no fixed SLA.)
> Duplicate and erroneous payments are reviewed manually and, once verified,
> refunded; no automatic refund is promised.

## F. Section 4 — Certificate Issuance (replace)

> Certificates are issued after all required tasks for the selected duration
> have been submitted and approved and the admin releases the certificate.
> Meeting the fee requirement does not replace task approval: for students who
> registered between 1 January 2027 and 31 December 2027, the certificate is
> issued only after the fee requirement is complete — either a verified ₹99
> Cashfree payment or a 100% waiver (a valid coupon or an existing free
> entitlement). The fee requirement is considered complete only after Cashfree
> confirms the payment to {COMPANY.name}'s server, not merely because you
> returned to the dashboard after checkout. Issuance is based on the
> completeness and quality of submitted work.

## G. Section 5 — Contact (replace lead-in)

> If you have any question about this policy, your certificate fee, a coupon, or
> a payment, or if you believe you have been asked for a payment outside the
> Cashfree checkout in your dashboard, contact us:

Keep the existing Contact Support Desk button and `mailto:{COMPANY.email}` link.

## Reviewer notes / decisions (resolved by owner, 29 December 2026)

- [x] The ₹99 fee is inclusive of applicable taxes.
- [x] Refund before issuance is discretionary and case-by-case, not guaranteed.
- [x] Refund review is in reasonable time with no fixed SLA; approved refunds
      are submitted through Cashfree and bank/issuer posting time varies.
- [x] Duplicate and erroneous payments are reviewed manually and refunded once
      verified; no automatic refund is promised.
- [x] The local page badge reads "Last updated: December 2026" / Version 4.0.
- [ ] Remaining before production publication: GST invoice requirement (if
      any), legal entity/grievance details, and verified Cashfree legal links.
      See `README.md`.
