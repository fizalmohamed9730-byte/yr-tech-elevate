# DRAFT — `src/routes/privacy-policy.tsx` wording review

**Status:** draft only; the live page is unchanged. See `README.md` for the
business rules and open items. This draft assumes Cashfree Payments is the
payment gateway (checkout opens from the student dashboard; webhooks are
verified server-side). Legal review should confirm Indian data-protection
wording and the Cashfree privacy-policy link before publishing.

## A. Header / version

- Badge: `Last updated: [PUBLICATION DATE]` • `Version 3.0` (from September 2026
  / Version 2.0) — update only when published.
- Meta description (optional change): add "and how payment data is handled"
  only if approved; otherwise leave as is.

## B. Section 2 — Information We Collect

### 2.1 Information You Provide — add these bullets at the end of the list

> - Certificate fee waiver coupon codes you enter (and whether a coupon was
>   applied to your internship)
> - Information you send us about a payment or refund request (for example,
>   order ID, payment reference, or amount), when you contact support

### Add a new subsection after 2.1: "2.2 Payment and Certificate Fee Information"

Renumber the current "2.2 Automatically Collected Information" to 2.3 and
update any cross-references in the page.

Proposed text:

> When a certificate fee applies (only to students who register between
> 1 January 2027 and 31 December 2027) and you choose to pay, checkout is
> provided by Cashfree Payments. We do not collect or store your full card
> number, UPI PIN, CVV, bank password or similar payment credentials. Cashfree
> processes your payment instrument details under its own privacy policy.
>
> We create and keep records needed to operate the certificate fee correctly:
>
> - an entitlement record for your internship showing whether the certificate
>   is free, waived by coupon, or carries a ₹99 fee, and whether it has been
>   paid;
> - the coupon code applied to your internship, when it was redeemed, and the
>   amount waived;
> - a merchant order reference, Cashfree order ID, payment session reference,
>   payment status, amount, currency, payment reference, and timestamps;
> - signature-verified payment notifications from Cashfree, including delivery
>   identifiers, event type, payment status, amount, and processing outcome;
> - details of any refund or duplicate-payment review, including information
>   you send us when requesting a refund.
>
> We share limited details with Cashfree to create and process a certificate
> payment order: your name, email address, phone number (if available), a
> customer identifier derived from your account, and the order ID and amount.
> Cashfree sends us payment status, order/payment identifiers, amount, currency,
> and limited payment details needed to verify and reconcile the payment.

### Current 2.2 (now 2.3) Automatically Collected Information

Keep the existing list. Optionally add one bullet:

> - Security and payment-event logs generated when Cashfree sends signed
>   payment notifications to our server

### Cookies section (Section 5)

Add a bullet after "Essential cookies":

> - **Payment checkout:** When you open a certificate payment checkout, the
>   Cashfree checkout page or script may use its own cookies or similar
>   technologies to process your payment and prevent fraud, governed by
>   Cashfree's privacy policy.

## C. Section 3 — How We Use Your Information

Add these bullets to the existing list:

> - **Certificate fee and entitlements:** Determining whether the certificate
>   fee applies to your registration date, recording coupon waivers, creating
>   payment orders, settling entitlements only after a verified Cashfree payment
>   confirmation, and unlocking certificate issuance when the fee requirement is
>   complete.
> - **Payments, refunds and fraud prevention:** Verifying payment confirmations,
>   detecting duplicate or erroneous payments, preventing misuse of coupons or
>   payment flows, and processing approved refunds through Cashfree.
> - **Accounting and dispute handling:** Keeping payment, waiver and refund
>   records as required for accounting, tax or legal obligations and to resolve
>   payment disputes.

## D. Section 4 — Data Storage and Security

After the existing bullet list, add:

> Certificate fee and payment records (entitlements, coupons and redemptions,
> payment orders, and webhook event logs) are stored in Supabase with
> access-control policies that deny direct client access; students can read
> only their own certificate-fee status through controlled server functions,
> and payment settlement is written only by our server after verifying
> Cashfree's webhook signature. Cashfree's secret key is held only in server
> environment configuration and is never sent to the browser.

[LEGAL REVIEW: keep the existing "no method is 100% secure" paragraph; do not
claim PCI-DSS certification ourselves unless that is separately verified]

## E. Section 6 — Third-Party Services

Add a Cashfree bullet after Supabase / Google AdSense / Vercel:

> - **Cashfree Payments (Cashfree Payment Gateway):** Payment processing for the
>   ₹99 certificate fee, including checkout, payment confirmation, and refunds.
>   Cashfree receives the payment information needed to process your payment
>   and the limited order details described in Section 2.2.

Update the follow-up sentence:

> Each of these services has its own privacy policy governing how it handles
> data. We recommend reviewing their policies for full details. [Verify the
> current Cashfree privacy-policy URL and, if approved, link the name
> "Cashfree Payments" to it.]

## F. Section 7 — Your Rights

Update the Deletion bullet:

> - **Deletion:** You can request deletion of your account and associated data
>   by contacting us at {COMPANY.email}. Records that we are required or
>   entitled to keep for payment, coupon, refund, accounting, fraud-prevention
>   or legal purposes are retained as described in Section 8, and any account
>   with certificate payment or coupon records cannot be removed while those
>   records must be kept.

## G. Section 8 — Data Retention

Replace the second half of the paragraph (from "If you request account
deletion…"):

> If you request account deletion, we will remove your account and other
> eligible personal data within 30 days, though we may retain certain
> anonymized records for legitimate business purposes. Certificate fee records
> — including entitlements, coupon redemptions, payment orders, verified webhook
> events and refund records — are financial records and are retained even if
> you delete your account or internship, for as long as needed for accounting,
> tax, fraud-prevention, dispute-resolution and legal-compliance purposes, and
> to prevent duplicate charges for the same certificate. Access to these
> records is limited to authorised administrators through controlled server
> functions.

## Reviewer notes / decisions needed

- [ ] Renumber "Automatically Collected Information" from 2.2 to 2.3 and check
      any other references to section numbers on the page.
- [ ] Confirm the exact legal entity name, privacy contact and escalation
      contact for Cashfree as a data processor, and add links to Cashfree's
      Privacy Policy and Terms once verified.
- [ ] Confirm whether a cross-border data transfer disclosure is needed for
      Cashfree and Supabase processing; legal review.
- [ ] The current "Last updated: September 2026 • Version 2.0" must be updated
      only when the approved wording is actually published.
- [ ] Do not publish this page before the payment feature is live for students
      (or until the owner decides to pre-announce); it describes live payment
      processing.
