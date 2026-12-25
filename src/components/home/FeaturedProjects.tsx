import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  FolderOpen,
  Github,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { ScrollReveal } from "./ScrollReveal";
import { SectionIntro } from "./HomeChrome";

interface Project {
  id: string;
  title: string;
  description: string | null;
  difficulty?: string | null;
  active?: boolean | null;
  github_url?: string | null;
  demo_url?: string | null;
  project_domains?: { domain: { name: string } | null }[] | null;
}

/**
 * Public, read-only projection of the live `projects` schema. Optional link
 * fields (github_url / demo_url) are read when a row carries them, but are not
 * selected here because the deployed table does not expose those columns.
 */
const PROJECT_SELECT =
  "id, title, description, difficulty, active, project_domains(domain:domains(name))";

type LoadState = "loading" | "ready" | "empty" | "error";

/** Minimal typed surface of the read-only anon query used on the homepage. */
interface ProjectsReadClient {
  from(table: "projects"): {
    select(columns: string): {
      eq(
        column: string,
        value: unknown,
      ): {
        order(
          column: string,
          options: { ascending: boolean },
        ): PromiseLike<{ data: Project[] | null; error: unknown }>;
      };
    };
  };
}

function safeExternalUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function projectDomains(project: Project): string[] {
  return (project.project_domains ?? [])
    .map((entry) => entry.domain?.name)
    .filter((name): name is string => Boolean(name));
}

function coverVariant(project: Project): number {
  const seed = `${project.id}-${project.title}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 9973;
  }
  return hash % 4;
}

function monogram(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "YN";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function FeaturedProjects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [selectedDomain, setSelectedDomain] = useState("All");
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");

    (async () => {
      try {
        const { data, error } = await (supabase as unknown as ProjectsReadClient)
          .from("projects")
          .select(PROJECT_SELECT)
          .eq("active", true)
          .order("created_at", { ascending: false });

        if (cancelled) return;
        if (error) {
          setProjects([]);
          setStatus("error");
          return;
        }
        const rows = (data ?? []) as Project[];
        setProjects(rows);
        setStatus(rows.length > 0 ? "ready" : "empty");
      } catch {
        if (cancelled) return;
        setProjects([]);
        setStatus("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const project of projects) {
      for (const name of projectDomains(project)) set.add(name);
    }
    return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (selectedDomain === "All") return projects;
    return projects.filter((project) => projectDomains(project).includes(selectedDomain));
  }, [projects, selectedDomain]);

  return (
    <section id="projects" className="yr-section yr-section--base">
      <div className="mx-auto w-full max-w-7xl px-5 sm:px-6 lg:px-8">
        <ScrollReveal>
          <SectionIntro
            eyebrow="Selected Work"
            title="Featured projects"
            description="A look at work we have delivered and cleared for public release. Each case study is published once the project is approved for sharing, so everything here reflects real client or product work."
          />
        </ScrollReveal>

        {status === "ready" && categories.length > 2 && (
          <ScrollReveal delay={80}>
            <div
              className="mt-9 flex flex-wrap items-center justify-center gap-2"
              role="group"
              aria-label="Filter projects by domain"
            >
              {categories.map((category) => {
                const active = selectedDomain === category;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() => setSelectedDomain(category)}
                    aria-pressed={active}
                    className={cn("yr-filter-chip", active && "yr-filter-chip--active")}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </ScrollReveal>
        )}

        {status === "loading" && (
          <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {[0, 1, 2].map((item) => (
              <div key={item} className="yr-project-skeleton">
                <div className="yr-project-skeleton__cover" />
                <div className="space-y-3 p-5">
                  <div className="yr-project-skeleton__line h-4 w-2/3" />
                  <div className="yr-project-skeleton__line h-3 w-full" />
                  <div className="yr-project-skeleton__line h-3 w-4/5" />
                </div>
              </div>
            ))}
            <span className="sr-only">Loading published projects…</span>
          </div>
        )}

        {status === "empty" && (
          <ScrollReveal delay={100}>
            <div className="yr-empty-state mt-12">
              <span className="yr-empty-state__icon">
                <FolderOpen aria-hidden="true" className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-xl font-semibold text-yr-text">
                No public case studies are published yet
              </h3>
              <p className="mx-auto mt-2 max-w-xl text-[15px] leading-relaxed text-yr-muted">
                We only list work that has been completed and cleared for public release. As
                clearances complete, approved projects appear here and on the projects page.
              </p>
              <Link to="/projects" className="yr-btn yr-btn--outline mt-6">
                Read our publication policy
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
          </ScrollReveal>
        )}

        {status === "error" && (
          <ScrollReveal delay={100}>
            <div className="yr-empty-state mt-12" role="status">
              <span className="yr-empty-state__icon">
                <RefreshCw aria-hidden="true" className="h-6 w-6" />
              </span>
              <h3 className="mt-4 text-xl font-semibold text-yr-text">
                Projects could not be loaded right now
              </h3>
              <p className="mx-auto mt-2 max-w-xl text-[15px] leading-relaxed text-yr-muted">
                Project details are temporarily unavailable. You can retry, or read about our
                publication policy on the projects page.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setReloadKey((value) => value + 1)}
                  className="yr-btn yr-btn--primary"
                >
                  Try again
                </button>
                <Link to="/projects" className="yr-btn yr-btn--outline">
                  Projects page
                </Link>
              </div>
            </div>
          </ScrollReveal>
        )}

        {status === "ready" && (
          <>
            <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {filteredProjects.map((project, index) => {
                const domains = projectDomains(project);
                const variant = coverVariant(project);
                const githubUrl = safeExternalUrl(project.github_url);
                const demoUrl = safeExternalUrl(project.demo_url);
                return (
                  <ScrollReveal key={project.id} delay={index * 80} className="h-full">
                    <article className="yr-project-card group flex h-full flex-col">
                      <div
                        className={`yr-project-cover yr-project-cover--${variant}`}
                        aria-hidden="true"
                      >
                        <div className="yr-project-cover__grid" />
                        <div className="yr-project-cover__orb" />
                        <span className="yr-project-cover__monogram">
                          {monogram(project.title)}
                        </span>
                        {project.difficulty && (
                          <span className="yr-project-cover__badge">{project.difficulty}</span>
                        )}
                        <span className="yr-project-cover__mark">YR NOVATECH</span>
                      </div>

                      <div className="flex flex-1 flex-col p-5 sm:p-6">
                        {domains.length > 0 && (
                          <div className="mb-3 flex flex-wrap gap-1.5">
                            {domains.map((domain) => (
                              <span key={domain} className="yr-project-domain">
                                {domain}
                              </span>
                            ))}
                          </div>
                        )}
                        <h3 className="text-xl font-semibold leading-snug text-yr-text">
                          {project.title}
                        </h3>
                        <p className="mt-2 line-clamp-3 flex-1 text-[15px] leading-relaxed text-yr-muted">
                          {project.description?.trim() || "Published project by YR NOVATECH."}
                        </p>

                        <div className="mt-5 flex items-center justify-between gap-3 border-t border-yr-border pt-3">
                          <button
                            type="button"
                            onClick={(event) => {
                              triggerRef.current = event.currentTarget;
                              setSelectedProject(project);
                            }}
                            className="yr-text-link"
                          >
                            View details
                            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                          </button>
                          <div className="flex items-center gap-2">
                            {githubUrl && (
                              <a
                                href={githubUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`${project.title} on GitHub (opens in a new tab)`}
                                className="yr-icon-link"
                              >
                                <Github aria-hidden="true" className="h-4 w-4" />
                              </a>
                            )}
                            {demoUrl && (
                              <a
                                href={demoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`${project.title} live demo (opens in a new tab)`}
                                className="yr-icon-link"
                              >
                                <ExternalLink aria-hidden="true" className="h-4 w-4" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    </article>
                  </ScrollReveal>
                );
              })}
            </div>

            <ScrollReveal delay={120} className="mt-10 flex justify-center">
              <Link to="/projects" className="yr-btn yr-btn--outline">
                <Sparkles aria-hidden="true" className="h-4 w-4" />
                Explore projects &amp; case studies
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </ScrollReveal>
          </>
        )}
      </div>

      <Dialog
        open={selectedProject !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedProject(null);
        }}
      >
        {selectedProject && (
          <DialogContent
            aria-modal="true"
            className="yr-dialog max-h-[88vh] max-w-2xl overflow-y-auto border-yr-border bg-yr-surface p-0 text-yr-text"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              triggerRef.current?.focus();
            }}
          >
            <div
              className={`yr-project-cover yr-project-cover--${coverVariant(selectedProject)} yr-project-cover--dialog`}
              aria-hidden="true"
            >
              <div className="yr-project-cover__grid" />
              <div className="yr-project-cover__orb" />
              <span className="yr-project-cover__monogram">{monogram(selectedProject.title)}</span>
              {selectedProject.difficulty && (
                <span className="yr-project-cover__badge">{selectedProject.difficulty}</span>
              )}
              <span className="yr-project-cover__mark">YR NOVATECH</span>
            </div>

            <div className="p-6 pt-5 sm:p-8 sm:pt-6">
              <div className="mb-3 flex flex-wrap gap-1.5">
                {projectDomains(selectedProject).map((domain) => (
                  <span key={domain} className="yr-project-domain">
                    {domain}
                  </span>
                ))}
              </div>
              <DialogTitle className="pr-8 text-2xl font-bold tracking-tight text-yr-text">
                {selectedProject.title}
              </DialogTitle>
              <DialogDescription className="mt-3 text-[15px] leading-relaxed text-yr-muted">
                {selectedProject.description?.trim() ||
                  "Published project by YR NOVATECH. More details are available through the project links."}
              </DialogDescription>

              <div className="mt-6 flex flex-wrap gap-3">
                {safeExternalUrl(selectedProject.github_url) && (
                  <a
                    href={safeExternalUrl(selectedProject.github_url) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="yr-btn yr-btn--outline"
                  >
                    <Github aria-hidden="true" className="h-4 w-4" />
                    View repository
                  </a>
                )}
                {safeExternalUrl(selectedProject.demo_url) && (
                  <a
                    href={safeExternalUrl(selectedProject.demo_url) ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="yr-btn yr-btn--primary"
                  >
                    <ExternalLink aria-hidden="true" className="h-4 w-4" />
                    Open live project
                  </a>
                )}
                <DialogClose asChild>
                  <Link to="/projects" className="yr-btn yr-btn--ghost">
                    Projects page
                    <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </DialogClose>
              </div>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
