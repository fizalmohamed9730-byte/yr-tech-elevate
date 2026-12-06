import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Compass,
  Database,
  Download,
  Globe2,
  Info,
  MonitorSmartphone,
  Search,
  ShieldCheck,
  TriangleAlert,
  Users,
} from "lucide-react";

import {
  EmptyState,
  IntegrationState,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ANALYTICS_COLORS,
  UNKNOWN_ANALYTICS_LABEL,
  displayAnalyticsValue,
  groupAnalytics,
  groupOtherDetails,
  type AnalyticsGroup,
  type DateRange,
} from "@/lib/admin";
import type { LucideIcon } from "lucide-react";

type AnalyticsRow = Record<string, unknown>;

function tooltipStyle(isDark: boolean) {
  return {
    backgroundColor: isDark ? "#0f172a" : "#ffffff",
    border: `1px solid ${isDark ? "rgba(255,255,255,0.12)" : "#e6eaf0"}`,
    borderRadius: "10px",
    boxShadow: "0 12px 32px -16px rgba(15,23,42,0.28)",
    fontSize: "12px",
    color: isDark ? "#f8fafc" : "#111827",
  } as const;
}

function AxisColors(isDark: boolean) {
  return {
    grid: isDark ? "rgba(255,255,255,0.07)" : "rgba(15,23,42,0.07)",
    tick: isDark ? "rgba(255,255,255,0.55)" : "#64748b",
  };
}

function Metric({
  label,
  value,
  hint,
  icon: Icon,
  tone = "blue",
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: "blue" | "emerald" | "amber" | "violet" | "slate";
}) {
  const tones = {
    blue: "bg-blue-50 text-blue-600 ring-blue-100",
    emerald: "bg-emerald-50 text-emerald-600 ring-emerald-100",
    amber: "bg-amber-50 text-amber-600 ring-amber-100",
    violet: "bg-violet-50 text-violet-600 ring-violet-100",
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
  } as const;

  return (
    <div className="rounded-xl border border-(--admin-card-border) bg-(--admin-card) p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-(--admin-text-secondary)">{label}</span>
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ring-1 ${tones[tone]}`}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-bold tracking-tight text-(--admin-text)">{value}</div>
      {hint && <div className="mt-1 text-[11px] text-(--admin-text-muted)">{hint}</div>}
    </div>
  );
}

function AnalyticsBars({
  groups,
  isDark,
  max = 10,
}: {
  groups: AnalyticsGroup[];
  isDark: boolean;
  max?: number;
}) {
  const data = groups.slice(0, max).map((group) => ({
    name: group.name,
    count: group.count,
    isUnknown: group.isUnknown,
  }));

  if (data.length === 0) return null;

  return (
    <div role="img" aria-label="Analytics distribution chart" className="w-full">
      <ResponsiveContainer width="100%" height={Math.max(220, data.length * 42)}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, bottom: 4, left: 8 }}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke={AxisColors(isDark).grid}
            horizontal={false}
          />
          <XAxis
            type="number"
            allowDecimals={false}
            fontSize={11}
            tickLine={false}
            axisLine={false}
            stroke={AxisColors(isDark).tick}
          />
          <YAxis
            type="category"
            dataKey="name"
            width={152}
            fontSize={11}
            tickLine={false}
            axisLine={false}
            stroke={AxisColors(isDark).tick}
            tick={{ fill: AxisColors(isDark).tick }}
          />
          <Tooltip
            contentStyle={tooltipStyle(isDark)}
            cursor={{ fill: isDark ? "rgba(255,255,255,0.04)" : "rgba(37,99,235,0.04)" }}
            formatter={(value: number) => [`${value} registrations`, "Count"]}
          />
          <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={24}>
            {data.map((entry, index) => (
              <Cell
                key={`${entry.name}-${index}`}
                fill={
                  entry.isUnknown ? "#f59e0b" : ANALYTICS_COLORS[index % ANALYTICS_COLORS.length]
                }
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function GroupTable({
  groups,
  label,
  emptyTitle,
  emptyDescription,
}: {
  groups: AnalyticsGroup[];
  label: string;
  emptyTitle: string;
  emptyDescription: string;
}) {
  if (groups.length === 0) {
    return <EmptyState icon={Database} title={emptyTitle} description={emptyDescription} compact />;
  }

  const max = groups[0]?.count || 1;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-(--admin-card-border)">
            <th className="px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)">
              {label}
            </th>
            <th className="px-3 py-2.5 text-right text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)">
              Registrations
            </th>
            <th className="px-3 py-2.5 text-right text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)">
              Share
            </th>
            <th className="w-[35%] px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-(--admin-text-muted)">
              Distribution
            </th>
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <tr
              key={group.key}
              className="border-b border-(--admin-card-border) transition-colors last:border-0 hover:bg-(--admin-table-hover)"
            >
              <td className="px-3 py-3">
                <div className="flex items-center gap-2">
                  {group.isUnknown && (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-50 text-amber-600 ring-1 ring-amber-200">
                      <AlertCircle className="h-3 w-3" aria-hidden="true" />
                    </span>
                  )}
                  <span className="font-medium text-(--admin-text)">{group.name}</span>
                </div>
              </td>
              <td className="px-3 py-3 text-right font-semibold text-(--admin-text)">
                {group.count}
              </td>
              <td className="px-3 py-3 text-right text-xs text-(--admin-text-secondary)">
                {group.percent}%
              </td>
              <td className="px-3 py-3">
                <div className="h-2 w-full overflow-hidden rounded-full bg-(--admin-progress-bg)">
                  <div
                    className={`h-full rounded-full ${group.isUnknown ? "bg-amber-400" : "bg-blue-500"}`}
                    style={{ width: `${Math.max(3, Math.round((group.count / max) * 100))}%` }}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CountryAnalyticsSection({
  rows,
  range,
  missingColumns,
  loading,
  isDark,
  onExport,
  onOpenDiscovery,
}: {
  rows: AnalyticsRow[];
  range: DateRange;
  missingColumns: boolean;
  loading: boolean;
  isDark: boolean;
  onExport: (groups: AnalyticsGroup[]) => void;
  onOpenDiscovery: () => void;
}) {
  const [query, setQuery] = useState("");

  const groups = useMemo(() => groupAnalytics(rows, "country", { includeUnknown: true }), [rows]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((group) => group.name.toLowerCase().includes(q));
  }, [groups, query]);

  const known = groups.filter((group) => !group.isUnknown);
  const unknown = groups.find((group) => group.isUnknown);
  const top = known[0];
  const total = rows.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
            Country Analytics
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
            Registration geography from stored profile values only. Blank or NULL country fields are
            shown as {UNKNOWN_ANALYTICS_LABEL}; they are never inferred or backfilled.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
            onClick={() => onExport(filtered)}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button
            type="button"
            className="h-9 gap-1.5 bg-blue-600 text-xs text-white hover:bg-blue-700"
            onClick={onOpenDiscovery}
          >
            <Compass className="h-3.5 w-3.5" /> Discovery analytics
          </Button>
        </div>
      </div>

      {missingColumns ? (
        <IntegrationState
          icon={TriangleAlert}
          title="Country columns are not present in the connected database"
          description="The dashboard will not infer country data. Apply the already-documented additive migration in Supabase, or confirm the deployed schema, before this module can display values."
          bullets={[
            "Existing registrations are not modified.",
            "No country values are generated or backfilled.",
            "The rest of the dashboard remains available.",
          ]}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Registrations in range" value={total} hint={range.label} icon={Users} />
            <Metric
              label="Reported countries"
              value={known.length}
              hint={known.length === 1 ? "distinct country" : "distinct countries"}
              icon={Globe2}
              tone="violet"
            />
            <Metric
              label="Top country"
              value={top?.name ?? "No reported country"}
              hint={top ? `${top.count} registrations (${top.percent}%)` : "No stored values"}
              icon={BarChart3}
              tone="emerald"
            />
            <Metric
              label={UNKNOWN_ANALYTICS_LABEL}
              value={unknown?.count ?? 0}
              hint={unknown ? `${unknown.percent}% of registrations` : "No missing values in range"}
              icon={AlertCircle}
              tone="amber"
            />
          </div>

          <SectionCard
            title="Registrations by country"
            description={`Stored country values only, filtered by ${range.label.toLowerCase()}.`}
            bodyClassName="p-0"
            actions={
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--admin-text-muted)" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search countries"
                  aria-label="Search countries"
                  className="h-8 w-48 border-(--admin-input-border) bg-(--admin-input) pl-8 text-xs text-(--admin-text)"
                />
              </div>
            }
          >
            {loading ? (
              <div className="p-5">
                <EmptyState
                  title="Loading country analytics"
                  description="Reading stored registration values."
                  compact
                />
              </div>
            ) : (
              <>
                <div className="border-b border-(--admin-card-border) px-3 py-4 sm:px-5">
                  <AnalyticsBars groups={filtered} isDark={isDark} max={8} />
                </div>
                <GroupTable
                  groups={filtered}
                  label="Country"
                  emptyTitle={
                    total === 0
                      ? "No registrations in this date range"
                      : "No countries match your search"
                  }
                  emptyDescription={
                    total === 0
                      ? "Change the date range or wait for new registrations."
                      : "Try a different country name."
                  }
                />
              </>
            )}
          </SectionCard>

          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
            <div className="flex items-start gap-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-blue-900">
                <span className="font-semibold">Data integrity:</span> {UNKNOWN_ANALYTICS_LABEL}{" "}
                represents registrations whose stored country value is empty, NULL, or only
                whitespace. Those records are left unchanged in the database. This dashboard does
                not use IP geolocation or infer a country.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function DiscoveryAnalyticsSection({
  rows,
  range,
  missingColumns,
  loading,
  isDark,
  onExport,
  onOpenCountry,
}: {
  rows: AnalyticsRow[];
  range: DateRange;
  missingColumns: boolean;
  loading: boolean;
  isDark: boolean;
  onExport: (groups: AnalyticsGroup[]) => void;
  onOpenCountry: () => void;
}) {
  const [query, setQuery] = useState("");

  const groups = useMemo(
    () => groupAnalytics(rows, "discovery_source", { includeUnknown: true }),
    [rows],
  );
  const otherDetails = useMemo(() => groupOtherDetails(rows), [rows]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((group) => group.name.toLowerCase().includes(q));
  }, [groups, query]);

  const known = groups.filter((group) => !group.isUnknown);
  const unknown = groups.find((group) => group.isUnknown);
  const top = known[0];
  const total = rows.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
            Discovery Analytics
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
            How students report finding YR NOVATECH, using only stored discovery fields. Missing
            answers appear as {UNKNOWN_ANALYTICS_LABEL}. Values are grouped case-insensitively
            without rewriting source records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-9 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
            onClick={() => onExport(filtered)}
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button
            type="button"
            className="h-9 gap-1.5 bg-blue-600 text-xs text-white hover:bg-blue-700"
            onClick={onOpenCountry}
          >
            <Globe2 className="h-3.5 w-3.5" /> Country analytics
          </Button>
        </div>
      </div>

      {missingColumns ? (
        <IntegrationState
          icon={TriangleAlert}
          title="Discovery columns are not present in the connected database"
          description="Discovery analytics cannot display until the documented additive columns are present. No values are inferred or fabricated."
          bullets={[
            "Existing registrations remain unchanged.",
            "Missing answers are not replaced with a guessed source.",
            "Apply the documented migration only after approval.",
          ]}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Registrations in range" value={total} hint={range.label} icon={Users} />
            <Metric
              label="Reported sources"
              value={known.length}
              hint={known.length === 1 ? "distinct source" : "distinct sources"}
              icon={Compass}
              tone="violet"
            />
            <Metric
              label="Top source"
              value={top?.name ?? "No reported source"}
              hint={top ? `${top.count} registrations (${top.percent}%)` : "No stored values"}
              icon={ArrowUpRight}
              tone="emerald"
            />
            <Metric
              label={UNKNOWN_ANALYTICS_LABEL}
              value={unknown?.count ?? 0}
              hint={unknown ? `${unknown.percent}% of registrations` : "No missing values in range"}
              icon={AlertCircle}
              tone="amber"
            />
          </div>

          <SectionCard
            title="How students found YR NOVATECH"
            description={`Stored discovery values only, filtered by ${range.label.toLowerCase()}.`}
            bodyClassName="p-0"
            actions={
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--admin-text-muted)" />
                <Input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search sources"
                  aria-label="Search discovery sources"
                  className="h-8 w-48 border-(--admin-input-border) bg-(--admin-input) pl-8 text-xs text-(--admin-text)"
                />
              </div>
            }
          >
            {loading ? (
              <div className="p-5">
                <EmptyState
                  title="Loading discovery analytics"
                  description="Reading stored registration values."
                  compact
                />
              </div>
            ) : (
              <>
                <div className="border-b border-(--admin-card-border) px-3 py-4 sm:px-5">
                  <AnalyticsBars groups={filtered} isDark={isDark} max={8} />
                </div>
                <GroupTable
                  groups={filtered}
                  label="Discovery source"
                  emptyTitle={
                    total === 0
                      ? "No registrations in this date range"
                      : "No sources match your search"
                  }
                  emptyDescription={
                    total === 0
                      ? "Change the date range or wait for new registrations."
                      : "Try a different source name."
                  }
                />
              </>
            )}
          </SectionCard>

          <SectionCard
            title="“Other” responses"
            description="Free-text details supplied only when the student selected “Other”."
            bodyClassName="p-0"
          >
            {otherDetails.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={Compass}
                  title="No stored “Other” details in this range"
                  description="No free-text values were recorded. Nothing is inferred."
                  compact
                />
              </div>
            ) : (
              <GroupTable
                groups={otherDetails}
                label="Stored detail"
                emptyTitle="No stored “Other” details"
                emptyDescription="No free-text values were recorded."
              />
            )}
          </SectionCard>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-amber-900">
                <span className="font-semibold">Data integrity:</span> {UNKNOWN_ANALYTICS_LABEL}{" "}
                means the stored discovery source is blank, NULL, or whitespace. Those records are
                unchanged in the database. No source is guessed from referrers, campaigns, or
                browsing behaviour.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function WebsiteAnalyticsSection({
  registrations,
  range,
  isDark,
  onOpenDiscovery,
}: {
  registrations: number;
  range: DateRange;
  isDark: boolean;
  onOpenDiscovery: () => void;
}) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">Website Analytics</h1>
        <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
          Visitor and traffic analytics require a verified website analytics provider. No provider
          is connected to this application, so visitor metrics are intentionally unavailable.
        </p>
      </div>

      <IntegrationState
        icon={MonitorSmartphone}
        title="Website analytics integration required"
        description="This dashboard does not report visitors, sessions, page views, bounce rate, or traffic sources because no reliable analytics provider is connected. Registration counts are shown separately below and must never be interpreted as website visitors."
        bullets={[
          "No visitor numbers are estimated or inferred.",
          "No analytics script, cookie, or provider configuration is changed by this dashboard.",
          "Connect a verified provider only after a separate, approved integration task.",
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        <SectionCard
          title="Registrations recorded"
          description="Stored profiles in the selected date range."
        >
          <div className="flex items-end justify-between gap-4">
            <div>
              <div className="text-4xl font-bold tracking-tight text-(--admin-text)">
                {registrations}
              </div>
              <div className="mt-1 text-xs text-(--admin-text-muted)">{range.label}</div>
            </div>
            <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 ring-1 ring-blue-200">
              Registrations only
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-(--admin-text-secondary)">
            This is a database registration count. It is not a visitor, session, or page-view metric
            and cannot be used as one.
          </p>
        </SectionCard>

        <SectionCard
          title="What will be required"
          description="A provider-backed integration, not fabricated data."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["Visitor and session metrics", "Requires a connected, verified analytics source."],
              ["Traffic acquisition", "Requires provider-side source and campaign reporting."],
              ["Page performance", "Requires a provider that records page-level events."],
              ["Consent and privacy", "Must follow the organisation’s cookie and privacy policy."],
            ].map(([title, description]) => (
              <div
                key={title}
                className="rounded-lg border border-(--admin-card-border) bg-(--admin-surface, #fafbfc) p-3"
              >
                <div className="text-xs font-semibold text-(--admin-text)">{title}</div>
                <p className="mt-1 text-[11px] leading-relaxed text-(--admin-text-muted)">
                  {description}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
              onClick={onOpenDiscovery}
            >
              <Compass className="h-3.5 w-3.5" /> View Discovery analytics
            </Button>
            <span className="text-[11px] text-(--admin-text-muted)">
              Provider configuration is outside this task.
            </span>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

export function AnalyticsOverviewSection({
  profiles,
  internships,
  submissions,
  projectSubmissions,
  countryGroups,
  discoveryGroups,
  range,
  missingColumns,
  isDark,
  onNavigate,
}: {
  profiles: AnalyticsRow[];
  internships: AnalyticsRow[];
  submissions: AnalyticsRow[];
  projectSubmissions: AnalyticsRow[];
  countryGroups: AnalyticsGroup[];
  discoveryGroups: AnalyticsGroup[];
  range: DateRange;
  missingColumns: boolean;
  isDark: boolean;
  onNavigate: (section: "country" | "discovery" | "website" | "reports") => void;
}) {
  const active = internships.filter((row) => row.status === "active").length;
  const completed = internships.filter((row) => row.status === "completed").length;
  const pendingApps = internships.filter((row) => row.status === "pending").length;
  const approvedSubs = submissions.filter((row) => row.status === "approved").length;
  const pendingSubs = submissions.filter(
    (row) =>
      row.status === "pending" || row.status === "pending_review" || row.status === "resubmit",
  ).length;
  const pendingProjects = projectSubmissions.filter((row) => row.status === "pending").length;
  const knownCountries = countryGroups.filter((group) => !group.isUnknown);
  const knownSources = discoveryGroups.filter((group) => !group.isUnknown);

  const funnel = [
    { name: "Registered", value: profiles.length, color: "#2563eb" },
    { name: "Applied", value: internships.length, color: "#0891b2" },
    { name: "Active", value: active, color: "#059669" },
    { name: "Completed", value: completed, color: "#7c3aed" },
  ];

  const statusData = [
    { name: "Active", value: active, color: "#059669" },
    { name: "Pending", value: pendingApps, color: "#d97706" },
    { name: "Completed", value: completed, color: "#2563eb" },
    {
      name: "Cancelled",
      value: internships.filter((row) => row.status === "cancelled").length,
      color: "#dc2626",
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
          Analytics Overview
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
          Program and submission metrics from stored records, plus the current state of country,
          discovery, and website analytics. Range: {range.label}.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Registrations"
          value={profiles.length}
          icon={Users}
          tone="blue"
          hint={range.label}
          onClick={() => onNavigate("country")}
        />
        <StatCard
          label="Applications"
          value={internships.length}
          icon={BarChart3}
          tone="cyan"
          hint={`${pendingApps} pending`}
        />
        <StatCard
          label="Approved task submissions"
          value={approvedSubs}
          icon={ShieldCheck}
          tone="emerald"
          hint={`${pendingSubs} awaiting review`}
        />
        <StatCard
          label="Pending project reviews"
          value={pendingProjects}
          icon={Database}
          tone="amber"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Application funnel" description="Stored internship lifecycle counts.">
          <div className="space-y-3">
            {funnel.map((item) => (
              <div key={item.name}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-(--admin-text-secondary)">{item.name}</span>
                  <span className="font-semibold text-(--admin-text)">{item.value}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-(--admin-progress-bg)">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(2, Math.round((item.value / Math.max(1, profiles.length)) * 100))}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Internship status mix" description="No inferred or projected values.">
          <div className="grid gap-3 sm:grid-cols-[180px_1fr] sm:items-center">
            <div className="relative">
              <ResponsiveContainer width="100%" height={170}>
                <PieChart>
                  <Pie
                    data={statusData}
                    dataKey="value"
                    innerRadius={44}
                    outerRadius={68}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {statusData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle(isDark)} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center">
                <div>
                  <div className="text-xl font-bold text-(--admin-text)">{internships.length}</div>
                  <div className="text-[10px] text-(--admin-text-muted)">applications</div>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              {statusData.map((entry) => (
                <div key={entry.name} className="flex items-center gap-2 text-xs">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: entry.color }}
                  />
                  <span className="text-(--admin-text-secondary)">{entry.name}</span>
                  <span className="ml-auto font-medium text-(--admin-text)">{entry.value}</span>
                </div>
              ))}
            </div>
          </div>
        </SectionCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard
          title="Country analytics"
          description={
            missingColumns
              ? "Columns not present in the connected database."
              : `${knownCountries.length} reported ${knownCountries.length === 1 ? "country" : "countries"}; ${countryGroups.find((g) => g.isUnknown)?.count ?? 0} unknown.`
          }
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => onNavigate("country")}
            >
              Open
            </Button>
          }
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <Globe2 className="h-5 w-5" />
            </div>
            <div>
              <div className="text-2xl font-bold text-(--admin-text)">{knownCountries.length}</div>
              <div className="text-[11px] text-(--admin-text-muted)">stored countries in range</div>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Discovery analytics"
          description={
            missingColumns
              ? "Columns not present in the connected database."
              : `${knownSources.length} reported ${knownSources.length === 1 ? "source" : "sources"}; ${discoveryGroups.find((g) => g.isUnknown)?.count ?? 0} unknown.`
          }
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => onNavigate("discovery")}
            >
              Open
            </Button>
          }
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-100">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <div className="text-2xl font-bold text-(--admin-text)">{knownSources.length}</div>
              <div className="text-[11px] text-(--admin-text-muted)">stored sources in range</div>
            </div>
          </div>
        </SectionCard>

        <SectionCard
          title="Website analytics"
          description="No provider connected."
          actions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => onNavigate("website")}
            >
              Open
            </Button>
          }
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
              <MonitorSmartphone className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-semibold text-(--admin-text)">Integration required</div>
              <div className="text-[11px] text-(--admin-text-muted)">
                Visitor metrics unavailable
              </div>
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Dashboard use"
        description="All analytics resolve from stored records and respect the selected range."
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status="active" label="Real data only" />
          <StatusBadge status="pending" label="Unknown values labelled" />
          <Button
            type="button"
            variant="outline"
            className="ml-auto h-8 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
            onClick={() => onNavigate("reports")}
          >
            <Download className="h-3.5 w-3.5" /> Reports & exports
          </Button>
        </div>
      </SectionCard>
    </div>
  );
}
