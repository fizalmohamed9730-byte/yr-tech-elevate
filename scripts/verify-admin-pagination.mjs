import { fetchAllPages } from "../src/lib/supabase-pagination.ts";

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

function makeRows(start, count) {
  return Array.from({ length: count }, (_, i) => ({ id: start + i, v: `r${start + i}` }));
}

async function run() {
  // A) MAIN EDGE CASE: server caps responses at 500 rows even when client requests 1000.
  {
    const all = makeRows(1, 2505);
    const calls = [];
    const res = await fetchAllPages(
      async (from, to) => {
        calls.push([from, to]);
        // Simulate PostgREST/project max-rows cap of 500 regardless of requested range.
        const requested = all.slice(from, to + 1);
        const capped = requested.slice(0, 500);
        return { data: capped, error: null };
      },
      { pageSize: 1000 },
    );

    ok("cap500: completes", res.complete === true && res.error === null);
    ok("cap500: retrieves all records beyond first 500", res.data.length === 2505);
    ok("cap500: no missing first/last", res.data[0].id === 1 && res.data[2504].id === 2505);
    ok("cap500: no duplicates", new Set(res.data.map((r) => r.id)).size === 2505);
    // Should advance by actual returned size (500), not requested (1000), and
    // terminate only after an empty page proves there is no more data.
    ok(
      "cap500: ranges advance by actual returned size",
      JSON.stringify(calls) ===
        JSON.stringify([
          [0, 999],
          [500, 1499],
          [1000, 1999],
          [1500, 2499],
          [2000, 2999],
          [2500, 3499],
          [2505, 3504],
        ]),
    );
    ok(
      "cap500: terminates on empty page",
      calls.length === 7 && res.pages === 7 && calls[calls.length - 1][0] === 2505,
    );
  }

  // B) Exact boundaries with server cap lower than requested pageSize (cap 500, request 1000)
  for (const total of [0, 500, 1000, 1001, 2505]) {
    const all = makeRows(1, total);
    const res = await fetchAllPages(
      async (from, to) => {
        const requested = all.slice(from, to + 1);
        return { data: requested.slice(0, 500), error: null };
      },
      { pageSize: 1000 },
    );
    ok(`boundary cap500 total=${total}: complete`, res.complete === true && res.error === null);
    ok(`boundary cap500 total=${total}: exact count`, res.data.length === total);
    const ids = res.data.map((r) => r.id);
    ok(
      `boundary cap500 total=${total}: no duplicates/missing`,
      new Set(ids).size === total && (total === 0 || (ids[0] === 1 && ids[total - 1] === total)),
    );
  }

  // C) Exact boundaries when server honours requested pageSize (cap 1000)
  for (const total of [0, 500, 1000, 1001, 2505]) {
    const all = makeRows(1, total);
    const res = await fetchAllPages(
      async (from, to) => ({ data: all.slice(from, to + 1), error: null }),
      { pageSize: 1000 },
    );
    ok(`boundary cap1000 total=${total}: complete`, res.complete === true && res.error === null);
    ok(`boundary cap1000 total=${total}: exact count`, res.data.length === total);
  }

  // D) Pagination failure mid-way -> NEVER partial data as complete
  {
    const all = makeRows(1, 2500);
    let n = 0;
    const res = await fetchAllPages(
      async (from, to) => {
        n++;
        if (n === 3) return { data: null, error: { message: "network broke", code: "500" } };
        return { data: all.slice(from, to + 1).slice(0, 500), error: null }; // cap 500
      },
      { pageSize: 1000 },
    );
    ok("failure: incomplete", res.complete === false);
    ok("failure: has error", !!res.error && res.error.message === "network broke");
    ok("failure: NO partial data returned", Array.isArray(res.data) && res.data.length === 0);
    ok("failure: rowsFetched reports progress before failure", res.rowsFetched === 1000);
  }

  // E) Ordering/dedup do not hide missing records.
  // Overlapping duplicate id (unstable server/window) is removed, but unique rows are kept.
  {
    const p1 = makeRows(1, 500);
    const p2 = [{ id: 500, v: "dup" }, ...makeRows(501, 10)]; // overlap on id 500 only
    let n = 0;
    const res = await fetchAllPages(
      async () => {
        n++;
        return { data: n === 1 ? p1 : n === 2 ? p2 : [], error: null };
      },
      { pageSize: 1000 },
    );
    ok("dedupe: complete", res.complete === true);
    ok(
      "dedupe: removes only true duplicate",
      res.data.length === 510 && res.data.filter((r) => r.id === 500).length === 1,
    );
    ok("dedupe: no missing unique records", res.data[0].id === 1 && res.data[509].id === 510);
  }

  // F) No-progress guard: non-empty page that yields no new rows => error (not infinite loop / not complete)
  {
    const samePage = makeRows(1, 500);
    const res = await fetchAllPages(async () => ({ data: samePage, error: null }), {
      pageSize: 1000,
    });
    ok("no-progress: incomplete", res.complete === false);
    ok("no-progress: error surfaced", !!res.error && /no progress/i.test(res.error.message));
    ok("no-progress: no partial data", res.data.length === 0);
  }

  // G) Max-pages guard cannot produce an incomplete result displayed as complete.
  {
    const all = makeRows(1, 5000);
    const res = await fetchAllPages(
      async (from, to) => ({ data: all.slice(from, to + 1).slice(0, 1), error: null }),
      { pageSize: 1, maxPages: 3 },
    );
    ok("maxPages: incomplete", res.complete === false);
    ok(
      "maxPages: has error",
      !!res.error && /limit exceeded|max pages|safety limit/i.test(res.error.message),
    );
    ok("maxPages: no partial data", res.data.length === 0);
    ok("maxPages: not marked complete", res.complete !== true);
  }

  // H) Invalid options are safe
  {
    const a = await fetchAllPages(async () => ({ data: [], error: null }), { pageSize: 0 });
    ok(
      "invalid pageSize: incomplete+error",
      a.complete === false && !!a.error && a.data.length === 0,
    );
    const b = await fetchAllPages(async () => ({ data: [], error: null }), { maxPages: 0 });
    ok(
      "invalid maxPages: incomplete+error",
      b.complete === false && !!b.error && b.data.length === 0,
    );
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
