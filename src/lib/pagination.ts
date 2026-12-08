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
