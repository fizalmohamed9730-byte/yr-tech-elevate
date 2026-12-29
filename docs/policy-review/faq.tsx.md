# DRAFT — `src/routes/faq.tsx` wording review

**Status:** draft only; the live page is unchanged. See `README.md` for the
business rules and open items.

The FAQ page is the most visible "completely free" surface. The page also feeds
FAQ structured data / meta descriptions from the same entries, so both the
visible answer and the shared entry must be updated together.

## 1. Replace "Is registration free?" (Internship)

Current:

> **Is registration free?**
> Yes. Registration for the internship program is completely free, and there is
> no fee to apply, participate or receive your certificate. There are no payment
> steps and no hidden charges.

Proposed:

> **Is registration free?**
> Yes. Registration and internship participation are completely free. A
> certificate fee applies only in one case: students who register between
> 1 January 2027 and 31 December 2027 pay a one-time certificate fee of ₹99.
> Students who registered before 1 January 2027, and students who register from
> 1 January 2028 onward, receive their certificate free of charge.

## 2. Add a new Certificate entry after "Will I definitely receive a certificate?"

Proposed:

> **Is there a fee for the certificate?**
> Only for students who register between 1 January 2027 and 31 December 2027.
> For that group, a one-time certificate fee of ₹99 is payable after all
> required tasks for the selected duration are approved. Students who registered
> before 1 January 2027, and students who register from 1 January 2028 onward,
> never pay a certificate fee. Registration and participation are free for
> everyone.

> **How can I get the certificate fee waived?**
> YR NOVATECH may issue 100% waiver coupons. Enter a valid coupon code during
> registration or later in the Certificate tab of your dashboard. If the coupon
> is valid, your fee becomes ₹0 and no payment is created. Once applied, the
> waiver stays linked to your internship permanently — it is not affected if the
> coupon later expires, is disabled, or reaches its usage limit.

> **How do I pay the certificate fee?**
> If a fee is due, your Certificate tab shows the ₹99 amount and a secure
> Cashfree checkout button. Pay only from there. Your certificate unlocks
> automatically after Cashfree confirms the payment to our server. Do not send
> money to any personal UPI ID or account, and never share an OTP or UPI PIN.
> If you paid once, you will never be charged again for the same certificate,
> even if it has to be re-issued after a revocation.

## 3. Replace "How much does the internship cost?" (Internship)

Current:

> **How much does the internship cost?**
> Nothing. Registration, participation and certificate issuance are completely
> free. There are no processing fees, no payment steps and no hidden charges at
> any stage of the program.

Proposed:

> **How much does the internship cost?**
> Registration and participation are free for everyone. The certificate is also
> free for students who registered before 1 January 2027 or who register from
> 1 January 2028 onward. A one-time certificate fee of ₹99 applies only to
> students who register between 1 January 2027 and 31 December 2027, unless a
> valid 100% waiver coupon is applied. There are no other charges.

## 4. Check the page-level meta description / intro copy

Current meta description (`faq.tsx` head):

> Answers about YR NOVATECH software services, internships, domains, durations,
> task submissions, certificates and how to reach us.

This can stay unchanged. It makes no fee claim.

## Reviewer notes

- Keep the FAQ category as `"Certificates"` for the new fee/coupon/payment
  entries and `"Internship"` for registration cost.
- The FAQ search and category filters work on the `q`/`a` strings; no structural
  code change is needed beyond adding array entries.
- If the owner decides not to publish before 1 January 2027, schedule the page
  update together with enabling Cashfree production credentials.
