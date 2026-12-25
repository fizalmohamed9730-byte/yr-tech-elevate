import { createFileRoute } from "@tanstack/react-router";
import { AdSlot } from "@/components/AdSlot";
import { AD_SLOTS } from "@/lib/ads";
import { BackToTop, ScrollProgress } from "@/components/home/HomeChrome";
import { Hero } from "@/components/home/Hero";
import { CompanyIntro } from "@/components/home/CompanyIntro";
import { ServicesShowcase } from "@/components/home/ServicesShowcase";
import { FeaturedProjects } from "@/components/home/FeaturedProjects";
import { InternshipShowcase } from "@/components/home/InternshipShowcase";
import { TechEcosystem } from "@/components/home/TechEcosystem";
import { WhyChoose } from "@/components/home/WhyChoose";
import { HomeFaq } from "@/components/home/HomeFaq";
import { HomeTestimonials } from "@/components/home/HomeTestimonials";
import { ContactCta } from "@/components/home/ContactCta";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      {
        title: "YR NOVATECH | Innovate. Develop. Deliver.",
      },
      {
        name: "description",
        content:
          "YR NOVATECH is an MSME-registered technology company building web, mobile, AI and data solutions, and running project-based internships across six engineering domains.",
      },
      {
        property: "og:title",
        content: "YR NOVATECH | Innovate. Develop. Deliver.",
      },
      {
        property: "og:description",
        content:
          "Modern software, digital solutions and technology-driven experiences — plus structured, project-based internships across Full Stack, AI/ML, UI/UX, Python, C++ and Cyber Security.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://yrnovatech.in/" },
      { property: "og:image", content: "https://yrnovatech.in/og-image.png" },
      { property: "og:image:width", content: "1024" },
      { property: "og:image:height", content: "682" },
      { property: "og:image:alt", content: "YR NOVATECH logo" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "YR NOVATECH | Innovate. Develop. Deliver." },
      {
        name: "twitter:description",
        content:
          "MSME-registered technology company building web, mobile, AI and data solutions, with project-based internships across six engineering domains.",
      },
      { name: "twitter:image", content: "https://yrnovatech.in/og-image.png" },
    ],
    links: [{ rel: "canonical", href: "https://yrnovatech.in/" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: "YR NOVATECH",
          url: "https://yrnovatech.in",
          publisher: {
            "@type": "Organization",
            name: "YR NOVATECH",
            url: "https://yrnovatech.in",
          },
        }),
      },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <div className="yr-home">
      <ScrollProgress />
      <Hero />
      <CompanyIntro />
      <ServicesShowcase />
      <FeaturedProjects />
      <InternshipShowcase />
      <TechEcosystem />
      <WhyChoose />
      <HomeFaq />
      <AdSlot slot={AD_SLOTS.homeInline} className="yr-home-ad" />
      <HomeTestimonials />
      <ContactCta />
      <BackToTop />
    </div>
  );
}
