import { COMPANY } from "@/lib/company";

/**
 * Centralized community profile configuration.
 *
 * Profile URLs stay in `COMPANY` so every surface (dashboard, footer, metadata,
 * and contact page) reads the same official destinations.
 */
export const COMMUNITY_PROFILES = [
  {
    id: "instagram",
    name: "Instagram",
    handle: "@yrnovatech_official",
    description: "Tech content, internship updates and announcements.",
    ctaLabel: "Follow on Instagram",
    url: COMPANY.instagram,
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    handle: "YR NOVATECH",
    description: "Career opportunities, projects and company news.",
    ctaLabel: "Follow on LinkedIn",
    url: COMPANY.linkedin,
  },
] as const;

export type CommunityProfile = (typeof COMMUNITY_PROFILES)[number];
export type CommunityProfileId = CommunityProfile["id"];
