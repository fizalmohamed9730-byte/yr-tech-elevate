import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeCheck, FileCheck2, QrCode, ShieldCheck } from "lucide-react";
import { Section, SectionHeading } from "@/components/Section";
import { CertificateVerification } from "@/components/certificate/CertificateVerification";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { COMPANY } from "@/lib/company";

interface VerifySearch {
  certificate?: string;
}

export const Route = createFileRoute("/verify")({
  head: () => ({
    meta: [
      { title: `Verify a Certificate | ${COMPANY.name}` },
      {
        name: "description",
        content:
          "Verify a YR NOVATECH internship certificate using its Certificate ID or QR code. Public verification does not require an account.",
      },
      { property: "og:title", content: `Verify a Certificate | ${COMPANY.name}` },
      {
        property: "og:description",
        content:
          "Independently confirm a YR NOVATECH internship certificate with its unique Certificate ID or QR code.",
      },
      { property: "og:url", content: "https://yrnovatech.in/verify" },
    ],
    links: [{ rel: "canonical", href: "https://yrnovatech.in/verify" }],
  }),
  validateSearch: (search: Record<string, unknown>): VerifySearch => ({
    certificate:
      typeof search.certificate === "string"
        ? search.certificate
        : typeof search.code === "string"
          ? search.code
          : undefined,
  }),
  component: VerifyCertificatePage,
});

const verificationHighlights = [
  {
    icon: QrCode,
    title: "Scan or enter a Certificate ID",
    description:
      "Scan the QR code printed on a certificate to fill in its Certificate ID automatically, or type the ID shown on the certificate.",
  },
  {
    icon: ShieldCheck,
    title: "No login required",
    description:
      "Anyone can check a certificate from the public verification page without creating an account or signing in.",
  },
  {
    icon: BadgeCheck,
    title: "Official record check",
    description: `Verified results come directly from ${COMPANY.name}'s issued certificate records.`,
  },
] as const;

function VerifyCertificatePage() {
  const search = Route.useSearch();
  const initialCode = typeof search.certificate === "string" ? search.certificate : "";

  return (
    <>
      <Section className="py-12 md:py-20">
        <SectionHeading
          asH1
          eyebrow="Certificate Verification"
          title="Verify a Certificate"
          description="Confirm whether a certificate is a genuine YR NOVATECH internship certificate and view its approved public details."
        />

        <CertificateVerification
          initialCode={initialCode}
          autoVerify={Boolean(initialCode.trim())}
        />

        <div className="max-w-4xl mx-auto mt-8 grid gap-3 sm:grid-cols-3">
          {verificationHighlights.map((item) => (
            <Card
              key={item.title}
              className="h-full p-4 border border-border bg-card/90 rounded-xl shadow-sm"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <item.icon className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                <span>{item.title}</span>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                {item.description}
              </p>
            </Card>
          ))}
        </div>
      </Section>

      <Section className="!pt-0">
        <Card className="max-w-3xl mx-auto p-6 md:p-8 border border-border bg-card shadow-sm rounded-2xl text-center">
          <div className="inline-flex items-center justify-center h-10 w-10 rounded-full bg-primary/10 text-primary mb-3">
            <FileCheck2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-xl md:text-2xl font-bold text-foreground">
            Need help verifying a certificate?
          </h2>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed max-w-xl mx-auto">
            Make sure the complete Certificate ID is entered exactly as printed. If you still need
            assistance, our team can help.
          </p>
          <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button
              asChild
              className="bg-gradient-primary text-primary-foreground w-full sm:w-auto"
            >
              <Link to="/contact">Contact Us</Link>
            </Button>
            <Button asChild variant="outline" className="border-border w-full sm:w-auto">
              <Link to="/internship">Explore the Internship</Link>
            </Button>
          </div>
        </Card>
      </Section>
    </>
  );
}
