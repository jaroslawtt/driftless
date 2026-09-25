import { AppRoute } from "~/libs/enums/enums";

// The URL of one page of the table view: `/?view=table` for the first,
// `/?view=table&page=2` for the others.
const getTablePagePath = (page: number): string => {
  const base = `${AppRoute.ROOT}?view=table`;

  return page === 1 ? base : `${base}&page=${page}`;
};

export { getTablePagePath };
