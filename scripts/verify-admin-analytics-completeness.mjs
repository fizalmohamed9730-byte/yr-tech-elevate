import { fetchAllPages } from "../src/lib/supabase-pagination.ts";
import {
  groupAnalytics,
  buildTimeSeries,
  buildGroupedTrend,
  filterByDate,
  resolveDateRange,
  buildCsv,
  UNKNOWN_ANALYTICS_LABEL,
} from "../src/lib/admin.ts";

let failed = 0;
let passed = 0;
function ok(name, cond) {
  if (cond) {
    passed++;
    console.log("PASS", name);
  } else {
    failed++;
    console.log("FAIL", name);
  }
}

function makeProfiles(n) {
  const countries = ["Kenya", "Uganda", "Tanzania", "", null, "Rwanda"];
  const sources = ["Instagram", "LinkedIn", "Friend", "Other", "", null];
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    country: countries[i % countries.length],
    discovery_source: sources[i % sources.length],
    discovery_other: sources[i % sources.length] === "Other" ? `detail-${i % 3}` : null,
    created_at: new Date(Date.UTC(2026, 0, 1 + (i % 60))).toISOString(),
  }));
}

async function loadAll(rows, pageSize = 1000, serverCap = pageSize) {
  const res = await fetchAllPages(
    async (from, to) => ({ data: rows.slice(from, to + 1).slice(0, serverCap), error: null }),
    { pageSize },
  );
  if (!res.complete) throw new Error("expected complete");
  return res.data;
}

async function run() {
  // Simulate server max-rows cap LOWER than requested pageSize (500 cap, 1000 requested)
  const profiles = makeProfiles(2505); // > 1 page (1000)
  const loaded = await loadAll(profiles, 1000, 500);
  ok("loaded complete dataset across pages with 500-row server cap", loaded.length === 2505);

  // Country aggregation across pages
  const country = groupAnalytics(loaded, "country", { includeUnknown: true });
  const totalCountry = country.reduce((s, g) => s + g.count, 0);
  ok("country totals equal full dataset", totalCountry === 2505);
  const unknownCountry = country.find((g) => g.isUnknown);
  // indices where country is "" or null: values cycle len 6 => indices 3,4,9,10,...
  const expectedUnknown = loaded.filter((r) => !String(r.country ?? "").trim()).length;
  ok("country unknown count correct across pages", unknownCountry?.count === expectedUnknown);
  ok("country unknown labelled", unknownCountry?.name === UNKNOWN_ANALYTICS_LABEL);

  // Discovery aggregation across pages
  const discovery = groupAnalytics(loaded, "discovery_source", { includeUnknown: true });
  const totalDiscovery = discovery.reduce((s, g) => s + g.count, 0);
  ok("discovery totals equal full dataset", totalDiscovery === 2505);
  const expectedDiscUnknown = loaded.filter((r) => !String(r.discovery_source ?? "").trim()).length;
  ok(
    "discovery unknown count correct across pages",
    discovery.find((g) => g.isUnknown)?.count === expectedDiscUnknown,
  );

  // Date filtering across paginated results
  const range = resolveDateRange("custom", "2026-01-01", "2026-01-10");
  const filtered = filterByDate(loaded, (r) => r.created_at, range);
  const expectedFiltered = loaded.filter((r) => {
    const d = new Date(r.created_at);
    return d >= new Date("2026-01-01T00:00:00") && d <= new Date("2026-01-10T23:59:59.999");
  }).length;
  ok("date filter count across merged pages", filtered.length === expectedFiltered);
  ok("date filter is subset", filtered.length > 0 && filtered.length < loaded.length);

  // Trend uses full filtered dataset
  const series = buildTimeSeries(filtered, (r) => r.created_at, range);
  const seriesTotal = series.reduce((s, p) => s + p.count, 0);
  ok("time series total matches filtered dataset", seriesTotal === filtered.length);

  const grouped = buildGroupedTrend(
    filtered,
    (r) => r.created_at,
    (r) => r.country,
    range,
    10,
  );
  const groupedTotal = grouped.data.reduce(
    (s, row) => s + grouped.series.reduce((ss, ser) => ss + Number(row[ser.key] || 0), 0),
    0,
  );
  // groupedTrend only counts top N series; with max 10 should include all countries (6 buckets)
  ok("grouped trend covers all groups when under maxSeries", groupedTotal === filtered.length);

  // CSV contains every matching record (from all pages)
  const csv = buildCsv(
    [
      { key: "id", label: "ID" },
      { key: "country", label: "Country" },
    ],
    filtered.map((r) => ({ id: r.id, country: r.country ?? "" })),
  );
  const lines = csv.trim().split(/\r?\n/);
  ok("csv has header + all filtered rows", lines.length === 1 + filtered.length);
  ok(
    "csv contains first-page and last-page record",
    csv.includes('"1"') && csv.includes(`"${filtered[filtered.length - 1].id}"`),
  );

  // KPI-style totals: total loaded is the complete set (not first page / not first capped page)
  ok("KPI total uses complete dataset not first capped page", loaded.length > 1000);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
