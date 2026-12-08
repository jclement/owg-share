/**
 * The page to go to when `page` came back empty: the last page that has rows
 * (1 when there are none), or null when `page` is fine as it is. A saved
 * page-2 link after shares were deleted, or deleting the only row on the
 * last page, would otherwise leave an empty list with no Previous button.
 */
export function pageAfterEmptyResult(page: number, rowsOnPage: number, total: number, perPage: number): number | null {
  if (rowsOnPage > 0 || page <= 1) return null;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  return page > lastPage ? lastPage : null;
}

/**
 * A page number from the URL, or undefined for page 1. Only a whole page
 * past 1 whose row offset is a safe integer counts: `?page=1e20` is an
 * integer, but the worker cannot use its offset and serves page 1, which the
 * footer would then label "2.5e21–…" with a Previous that never moves.
 */
export function parsePage(raw: unknown, perPage: number): number | undefined {
  const page = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN;
  if (!Number.isSafeInteger(page) || page <= 1) return undefined;
  return Number.isSafeInteger((page - 1) * perPage) ? page : undefined;
}

/**
 * The page the URL should move to once a response is in, or null when the
 * requested page is right. The response is the source of truth: when the
 * worker served another page than the one asked for (it falls back to 1 for
 * one it cannot use), the URL follows it; then an empty page past the end
 * goes to the last page with rows.
 */
export function pageToCorrect(
  requested: number,
  response: { rows: number; total: number; page: number },
  perPage: number,
): number | null {
  if (Number.isSafeInteger(response.page) && response.page >= 1 && response.page !== requested) return response.page;
  return pageAfterEmptyResult(requested, response.rows, response.total, perPage);
}
