import { useEffect, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, LayoutDashboard, LogOut, ShieldCheck } from "lucide-react";
import logoUrl from "@/assets/yr-tech-logo-public.webp";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

const links = [
  { to: "/", label: "Home" },
  { to: "/about", label: "About Us" },
  { to: "/services", label: "Services" },
  { to: "/internship", label: "Internship" },
  { to: "/projects", label: "Projects" },
  { to: "/resources", label: "Resources" },
  { to: "/faq", label: "FAQ" },
  { to: "/careers", label: "Careers" },
  { to: "/contact", label: "Contact" },
] as const;

/**
 * Public marketing header. Rendered only on public routes; authenticated
 * dashboard/admin areas continue to use the original app header.
 */
export function PublicHeader() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isHome = pathname === "/";
  const [open, setOpen] = useState(false);
  const [adminDropdown, setAdminDropdown] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const adminRef = useRef<HTMLDivElement>(null);
  const { isAuthenticated, isAdmin, signOut } = useAuth();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
    setAdminDropdown(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (!adminDropdown) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!adminRef.current?.contains(event.target as Node)) setAdminDropdown(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [adminDropdown]);

  const overHero = isHome && !scrolled;

  return (
    <header
      className={cn(
        "yr-header z-50 w-full",
        isHome ? "fixed inset-x-0 top-0" : "sticky top-0",
        overHero ? "yr-header--over-hero" : "yr-header--surface",
        scrolled && "yr-header--scrolled",
      )}
    >
      <div className="yr-header__inner mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <div className="yr-header-logo min-w-0 shrink-0">
          <Link to="/" className="yr-brand" aria-label="YR NOVATECH — Home">
            <span className="yr-brand__plate" aria-hidden="true">
              <img src={logoUrl} alt="" width={384} height={256} decoding="async" />
            </span>
            <span className="yr-brand__text">
              <span className="yr-brand__name">YR NOVATECH</span>
              <span className="yr-brand__tag">Innovate. Develop. Deliver.</span>
            </span>
          </Link>
        </div>

        <nav
          className="yr-header__nav hidden items-center gap-0.5 xl:flex"
          aria-label="Main navigation"
        >
          {links.map((link) => {
            const active =
              link.to === "/"
                ? pathname === "/"
                : pathname === link.to || pathname.startsWith(`${link.to}/`);
            return (
              <Link
                key={link.to}
                to={link.to}
                aria-current={active ? "page" : undefined}
                className={cn("yr-nav-link", active && "yr-nav-link--active")}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <ThemeSwitcher className="hidden md:flex" />

          {isAuthenticated ? (
            <>
              <Link
                to="/dashboard"
                aria-label="Dashboard"
                title="Dashboard"
                className="yr-header-icon hidden md:inline-flex"
              >
                <LayoutDashboard aria-hidden="true" className="h-4 w-4" />
              </Link>

              {isAdmin && (
                <div className="relative hidden md:block" ref={adminRef}>
                  <button
                    type="button"
                    onClick={() => setAdminDropdown((value) => !value)}
                    aria-expanded={adminDropdown}
                    aria-haspopup="menu"
                    className="yr-header-account"
                  >
                    Admin
                    <ChevronDown
                      aria-hidden="true"
                      className={cn(
                        "h-3.5 w-3.5 transition-transform duration-200",
                        adminDropdown && "rotate-180",
                      )}
                    />
                  </button>
                  {adminDropdown && (
                    <div
                      role="menu"
                      className="yr-dropdown absolute right-0 top-[calc(100%+0.5rem)] w-48 rounded-xl p-1.5"
                    >
                      <Link
                        to="/admin"
                        role="menuitem"
                        onClick={() => setAdminDropdown(false)}
                        className="yr-dropdown__item flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
                      >
                        <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                        Admin Panel
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAdminDropdown(false);
                          void signOut();
                        }}
                        className="yr-dropdown__item flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm"
                      >
                        <LogOut aria-hidden="true" className="h-4 w-4" />
                        Sign out
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!isAdmin && (
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="yr-header-signout hidden md:inline-flex"
                >
                  Sign out
                </button>
              )}
            </>
          ) : (
            <Link to="/auth" className="yr-header-cta hidden md:inline-flex">
              Sign In
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
          )}

          <button
            type="button"
            className="yr-burger inline-flex xl:hidden"
            onClick={() => setOpen((value) => !value)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="yr-mobile-nav"
          >
            <span className="sr-only">Menu</span>
            <span
              aria-hidden="true"
              className={cn("yr-burger__line", open && "yr-burger__line--top")}
            />
            <span
              aria-hidden="true"
              className={cn("yr-burger__line", open && "yr-burger__line--bottom")}
            />
          </button>
        </div>
      </div>

      {open && (
        <div id="yr-mobile-nav" className="yr-mobile-panel xl:hidden">
          <nav
            aria-label="Mobile navigation"
            className="mx-auto flex w-full max-w-7xl flex-col px-4 pb-2 pt-2 sm:px-6"
          >
            {links.map((link, index) => {
              const active =
                link.to === "/"
                  ? pathname === "/"
                  : pathname === link.to || pathname.startsWith(`${link.to}/`);
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  style={{ animationDelay: `${index * 35}ms` }}
                  className={cn("yr-mobile-link", active && "yr-mobile-link--active")}
                >
                  <span>{link.label}</span>
                  {active && <span className="yr-mobile-link__dot" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>

          <div className="yr-mobile-extra mx-auto w-full max-w-7xl px-4 pb-5 pt-4 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium uppercase tracking-[0.16em]">Appearance</span>
              <ThemeSwitcher size="large" />
            </div>

            <div className="mt-4 flex flex-col gap-2">
              {isAuthenticated ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setOpen(false)}
                    className="yr-mobile-action yr-mobile-action--primary"
                  >
                    <LayoutDashboard aria-hidden="true" className="h-4 w-4" />
                    Dashboard
                    <ArrowRight aria-hidden="true" className="ml-auto h-4 w-4" />
                  </Link>
                  {isAdmin && (
                    <Link to="/admin" onClick={() => setOpen(false)} className="yr-mobile-action">
                      <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                      Admin Panel
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      void signOut();
                    }}
                    className="yr-mobile-action"
                  >
                    <LogOut aria-hidden="true" className="h-4 w-4" />
                    Sign out
                  </button>
                </>
              ) : (
                <Link
                  to="/auth"
                  onClick={() => setOpen(false)}
                  className="yr-mobile-action yr-mobile-action--primary"
                >
                  Sign In
                  <ArrowRight aria-hidden="true" className="ml-auto h-4 w-4" />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
