# DRAFT — `src/routes/internship.tsx` wording review

**Status:** draft only; the live page is unchanged. See `README.md` for the
business rules and open items.

This page has the most "completely free" claims, including metadata, FAQ entries
(which are also mirrored into FAQPage JSON-LD from the same `internshipFaqs`
array), a process step, and the "Free certification process" card. All of them
must be updated together so the page does not contradict itself.

## A. Head metadata

Current `description`:

> A detailed guide to the YR NOVATECH online project-based internship: 6
> engineering domains, 1/2/3-month durations, how tasks are submitted and
> approved, and public certificate verification. The program is completely
> free.

Proposed:

> A detailed guide to the YR NOVATECH online project-based internship: 6
> engineering domains, 1/2/3-month durations, how tasks are submitted and
> approved, public certificate verification, and the certificate fee rules.
> Registration and participation are free.

Current `og:description`:

> How the YR NOVATECH internship works: domains, durations, task submissions,
> admin review, certificate issuance and verification — all completely free.

Proposed:

> How the YR NOVATECH internship works: domains, durations, task submissions,
> admin review, certificate issuance and verification. Registration and
> participation are free.

## B. `internshipFaqs` entry "How much does the internship cost?" (also feeds JSON-LD)

Current:

> **How much does the internship cost?**
> Registration, participation and certificate issuance are completely free.
> There are no payment steps, no processing fees and no hidden charges at any
> stage of the program.

Proposed:

> **How much does the internship cost?**
> Registration and participation are completely free. The certificate is also
> free for students who registered before 1 January 2027, and for students who
> register from 1 January 2028 onward. A one-time certificate fee of ₹99 applies
> only to students who register between 1 January 2027 and 31 December 2027,
> unless a valid 100% waiver coupon is applied. With a valid coupon the fee is
> ₹0 and no payment is created. There are no other charges.

Add two more entries to the same array (so they also appear in the FAQ JSON-LD):

> **Can the certificate fee be waived?**
> Yes. YR NOVATECH may issue 100% waiver coupons. Enter the coupon during
> registration or later in the Certificate tab of your dashboard. Once applied,
> the waiver stays on your internship permanently — it is not affected if the
> coupon later expires, is disabled or reaches its usage limit, and you will not
> be charged again for the same certificate even if it has to be re-issued.

> **How do I pay the certificate fee?**
> If the ₹99 fee applies to you and no coupon is applied, your Certificate tab
> shows a secure Cashfree checkout once all required tasks are approved. Your
> certificate unlocks automatically only after Cashfree confirms the payment to
> our server. We will never ask you to pay to a personal UPI ID or bank account,
> or to share an OTP or UPI PIN.

## C. Certificate process step 4 ("Admin reviews and releases")

Current `desc` (in the certificate steps array):

> Once every required task is approved, the admin reviews your record and
> releases your certificate. There is no fee at any stage.

Proposed:

> Once every required task is approved, the admin reviews your record and
> releases your certificate. For students who registered in 2027, the ₹99
> certificate fee must be paid or waived first; everyone else pays nothing.

Also update the `SectionHeading` description for "How the Certificate Works":

Current:

> Certificates are issued only after your work is approved — then verified
> once, usable forever.

Proposed:

> Certificates are issued only after your work is approved and, for 2027
> registrations, the ₹99 fee is paid or waived — then verified once, usable
> forever.

## D. Replace the "Free certification process" card (lines ~997–1056)

Current title: **Free certification process**

Proposed title: **Certificate fee and process**

Replace the three-row price summary:

| Current row | Proposed row |
| --- | --- |
| Registration & participation — **Free** | Registration & participation — **Free** |
| Certificate issuance — **Free** | Certificate — **Free** for registrations before 1 Jan 2027 or from 1 Jan 2028; **₹99 one-time** for registrations from 1 Jan 2027 to 31 Dec 2027 |
| Hidden charges — **None** | Coupon waiver — **100% waiver (₹0)** with a valid admin-issued coupon; no payment order is created |
| (new row) | Hidden charges — **None** |

Replace the ordered list:

1. Complete every required task for your selected duration and get each one
   approved.
2. Once all required tasks are approved, the admin reviews your record. If the
   ₹99 fee applies to you, pay securely through Cashfree from your Certificate
   tab — or apply a valid 100% waiver coupon first.
3. Download your certificate with a unique, publicly verifiable code once the
   admin releases it. Paid once? You will never be charged again for the same
   certificate, including a re-issue after revocation.

Keep the Privacy Policy sentence at the bottom of the card. (The Privacy Policy
draft covers the payment data that Cashfree processes.)

## E. Other "free" lines on the page to inspect in the same change

- Feature card: **"100% Free Registration — No upfront fees to apply or work on
  the structured curriculum."** — still true. Optionally add: "A one-time ₹99
  certificate fee applies only to students registering between 1 Jan 2027 and
  31 Dec 2027." Do not label the whole program "100% free" without the
  certificate qualification once the fee is live.
- Application process section description (line ~1248): "Five steps from signup
  to your first task. Registration, participation and certification are
  completely free." → change last sentence to "Registration and participation
  are completely free; certificate fee rules are explained above."
- Page-level title `"Internship Program: Domains, Tasks & Certificate | YR
  NOVATECH"` can stay unchanged.
- Re-grep `internship.tsx` for `free`, `fee`, `payment`, `certificate` before
  applying; the line list above was taken from the 26 Dec 2026 source.

## Reviewer notes

- The FAQ array comment says it is mirrored in JSON-LD; editing
  `internshipFaqs` updates both. Verify the JSON-LD script renders the new
  entries after build.
- Pricing copy must match `/refund-policy` and `/terms-and-conditions` drafts
  word-for-word on the fee trigger dates (1 Jan 2027 to 31 Dec 2027, IST).
