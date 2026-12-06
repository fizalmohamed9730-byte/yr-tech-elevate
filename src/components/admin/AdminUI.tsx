import type { ComponentType, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DATE_PRESET_OPTIONS, statusTone, type DatePreset, type DateRange } from "@/lib/admin";

/* -------------------------------------------------------------------------- */
/* Date range                                                                 */
/* -------------------------------------------------------------------------- */

export function DateRangeFilter({
  preset,
  customFrom,
  customTo,
  range,
  onPresetChange,
  onCustomFromChange,
  onCustomToChange,
}: {
  preset: DatePreset;
  customFrom: string;
  customTo: string;
  range: DateRange;
  onPresetChange: (value: DatePreset) => void;
  onCustomFromChange: (value: string) => void;
  onCustomToChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-2 rounded-lg border border-(--admin-input-border) bg-(--admin-card) px-3 py-2">
        <CalendarDays className="h-4 w-4 text-blue-600" aria-hidden="true" />
        <label htmlFor="admin-date-preset" className="sr-only">
          Date range
        </label>
        <select
          id="admin-date-preset"
          value={preset}
          onChange={(event) => onPresetChange(event.target.value as DatePreset)}
          className="bg-transparent text-xs font-medium text-(--admin-text) outline-none"
        >
          {DATE_PRESET_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {preset === "custom" && (
        <div className="flex items-center gap-2 rounded-lg border border-(--admin-input-border) bg-(--admin-card) px-3 py-2">
          <label htmlFor="admin-date-from" className="sr-only">
            From date
          </label>
          <input
            id="admin-date-from"
            type="date"
            value={customFrom}
            onChange={(event) => onCustomFromChange(event.target.value)}
            className="bg-transparent text-xs text-(--admin-text) outline-none"
          />
          <span className="text-xs text-(--admin-text-muted)">to</span>
          <label htmlFor="admin-date-to" className="sr-only">
            To date
          </label>
          <input
            id="admin-date-to"
            type="date"
            value={customTo}
            onChange={(event) => onCustomToChange(event.target.value)}
            className="bg-transparent text-xs text-(--admin-text) outline-none"
          />
        </div>
      )}

      <span className="text-xs text-(--admin-text-muted)" aria-live="polite">
        {range.label}
      </span>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* KPI card                                                                   */
/* -------------------------------------------------------------------------- */

const STAT_TONES: Record<string, { icon: string; ring: string }> = {
  blue: { icon: "bg-blue-50 text-blue-600", ring: "ring-blue-100" },
  cyan: { icon: "bg-cyan-50 text-cyan-700", ring: "ring-cyan-100" },
  emerald: { icon: "bg-emerald-50 text-emerald-700", ring: "ring-emerald-100" },
  amber: { icon: "bg-amber-50 text-amber-700", ring: "ring-amber-100" },
  red: { icon: "bg-red-50 text-red-600", ring: "ring-red-100" },
  violet: { icon: "bg-violet-50 text-violet-700", ring: "ring-violet-100" },
  slate: { icon: "bg-slate-100 text-slate-600", ring: "ring-slate-200" },
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "blue",
  onClick,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: keyof typeof STAT_TONES;
  onClick?: () => void;
}) {
  const tones = STAT_TONES[tone] ?? STAT_TONES.blue;
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1",
            tones.icon,
            tones.ring,
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        {onClick && (
          <span className="text-[11px] font-medium text-blue-600 opacity-0 transition-opacity group-hover:opacity-100">
            View
          </span>
        )}
      </div>
      <div className="mt-4">
        <div className="text-2xl font-bold tracking-tight text-(--admin-text)">{value}</div>
        <div className="mt-0.5 text-xs font-medium text-(--admin-text-secondary)">{label}</div>
        {hint && <div className="mt-1 text-[11px] text-(--admin-text-muted)">{hint}</div>}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group w-full rounded-xl border border-(--admin-card-border) bg-(--admin-card) p-4 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-200 hover:border-blue-200 hover:shadow-[0_8px_24px_-12px_rgba(37,99,235,0.28)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-(--admin-card-border) bg-(--admin-card) p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {content}
    </div>
  );
}

const STATUS_BADGES: Record<string, string> = {
  blue: "bg-blue-50 text-blue-700 ring-blue-200",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string | null | undefined;
  label?: string;
  className?: string;
}) {
  const tone = statusTone(status);
  const text = label ?? (status ? status.replace(/_/g, " ") : "unknown");
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ring-1 ring-inset",
        STATUS_BADGES[tone],
        className,
      )}
    >
      {text}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Layout pieces                                                              */
/* -------------------------------------------------------------------------- */

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-(--admin-text)">{title}</h1>
        {description && (
          <p className="mt-1 max-w-3xl text-sm text-(--admin-text-secondary)">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-(--admin-card-border) bg-(--admin-card) shadow-[0_1px_2px_rgba(15,23,42,0.03)]",
        className,
      )}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--admin-card-border) px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-(--admin-text)">{title}</h2>}
            {description && (
              <p className="mt-0.5 text-xs text-(--admin-text-muted)">{description}</p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={cn("p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  compact = false,
}: {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        compact ? "py-8" : "py-12",
      )}
    >
      {Icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
      <div className="text-sm font-semibold text-(--admin-text)">{title}</div>
      {description && (
        <p className="mt-1 max-w-md text-xs text-(--admin-text-muted)">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function IntegrationState({
  icon: Icon,
  title,
  description,
  bullets,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  bullets?: string[];
}) {
  return (
    <div className="rounded-xl border border-dashed border-blue-200 bg-blue-50/50 p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 ring-1 ring-blue-100">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-(--admin-text)">{title}</h3>
          <p className="mt-1 text-xs leading-relaxed text-(--admin-text-secondary)">
            {description}
          </p>
          {bullets && bullets.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {bullets.map((bullet) => (
                <li
                  key={bullet}
                  className="flex items-start gap-2 text-xs text-(--admin-text-secondary)"
                >
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" aria-hidden="true" />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pagination                                                                 */
/* -------------------------------------------------------------------------- */

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  onPageChange,
  onPageSizeChange,
  label = "records",
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  label?: string;
}) {
  if (total === 0) return null;
  const safePage = Math.min(Math.max(1, page), Math.max(1, pageCount));
  const from = (safePage - 1) * pageSize + 1;
  const to = Math.min(safePage * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--admin-card-border) px-4 py-3">
      <div className="text-xs text-(--admin-text-muted)">
        Showing{" "}
        <span className="font-medium text-(--admin-text-secondary)">
          {from}–{to}
        </span>{" "}
        of <span className="font-medium text-(--admin-text-secondary)">{total}</span> {label}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange && (
          <label className="flex items-center gap-1.5 text-xs text-(--admin-text-muted)">
            Rows
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className="rounded-md border border-(--admin-input-border) bg-(--admin-select-bg) px-1.5 py-1 text-xs text-(--admin-text)"
            >
              {[10, 20, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1 border-(--admin-input-border) px-2 text-xs text-(--admin-text-secondary)"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Previous
        </Button>
        <span className="text-xs text-(--admin-text-muted)">
          Page {safePage} of {Math.max(1, pageCount)}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1 border-(--admin-input-border) px-2 text-xs text-(--admin-text-secondary)"
          disabled={safePage >= pageCount}
          onClick={() => onPageChange(safePage + 1)}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Confirmation dialog                                                        */
/* -------------------------------------------------------------------------- */

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  busy = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="border-(--admin-dialog-border) bg-(--admin-dialog)">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-(--admin-text)">{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="text-sm text-(--admin-text-secondary)">{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="border-(--admin-input-border) text-(--admin-text-secondary)"
            disabled={busy}
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            className="bg-red-600 text-white hover:bg-red-700"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* -------------------------------------------------------------------------- */
/* Loading / error states                                                     */
/* -------------------------------------------------------------------------- */

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48 bg-(--admin-skeleton)" />
          <Skeleton className="h-4 w-80 bg-(--admin-skeleton)" />
        </div>
        <Skeleton className="h-10 w-44 bg-(--admin-skeleton)" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 12 }).map((_, index) => (
          <Skeleton key={index} className="h-28 rounded-xl bg-(--admin-skeleton)" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-xl bg-(--admin-skeleton) lg:col-span-2" />
        <Skeleton className="h-72 rounded-xl bg-(--admin-skeleton)" />
      </div>
      <Skeleton className="h-64 rounded-xl bg-(--admin-skeleton)" />
    </div>
  );
}

export function TableLoading({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, index) => (
        <Skeleton key={index} className="h-12 rounded-lg bg-(--admin-skeleton)" />
      ))}
    </div>
  );
}

export function AccessErrorState({
  message,
  onRetry,
  busy,
}: {
  message: string;
  onRetry: () => void;
  busy?: boolean;
}) {
  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center px-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
        <TriangleAlert className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="mt-4 text-xl font-semibold text-(--admin-text)">
        Admin access could not be verified
      </h1>
      <p className="mt-2 text-sm text-(--admin-text-secondary)">{message}</p>
      <Button
        className="mt-5 gap-2 bg-blue-600 text-white hover:bg-blue-700"
        onClick={onRetry}
        disabled={busy}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        Retry verification
      </Button>
    </div>
  );
}
