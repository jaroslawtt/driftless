// How many documents one page of the table may show: the "Rows per page"
// choice in the table's footer. The largest must not exceed
// DocumentValidationRule.BULK_IDS_MAX, as a selection covers one page and
// the bar sends it in one request (a test holds it), nor PAGE_SIZE_MAX, the
// largest page the backend answers. The card view has its own limit,
// DOCUMENTS_CARD_LIMIT.
const DOCUMENTS_PAGE_SIZES = [10, 25, 50] as const;

// The page without a choice, or with a cookie that does not read. The
// frontend always sends `pageSize`, so the backend's own default
// (DocumentValidationRule.PAGE_SIZE_DEFAULT) does not decide it.
const DOCUMENTS_DEFAULT_PAGE_SIZE = 10;

// The cookie that keeps the choice, one for every tab.
const DOCUMENTS_PAGE_SIZE_COOKIE = "documents-page-size";

export {
  DOCUMENTS_DEFAULT_PAGE_SIZE,
  DOCUMENTS_PAGE_SIZE_COOKIE,
  DOCUMENTS_PAGE_SIZES,
};
