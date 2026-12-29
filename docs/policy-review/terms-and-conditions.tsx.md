# DRAFT — `src/routes/terms-and-conditions.tsx` wording review

**Status:** draft only; the live page is unchanged. See `README.md` for the
business rules and open items. Check the highlights cards at the top of the page
and the related-legal links in the footer while applying.

## A. Meta + header

Current meta description:

> Rules governing use of the YR NOVATECH website, internship program,
> submissions, and certificates.

Proposed:

> Rules governing use of the YR NOVATECH website, internship program,
> submissions, certificates, and the ₹99 certificate fee that applies only to
> students registering between 1 January 2027 and 31 December 2027.

Badge: `Last updated: [PUBLICATION DATE]` • `Version [NEXT]` (currently
"October 2026 / Version 3.0" or equivalent — increment when published).

## B. Highlights cards

Current "Free Program" card:

> **Free Program** — "No registration, participation or certificate fees at any
> stage."

Proposed:

> **Free to Register** — "Registration and participation are always free; the
> certificate is free too, except for a ₹99 fee for students who register
> between 1 Jan 2027 and 31 Dec 2027."

## C. Replace the "Fees" section (currently Section 10) entirely

Proposed heading: **Certificate Fee and Payments**

> **Registration and participation are free.** {COMPANY.name} does not charge
> any fee to register for the internship, to participate, to submit tasks, or
> to have your work reviewed.
>
> **Certificate fee for 2027 registrants.** A one-time certificate fee of ₹99
> applies only to students who register between 1 January 2027 and 31 December
> 2027 (Indian Standard Time). Students who registered before 1 January 2027,
> and students who register on or after 1 January 2028, are not charged a
> certificate fee. Where the fee applies, it becomes payable only after all
> required tasks for your selected duration have been approved, and it is
> charged at most once for your certificate entitlement. Once the fee is paid
> or waived, you will not be charged again for the same certificate, including
> any re-issue after the certificate is revoked.
>
> **Waiver coupons.** {COMPANY.name} may issue 100% waiver coupons at its
> discretion. A valid coupon entered in your account makes the certificate fee
> ₹0 and no payment order is created. Once a coupon is successfully applied to
> your internship, the waiver is saved permanently for that internship and is
> not revoked if the coupon later expires, is disabled, or its usage limit is
> reached or reduced. Coupons are personal to the account that redeems them,
> have no cash value, cannot be exchanged for cash, and cannot be transferred or
> resold. Coupons are void if obtained through fraud, error, or unauthorised
> access.
>
> **Payments.** When a fee is due, it is collected only through the Cashfree
> payment gateway (Cashfree Payments) opened from your account dashboard.
> Payment is treated as received only after Cashfree confirms a successful
> payment of the correct amount in Indian Rupees to {COMPANY.name}'s server.
> Returning to the website after checkout, or seeing a payment page or SMS, is
> not by itself proof of payment. {COMPANY.name} does not store your full card,
> UPI or bank credentials. You must not share your OTP, UPI PIN, CVV, or
> password with anyone. {COMPANY.name} will never ask you to transfer the
> certificate fee to a personal UPI ID, wallet or bank account, or to upload a
> payment screenshot as proof of payment; any such request is not authorised by
> us.
>
> **Certificate approval is separate from payment.** Paying the certificate fee
> (or holding a waiver) does not guarantee a certificate. A certificate is
> issued only when all required tasks for the selected duration have been
> approved and the admin releases it. Certificate eligibility is based on the
> completeness and quality of your submitted work.
>
> **Refunds and cancellations.** Refunds, duplicate payments and cancellation
> are governed by the Refund & Cancellation Policy on this website. [LEGAL
> REVIEW: after the Refund Policy draft is approved, confirm whether this
> sentence is enough or the key refund rules should be summarised here too.]

## D. Check other sections that mention free/payment/certificate

- **Section 8 — Certificate Eligibility**: wording is about task approval. Add
  one sentence at the end:
  > For students covered by the certificate fee, approval of tasks does not
  > remove the fee requirement described in the "Certificate Fee and Payments"
  > section; only a verified payment or a valid waiver completes it.
- **Section 9 — Certificate Issuance**: after "Issued certificates may be
  revoked…", add:
  > If a certificate is revoked and later re-issued, a student who has already
  > paid the certificate fee or received a waiver is not charged again for that
  > re-issue.
- **Highlights/hero** and any other line on this page that says there is no
  certificate fee at any stage or that interns are never asked to make a
  payment must be found in the same change (grep the file for
  `free`, `fee`, `payment`, `charge`). Do not leave contradictory statements.

## E. Other clauses to flag for legal review (not drafted here)

- [ ] Terms of use currently do not name Cashfree as a third-party payment
      processor — confirm whether the approved Privacy Policy's third-party list
      is enough or Terms needs its own sub-processor reference.
- [ ] Grievance officer / consumer complaints clause: confirm whether Indian
      e-commerce rules require named grievance officer details once a paid
      service exists.
- [ ] Tax invoice / GST wording if applicable.
- [ ] Confirm the exact legal entity name displayed in
      `COMPANY.name` is the entity that contracts with students and with
      Cashfree.
