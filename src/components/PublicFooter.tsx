import { Link } from "@tanstack/react-router";
import { ArrowUp, Instagram, Linkedin, Mail, ShieldCheck, Youtube } from "lucide-react";
import logoUrl from "@/assets/yr-tech-logo-public.webp";
import { COMPANY } from "@/lib/company";

function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

const socialLinks = [
  { href: COMPANY.linkedin, label: "LinkedIn", Icon: Linkedin },
  { href: COMPANY.instagram, label: "Instagram", Icon: Instagram },
  { href: "https://www.youtube.com/@yrnovatech", label: "YouTube", Icon: Youtube },
  { href: "https://x.com/yrnovatech", label: "X", Icon: XIcon },
] as const;

const companyLinks = [
  { to: "/about", label: "About Us" },
  { to: "/services", label: "Services" },
  { to: "/careers", label: "Careers" },
  { to: "/contact", label: "Contact" },
] as const;

const internshipLinks = [
  { to: "/internship", label: "Program Overview", hash: undefined },
  { to: "/internship", label: "Domains & Tasks", hash: "domains" },
  { to: "/internship", label: "Certificate Process", hash: "certificate" },
  { to: "/auth", label: "Apply Now", hash: undefined },
] as const;

const learnLinks = [
  { to: "/resources", label: "Technology Resources", hash: undefined },
  { to: "/projects", label: "Projects & Case Studies", hash: undefined },
  { to: "/faq", label: "FAQ", hash: undefined },
  { to: "/internship", label: "Verify a Certificate", hash: "verify" },
] as const;

/**
 * Public marketing footer. Authenticated areas keep the original footer.
 */
export function PublicFooter() {
  const scrollToTop = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  };

  return (
    <footer className="yr-footer mt-0">
      <div className="yr-footer__glow" aria-hidden="true" />
      <div className="relative mx-auto w-full max-w-7xl px-5 pb-8 pt-14 sm:px-6 lg:px-8 lg:pt-16">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8">
          <div className="sm:col-span-2 lg:col-span-4">
            <Link to="/" className="yr-footer-brand" aria-label="YR NOVATECH — Home">
              <span className="yr-footer-brand__plate" aria-hidden="true">
                <img
                  src={logoUrl}
                  alt=""
                  width={384}
                  height={256}
                  decoding="async"
                  loading="lazy"
                />
              </span>
              <span className="yr-footer-brand__text">
                <span className="yr-footer-brand__name">YR NOVATECH</span>
                <span className="yr-footer-brand__tag">Innovate. Develop. Deliver.</span>
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-[15px] leading-relaxed text-yr-muted">
              MSME-registered technology company building web, mobile, AI and data solutions — and
              running structured, project-based internships for emerging engineers.
            </p>
            <div className="mt-4 flex flex-col items-start gap-1 text-[15px]">
              <a href={`mailto:${COMPANY.email}`} className="yr-footer__link gap-2">
                <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-yr-accent-3" />
                {COMPANY.email}
              </a>
              <p className="inline-flex items-center gap-2 py-2 text-[13px] text-yr-muted">
                <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-yr-accent-3" />
                MSME / Udyam: <span className="font-mono text-yr-text">{COMPANY.udyam}</span>
              </p>
            </div>
            <div className="mt-4 flex gap-2.5">
              {socialLinks.map(({ href, label, Icon }) => (
                <a
                  key={label}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${label} (opens in a new tab)`}
                  className="yr-social-link"
                >
                  <Icon className="h-[18px] w-[18px]" />
                </a>
              ))}
            </div>
          </div>

          <div className="lg:col-span-2">
            <h3 className="yr-footer__heading">Company</h3>
            <ul className="mt-2 space-y-1">
              {companyLinks.map((link) => (
                <li key={link.label}>
                  <Link to={link.to} className="yr-footer__link">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="yr-footer__heading">Internship</h3>
            <ul className="mt-2 space-y-1">
              {internshipLinks.map((link) => (
                <li key={link.label}>
                  <Link to={link.to} hash={link.hash} className="yr-footer__link">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="yr-footer__heading">Learn</h3>
            <ul className="mt-2 space-y-1">
              {learnLinks.map((link) => (
                <li key={link.label}>
                  <Link to={link.to} hash={link.hash} className="yr-footer__link">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <h3 className="yr-footer__heading">Start a conversation</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-yr-muted">
              Have a product to build, a process to improve, or a question about the internship?
              Tell us what you are working towards.
            </p>
            <Link to="/contact" className="yr-footer__cta mt-4">
              Contact Us
            </Link>
            <p className="mt-3 text-[13px] leading-relaxed text-yr-muted">
              {COMPANY.founder}
              <br />
              {COMPANY.founderTitle}
            </p>
          </div>
        </div>

        <div className="yr-footer__bottom mt-10 flex flex-col gap-3 border-t pt-5 lg:flex-row lg:items-center lg:justify-between">
          <p className="text-[13px] text-yr-muted">
            © {new Date().getFullYear()} {COMPANY.name}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link to="/privacy-policy" className="yr-footer__link">
              Privacy Policy
            </Link>
            <span aria-hidden="true" className="hidden h-3 w-px bg-yr-border sm:block" />
            <Link to="/terms-and-conditions" className="yr-footer__link">
              Terms &amp; Conditions
            </Link>
            <span aria-hidden="true" className="hidden h-3 w-px bg-yr-border sm:block" />
            <Link to="/refund-policy" className="yr-footer__link">
              Refund Policy
            </Link>
          </div>
          <button
            type="button"
            onClick={scrollToTop}
            className="yr-footer__top"
            aria-label="Back to top"
          >
            <ArrowUp aria-hidden="true" className="h-4 w-4" />
            <span>Back to top</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
