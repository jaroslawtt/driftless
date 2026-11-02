import { DocumentValidationRule } from "@shared/index";

// How many documents one page of the table shows: the backend's default
// page. The card view has its own limit, DOCUMENTS_CARD_LIMIT.
const DOCUMENTS_PAGE_SIZE = DocumentValidationRule.PAGE_SIZE_DEFAULT;

export { DOCUMENTS_PAGE_SIZE };
