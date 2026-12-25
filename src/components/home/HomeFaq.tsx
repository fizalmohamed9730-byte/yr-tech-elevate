import { Link } from "@tanstack/react-router";
import { ArrowRight, HelpCircle } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { COMPANY } from "@/lib/company";
import { ScrollReveal } from "./ScrollReveal";

const faqs = [
  {
    q: "What does YR NOVATECH actually build?",
    a: "Web applications, mobile apps, internal tools, data and analytics pipelines, and AI-assisted features. Engagements usually start with a scoping conversation about the problem, not a fixed package.",
  },
  {
    q: "How do projects get delivered?",
    a: "In reviewable stages: scope, design the approach, build and review incrementally, then test, launch and hand over documentation. You see progress as it happens rather than at the end.",
  },
  {
    q: "Is the internship really project-based?",
    a: "Yes. Interns work through structured tasks, submit work for review, receive written feedback, and become eligible for a certificate once their required tasks are approved and the certificate is issued through the official process.",
  },
  {
    q: "Which internship domains and durations are available?",
    a: "The program covers six domains — Full Stack Development, Artificial Intelligence & Machine Learning, UI/UX Design, Python Programming, C++ Programming and Cyber Security — with 1, 2 or 3 month durations chosen at registration.",
  },
  {
    q: "How are certificates verified?",
    a: "Eligible certificates carry a verifiable code. Anyone can confirm a certificate through the public verification tool on the internship page.",
  },
  {
    q: "How do I know the current program and certificate terms?",
    a: "Program and certificate terms are explained through the official registration process and inside your student dashboard. Any applicable terms are confirmed there before you take the relevant step.",
  },
  {
    q: "How can I contact YR NOVATECH?",
    a: `Reach us through the contact page or email ${COMPANY.email}. We are happy to discuss a project, a partnership or the internship program.`,
  },
];

export function HomeFaq() {
  return (
    <section id="faq" className="yr-section yr-section--base">
      <div className="mx-auto grid w-full max-w-7xl gap-10 px-5 sm:px-6 lg:grid-cols-[0.75fr_1.25fr] lg:gap-16 lg:px-8">
        <ScrollReveal>
          <div className="lg:sticky lg:top-28">
            <span className="yr-kicker">FAQ</span>
            <h2 className="yr-section-title mt-5">Questions, answered clearly.</h2>
            <p className="yr-prose mt-5">
              Straight answers that match how this site and our programs actually work. The full FAQ
              covers certificates, domains, durations and company information.
            </p>

            <div className="yr-faq-aside mt-7">
              <span className="yr-faq-aside__icon">
                <HelpCircle aria-hidden="true" className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold text-yr-text">Still have a question?</p>
                <p className="mt-1 text-[15px] leading-relaxed text-yr-muted">
                  Read the full FAQ or send us a message — we will point you in the right direction.
                </p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
                  <Link to="/faq" className="yr-text-link">
                    Read all FAQs
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                  <Link to="/contact" className="yr-text-link">
                    Contact us
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={100}>
          <Accordion type="single" collapsible defaultValue="faq-0" className="yr-faq">
            {faqs.map((faq, index) => (
              <AccordionItem
                key={faq.q}
                value={`faq-${index}`}
                className="yr-faq__item border-yr-border"
              >
                <AccordionTrigger className="yr-faq__trigger gap-4 py-5 text-left text-[15px] font-semibold text-yr-text hover:no-underline sm:text-base">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 pt-0 text-[15px] leading-relaxed text-yr-muted">
                  {faq.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </ScrollReveal>
      </div>
    </section>
  );
}
