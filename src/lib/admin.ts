/**
 * Shared, dependency-free helpers for the admin dashboard.
 *
 * These functions only transform data already returned by Supabase. They never
 * infer missing country/discovery values and never fabricate analytics.
 */

export type DatePreset = "all" | "today" | "7d" | "30d" | "90d" | "year" | "custom";

export const DATE_PRESET_OPTIONS: Array<{ value: DatePreset; label: string }> = [
  { value: "all", label: "All time" },
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Custom range" },
];

export type DateRange = {
  preset: DatePreset;
  from: Date | null;
  to: Date | null;
  label: string;
};

export const UNKNOWN_ANALYTICS_LABEL = "Unknown / Not reported";

const DAY_MS = 86_400_000;

function startOfDay(value: Date): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function endOfDay(value: Date): Date {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

function parseDateInput(value: string, end: boolean): Date | null {
  if (!value) return null;
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return end ? endOfDay(parsed) : startOfDay(parsed);
}

export function resolveDateRange(
  preset: DatePreset,
  customFrom = "",
  customTo = "",
  now = new Date(),
): DateRange {
  const today = startOfDay(now);

  switch (preset) {
    case "today":
      return { preset, from: today, to: endOfDay(now), label: "Today" };
    case "7d":
      return {
        preset,
        from: startOfDay(new Date(today.getTime() - 6 * DAY_MS)),
        to: endOfDay(now),
        label: "Last 7 days",
      };
    case "30d":
      return {
        preset,
        from: startOfDay(new Date(today.getTime() - 29 * DAY_MS)),
        to: endOfDay(now),
        label: "Last 30 days",
      };
    case "90d":
      return {
        preset,
        from: startOfDay(new Date(today.getTime() - 89 * DAY_MS)),
        to: endOfDay(now),
        label: "Last 90 days",
      };
    case "year":
      return {
        preset,
        from: startOfDay(new Date(now.getFullYear(), 0, 1)),
        to: endOfDay(now),
        label: "This year",
      };
    case "custom": {
      let from = parseDateInput(customFrom, false);
      let to = parseDateInput(customTo, true);
      if (from && to && from.getTime() > to.getTime())
        [from, to] = [startOfDay(to), endOfDay(from)];
      if (!from && !to) return { preset: "all", from: null, to: null, label: "All time" };
      return {
        preset,
        from,
        to,
        label:
          from && to
            ? `${formatDate(from.toISOString())} – ${formatDate(to.toISOString())}`
            : from
              ? `From ${formatDate(from.toISOString())}`
              : `Until ${formatDate(to!.toISOString())}`,
      };
    }
    default:
      return { preset: "all", from: null, to: null, label: "All time" };
  }
}

export function inDateRange(value: string | null | undefined, range: DateRange): boolean {
  if (!range.from && !range.to) return true;
  if (!value) return false;
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return false;
  if (range.from && time < range.from.getTime()) return false;
  if (range.to && time > range.to.getTime()) return false;
  return true;
}

export function filterByDate<T>(
  rows: T[],
  getDate: (row: T) => string | null | undefined,
  range: DateRange,
): T[] {
  if (!range.from && !range.to) return rows;
  return rows.filter((row) => inDateRange(getDate(row), range));
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatRelative(value: string | null | undefined): string {
  if (!value) return "";
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return "";
  const diff = Date.now() - time;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return formatDate(value);
}

export function displayValue(value: unknown, fallback = "—"): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }
  if (value === null || value === undefined) return fallback;
  return String(value);
}

export function normalizeKey(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
}

export function displayAnalyticsValue(value: unknown): string {
  const key = normalizeKey(value);
  if (!key) return UNKNOWN_ANALYTICS_LABEL;
  return String(value).trim().replace(/\s+/g, " ");
}

export function analyticsGroupKey(value: unknown): string {
  return normalizeKey(value) || "__unknown__";
}

export type AnalyticsGroup = {
  key: string;
  name: string;
  count: number;
  percent: number;
  isUnknown: boolean;
};

export function groupAnalytics(
  rows: Array<Record<string, unknown>>,
  field: string,
  options: { includeUnknown?: boolean } = {},
): AnalyticsGroup[] {
  const { includeUnknown = true } = options;
  const groups = new Map<string, { key: string; name: string; count: number }>();
  let unknown = 0;

  for (const row of rows) {
    const key = analyticsGroupKey(row?.[field]);
    if (key === "__unknown__") {
      unknown += 1;
      continue;
    }
    const display = displayAnalyticsValue(row?.[field]);
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, { key, name: display, count: 1 });
  }

  const total = rows.length;
  const values: AnalyticsGroup[] = Array.from(groups.values())
    .map((group) => ({
      ...group,
      percent: total > 0 ? Math.round((group.count / total) * 100) : 0,
      isUnknown: false,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  if (includeUnknown && unknown > 0) {
    values.push({
      key: "__unknown__",
      name: UNKNOWN_ANALYTICS_LABEL,
      count: unknown,
      percent: total > 0 ? Math.round((unknown / total) * 100) : 0,
      isUnknown: true,
    });
  }

  return values;
}

export function groupOtherDetails(rows: Array<Record<string, unknown>>): AnalyticsGroup[] {
  const otherRows = rows.filter(
    (row) =>
      normalizeKey(row?.discovery_source) === "other" &&
      typeof row?.discovery_other === "string" &&
      row.discovery_other.trim().length > 0,
  );
  return groupAnalytics(otherRows, "discovery_other", { includeUnknown: false });
}

type Bucket = { key: string; label: string };

function buildBuckets(range: DateRange, now = new Date()): { buckets: Bucket[]; daily: boolean } {
  let start: Date;
  let end: Date;

  if (range.from && range.to) {
    start = startOfDay(range.from);
    end = endOfDay(range.to);
  } else {
    end = endOfDay(now);
    start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  }

  const spanDays = Math.max(1, (end.getTime() - start.getTime()) / DAY_MS);

  if (spanDays <= 45) {
    const buckets: Bucket[] = [];
    let cursor = startOfDay(start);
    let guard = 0;
    while (cursor.getTime() <= end.getTime() && guard < 120) {
      buckets.push({
        key: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(
          cursor.getDate(),
        ).padStart(2, "0")}`,
        label: cursor.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      });
      cursor = new Date(cursor.getTime() + DAY_MS);
      guard += 1;
    }
    return { buckets, daily: true };
  }

  // Keep monthly charts anchored to the end of the range. Without this clamp a
  // very old first record could consume every bucket and hide recent activity.
  const monthSpan =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  if (monthSpan > 35) start = new Date(end.getFullYear(), end.getMonth() - 35, 1);

  const buckets: Bucket[] = [];
  let cursor = new Date(start.getFullYear(), start.getMonth(), 1);
  const last = new Date(end.getFullYear(), end.getMonth(), 1);
  let guard = 0;
  while (cursor.getTime() <= last.getTime() && guard < 36) {
    buckets.push({
      key: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`,
      label: cursor.toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
    });
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    guard += 1;
  }
  return { buckets, daily: false };
}

function bucketKey(value: string | null | undefined, daily: boolean): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (daily) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
      date.getDate(),
    ).padStart(2, "0")}`;
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export type TimeSeriesPoint = { label: string; count: number };

/**
 * When the caller asks for "All time" there is no explicit range. Anchor the
 * chart to the earliest stored record (and cap the bucket count) instead of
 * silently showing only the last six months while the KPI totals cover
 * everything.
 */
function rangeFromRows<T>(
  rows: T[],
  getDate: (row: T) => string | null | undefined,
  range: DateRange,
): DateRange {
  if (range.from || range.to) return range;
  let earliest = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const raw = getDate(row);
    if (!raw) continue;
    const time = new Date(raw).getTime();
    if (Number.isFinite(time) && time < earliest) earliest = time;
  }
  if (!Number.isFinite(earliest)) return range;
  return {
    preset: "custom",
    from: startOfDay(new Date(earliest)),
    to: endOfDay(new Date()),
    label: "All time",
  };
}

export function buildTimeSeries<T>(
  rows: T[],
  getDate: (row: T) => string | null | undefined,
  range: DateRange,
): TimeSeriesPoint[] {
  const { buckets, daily } = buildBuckets(rangeFromRows(rows, getDate, range));
  const counts = new Map<string, number>();
  for (const bucket of buckets) counts.set(bucket.key, 0);

  for (const row of rows) {
    const key = bucketKey(getDate(row), daily);
    if (key && counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return buckets.map((bucket) => ({ label: bucket.label, count: counts.get(bucket.key) ?? 0 }));
}

export const ANALYTICS_COLORS = [
  "#2563eb",
  "#0891b2",
  "#7c3aed",
  "#059669",
  "#d97706",
  "#dc2626",
  "#db2777",
  "#4f46e5",
];

export type GroupedTrend = {
  data: Array<Record<string, string | number>>;
  series: Array<{ key: string; name: string; color: string }>;
};

export function buildGroupedTrend<T>(
  rows: T[],
  getDate: (row: T) => string | null | undefined,
  getGroup: (row: T) => unknown,
  range: DateRange,
  maxSeries = 5,
): GroupedTrend {
  const { buckets, daily } = buildBuckets(rangeFromRows(rows, getDate, range));
  const groupCounts = new Map<string, { key: string; name: string; count: number }>();

  for (const row of rows) {
    const key = analyticsGroupKey(getGroup(row));
    const existing = groupCounts.get(key);
    if (existing) existing.count += 1;
    else groupCounts.set(key, { key, name: displayAnalyticsValue(getGroup(row)), count: 1 });
  }

  const topGroups = Array.from(groupCounts.values())
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, maxSeries);

  const series = topGroups.map((group, index) => ({
    key: `s${index}`,
    name: group.name,
    color: ANALYTICS_COLORS[index % ANALYTICS_COLORS.length],
  }));

  const data = buckets.map((bucket) => {
    const row: Record<string, string | number> = { label: bucket.label };
    for (const item of series) row[item.key] = 0;
    return { ...row, __key: bucket.key } as Record<string, string | number>;
  });

  const dataByKey = new Map(data.map((row) => [String(row.__key), row]));
  const seriesKeyByGroup = new Map(topGroups.map((group, index) => [group.key, `s${index}`]));

  for (const sourceRow of rows) {
    const bucket = bucketKey(getDate(sourceRow), daily);
    const target = bucket ? dataByKey.get(bucket) : undefined;
    if (!target) continue;
    const groupKey = analyticsGroupKey(getGroup(sourceRow));
    const seriesKey = seriesKeyByGroup.get(groupKey);
    if (!seriesKey) continue;
    target[seriesKey] = Number(target[seriesKey] ?? 0) + 1;
  }

  return {
    data: data.map(({ __key, ...row }) => row),
    series: series.map(({ key, name, color }) => ({ key, name, color })),
  };
}

export type CsvColumn = { key: string; label: string };

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  // Protect spreadsheets from formula injection while keeping the value readable.
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsv(columns: CsvColumn[], rows: Array<Record<string, unknown>>): string {
  const header = columns.map((column) => csvCell(column.label)).join(",");
  const body = rows.map((row) => columns.map((column) => csvCell(row[column.key])).join(","));
  return [header, ...body].join("\r\n");
}

export function downloadCsv(filename: string, csv: string): void {
  const safeName = filename.replace(/[^a-z0-9._-]+/gi, "-").replace(/-+/g, "-");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeName.endsWith(".csv") ? safeName : `${safeName}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function csvExportName(prefix: string, range: DateRange): string {
  const stamp = new Date().toISOString().slice(0, 10);
  const suffix = range.preset === "all" ? "all-time" : range.preset;
  return `${prefix}-${suffix}-${stamp}.csv`;
}

export function pageSlice<T>(rows: T[], page: number, pageSize: number): T[] {
  const start = Math.max(0, (page - 1) * pageSize);
  return rows.slice(start, start + pageSize);
}

export function statusTone(
  status: string | null | undefined,
): "blue" | "emerald" | "amber" | "red" | "slate" {
  switch ((status ?? "").toLowerCase()) {
    case "active":
    case "approved":
    case "sent":
      return "emerald";
    case "pending":
    case "pending_review":
    case "resubmit":
    case "new":
      return "amber";
    case "cancelled":
    case "rejected":
    case "failed":
    case "revoked":
      return "red";
    case "completed":
    case "issued":
    case "read":
      return "blue";
    default:
      return "slate";
  }
}
