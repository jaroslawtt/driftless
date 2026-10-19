import { type DocumentNewObject } from "./document-new-object.type";

// A saved document as the rest of the backend sees it. `archivedAt` and
// `trashedAt`: when the owner archived it and moved it to Trash, null
// otherwise (ADR-0011, decision 1).
type DocumentObject = DocumentNewObject & {
  archivedAt: Date | null;
  createdAt: Date;
  id: string;
  trashedAt: Date | null;
  updatedAt: Date;
  version: number;
};

export { type DocumentObject };
