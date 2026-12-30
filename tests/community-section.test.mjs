import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const repoFile = (relativePath) => new URL(`../${relativePath}`, import.meta.url);

async function readRepoFile(relativePath) {
  return readFile(repoFile(relativePath), "utf8");
}

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing end marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

test("community profile URLs stay centralized in the company configuration", async () => {
  const company = await readRepoFile("src/lib/company.ts");
  const config = await readRepoFile("src/config/community.ts");
  const section = await readRepoFile("src/components/dashboard/CommunitySection.tsx");
  const dashboard = await readRepoFile("src/routes/_authenticated/dashboard.tsx");

  assert.match(company, /instagram:\s*"https:\/\/www\.instagram\.com\/yrnovatech_official\/"/);
  assert.match(company, /linkedin:\s*"https:\/\/www\.linkedin\.com\/company\/yr-novatech\/"/);
  assert.equal(
    (company.match(/https:\/\/www\.instagram\.com\/yrnovatech_official\//g) ?? []).length,
    1,
  );
  assert.equal(
    (company.match(/https:\/\/www\.linkedin\.com\/company\/yr-novatech\//g) ?? []).length,
    1,
  );

  assert.match(config, /import \{ COMPANY \} from "@\/lib\/company";/);
  assert.match(config, /url:\s*COMPANY\.instagram/);
  assert.match(config, /url:\s*COMPANY\.linkedin/);
  assert.doesNotMatch(config, /https?:\/\//);

  const companyProfileUrl =
    /https?:\/\/(?:www\.)?(?:instagram\.com\/yrnovatech_official|linkedin\.com\/company\/yr-novatech)/i;
  assert.doesNotMatch(section, companyProfileUrl);
  assert.doesNotMatch(dashboard, companyProfileUrl);
});

test("community section includes the required copy and safe external links", async () => {
  const config = await readRepoFile("src/config/community.ts");
  const section = await readRepoFile("src/components/dashboard/CommunitySection.tsx");

  assert.match(section, /Join our growing community/);
  assert.match(config, /Tech content, internship updates and announcements\./);
  assert.match(config, /Career opportunities, projects and company news\./);
  assert.match(config, /Follow on Instagram/);
  assert.match(config, /Follow on LinkedIn/);

  assert.match(section, /target="_blank"/);
  assert.match(section, /rel="noopener noreferrer"/);
  assert.match(section, /href=\{profile\.url\}/);
  assert.match(section, /aria-label=\{`\$\{profile\.ctaLabel\} \(opens in a new tab\)`\}/);

  assert.match(section, /Following is completely optional\./);
  assert.match(section, /never affects your tasks, dashboard access, certificate, or payments/);
});

test("community section is responsive, theme-aware and uses semantic design tokens", async () => {
  const section = await readRepoFile("src/components/dashboard/CommunitySection.tsx");

  assert.match(section, /grid gap-4 md:grid-cols-2/);
  assert.match(section, /sm:flex-row sm:items-start sm:justify-between/);
  assert.match(section, /bg-card/);
  assert.match(section, /text-foreground/);
  assert.match(section, /text-muted-foreground/);
  assert.match(section, /border-border/);
  assert.doesNotMatch(section, /\bbg-white\b|\btext-black\b|\bbg-black\b/);
});

test("dashboard navigation exposes Our Community and the section is on the overview homepage", async () => {
  const dashboard = await readRepoFile("src/routes/_authenticated/dashboard.tsx");

  assert.match(
    dashboard,
    /import \{ CommunitySection \} from "@\/components\/dashboard\/CommunitySection";/,
  );
  assert.match(
    dashboard,
    /<TabsTrigger value="community"[\s\S]*?<Users className="h-3\.5 w-3\.5" \/> Our Community\s*<\/TabsTrigger>/,
  );
  assert.match(
    dashboard,
    /<TabsContent value="community" className="space-y-6">\s*<CommunitySection \/>\s*<\/TabsContent>/,
  );
  assert.match(dashboard, /md:grid-cols-4 xl:grid-cols-8/);

  const overview = sliceBetween(
    dashboard,
    '<TabsContent value="overview" className="space-y-6">',
    "TAB 2: TASKS & ROADMAP",
  );
  assert.match(overview, /<CommunitySection \/>/);
});

test("community work does not touch authentication, data, certificate or payment logic", async () => {
  const section = await readRepoFile("src/components/dashboard/CommunitySection.tsx");
  const config = await readRepoFile("src/config/community.ts");
  const combined = `${section}\n${config}`;

  assert.doesNotMatch(
    combined,
    /supabase|createServerFn|cashfree|certificate-payments|user_roles|localStorage|sessionStorage/i,
  );
  assert.doesNotMatch(combined, /follower count|screenshot|follow back|verified follower/i);
});
