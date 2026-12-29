# DRAFT — `src/routes/about.tsx` wording review

**Status:** draft only; the live page is unchanged. See `README.md` for the
business rules and open items. This is a lighter editorial page: only a few
lines need to change, plus a short, plain note so students are not misled by
other pages.

## A. Replace the Refund & Cancellation Policy card description (in `legalCards`)

Current:

> **Refund & Cancellation Policy**
> The internship is free — no payments are collected, so no fees are charged and
> no refunds apply.

Proposed:

> **Refund & Cancellation Policy**
> Registration and participation are free. A ₹99 certificate fee applies only
> to students who register between 1 January 2027 and 31 December 2027. Read
> how coupons, payments and refunds work.

## B. Optional line for the "Business Information" card

Add a short sentence below the official email row (or as a muted paragraph
under the business information list):

> Registration and internship participation are free. A one-time ₹99
> certificate fee applies only to students who register between 1 January 2027
> and 31 December 2027 (IST); students who register before 2027 or from 2028
> onward, and students with a valid 100% waiver coupon, pay nothing.

[OWNER REVIEW: optional. If preferred, this note may live only on `/internship`,
`/faq`, `/terms-and-conditions` and `/refund-policy`; do not publish a fee note
on the homepage as part of this draft.]

## C. Lines that can stay as they are

- "Receive feedback and approval on your tasks." — accurate.
- "Earn a verifiable certificate on successful completion." — accurate (the
  certificate stage is subject to the approved fee rule, and the sentence does
  not promise "free").
- Policies section intro: "Key policies that govern the use of our website,
  services, and internship program." — accurate.

## D. Check before applying

- Grep `about.tsx` for `free`, `fee`, `payment`, `refund` at the time of the
  change; there are currently no other fee claims on this page.
- If the footer (shared component) contains "completely free" wording, it is
  outside this draft and must be reviewed separately before launch.
