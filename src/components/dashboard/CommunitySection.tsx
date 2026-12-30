import type { ComponentType, SVGProps } from "react";
import { ExternalLink, HeartHandshake, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  COMMUNITY_PROFILES,
  type CommunityProfile,
  type CommunityProfileId,
} from "@/config/community";

function InstagramGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function LinkedInGlyph(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.07 2.07 0 1 1 0-4.14 2.07 2.07 0 0 1 0 4.14zM7.12 20.45H3.55V9h3.57v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0z" />
    </svg>
  );
}

const PLATFORM_STYLES: Record<
  CommunityProfileId,
  {
    Icon: ComponentType<SVGProps<SVGSVGElement>>;
    badge: string;
    glow: string;
    cardHover: string;
    button: string;
  }
> = {
  instagram: {
    Icon: InstagramGlyph,
    badge:
      "bg-[linear-gradient(135deg,#f9ce34_0%,#ee2a7b_48%,#6228d7_100%)] text-white shadow-[0_10px_24px_-10px_rgba(238,42,123,0.75)]",
    glow: "bg-[#ee2a7b]/15",
    cardHover: "hover:border-[#ee2a7b]/35",
    button:
      "bg-[linear-gradient(135deg,#f58529_0%,#dd2a7b_50%,#8134af_100%)] text-white shadow-sm hover:brightness-105",
  },
  linkedin: {
    Icon: LinkedInGlyph,
    badge: "bg-[#0a66c2] text-white shadow-[0_10px_24px_-10px_rgba(10,102,194,0.75)]",
    glow: "bg-[#0a66c2]/15",
    cardHover: "hover:border-[#0a66c2]/40",
    button: "bg-[#0a66c2] text-white shadow-sm hover:bg-[#0958a6]",
  },
};

function CommunityCard({ profile }: { profile: CommunityProfile }) {
  const styles = PLATFORM_STYLES[profile.id];
  const Icon = styles.Icon;

  return (
    <Card
      className={`group relative flex h-full flex-col overflow-hidden border-border/60 bg-card p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${styles.cardHover}`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full blur-2xl ${styles.glow}`}
      />

      <div className="relative flex h-full flex-col">
        <div className="flex items-start justify-between gap-3">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${styles.badge}`}
          >
            <Icon className="h-6 w-6" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
            Official profile
          </span>
        </div>

        <div className="mt-4 space-y-1">
          <h4 className="text-base font-semibold tracking-tight text-foreground">{profile.name}</h4>
          <p className="text-xs font-medium text-muted-foreground">{profile.handle}</p>
        </div>

        <p className="mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">
          {profile.description}
        </p>

        <Button
          asChild
          className={`mt-5 h-10 w-full gap-2 rounded-xl font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${styles.button}`}
        >
          <a
            href={profile.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${profile.ctaLabel} (opens in a new tab)`}
          >
            {profile.ctaLabel}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        </Button>
      </div>
    </Card>
  );
}

/**
 * Optional community section for the intern dashboard.
 *
 * Following social accounts is purely informational: this component performs
 * no verification, stores no follow state, and never gates dashboard features.
 */
export function CommunitySection({ className = "" }: { className?: string }) {
  return (
    <Card className={`overflow-hidden border-border/60 bg-card shadow-sm ${className}`}>
      <div className="border-b border-border/40 bg-gradient-to-r from-primary/5 via-transparent to-primary/5 p-5 md:p-6 md:pb-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
              <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
              Community
            </div>
            <h3 className="text-lg font-semibold tracking-tight text-foreground sm:text-xl">
              Join our growing community
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">
              Follow YR NOVATECH for practical tech content, internship updates, and career
              opportunities.
            </p>
          </div>
          <Badge
            variant="outline"
            className="w-fit shrink-0 border-border/60 bg-background/60 text-xs font-medium text-muted-foreground"
          >
            Optional
          </Badge>
        </div>
      </div>

      <div className="space-y-4 p-5 md:p-6">
        <div className="grid gap-4 md:grid-cols-2">
          {COMMUNITY_PROFILES.map((profile) => (
            <CommunityCard key={profile.id} profile={profile} />
          ))}
        </div>

        <div
          role="note"
          className="flex items-start gap-2.5 rounded-xl border border-border/50 bg-muted/30 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground"
        >
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <p>
            <span className="font-medium text-foreground">Following is completely optional.</span>{" "}
            It never affects your tasks, dashboard access, certificate, or payments.
          </p>
        </div>
      </div>
    </Card>
  );
}
