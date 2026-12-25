import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Brain,
  Check,
  Code2,
  ChevronDown,
  Palette,
  Settings,
  Smartphone,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ScrollReveal } from "./ScrollReveal";
import { SectionIntro } from "./HomeChrome";

type Service = {
  id: string;
  title: string;
  tagline: string;
  summary: string;
  deliverables: string[];
  Icon: LucideIcon;
};

const services: Service[] = [
  {
    id: "web-development",
    title: "Web Development",
    tagline: "Sites, Portals & Web Apps",
    summary:
      "Websites, customer portals and browser-based applications built with React and TypeScript, backed by documented REST APIs and a relational database.",
    deliverables: [
      "A deployed web application on hosting you control",
      "Database schema and REST API documentation",
      "A CI/CD pipeline so releases are repeatable",
    ],
    Icon: Code2,
  },
  {
    id: "mobile-app-development",
    title: "Mobile App Development",
    tagline: "iOS & Android from One Codebase",
    summary:
      "Cross-platform mobile applications designed around real usage patterns, with clear navigation, sensible offline behaviour and predictable release cycles.",
    deliverables: [
      "Installable builds for iOS and Android from one codebase",
      "A documented data and sync design, including offline behaviour",
      "A release checklist covering store assets, versioning and rollback",
    ],
    Icon: Smartphone,
  },
  {
    id: "ai-ml",
    title: "AI & Machine Learning",
    tagline: "LLM, RAG & Predictive Models",
    summary:
      "Practical AI features — document search with retrieval-augmented generation, extraction, classification and forecasting — measured against real examples before they ship.",
    deliverables: [
      "A working feature running in a staging environment, not a slide deck",
      "Evaluation results against the agreed test examples, including the failures",
      "The data preparation and indexing pipeline as repeatable code",
    ],
    Icon: Brain,
  },
  {
    id: "data-analytics",
    title: "Data Analytics",
    tagline: "Pipelines, Reports & Dashboards",
    summary:
      "Cleaning, modelling and reporting on operational data so recurring decisions rest on one documented version of the numbers.",
    deliverables: [
      "A documented data model covering sources, joins and metric definitions",
      "Repeatable extraction and cleaning scripts instead of manual spreadsheet edits",
      "A report or dashboard interface for the people who make the decision",
    ],
    Icon: BarChart3,
  },
  {
    id: "ui-ux-design",
    title: "UI/UX Design",
    tagline: "Flows, Prototypes & Design Systems",
    summary:
      "Interface and experience design — user flows, wireframes, interactive prototypes and component systems — settled before build so changes happen on paper.",
    deliverables: [
      "A Figma file containing flows, screens and component states",
      "A clickable prototype for review and testing",
      "A component library with tokens your engineers can implement",
    ],
    Icon: Palette,
  },
  {
    id: "custom-software-development",
    title: "Custom Software Development",
    tagline: "Internal Tools & Automation",
    summary:
      "Software built around how your organisation actually works — internal tools, workflow automation and integrations between the systems you already run.",
    deliverables: [
      "Data migration steps from the current spreadsheets or legacy system",
      "API documentation and a map of the integrations",
      "A permissions model and an operations runbook",
    ],
    Icon: Settings,
  },
];

export function ServicesShowcase() {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section id="services" className="yr-section yr-section--surface">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <ScrollReveal>
          <SectionIntro
            eyebrow="What We Build"
            title="Services engineered around real outcomes"
            description="Each service line has a dedicated page covering the problems it solves, what we build, the approach we follow and who it suits. Open a service to preview its deliverables."
          />
        </ScrollReveal>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:mt-12 lg:grid-cols-3">
          {services.map((service, index) => {
            const open = openId === service.id;
            const detailsId = `service-details-${service.id}`;
            return (
              <ScrollReveal key={service.id} delay={index * 70} className="h-full">
                <article
                  className={cn(
                    "yr-service-card group flex h-full flex-col",
                    open && "yr-service-card--open",
                  )}
                >
                  <span className="yr-service-card__icon">
                    <service.Icon aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
                  </span>
                  <span className="yr-service-card__tagline">{service.tagline}</span>
                  <h3 className="yr-service-card__title">
                    <button
                      type="button"
                      onClick={() => setOpenId(open ? null : service.id)}
                      aria-expanded={open}
                      aria-controls={detailsId}
                      className="yr-card-toggle"
                    >
                      <span>{service.title}</span>
                      <span className="yr-service-card__expand" aria-hidden="true">
                        <ChevronDown
                          className={cn(
                            "h-4 w-4 transition-transform duration-300",
                            open && "rotate-180",
                          )}
                        />
                      </span>
                    </button>
                  </h3>
                  <p className="yr-service-card__summary">{service.summary}</p>

                  <div
                    id={detailsId}
                    className={cn(
                      "yr-service-card__details",
                      open && "yr-service-card__details--open",
                    )}
                    aria-hidden={!open}
                    inert={!open}
                  >
                    <div className="yr-service-card__details-inner">
                      <p className="yr-detail-label">Sample deliverables</p>
                      <ul className="mt-2.5 space-y-2.5">
                        {service.deliverables.map((item) => (
                          <li
                            key={item}
                            className="flex gap-2.5 text-[15px] leading-relaxed text-yr-muted"
                          >
                            <Check
                              aria-hidden="true"
                              className="mt-1 h-4 w-4 shrink-0 text-yr-accent"
                            />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  <div className="yr-service-card__footer">
                    <Link
                      to="/services"
                      hash={service.id}
                      className="yr-text-link"
                      aria-label={`Explore ${service.title} service`}
                    >
                      Explore service
                      <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                    </Link>
                  </div>
                </article>
              </ScrollReveal>
            );
          })}
        </div>

        <ScrollReveal delay={120} className="mt-10 flex justify-center">
          <Link to="/services" className="yr-btn yr-btn--outline">
            View all services
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </ScrollReveal>
      </div>
    </section>
  );
}
