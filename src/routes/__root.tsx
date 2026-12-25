import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Toaster } from "@/components/ui/sonner";
import { COMPANY } from "@/lib/company";
import { ADSENSE_CLIENT, isAdBlockedPath } from "@/lib/ads";
import {
  applyPublicTheme,
  clearPublicThemeScope,
  isPublicSitePath,
  readPublicThemeMode,
  syncLegacyAppTheme,
} from "@/lib/theme";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    console.error("[ErrorBoundary]", error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "YR NOVATECH - Innovate. Develop. Deliver." },
      {
        name: "description",
        content:
          "YR NOVATECH is an MSME-registered software development and technology company building web and mobile applications, data and AI solutions, and structured project-based internships for students and aspiring engineers.",
      },
      { name: "author", content: "YR NOVATECH" },
      { name: "robots", content: "index, follow, max-image-preview:large" },
      { name: "theme-color", content: "#2563eb" },
      { name: "google-adsense-account", content: ADSENSE_CLIENT },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "YR NOVATECH" },
      { property: "og:title", content: "YR NOVATECH - Innovate. Develop. Deliver." },
      {
        property: "og:description",
        content:
          "Software development, data and AI solutions, and project-based internships from an MSME-registered technology company.",
      },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "YR NOVATECH" },
      { property: "og:locale", content: "en_IN" },
      { property: "og:url", content: "https://yrnovatech.in" },
      { property: "og:image", content: "https://yrnovatech.in/og-image.png" },
      { property: "og:image:width", content: "1024" },
      { property: "og:image:height", content: "682" },
      { property: "og:image:alt", content: "YR NOVATECH logo" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "YR NOVATECH - Innovate. Develop. Deliver." },
      {
        name: "twitter:description",
        content: "Software development, data and AI solutions, and project-based internships.",
      },
      { name: "twitter:image", content: "https://yrnovatech.in/og-image.png" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/__fallback/yr-tech-logo.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon-180.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "YR NOVATECH",
          url: "https://yrnovatech.in",
          logo: "https://yrnovatech.in/og-image.png",
          email: COMPANY.email,
          description:
            "MSME-registered software development and technology company building web and mobile applications, data and AI solutions, and project-based internships.",
          address: { "@type": "PostalAddress", addressCountry: "IN" },
          sameAs: [COMPANY.instagram, COMPANY.linkedin],
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "YR NOVATECH",
          url: "https://yrnovatech.in",
          publisher: { "@type": "Organization", name: "YR NOVATECH" },
        }),
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=location.pathname.split("?")[0].split("#")[0];var pub=p==="/"||p==="/about"||p==="/services"||p==="/internship"||p==="/projects"||p==="/resources"||p==="/faq"||p==="/careers"||p==="/contact"||p==="/privacy-policy"||p==="/terms-and-conditions"||p==="/terms"||p==="/refund-policy"||p.indexOf("/resources/")===0;var r=document.documentElement;if(pub){var m=localStorage.getItem("yr-public-theme");if(m!=="light"&&m!=="dark"&&m!=="system")m="dark";var d=m==="system"?window.matchMedia("(prefers-color-scheme: dark)").matches:m==="dark";r.classList.remove("dark");r.dataset.yrTheme=d?"dark":"light";r.dataset.yrThemeMode=m;r.style.colorScheme=d?"dark":"light";}else{var t=localStorage.getItem("theme");var k=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(k)r.classList.add("dark");}}catch(e){}})();`,
          }}
        />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { pathname, hash } = useRouterState({
    select: (state) => state.location,
  });
  // The admin console renders its own chrome (sidebar, header, footer-free main).
  // Hiding the marketing header/footer here keeps /admin a focused workspace.
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  // Public marketing pages use the isolated public theme and public chrome.
  // Authenticated areas and auth/registration screens keep the original
  // theme mechanism and header/footer untouched.
  const isPublicRoute = isPublicSitePath(pathname);

  useEffect(() => {
    if (isPublicRoute) {
      applyPublicTheme(readPublicThemeMode());
    } else {
      clearPublicThemeScope();
      syncLegacyAppTheme();
    }
  }, [isPublicRoute]);

  useEffect(() => {
    if (!isAdBlockedPath(pathname, hash)) return;

    const removeAds = (root: ParentNode) => {
      root
        .querySelectorAll("ins.adsbygoogle, .google-auto-placed")
        .forEach((node) => node.remove());
    };

    removeAds(document);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) removeAds(node);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname, hash]);

  // Development-only egress diagnostics. The `import.meta.env.DEV` check is
  // statically evaluated at build time, so this whole block is dead-code
  // eliminated from production bundles.
  useEffect(() => {
    if (import.meta.env.DEV) {
      void import("@/lib/supabase-diagnostics").then((m) => m.installSupabaseDiagnostics());
    }
  }, []);

  // Register the PWA service worker. Client-only and production-only; never
  // runs during SSR and never blocks rendering or auth bootstrap. The worker
  // itself only caches immutable hashed build assets and is network-only for
  // everything else (Supabase/auth/API/navigations), so it can never serve
  // stale authenticated data.
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      const onLoad = () => {
        void navigator.serviceWorker
          .register("/sw.js")
          .catch((err) => console.warn("[pwa] service worker registration failed:", err));
      };
      window.addEventListener("load", onLoad);
      return () => window.removeEventListener("load", onLoad);
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {isPublicRoute ? (
        <div className="yr-public flex min-h-screen flex-col">
          <Header variant="public" />
          <main className="flex-1">
            <Outlet />
          </main>
          <Footer variant="public" />
          <Toaster />
        </div>
      ) : (
        <div className="flex min-h-screen flex-col">
          {!isAdminRoute && <Header variant="app" />}
          <main className="flex-1">
            <Outlet />
          </main>
          {!isAdminRoute && <Footer variant="app" />}
          <Toaster />
        </div>
      )}
    </QueryClientProvider>
  );
}
