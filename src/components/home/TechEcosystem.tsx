import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Atom,
  Box,
  Braces,
  BrainCircuit,
  Cloud,
  Component,
  Database,
  GitBranch,
  Hexagon,
  Link2,
  MonitorSmartphone,
  Network,
  Palette,
  PenTool,
  RefreshCw,
  SearchCode,
  Sparkles,
  Terminal,
  Triangle,
  Wind,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { ScrollReveal } from "./ScrollReveal";
import { SectionIntro } from "./HomeChrome";

type TechItem = { label: string; Icon: LucideIcon };
type TechGroup = {
  title: string;
  caption: string;
  Icon: LucideIcon;
  items: TechItem[];
};

const groups: TechGroup[] = [
  {
    title: "Frontend",
    caption: "Interfaces, design systems and responsive web UI",
    Icon: MonitorSmartphone,
    items: [
      { label: "React", Icon: Atom },
      { label: "TypeScript", Icon: Braces },
      { label: "Tailwind CSS", Icon: Wind },
    ],
  },
  {
    title: "Backend",
    caption: "APIs, services and server-side application logic",
    Icon: Network,
    items: [
      { label: "Node.js", Icon: Hexagon },
      { label: "Python", Icon: Terminal },
      { label: "FastAPI", Icon: Zap },
      { label: "REST APIs", Icon: Link2 },
    ],
  },
  {
    title: "Data & Platform",
    caption: "Relational storage and managed application backends",
    Icon: Database,
    items: [
      { label: "PostgreSQL", Icon: Database },
      { label: "Supabase", Icon: Cloud },
    ],
  },
  {
    title: "AI & ML",
    caption: "Applied AI features, retrieval and data pipelines",
    Icon: BrainCircuit,
    items: [
      { label: "LangChain", Icon: Workflow },
      { label: "RAG", Icon: SearchCode },
      { label: "LLM APIs", Icon: Sparkles },
      { label: "Data Pipelines", Icon: GitBranch },
    ],
  },
  {
    title: "Design",
    caption: "Flows, prototypes and component libraries",
    Icon: Palette,
    items: [
      { label: "Figma", Icon: PenTool },
      { label: "Design Systems", Icon: Component },
    ],
  },
  {
    title: "DevOps",
    caption: "Deployment, containers and release workflow",
    Icon: Triangle,
    items: [
      { label: "Vercel", Icon: Triangle },
      { label: "Docker", Icon: Box },
      { label: "CI/CD", Icon: RefreshCw },
      { label: "Git", Icon: GitBranch },
    ],
  },
];

export function TechEcosystem() {
  return (
    <section id="technology" className="yr-section yr-section--base">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <ScrollReveal>
          <SectionIntro
            eyebrow="Technology Ecosystem"
            title="Tools we actually use to ship"
            description="We choose technology to fit the problem and the team who will maintain it. These are the languages, frameworks, platforms and design tools we work with day to day."
          />
        </ScrollReveal>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:mt-12 lg:grid-cols-3">
          {groups.map((group, index) => (
            <ScrollReveal key={group.title} delay={index * 70} className="h-full">
              <div className="yr-tech-card h-full">
                <div className="flex items-start gap-3">
                  <span className="yr-tech-card__icon">
                    <group.Icon aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold leading-snug text-yr-text">
                      {group.title}
                    </h3>
                    <p className="mt-1.5 text-[15px] leading-snug text-yr-muted">{group.caption}</p>
                  </div>
                </div>

                <ul className="mt-5 grid grid-cols-2 gap-2.5">
                  {group.items.map((item) => (
                    <li
                      key={item.label}
                      title={`${item.label} — ${group.title}`}
                      className="yr-tech-tile"
                    >
                      <span className="yr-tech-tile__icon">
                        <item.Icon aria-hidden="true" className="h-[18px] w-[18px]" />
                      </span>
                      <span className="truncate text-sm font-medium text-yr-text">
                        {item.label}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </ScrollReveal>
          ))}
        </div>

        <ScrollReveal delay={120} className="mt-9 flex justify-center">
          <Link to="/resources" className="yr-text-link">
            Read our technical guides and learning resources
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </ScrollReveal>
      </div>
    </section>
  );
}
