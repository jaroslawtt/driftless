import { createHash } from "node:crypto";
import { type DocumentContent, getDocumentSearchText } from "@shared/index";
import { type SQL, sql } from "drizzle-orm";

// What a write of `content` also stores for full-text search (ADR-0018,
// decision 3).
type DocumentSearchFields = {
  searchText: string;
  // SHA-256 hex of the title, U+0000 and the text: the vector depends on
  // both, so a changed title changes it too.
  searchTextHash: string;
};

const getSearchTextHash = (title: string, searchText: string): string => {
  return createHash("sha256")
    .update(title)
    .update("\u0000")
    .update(searchText)
    .digest("hex");
};

const getDocumentSearchFields = ({
  content,
  title,
}: {
  content: DocumentContent;
  title: string;
}): DocumentSearchFields => {
  const searchText = getDocumentSearchText(content);

  return { searchText, searchTextHash: getSearchTextHash(title, searchText) };
};

// The title weighs more than the text (ADR-0018, decision 5).
const getSearchVector = (title: string, searchText: string): SQL => {
  return sql`setweight(to_tsvector('simple', ${title}), 'A') || setweight(to_tsvector('simple', ${searchText}), 'C')`;
};

export {
  type DocumentSearchFields,
  getDocumentSearchFields,
  getSearchTextHash,
  getSearchVector,
};
