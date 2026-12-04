type Options = {
  // The page on screen, and the page the URL will hold once a navigation
  // already in flight lands (the page on screen when none is).
  page: number;
  urlPage: number;
  // The page that holds the first row on screen at the chosen size.
  nextPage: number;
};

type PageSizeNavigation = {
  // The page to replace the URL with, or null to keep it.
  replacePage: number | null;
  // Whether to read the URL again (router.refresh) with the new cookie.
  refresh: boolean;
};

// What a change of "Rows per page" does to the URL. Another page than the
// one the URL is heading for replaces it (a navigation cancels the one in
// flight); the same page is read again with the new cookie (Next queues a
// refresh after a navigation in flight). Going back to the page on screen
// while a navigation is in flight does both: the replace cancels the
// pending page, and as the URL then does not change, the refresh reads it
// with the new size. Comparing with the page on screen alone would queue a
// refresh of the pending URL and lose the first row seen.
const getPageSizeNavigation = ({
  page,
  urlPage,
  nextPage,
}: Options): PageSizeNavigation => {
  return {
    replacePage: nextPage === urlPage ? null : nextPage,
    refresh: nextPage === urlPage || nextPage === page,
  };
};

export { getPageSizeNavigation };
