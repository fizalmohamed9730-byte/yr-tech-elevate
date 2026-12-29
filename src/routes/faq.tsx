import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useMemo } from "react";
import { Section } from "@/components/Section";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { COMPANY } from "@/lib/company";
import { AdSlot } from "@/components/AdSlot";
import { AD_SLOTS } from "@/lib/ads";
import {
  HelpCircle,
  Mail,
  Search,
  MessageSquare,
  Sparkles,
  ChevronDown,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";

export const Route = createFileRoute("/faq")({
  head: () => ({
    meta: [
      { title: `Frequently Asked Questions | ${COMPANY.name}` },
      {
        name: "description",
        content:
          "Answers about YR NOVATECH software services, internships, domains, durations, task submissions, certificates and how to reach us.",
      },
      { property: "og:title", content: `FAQ — ${COMPANY.name}` },
      {
        property: "og:description",
        content:
          "Straight answers about YR NOVATECH's software services, internship program and certificates.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://yrnovatech.in/faq" },
    ],
    links: [{ rel: "canonical", href: "https://yrnovatech.in/faq" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }),
      },
    ],
  }),
  component: Faq,
});

type FAQCategory = "All" | "Internship" | "Certificates" | "Services" | "General";

interface FAQItem {
  q: string;
  a: string;
  category: "Internship" | "Certificates" | "Services" | "General";
  link?: { to: "/refund-policy" | "/services" | "/internship" | "/projects" | "/resources" | "/careers" | "/contact" | "/privacy-policy" | "/about"; label: string };
}

const faqs: FAQItem[] = [
  {
    q: "What is YR NOVATECH?",
    a: "YR NOVATECH is a registered MSME software development and technology company. We build custom software, web and mobile applications, and AI-powered solutions, alongside running structured, project-based internship programs for students and aspiring engineers.",
    category: "General",
  },
  {
    q: "Is the internship a job?",
    a: "No. Our internship program is a project-based learning experience, not employment. Participating interns are not employees of YR NOVATECH, and the program does not guarantee employment, placement, or any specific career outcome.",
    category: "Internship",
  },
  {
    q: "Which internship domains are available?",
    a: "Internship domains are Full Stack Development, UI/UX Design, Python Programming, C++ Programming, Cyber Security, and Artificial Intelligence & Machine Learning. You choose your preferred domain at registration.",
    category: "Internship",
    link: { to: "/internship", label: "See the domains in detail" },
  },
  {
    q: "What are the internship durations?",
    a: "You can select a duration of 1 month, 2 months, or 3 months at the time of registration, based on your academic calendar and schedule.",
    category: "Internship",
  },
  {
    q: "Is registration free?",
    a: "Yes. Registration and internship participation are completely free. A certificate fee applies only in one case: students who register between 1 January 2027 and 31 December 2027 pay a one-time ₹99 certificate fee after all required tasks are approved. Students who registered before 1 January 2027, and students who register from 1 January 2028 onward, receive their certificate free of charge.",
    category: "Internship",
  },
  {
    q: "How does the internship program work?",
    a: "The program follows 7 clear steps: register and pick a domain, receive your offer letter on approval, share your internship announcement, complete project tasks, submit your work for review, receive feedback and approval, and earn a verifiable certificate on successful completion.",
    category: "Internship",
  },
  {
    q: "Will I definitely receive a certificate?",
    a: "Certificates are issued to interns who complete all required tasks for their selected duration and receive approval for those tasks. Issuance is based on the completeness and quality of your submitted work.",
    category: "Certificates",
  },
  {
    q: "Is there a fee for the certificate?",
    a: "Only for students who register between 1 January 2027 and 31 December 2027 (IST). For that group, a one-time certificate fee of ₹99, inclusive of applicable taxes, is payable after all required tasks for the selected duration are approved. Students who registered before 1 January 2027, and students who register from 1 January 2028 onward, never pay a certificate fee. Registration and participation are free for everyone.",
    category: "Certificates",
    link: { to: "/refund-policy", label: "Read the refund policy" },
  },
  {
    q: "Can the certificate fee be waived?",
    a: "Yes. YR NOVATECH may issue 100% waiver coupons. Enter a valid coupon code during registration or later in the Certificate tab of your dashboard. If the coupon is valid, your fee becomes ₹0 and no payment order is created. Once applied, the waiver stays linked to your internship permanently and is not affected if the coupon later expires, is disabled or reaches its usage limit.",
    category: "Certificates",
  },
  {
    q: "How do I pay the certificate fee?",
    a: "If a fee is due, your Certificate tab shows the ₹99 amount and a secure Cashfree checkout button once all required tasks are approved. Pay only from there. Your certificate unlocks automatically only after Cashfree confirms the payment to our server. Do not send money to any personal UPI ID or bank account, and never share an OTP or UPI PIN. If you paid once, you will not be charged again for the same certificate, including a re-issue after revocation.",
    category: "Certificates",
  },
  {
    q: "What is the refund policy for the certificate fee?",
    a: "Duplicate payments and verified erroneous payments are reviewed for refund. If you paid the ₹99 fee and a certificate has not yet been issued, you may request a refund before issuance; those requests are reviewed case-by-case at YR NOVATECH's discretion and are not guaranteed. Approved refunds are processed through Cashfree to the original payment method. See the Refund & Cancellation Policy for full details.",
    category: "Certificates",
    link: { to: "/refund-policy", label: "Read the refund policy" },
  },
  {
    q: "How are tasks submitted and reviewed?",
    a: "After registration, you receive project tasks inside your account dashboard. You submit your completed work (for example, a GitHub repository, project link, or other required deliverable) from the dashboard. Our team reviews submissions and either approves them or returns them with feedback for revision.",
    category: "Internship",
  },
  {
    q: "Are certificates verifiable?",
    a: "Yes. Issued certificates include a unique verification code, and certificates can be checked publicly anytime using the Internship Verification tool on our website.",
    category: "Certificates",
  },
  {
    q: "How much does the internship cost?",
    a: "Registration and participation are free for everyone. The certificate is also free for students who registered before 1 January 2027 or who register from 1 January 2028 onward. A one-time certificate fee of ₹99, inclusive of applicable taxes, applies only to students who register between 1 January 2027 and 31 December 2027, unless a valid 100% waiver coupon is applied. The fee becomes payable after all required tasks are approved. There are no other charges.",
    category: "Internship",
    link: { to: "/internship", label: "See the certificate process" },
  },
  {
    q: "What services does YR NOVATECH provide?",
    a: "We build web applications, mobile applications, data and analytics pipelines, applied AI and machine learning features, interface and UX design, and custom internal software. Each service page explains what it covers, the problems it solves, our approach, and what you receive.",
    category: "Services",
    link: { to: "/services", label: "Explore all services" },
  },
  {
    q: "How do I know if my project is a good fit for you?",
    a: "If you can describe the problem, the people affected by it, and someone who owns the outcome, it is usually worth a conversation. If the problem is not yet clear, we will say that rather than sell you a build. Send a short description through the contact page.",
    category: "Services",
    link: { to: "/contact", label: "Describe your project" },
  },
  {
    q: "Do you publish your project work?",
    a: "We publish engineering case studies only once they are cleared for public release, so that nothing confidential or unverified appears on the site. The Projects page explains what each case study contains and how new ones are added.",
    category: "Services",
    link: { to: "/projects", label: "See our publication policy" },
  },
  {
    q: "Are there free technical resources on this site?",
    a: "Yes. The resources section contains practical guides on full stack development, applied AI, Python, data analytics, UI/UX and internship preparation. They are written to solve specific problems rather than to fill space, and they are free to read.",
    category: "Services",
    link: { to: "/resources", label: "Browse the resources" },
  },
  {
    q: "Are you hiring?",
    a: "We publish our current hiring status openly on the careers page. If there are no openings listed, we do not have an active role at that moment — but you can register an expression of interest and we will come back to you when something opens.",
    category: "General",
    link: { to: "/careers", label: "Check current hiring status" },
  },
  {
    q: "How can I contact YR NOVATECH?",
    a: "Use the contact form on our contact page, or email the support desk directly. The form reaches the same inbox, and you will get a reply at the address you provide.",
    category: "General",
    link: { to: "/contact", label: "Go to the contact page" },
  },
];

const categories: FAQCategory[] = ["All", "Internship", "Certificates", "Services", "General"];

function Faq() {
  const [selectedCategory, setSelectedCategory] = useState<FAQCategory>("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [openItems, setOpenItems] = useState<Record<string, boolean>>({});

  const toggleItem = (q: string) => {
    setOpenItems((prev) => ({
      ...prev,
      [q]: !prev[q],
    }));
  };

  const filteredFaqs = useMemo(() => {
    return faqs.filter((faq) => {
      const matchesCategory =
        selectedCategory === "All" || faq.category === selectedCategory;
      const qLower = faq.q.toLowerCase();
      const aLower = faq.a.toLowerCase();
      const queryLower = searchQuery.toLowerCase().trim();
      const matchesSearch =
        queryLower === "" || qLower.includes(queryLower) || aLower.includes(queryLower);
      return matchesCategory && matchesSearch;
    });
  }, [selectedCategory, searchQuery]);

  return (
    <Section className="py-12 md:py-20">
      {/* Header */}
      <div className="max-w-4xl mx-auto text-center mb-10">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-accent/80 border border-border text-xs font-semibold uppercase tracking-wider text-accent-foreground mb-4">
          <HelpCircle className="h-3.5 w-3.5 text-primary" />
          <span>Knowledge &amp; Support</span>
        </div>
        <h1 className="text-3xl md:text-5xl font-bold tracking-tight mb-4 text-foreground">
          Frequently Asked Questions
        </h1>
        <p className="text-base md:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
          Everything you need to know about our software solutions, technical internship programs, task evaluations, and certifications.
        </p>

        {/* Search Bar */}
        <div className="mt-8 max-w-lg mx-auto relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search questions or keywords (e.g. certificates, domains, tasks)..."
            className="pl-11 pr-4 py-3 h-12 text-sm rounded-xl border-border bg-card shadow-sm"
          />
        </div>

        {/* Category Pills */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
                selectedCategory === cat
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted/70 hover:bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* FAQ List */}
      <div className="max-w-3xl mx-auto space-y-3">
        {filteredFaqs.length === 0 ? (
          <div className="text-center py-16">
            <HelpCircle className="h-10 w-10 text-muted-foreground/50 mx-auto mb-3" />
            <h3 className="font-semibold text-base text-foreground mb-1">No matching questions found</h3>
            <p className="text-xs text-muted-foreground mb-4">
              Try a different keyword or browse by category.
            </p>
            <button
              onClick={() => {
                setSearchQuery("");
                setSelectedCategory("All");
              }}
              className="text-xs text-primary font-medium hover:underline"
            >
              Clear search &amp; filters
            </button>
          </div>
        ) : (
          filteredFaqs.map((faq) => {
            const isOpen = openItems[faq.q] ?? true;
            return (
              <Card
                key={faq.q}
                className="overflow-hidden border border-border bg-card/90 transition-all rounded-xl"
              >
                <button
                  type="button"
                  onClick={() => toggleItem(faq.q)}
                  className="w-full p-5 text-left flex items-start justify-between gap-4 hover:bg-accent/30 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <span className="h-2 w-2 rounded-full bg-primary mt-2 shrink-0" />
                    <div>
                      <h3 className="font-semibold text-base text-foreground leading-snug">
                        {faq.q}
                      </h3>
                      <div className="mt-1">
                        <Badge variant="outline" className="text-[10px] px-2 py-0 border-border/70 text-muted-foreground">
                          {faq.category}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-muted-foreground mt-1 shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-primary" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 pt-1 border-t border-border/40 pl-10">
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {faq.a}
                    </p>
                    {faq.link && (
                      <Link
                        to={faq.link.to}
                        className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                      >
                        {faq.link.label} <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    )}
                  </div>
                )}
              </Card>
            );
          })
        )}
      </div>

      <AdSlot slot={AD_SLOTS.faqInline} className="py-2" />

      {/* Still Have Questions Box */}
      <div className="max-w-3xl mx-auto mt-12">
        <Card className="p-6 md:p-8 border border-border bg-card/90 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-6 shadow-sm">
          <div className="flex items-center gap-4 text-center sm:text-left">
            <div className="h-12 w-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <MessageSquare className="h-6 w-6" />
            </div>
            <div>
              <h4 className="font-bold text-base text-foreground">Still have questions?</h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                Our support team is happy to assist you with any questions.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Button asChild size="sm" className="bg-primary text-primary-foreground">
              <Link to="/contact">
                Contact Us <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
            <a
              href={`mailto:${COMPANY.email}`}
              className="text-xs text-muted-foreground hover:text-foreground font-medium underline"
            >
              Email Support
            </a>
          </div>
        </Card>
      </div>

      {/* Related pages */}
      <div className="max-w-3xl mx-auto mt-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
          More from this site
        </p>
        <div className="flex flex-wrap gap-2">
          {[
            { to: "/services" as const, label: "Services" },
            { to: "/internship" as const, label: "Internship" },
            { to: "/projects" as const, label: "Projects" },
            { to: "/resources" as const, label: "Resources" },
            { to: "/careers" as const, label: "Careers" },
            { to: "/about" as const, label: "About" },
            { to: "/privacy-policy" as const, label: "Privacy Policy" },
            { to: "/terms-and-conditions" as const, label: "Terms" },
            { to: "/refund-policy" as const, label: "Refunds" },
            { to: "/contact" as const, label: "Contact" },
          ].map((l) => (
            <Button key={l.to} asChild size="sm" variant="outline" className="h-8 px-3 text-xs">
              <Link to={l.to}>{l.label}</Link>
            </Button>
          ))}
        </div>
      </div>
    </Section>
  );
}
