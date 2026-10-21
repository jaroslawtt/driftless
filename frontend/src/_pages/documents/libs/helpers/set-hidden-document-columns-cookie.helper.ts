import { DOCUMENTS_HIDDEN_COLUMNS_COOKIE } from "../constants/constants";
import { type DocumentsColumn } from "../types/types";

const MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

// Writes the Columns choice into the `documents-hidden-columns` cookie, in
// the browser (ADR-0012, decision 7): the page reads it on the server and
// draws the table without those columns. A view setting with no secret, so
// client code writes it and it is not httpOnly. A year long; Secure
// everywhere but development, where the app runs on plain
// http://localhost, as the session cookie. The commas are encoded (`%2C`),
// as a cookie value may not hold them; Next's `cookies()` decodes them.
const setHiddenDocumentColumnsCookie = (
  columns: readonly DocumentsColumn[],
): void => {
  const attributes = [
    "Path=/",
    `Max-Age=${String(MAX_AGE_SECONDS)}`,
    "SameSite=Lax",
    ...(process.env.NODE_ENV === "development" ? [] : ["Secure"]),
  ];

  document.cookie = [
    `${DOCUMENTS_HIDDEN_COLUMNS_COOKIE}=${encodeURIComponent(columns.join(","))}`,
    ...attributes,
  ].join("; ");
};

export { setHiddenDocumentColumnsCookie };
