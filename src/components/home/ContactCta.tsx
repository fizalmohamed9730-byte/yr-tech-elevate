import { Link } from "@tanstack/react-router";
import { ArrowRight, Mail, MessageSquareText } from "lucide-react";
import { COMPANY } from "@/lib/company";
import { ScrollReveal } from "./ScrollReveal";

export function ContactCta() {
  return (
    <section id="contact-cta" className="yr-section yr-section--base !pt-6">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <ScrollReveal>
          <div className="yr-contact-panel">
            <div className="yr-contact-panel__glow" aria-hidden="true" />
            <div className="yr-contact-panel__grid" aria-hidden="true" />
            <div className="yr-contact-panel__orb" aria-hidden="true" />

            <div className="relative z-10 grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
              <div className="min-w-0">
                <span className="yr-kicker yr-kicker--on-dark">Let&apos;s Talk</span>
                <h2 className="mt-4 text-[1.75rem] font-bold leading-tight tracking-tight text-white sm:text-[2rem] lg:text-[2.625rem] lg:leading-[1.1]">
                  Have a project in mind, or a question about the internship?
                </h2>
                <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-slate-200 sm:text-base">
                  Whether you have a product to build, a system to replace, or you are evaluating
                  the internship program — tell us what you are trying to achieve.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3 sm:gap-4">
                  <Link to="/contact" className="yr-btn yr-btn--light">
                    <MessageSquareText aria-hidden="true" className="h-4 w-4" />
                    Contact Us
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                  <a href={`mailto:${COMPANY.email}`} className="yr-btn yr-btn--glass">
                    <Mail aria-hidden="true" className="h-4 w-4" />
                    Email Us
                  </a>
                </div>
              </div>

              <div className="yr-contact-card">
                <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-blue-200">
                  Direct contact
                </p>
                <a
                  href={`mailto:${COMPANY.email}`}
                  className="mt-2 inline-flex min-h-11 items-center break-all text-lg font-semibold text-white transition-colors hover:text-blue-200 sm:text-xl"
                >
                  {COMPANY.email}
                </a>
                <p className="mt-3 text-[15px] leading-relaxed text-slate-200">
                  Prefer the contact page? Send a detailed enquiry and we will get back to you.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-white/10 pt-4">
                  <div className="min-w-0">
                    <p className="text-[13px] text-slate-300">{COMPANY.founderTitle}</p>
                    <p className="truncate text-[15px] font-medium text-white">{COMPANY.founder}</p>
                  </div>
                  <Link
                    to="/contact"
                    className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-blue-200 transition-colors hover:text-white"
                  >
                    Open contact page
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
