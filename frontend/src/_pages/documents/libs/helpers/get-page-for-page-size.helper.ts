type Options = {
  // The page on screen and its size.
  page: number;
  pageSize: number;
  // The size the user chose.
  nextPageSize: number;
};

// The page, at the new size, that holds the first row of the page on
// screen, so a change of "Rows per page" keeps that row in view: row
// (page − 1) × pageSize + 1 is on page floor((page − 1) × pageSize /
// nextPageSize) + 1. Never past the last page, as that row exists.
const getPageForPageSize = ({
  page,
  pageSize,
  nextPageSize,
}: Options): number => {
  return Math.floor(((page - 1) * pageSize) / nextPageSize) + 1;
};

export { getPageForPageSize };
