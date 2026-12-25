import { Link } from "@tanstack/react-router";
import { ArrowRight, Eye, ShieldCheck, Target } from "lucide-react";
import heroTech from "@/assets/hero-tech.webp";
import msmeLogo from "@/assets/msme-logo.png";
import skyrovixLogo from "@/assets/skyrovix-logo-public.webp";
import vinixLogo from "@/assets/vinix-logo-public.webp";
import { COMPANY } from "@/lib/company";
import { ScrollReveal } from "./ScrollReveal";

export function CompanyIntro() {
  return (
    <section id="company-intro" className="yr-section yr-section--base">
      <div className="mx-auto grid w-full max-w-7xl items-center gap-10 px-5 sm:px-6 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14 lg:px-8">
        <ScrollReveal>
          <span className="yr-kicker">Who We Are</span>
          <h2 className="yr-section-title mt-5">Technology that moves ideas forward.</h2>
          <p className="yr-prose mt-5">
            YR NOVATECH is an MSME-registered software development and technology company. We
            design, build and maintain custom software — from web and mobile applications to
            AI-powered tools and complete digital products.
          </p>
          <p className="yr-prose mt-4">
            Alongside our client work, we run structured, project-based internship programs that
            help students and aspiring engineers bridge the gap between academic learning and
            industry through hands-on work, guided projects and professional feedback.
          </p>

          <div className="mt-7 grid gap-4 sm:grid-cols-2">
            <div className="yr-mini-card">
              <span className="yr-mini-card__icon">
                <Eye aria-hidden="true" className="h-4 w-4" />
              </span>
              <h3 className="yr-mini-card__title">Our Vision</h3>
              <p className="yr-mini-card__text">{COMPANY.vision}</p>
            </div>
            <div className="yr-mini-card">
              <span className="yr-mini-card__icon">
                <Target aria-hidden="true" className="h-4 w-4" />
              </span>
              <h3 className="yr-mini-card__title">Our Mission</h3>
              <p className="yr-mini-card__text">{COMPANY.mission}</p>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Link to="/about" className="yr-btn yr-btn--primary">
              About Us
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            <Link to="/services" className="yr-text-link">
              What we build
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>
        </ScrollReveal>

        <ScrollReveal delay={120} className="relative">
          <div className="yr-intro-visual">
            <div className="yr-intro-frame">
              <img
                src={heroTech}
                alt="YR NOVATECH software engineering and technology illustration"
                width={1200}
                height={896}
                loading="lazy"
                decoding="async"
                className="yr-intro-frame__img"
              />
              <div className="yr-intro-frame__shade" aria-hidden="true" />
              <div className="yr-intro-frame__grid" aria-hidden="true" />
              <div className="yr-intro-frame__caption">
                <span className="yr-intro-frame__pill">Engineering · Design · Internships</span>
                <p className="yr-intro-frame__line">
                  Software built in reviewable stages, with documentation that outlives the launch.
                </p>
              </div>
            </div>

            <div className="yr-intro-badge">
              <span className="yr-intro-badge__logo">
                <img src={msmeLogo} alt="" width={36} height={36} loading="lazy" />
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-yr-text">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4 text-yr-accent" />
                  MSME Registered
                </p>
                <p className="mt-0.5 font-mono text-xs text-yr-muted">{COMPANY.udyam}</p>
              </div>
            </div>

            <div className="yr-intro-partners">
              <span className="yr-intro-partners__label">Collaborations</span>
              <div className="flex items-center gap-5">
                <a
                  href="https://www.skyrovix.online"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="yr-intro-partner"
                  aria-label="Skyrovix (opens in a new tab)"
                >
                  <img
                    src={skyrovixLogo}
                    alt="Skyrovix"
                    width={414}
                    height={120}
                    loading="lazy"
                    className="h-8 w-auto object-contain"
                  />
                </a>
                <span aria-hidden="true" className="h-6 w-px bg-yr-border" />
                <a
                  href="https://www.vinix.online"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="yr-intro-partner"
                  aria-label="Vinix (opens in a new tab)"
                >
                  <img
                    src={vinixLogo}
                    alt="Vinix"
                    width={361}
                    height={120}
                    loading="lazy"
                    className="h-8 w-auto object-contain"
                  />
                </a>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}
