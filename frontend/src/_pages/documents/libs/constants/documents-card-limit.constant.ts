// How many documents the card view asks for and draws: 24 tiles, in the
// groups of the edit date or in one grid. It is kept apart from
// DOCUMENTS_PAGE_SIZES, the table's pages (ADR-0015, decision 2), and must not
// exceed DocumentValidationRule.PAGE_SIZE_MAX, the largest page the backend
// answers (a test holds it).
const DOCUMENTS_CARD_LIMIT = 24;

export { DOCUMENTS_CARD_LIMIT };
