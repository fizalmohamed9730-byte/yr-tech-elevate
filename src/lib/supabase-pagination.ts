/**
 * Paginated Supabase row fetcher.
 *
 * Supabase/PostgREST may cap responses (project max-rows / server caps can be
 * lower than the requested range). Therefore we NEVER treat "fewer rows than
 * requested" as end-of-data. Termination is only when an empty page (0 rows)
 * is returned. This safely handles server caps smaller than `pageSize`.
 *
 * Every page is fetched via `.range(from, to)`. Success is reported only when
 * the full dataset has been retrieved (empty page reached). Any page error, or
 * an unsafe pagination condition, returns `complete:false` with NO data so
 * callers never treat a partial dataset as complete.
 */

export type SupabasePageError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
  status?: number;
};

export type SupabasePageResult<T> = {
  data: T[] | null;
  error: SupabasePageError | null;
};

export type FetchAllPagesResult<T> = {
  data: T[];
  error: SupabasePageError | null;
  complete: boolean;
  pages: number;
  rowsFetched: number;
};

export async function fetchAllPages<T extends { id?: unknown }>(
  buildPage: (from: number, to: number) => PromiseLike<SupabasePageResult<T>>,
  options: { pageSize?: number; maxPages?: number } = {},
): Promise<FetchAllPagesResult<T>> {
  const pageSize = options.pageSize ?? 1000;
  const maxPages = options.maxPages ?? 5000;
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    return {
      data: [],
      error: { message: `Invalid pageSize: ${pageSize}` },
      complete: false,
      pages: 0,
      rowsFetched: 0,
    };
  }
  if (!Number.isInteger(maxPages) || maxPages <= 0) {
    return {
      data: [],
      error: { message: `Invalid maxPages: ${maxPages}` },
      complete: false,
      pages: 0,
      rowsFetched: 0,
    };
  }

  const rows: T[] = [];
  const seenIds = new Set<unknown>();
  let from = 0;
  let pages = 0;

  for (;;) {
    if (pages >= maxPages) {
      return {
        data: [],
        error: { message: `Pagination safety limit exceeded (${maxPages} pages)` },
        complete: false,
        pages,
        rowsFetched: rows.length,
      };
    }

    const { data, error } = await buildPage(from, from + pageSize - 1);
    pages += 1;

    if (error) {
      return {
        data: [],
        error,
        complete: false,
        pages,
        rowsFetched: rows.length,
      };
    }

    const pageRows = (data ?? []) as T[];

    // Only an empty page proves there is no more data.
    if (pageRows.length === 0) {
      return { data: rows, error: null, complete: true, pages, rowsFetched: rows.length };
    }

    let added = 0;
    for (const row of pageRows) {
      const id = (row as { id?: unknown } | null)?.id;
      if (id !== undefined && id !== null) {
        if (seenIds.has(id)) continue; // defensive: stable ordering should prevent this
        seenIds.add(id);
      }
      rows.push(row);
      added += 1;
    }

    // Defensive guard: a non-empty page that yields no new rows would loop forever.
    // Treat as an error (incomplete) rather than guessing.
    if (added === 0) {
      return {
        data: [],
        error: {
          message:
            "Pagination made no progress (repeated rows detected). Check query ordering is stable and unique.",
        },
        complete: false,
        pages,
        rowsFetched: rows.length,
      };
    }

    // Advance by the actual number of rows returned. This is safe when the
    // server caps responses below the requested pageSize (e.g. asks 1000, gets 500).
    from += pageRows.length;
  }
}
