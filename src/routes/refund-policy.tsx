import { createFileRoute, Link } from "@tanstack/react-router";
import { Section } from "@/components/Section";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { COMPANY } from "@/lib/company";
import { ShieldCheck, CheckCircle2, HelpCircle, FileCheck2, ArrowRight, Mail } from "lucide-react";

export const Route = createFileRoute("/refund-policy")({
  head: () => ({
    meta: [
      { title: `Refund & Cancellation Policy | ${COMPANY.name}` },
      {
        name: "description",
        content:
          "Refund and Cancellation Policy for YR NOVATECH — registration and participation are free; a ₹99 certificate fee applies only to students who register between 1 January 2027 and 31 December 2027.",
      },
      { property: "og:title", content: `Refund Policy — ${COMPANY.name}` },
      {
        property: "og:description",
        content:
          "Registration and participation are free. A ₹99 certificate fee applies only to students registering between 1 January 2027 and 31 December 2027. See how coupons, payments and refunds work.",
      },
      { property: "og:url", content: "https://yrnovatech.in/refund-policy" },
    ],
    links: [{ rel: "canonical", href: "https://yrnovatech.in/refund-policy" }],
  }),
  component: RefundPolicy,
});

function RefundPolicy() {
  const highlights = [
    {
      icon: ShieldCheck,
      title: "Free to Register",
      desc: "Registration and internship participation are always free.",
    },
    {
      icon: CheckCircle2,
      title: "₹99 for 2027 Registrants",
      desc: "A one-time ₹99 certificate fee applies only to students who register between 1 January 2027 and 31 December 2027 (IST).",
    },
    {
      icon: FileCheck2,
      title: "Coupons Waive It Fully",
      desc: "A valid 100% waiver coupon reduces the fee to ₹0. No payment order is created when it is applied.",
    },
    {
      icon: HelpCircle,
      title: "Manual Refund Review",
      desc: "Refund requests are reviewed manually, and approved refunds are processed through Cashfree to the original payment method.",
    },
  ];

  return (
    <Section className="py-12 md:py-20">
      {/* Header Banner */}
      <div className="max-w-4xl mx-auto text-center mb-12">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-accent/80 border border-border text-xs font-semibold uppercase tracking-wider text-accent-foreground mb-4">
          <FileCheck2 className="h-3.5 w-3.5 text-primary" />
          <span>Legal &amp; Compliance</span>
        </div>
        <h1 className="text-3xl md:text-5xl font-bold tracking-tight mb-4 text-foreground">
          Refund &amp; Cancellation Policy
        </h1>
        <p className="text-base md:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          Registration and internship participation are free. A one-time ₹99 certificate fee applies
          only to students who register between 1 January 2027 and 31 December 2027. This policy
          explains that fee, when it is waived, and when a refund may apply.
        </p>
        <div className="mt-4 flex items-center justify-center gap-3 text-xs text-muted-foreground">
          <Badge variant="outline" className="text-xs font-normal border-border">
            Last updated: December 2026
          </Badge>
          <span>•</span>
          <span>Version 4.0</span>
        </div>
      </div>

      {/* Quick Summary Highlights */}
      <div className="max-w-4xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-14">
        {highlights.map((h) => (
          <Card
            key={h.title}
            className="p-4 border border-border bg-card/60 backdrop-blur-sm rounded-xl"
          >
            <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-3">
              <h.icon className="h-4 w-4" />
            </div>
            <h4 className="text-sm font-semibold text-foreground mb-1">{h.title}</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">{h.desc}</p>
          </Card>
        ))}
      </div>

      {/* Main Document Body */}
      <div className="max-w-4xl mx-auto">
        <Card className="p-6 md:p-10 border border-border bg-card/90 shadow-sm rounded-2xl space-y-10">
          {/* Section 1 */}
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-bold">
                1
              </span>
              Overview
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              This Refund &amp; Cancellation Policy explains how the {COMPANY.name} internship
              program is priced and how refunds work. Registration and internship participation are
              completely free. A one-time certificate fee of ₹99 (Indian Rupees Ninety-Nine),
              inclusive of applicable taxes, applies only to students who register between 1 January
              2027 and 31 December 2027 (Indian Standard Time). Students who registered before 1
              January 2027, and students who register on or after 1 January 2028, receive their
              certificate free of charge.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Where a certificate fee applies, it can be waived completely with a valid 100% coupon
              issued by {COMPANY.name}. Payments, when due, are collected securely through Cashfree
              Payments. {COMPANY.name} does not receive or store your full card, UPI or bank
              credentials.
            </p>
          </section>

          <hr className="border-border" />

          {/* Section 2 */}
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-bold">
                2
              </span>
              Certificate Fee and Coupons
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The certificate fee is determined by the registration date in Indian Standard Time:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-sm text-muted-foreground">
              <li>Registered before 1 January 2027: no certificate fee.</li>
              <li>
                Registered between 1 January 2027 and 31 December 2027: a one-time ₹99 certificate
                fee, inclusive of applicable taxes, unless a valid 100% waiver coupon is applied.
              </li>
              <li>Registered on or after 1 January 2028: no certificate fee.</li>
            </ul>
            <p className="text-sm text-muted-foreground leading-relaxed">
              The fee becomes payable only after all required tasks for your selected duration have
              been approved. It is charged at most once per certificate entitlement and covers that
              certificate for its lifetime, including any re-issue after a revocation if the
              certificate is later cancelled by {COMPANY.name}. You will not be asked to pay a
              second time for the same certificate.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              A valid 100% waiver coupon makes the certificate fee ₹0 and no payment order is
              created. Once a coupon is successfully applied to your internship, the waiver is saved
              permanently for that internship. It is not affected if the coupon later expires, is
              disabled, or its usage limit is reached or reduced.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Payment is accepted only through the Cashfree checkout opened from your account
              dashboard. {COMPANY.name} will never ask you to transfer money to a personal UPI ID or
              bank account, and will never ask for your OTP, UPI PIN, CVV or card password. Any
              request for such a payment that claims to come from {COMPANY.name} is not authorised
              by us.
            </p>
          </section>

          <hr className="border-border" />

          {/* Section 3 */}
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-bold">
                3
              </span>
              Cancellation
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              You may stop participating at any time. There is no cancellation charge, and stopping
              before you pay the certificate fee leaves nothing owed. The certificate fee is for
              issuing the certificate and is not a fee for applying or participating. Once a
              certificate has been issued, cancelling participation does not by itself create a
              refund or cancellation charge.
            </p>
          </section>

          <hr className="border-border" />

          {/* Section 4 */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-bold">
                4
              </span>
              Refunds
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Refund requests are reviewed manually. Approved refunds are processed through Cashfree
              Payments to the original payment method; we do not make cash refunds or refunds to a
              different UPI ID, card or bank account.
            </p>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Duplicate payments</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                If more than one successful payment is confirmed for the same certificate
                entitlement, the extra payment is flagged for manual review and, once verified, is
                refunded.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Erroneous or unrecognised payments
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                If an amount was debited but no successful certificate payment was recorded for your
                account, contact us with the payment details. We will check the status with Cashfree
                and, if the payment is verified as an erroneous or unrecognised certificate payment,
                process an approved refund. A failed checkout may also be reversed automatically by
                your bank or payment provider.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Paid before a certificate was issued
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                If you paid the ₹99 certificate fee and a certificate has not yet been issued to
                you, you may request a refund before issuance. These requests are reviewed
                case-by-case at {COMPANY.name}'s discretion; a refund before issuance is not
                guaranteed.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">When a refund is not due</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Except for duplicate or verified erroneous payments, a certificate fee is not
                refundable merely because you did not complete the internship tasks, received
                unfavourable review or feedback, decided not to continue, or no longer want the
                certificate after it has been issued. If {COMPANY.name} revokes a certificate
                because of our own error, you remain entitled to a free re-issue; you will not be
                charged again for that certificate.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">How to request a refund</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Email{" "}
                <a
                  href={`mailto:${COMPANY.email}`}
                  className="text-primary hover:underline font-medium"
                >
                  {COMPANY.email}
                </a>{" "}
                from your registered email address, or use our contact page, with your full name,
                internship ID or certificate code, order ID or payment reference, amount, and the
                reason for the request. Do not send your card number, UPI PIN, OTP or password. We
                may ask for reasonable details to verify the payment.
              </p>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground">Review and refund timelines</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {COMPANY.name} aims to review complete refund requests as soon as practicable.
                Approved refunds are submitted through Cashfree Payments. After Cashfree processes a
                refund, the amount is returned to the original payment method, and the time it takes
                to appear depends on your bank or card issuer. We do not promise a fixed review or
                credit timeline. Refunds are subject to the original payment's successful settlement
                with Cashfree.
              </p>
            </div>
          </section>

          <hr className="border-border" />

          {/* Section 5 */}
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-bold">
                5
              </span>
              Certificate Issuance
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Certificates are issued only after all required tasks for the selected duration have
              been submitted and approved and an admin releases the certificate. Meeting the fee
              requirement does not replace task approval. For students who registered between 1
              January 2027 and 31 December 2027, the certificate is issued only after the fee
              requirement is complete: either a verified ₹99 Cashfree payment or a valid 100% waiver
              (such as a coupon or an existing free entitlement). Payment is treated as complete
              only after Cashfree confirms it to {COMPANY.name}'s server, not merely because you
              returned to the dashboard after checkout.
            </p>
          </section>

          <hr className="border-border" />

          {/* Section 6 */}
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-foreground flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary text-xs font-bold">
                6
              </span>
              Contact Information
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              If you have any question about this policy, your certificate fee, a coupon or a
              payment, or if you believe you have been asked for a payment outside the Cashfree
              checkout in your dashboard, contact us:
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Link
                to="/contact"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-primary-foreground font-medium text-sm hover:opacity-90 transition-opacity"
              >
                <HelpCircle className="h-4 w-4" />
                Contact Support Desk
              </Link>
              <a
                href={`mailto:${COMPANY.email}`}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-border bg-card hover:bg-accent text-foreground font-medium text-sm transition-colors"
              >
                <Mail className="h-4 w-4 text-primary" />
                {COMPANY.email}
              </a>
            </div>

            <div className="pt-6 border-t border-border flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>Related documentation:</span>
              <div className="flex items-center gap-4">
                <Link
                  to="/terms-and-conditions"
                  className="text-primary hover:underline flex items-center gap-1"
                >
                  Terms &amp; Conditions <ArrowRight className="h-3 w-3" />
                </Link>
                <Link
                  to="/privacy-policy"
                  className="text-primary hover:underline flex items-center gap-1"
                >
                  Privacy Policy <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </section>
        </Card>
      </div>
    </Section>
  );
}
