import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Cpu,
  FileCheck2,
  GraduationCap,
  Layers,
  Palette,
  ShieldCheck,
  Terminal,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ScrollReveal } from "./ScrollReveal";
import { SectionIntro } from "./HomeChrome";

type Domain = {
  title: string;
  level: string;
  desc: string;
  skills: string[];
  project: string;
  Icon: LucideIcon;
};

const domains: Domain[] = [
  {
    title: "Full Stack Development",
    level: "Web & Systems",
    desc: "Master frontend component architecture, backend REST APIs, database modeling, authentication, and cloud deployment end-to-end.",
    skills: [
      "React & Next.js",
      "Node.js / Express",
      "PostgreSQL / Supabase",
      "REST API Engineering",
    ],
    project: "Full-Stack SaaS Platform with Role-Based Access",
    Icon: Layers,
  },
  {
    title: "Artificial Intelligence & Machine Learning",
    level: "AI & Machine Learning",
    desc: "Build practical generative AI applications, vector retrieval augmented generation (RAG) pipelines, and intelligent agent workflows.",
    skills: [
      "Python & PyTorch",
      "LangChain & LLM APIs",
      "Vector DBs (Pinecone/Chroma)",
      "Data Preprocessing",
    ],
    project: "Context-Aware AI Document Assistant",
    Icon: Brain,
  },
  {
    title: "UI/UX Design",
    level: "Product Experience",
    desc: "Craft user research archetypes, interactive wireframes, micro-interactions, responsive grids, and design token libraries in Figma.",
    skills: [
      "Figma & FigJam",
      "Wireframing & Prototyping",
      "Design Tokens & WCAG",
      "User Journey Mapping",
    ],
    project: "Complete Mobile & Web Product Redesign",
    Icon: Palette,
  },
  {
    title: "Python Programming",
    level: "Core & Automation",
    desc: "Deep dive into object-oriented Python, web scraping, asynchronous automation scripts, and high-performance backend APIs with FastAPI.",
    skills: [
      "Advanced Python 3",
      "FastAPI & Pydantic",
      "Automation & Web Scraping",
      "Data Structures",
    ],
    project: "Automated Data Ingestion & Analytics Pipeline",
    Icon: Terminal,
  },
  {
    title: "C++ Programming",
    level: "Systems & DSA",
    desc: "Strengthen low-level problem solving, memory management, algorithms, data structures, and object-oriented architectural patterns.",
    skills: [
      "C++17 / C++20",
      "Data Structures & Algorithms",
      "Memory Management & Pointers",
      "OOP & System Design",
    ],
    project: "High-Concurrency Order Matching Engine",
    Icon: Cpu,
  },
  {
    title: "Cyber Security",
    level: "Security & Defense",
    desc: "Learn practical security assessment work: identify common risks in a test application, document your findings, and build tooling that monitors for suspicious activity.",
    skills: [
      "Security Risk Assessment",
      "Threat Detection",
      "Security Monitoring Dashboards",
      "Safe Testing Practices",
    ],
    project: "Cybersecurity Monitoring & Threat Detection Dashboard",
    Icon: ShieldCheck,
  },
];

const pillars = [
  {
    Icon: FileCheck2,
    title: "Project-based tasks",
    text: "Each domain has its own task list and capstone expectation rather than a shared generic syllabus.",
  },
  {
    Icon: UserCheck,
    title: "Reviewed submissions",
    text: "Submit work through the platform, receive written feedback, and revise until the task meets the bar.",
  },
  {
    Icon: Clock3,
    title: "1, 2 or 3 months",
    text: "Choose the duration that fits your window — the task list grows with the longer tracks.",
  },
  {
    Icon: CheckCircle2,
    title: "Verified certificates",
    text: "Eligible certificates carry a verifiable code that anyone can confirm with the public verification tool.",
  },
];

export function InternshipShowcase() {
  const [openDomain, setOpenDomain] = useState<string | null>(domains[0].title);

  return (
    <section id="internship-showcase" className="yr-section yr-section--surface">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <ScrollReveal>
          <SectionIntro
            eyebrow="Internship Program"
            title="Learn by building, with every submission reviewed"
            description="An online, project-based internship across six engineering domains. Work through structured tasks, receive feedback from reviewers, and build a portfolio of work you can explain."
          />
        </ScrollReveal>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:mt-12 lg:grid-cols-4">
          {pillars.map((pillar, index) => (
            <ScrollReveal key={pillar.title} delay={index * 70} className="h-full">
              <div className="yr-pillar h-full">
                <span className="yr-pillar__icon">
                  <pillar.Icon aria-hidden="true" className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold leading-snug text-yr-text">
                  {pillar.title}
                </h3>
                <p className="mt-2 text-[15px] leading-relaxed text-yr-muted">{pillar.text}</p>
              </div>
            </ScrollReveal>
          ))}
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-2 lg:mt-12 lg:grid-cols-3">
          {domains.map((domain, index) => {
            const open = openDomain === domain.title;
            const detailsId = `domain-details-${index}`;
            return (
              <ScrollReveal key={domain.title} delay={index * 65} className="h-full">
                <article
                  className={cn(
                    "yr-domain-card group flex h-full flex-col",
                    open && "yr-domain-card--open",
                  )}
                >
                  <span className="yr-domain-card__icon">
                    <domain.Icon aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <span className="yr-domain-card__level">{domain.level}</span>
                  <h3 className="yr-domain-card__title">
                    <button
                      type="button"
                      onClick={() => setOpenDomain(open ? null : domain.title)}
                      aria-expanded={open}
                      aria-controls={detailsId}
                      className="yr-card-toggle"
                    >
                      <span>{domain.title}</span>
                      <span className="yr-domain-card__expand" aria-hidden="true">
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 transition-transform duration-300",
                            open && "rotate-180",
                          )}
                        />
                      </span>
                    </button>
                  </h3>
                  <p className="yr-domain-card__desc">{domain.desc}</p>

                  <div
                    id={detailsId}
                    className={cn(
                      "yr-domain-card__details",
                      open && "yr-domain-card__details--open",
                    )}
                    aria-hidden={!open}
                    inert={!open}
                  >
                    <div className="yr-domain-card__details-inner">
                      <p className="yr-detail-label">Skills you practise</p>
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {domain.skills.map((skill) => (
                          <span key={skill} className="yr-skill-chip">
                            {skill}
                          </span>
                        ))}
                      </div>
                      <p className="yr-detail-label mt-4">Capstone project</p>
                      <p className="mt-1.5 text-[15px] leading-relaxed text-yr-muted">
                        {domain.project}
                      </p>
                    </div>
                  </div>

                  <div className="yr-domain-card__footer">
                    <Link
                      to="/internship"
                      hash="domains"
                      className="yr-text-link"
                      aria-label={`See ${domain.title} domain details`}
                    >
                      Domain details
                      <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                    </Link>
                  </div>
                </article>
              </ScrollReveal>
            );
          })}
        </div>

        <ScrollReveal delay={120}>
          <div className="yr-internship-cta mt-12">
            <div className="min-w-0">
              <span className="yr-kicker yr-kicker--on-dark">Start Building</span>
              <h3 className="mt-4 text-2xl font-bold tracking-tight text-white sm:text-[1.875rem] sm:leading-tight">
                Ready to work on a reviewed project portfolio?
              </h3>
              <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-slate-300 sm:text-base">
                Register through the official application flow, choose one of six domains and a
                duration of 1, 2 or 3 months, and begin your first task from the student dashboard.
              </p>
            </div>
            <div className="flex max-w-full flex-wrap gap-3 sm:shrink-0">
              <Link to="/auth" className="yr-btn yr-btn--light">
                <GraduationCap aria-hidden="true" className="h-4 w-4" />
                Apply for Internship
              </Link>
              <Link to="/internship" className="yr-btn yr-btn--glass">
                Explore Program
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
