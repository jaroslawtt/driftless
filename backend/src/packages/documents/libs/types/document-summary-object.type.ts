import { type DocumentObject } from "./document-object.type";

// A list row as the repository reads it: every column but `content` and
// `owner_id`, so a list page never loads the JSON.
type DocumentSummaryObject = Omit<DocumentObject, "content" | "ownerId">;

export { type DocumentSummaryObject };
