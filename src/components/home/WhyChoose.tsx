import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Compass,
  Eye,
  FileCheck2,
  Layers3,
  LifeBuoy,
  ShieldCheck,
  Sparkles,
  Target,
  type LucideIcon,
} from "lucide-react";
import msmeLogo from "@/assets/msme-logo.png";
import { COMPANY } from "@/lib/company";
import { ScrollReveal } from "./ScrollReveal";

const strengths: {
  title: string;
  text: string;
  Icon: LucideIcon;
  accent?: "msme";
}[] = [
  {
    title: "MSME-registered company",
    text: `Registered with the Ministry of Micro, Small & Medium Enterprises, Government of India (${COMPANY.udyam}).`,
    Icon: ShieldCheck,
    accent: "msme",
  },
  {
    title: "Clarity of purpose",
    text: "A published vision and mission guide what we build, how we deliver and how we support students and businesses.",
    Icon: Compass,
  },
  {
    title: "Reviewable delivery",
    text: "Work moves in reviewable increments, so scope stays clear and progress is visible throughout the engagement, not only at handover.",
    Icon: Layers3,
  },
  {
    title: "Transparent publishing",
    text: "We publish project work only after it is complete and cleared for public release, so every case study reflects delivered work.",
    Icon: Eye,
  },
  {
    title: "Practical internship",
    text: "Interns work on structured tasks, receive written feedback and earn approvals against defined criteria that reflect real project standards.",
    Icon: FileCheck2,
  },
  {
    title: "Built for the long run",
    text: "Documentation, handover notes and support are part of delivery, so the people who maintain the work are not left guessing.",
    Icon: LifeBuoy,
  },
];

const deliverySteps = [
  {
    step: "01",
    title: "Scope the problem",
    body: "We start with the business problem rather than a technology choice: who uses it, what breaks today and what a good outcome looks like.",
  },
  {
    step: "02",
    title: "Design the approach",
    body: "Architecture, data model, interfaces and delivery stages are agreed before build work begins, so effort and expectations are visible up front.",
  },
  {
    step: "03",
    title: "Build in increments",
    body: "Work is delivered in reviewable stages rather than one large handover, so course corrections happen early.",
  },
  {
    step: "04",
    title: "Test, launch, hand over",
    body: "Release includes verification against the agreed scope, deployment, documentation and a clear handover for your team.",
  },
];

export function WhyChoose() {
  return (
    <section id="why-us" className="yr-section yr-section--surface">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <ScrollReveal>
            <div className="lg:sticky lg:top-28">
              <span className="yr-kicker">Why YR NOVATECH</span>
              <h2 className="yr-section-title mt-5">
                Clear thinking, honest scope, visible progress.
              </h2>
              <p className="yr-prose mt-5">
                We would rather explain how we work than ask you to take our word for it. The same
                engineering discipline applies to client builds and to the internship program.
              </p>

              <figure className="yr-quote-card mt-7">
                <Sparkles aria-hidden="true" className="h-4 w-4 text-yr-accent" />
                <blockquote className="mt-3 text-[15px] leading-relaxed text-yr-text">
                  {COMPANY.vision}
                </blockquote>
                <figcaption className="mt-3 flex items-center gap-2 text-[13px] text-yr-muted">
                  <Target aria-hidden="true" className="h-4 w-4 text-yr-accent" />
                  Our vision
                </figcaption>
              </figure>

              <div className="mt-7 flex flex-wrap gap-4">
                <Link to="/about" className="yr-btn yr-btn--primary">
                  Explore About Us
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
                <Link to="/projects" className="yr-text-link self-center">
                  How we publish work
                  <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </ScrollReveal>

          <div className="grid gap-4 sm:grid-cols-2">
            {strengths.map((item, index) => (
              <ScrollReveal key={item.title} delay={index * 65} className="h-full">
                <div className="yr-strength-card h-full">
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className={`yr-strength-card__icon${
                        item.accent === "msme" ? " yr-strength-card__icon--logo" : ""
                      }`}
                    >
                      {item.accent === "msme" ? (
                        <img src={msmeLogo} alt="" width={28} height={28} loading="lazy" />
                      ) : (
                        <item.Icon aria-hidden="true" className="h-5 w-5" />
                      )}
                    </span>
                    <span className="font-mono text-xs font-semibold tracking-[0.14em] text-yr-muted">
                      0{index + 1}
                    </span>
                  </div>
                  <h3 className="mt-4 text-lg font-semibold leading-snug text-yr-text">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-yr-muted">{item.text}</p>
                </div>
              </ScrollReveal>
            ))}
          </div>
        </div>

        <ScrollReveal delay={80}>
          <div className="yr-process mt-12 lg:mt-16">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="yr-kicker">How We Deliver</span>
                <h3 className="mt-3 text-[1.625rem] font-bold leading-tight tracking-tight text-yr-text sm:text-[1.75rem]">
                  From idea to release in four stages
                </h3>
              </div>
              <p className="max-w-md text-[15px] leading-relaxed text-yr-muted">
                The same workflow shapes client projects and internship capstones — keeping scope
                clear and progress visible.
              </p>
            </div>

            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {deliverySteps.map((item) => (
                <li key={item.step} className="yr-process__step">
                  <span className="yr-process__num">{item.step}</span>
                  <h4 className="mt-3 text-base font-semibold text-yr-text">{item.title}</h4>
                  <p className="mt-2 text-[15px] leading-relaxed text-yr-muted">{item.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
