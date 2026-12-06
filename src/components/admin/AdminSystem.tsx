import {
  Database,
  Download,
  FileSpreadsheet,
  KeyRound,
  ListChecks,
  Mail,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  TriangleAlert,
  Users,
} from "lucide-react";

import { EmptyState, IntegrationState, SectionCard, StatusBadge } from "@/components/admin/AdminUI";
import { Button } from "@/components/ui/button";
import type { DateRange } from "@/lib/admin";

export type ReportDefinition = {
  id: string;
  title: string;
  description: string;
  count: number;
  onExport: () => void;
  disabled?: boolean;
};

export function ReportsSection({
  range,
  reports,
  onRefresh,
}: {
  range: DateRange;
  reports: ReportDefinition[];
  onRefresh: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
            Reports & Exports
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
            CSV exports use the same authenticated admin session and row-level permissions as the
            dashboard. Exports contain only records already visible to this admin. Range:{" "}
            {range.label}.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-9 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
          onClick={onRefresh}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh data
        </Button>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-blue-900">
            <span className="font-semibold">CSV safety:</span> spreadsheet-formula prefixes are
            neutralised before export, values are quoted, and filenames are sanitised. No
            service-role key or direct database connection is used in the browser.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {reports.map((report) => (
          <section
            key={report.id}
            className="flex flex-col rounded-xl border border-(--admin-card-border) bg-(--admin-card) p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600 ring-1 ring-slate-200">
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-(--admin-badge-bg) px-2 py-0.5 text-[11px] font-medium text-(--admin-text-secondary)">
                {report.count} rows
              </span>
            </div>
            <h2 className="mt-3 text-sm font-semibold text-(--admin-text)">{report.title}</h2>
            <p className="mt-1 flex-1 text-xs leading-relaxed text-(--admin-text-muted)">
              {report.description}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-4 h-8 w-full gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary) hover:border-blue-200 hover:text-blue-700"
              disabled={report.disabled || report.count === 0}
              onClick={report.onExport}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </Button>
          </section>
        ))}
      </div>

      <SectionCard
        title="Export limitations"
        description="What this report set deliberately does not do."
      >
        <ul className="space-y-2 text-xs leading-relaxed text-(--admin-text-secondary)">
          <li>
            • Exports are generated in the browser from the authenticated admin’s already-loaded
            rows.
          </li>
          <li>• No background export job, email delivery, or public download link is created.</li>
          <li>
            • Website visitor data is excluded because no verified analytics provider is connected.
          </li>
          <li>• Unknown country or discovery values remain labelled as unknown, not guessed.</li>
        </ul>
      </SectionCard>
    </div>
  );
}

export function AdminSettingsSection({
  isDark,
  onToggleTheme,
  onReload,
  serverVerified,
  counts,
  emailTrackingAvailable,
  countryColumnsAvailable,
  discoveryColumnsAvailable,
  lastReloadLabel,
}: {
  isDark: boolean;
  onToggleTheme: () => void;
  onReload: () => void;
  serverVerified: boolean;
  counts: {
    profiles: number;
    internships: number;
    submissions: number;
    projectSubmissions: number;
  };
  emailTrackingAvailable: boolean;
  countryColumnsAvailable: boolean;
  discoveryColumnsAvailable: boolean;
  lastReloadLabel: string;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">
            Admin Settings & Audit
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">
            Read-only environment, access, and data-source status. This task does not change
            authentication, roles, RLS policies, triggers, or production settings.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-9 gap-1.5 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
          onClick={onReload}
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh status
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Access control" description="Server-verified before data loading.">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-(--admin-text-secondary)">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Server-side admin authorization
              </div>
              <StatusBadge
                status={serverVerified ? "approved" : "pending"}
                label={serverVerified ? "Verified" : "Not verified"}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-(--admin-text-secondary)">
                <KeyRound className="h-4 w-4 text-blue-600" />
                Row-level security data access
              </div>
              <StatusBadge status="active" label="RLS enforced" />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-(--admin-text-secondary)">
                <Users className="h-4 w-4 text-violet-600" />
                Service-role key in browser
              </div>
              <StatusBadge status="rejected" label="Not present" />
            </div>
            <p className="text-[11px] leading-relaxed text-(--admin-text-muted)">
              The dashboard verifies admin role on the server and still relies on Supabase RLS for
              every row-level query. Client-side routing is not treated as the security boundary.
            </p>
          </div>
        </SectionCard>

        <SectionCard title="Appearance" description="Admin-only preference stored in this browser.">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-(--admin-card-border) p-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                {isDark ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </div>
              <div>
                <div className="text-xs font-semibold text-(--admin-text)">
                  {isDark ? "Dark" : "Light"} theme
                </div>
                <div className="text-[11px] text-(--admin-text-muted)">
                  Default is light for the admin console.
                </div>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 border-(--admin-input-border) text-xs text-(--admin-text-secondary)"
              onClick={onToggleTheme}
            >
              Switch theme
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-(--admin-text-muted)">
            <div className="rounded-lg bg-(--admin-badge-bg) px-3 py-2">
              <span className="block font-medium text-(--admin-text-secondary)">Last refresh</span>
              {lastReloadLabel}
            </div>
            <div className="rounded-lg bg-(--admin-badge-bg) px-3 py-2">
              <span className="block font-medium text-(--admin-text-secondary)">
                Loaded records
              </span>
              {counts.profiles +
                counts.internships +
                counts.submissions +
                counts.projectSubmissions}{" "}
              visible
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard
        title="Data source status"
        description="Read-only checks from the current session."
        bodyClassName="p-0"
      >
        <div className="divide-y divide-(--admin-card-border)">
          {[
            {
              label: "Profiles / registrations",
              value: `${counts.profiles} loaded`,
              ok: true,
              detail: "Stored profile records available to this admin.",
            },
            {
              label: "Internships",
              value: `${counts.internships} loaded`,
              ok: true,
              detail: "Stored internship records available to this admin.",
            },
            {
              label: "Task submissions",
              value: `${counts.submissions} loaded`,
              ok: true,
              detail: "Stored task-submission records available to this admin.",
            },
            {
              label: "Project submissions",
              value: `${counts.projectSubmissions} loaded`,
              ok: true,
              detail: "Stored project-submission records available to this admin.",
            },
            {
              label: "Country columns",
              value: countryColumnsAvailable ? "Available" : "Unavailable",
              ok: countryColumnsAvailable,
              detail: countryColumnsAvailable
                ? "Stored country values are queryable."
                : "The connected schema did not return country columns. No values are inferred.",
            },
            {
              label: "Discovery columns",
              value: discoveryColumnsAvailable ? "Available" : "Unavailable",
              ok: discoveryColumnsAvailable,
              detail: discoveryColumnsAvailable
                ? "Stored discovery values are queryable."
                : "The connected schema did not return discovery columns. No values are inferred.",
            },
            {
              label: "Email tracking columns",
              value: emailTrackingAvailable ? "Available" : "Unavailable",
              ok: emailTrackingAvailable,
              detail: emailTrackingAvailable
                ? "Offer-letter and certificate delivery state can be displayed."
                : "Email delivery state is unavailable and is not fabricated.",
            },
          ].map((item) => (
            <div
              key={item.label}
              className="flex flex-wrap items-start justify-between gap-3 px-5 py-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Database className="h-3.5 w-3.5 text-(--admin-text-muted)" />
                  <span className="text-xs font-medium text-(--admin-text)">{item.label}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-(--admin-text-muted)">{item.detail}</p>
              </div>
              <StatusBadge status={item.ok ? "active" : "pending"} label={item.value} />
            </div>
          ))}
        </div>
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <IntegrationState
          icon={ListChecks}
          title="Audit log table not configured"
          description="This dashboard does not display an audit log because no approved audit-log table exists for it. No audit rows are inferred from browser events, and no table is created in this task."
          bullets={[
            "Creating an audit table requires an approved additive migration.",
            "Existing admin actions continue to be governed by RLS and RPC permissions.",
            "No sensitive tokens, credentials, or environment values are displayed.",
          ]}
        />
        <SectionCard title="Email management" description="Current scope and safety boundaries.">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-xs text-(--admin-text-secondary)">
              <Mail className="h-4 w-4 text-blue-600" />
              Manual admin-triggered offer-letter and certificate sends only.
            </div>
            <div className="flex items-center gap-2 text-xs text-(--admin-text-secondary)">
              <TriangleAlert className="h-4 w-4 text-amber-600" />
              No Gmail automation, queue, or provider change is activated here.
            </div>
            <div className="flex items-center gap-2 text-xs text-(--admin-text-secondary)">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              OAuth secrets and Gmail tokens are never exposed to the browser.
            </div>
          </div>
        </SectionCard>
      </div>

      {counts.profiles === 0 && (
        <EmptyState
          icon={Database}
          title="No records loaded yet"
          description="If this is unexpected, refresh or check the connection status above."
        />
      )}
    </div>
  );
}
