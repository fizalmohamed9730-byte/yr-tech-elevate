import { Link } from "@tanstack/react-router";
import { ArrowRight, Clock3, GraduationCap, Layers3, ShieldCheck, Sparkles } from "lucide-react";
import { HeroScene } from "./HeroScene";

const particles = [
  { left: "7%", top: "18%", size: 3, delay: "0s", duration: "12s" },
  { left: "15%", top: "72%", size: 2, delay: "1.6s", duration: "14s" },
  { left: "27%", top: "38%", size: 3, delay: "2.4s", duration: "16s" },
  { left: "39%", top: "82%", size: 2, delay: "0.8s", duration: "13s" },
  { left: "63%", top: "12%", size: 3, delay: "3.2s", duration: "15s" },
  { left: "81%", top: "58%", size: 2, delay: "2s", duration: "12s" },
  { left: "93%", top: "28%", size: 3, delay: "1s", duration: "14s" },
] as const;

export function Hero() {
  return (
    <section id="hero" className="yr-hero" aria-labelledby="yr-hero-heading">
      <div className="yr-hero__bg" aria-hidden="true">
        <div className="yr-hero__aurora yr-hero__aurora--a" />
        <div className="yr-hero__grid" />
        <div className="yr-hero__particles">
          {particles.map((particle, index) => (
            <span
              key={index}
              className="yr-hero-particle"
              style={{
                left: particle.left,
                top: particle.top,
                width: `${particle.size}px`,
                height: `${particle.size}px`,
                animationDelay: particle.delay,
                animationDuration: particle.duration,
              }}
            />
          ))}
        </div>
        <div className="yr-hero__vignette" />
      </div>

      <div className="yr-hero__inner relative mx-auto grid w-full max-w-7xl items-center gap-10 px-5 sm:px-6 lg:grid-cols-[48fr_52fr] lg:gap-4 lg:px-8 xl:gap-10">
        <div className="relative z-10 min-w-0">
          <p className="yr-hero-eyebrow yr-rise">
            <span className="yr-hero-eyebrow__dot" aria-hidden="true" />
            YR NOVATECH · TECHNOLOGY
          </p>

          <h1 id="yr-hero-heading" className="yr-hero-title mt-6">
            <span className="yr-hero-line yr-rise" style={{ animationDelay: "120ms" }}>
              Innovate.
            </span>
            <span
              className="yr-hero-line yr-hero-line--accent yr-rise"
              style={{ animationDelay: "210ms" }}
            >
              Develop.
            </span>
            <span className="yr-hero-line yr-rise" style={{ animationDelay: "300ms" }}>
              Deliver.
            </span>
          </h1>

          <p className="yr-hero-tagline yr-rise" style={{ animationDelay: "390ms" }}>
            Transforming ideas into digital experiences.
          </p>
          <p className="yr-hero-desc yr-rise" style={{ animationDelay: "470ms" }}>
            We build modern software, deliver digital solutions and create technology-driven
            experiences for a connected future.
          </p>

          <div
            className="yr-hero-actions yr-rise mt-7 flex flex-wrap items-center gap-3 sm:gap-4"
            style={{ animationDelay: "550ms" }}
          >
            <Link to="/services" className="yr-btn yr-btn--primary">
              Explore Our Services
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
            <Link to="/internship" className="yr-btn yr-btn--glass">
              <GraduationCap aria-hidden="true" className="h-4 w-4" />
              Discover Internships
            </Link>
          </div>

          <dl
            className="yr-hero-facts yr-rise mt-8 grid max-w-xl grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-2 lg:mt-6 xl:mt-8 xl:grid-cols-4"
            style={{ animationDelay: "630ms" }}
          >
            <div className="yr-hero-fact">
              <dt className="yr-hero-fact__label">
                <Layers3 aria-hidden="true" className="h-4 w-4" />
                Engineering domains
              </dt>
              <dd className="yr-hero-fact__value">6 tracks</dd>
            </div>
            <div className="yr-hero-fact">
              <dt className="yr-hero-fact__label">
                <Clock3 aria-hidden="true" className="h-4 w-4" />
                Internship duration
              </dt>
              <dd className="yr-hero-fact__value">1–3 months</dd>
            </div>
            <div className="yr-hero-fact">
              <dt className="yr-hero-fact__label">
                <Sparkles aria-hidden="true" className="h-4 w-4" />
                Learning model
              </dt>
              <dd className="yr-hero-fact__value">Project-based</dd>
            </div>
            <div className="yr-hero-fact">
              <dt className="yr-hero-fact__label">
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                Registered
              </dt>
              <dd className="yr-hero-fact__value">MSME · Udyam</dd>
            </div>
          </dl>
        </div>

        <div className="yr-hero-visual relative z-10 min-w-0">
          <HeroScene />
        </div>
      </div>
    </section>
  );
}
