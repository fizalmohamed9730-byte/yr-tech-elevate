import { useEffect, useMemo, useState } from "react";

import { pageSlice } from "@/lib/admin";

export function usePagedRows<T>(rows: readonly T[], initialPageSize = 10) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  useEffect(() => {
    setPage(1);
  }, [pageSize]);

  const paged = useMemo(() => pageSlice([...rows], page, pageSize), [rows, page, pageSize]);

  function setPageSize(size: number) {
    setPageSizeState(size);
  }

  return { page, setPage, pageSize, setPageSize, pageCount, paged, total: rows.length };
}
