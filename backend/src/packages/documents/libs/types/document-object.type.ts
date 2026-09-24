import { type DocumentNewObject } from "./document-new-object.type";

// A saved document as the rest of the backend sees it.
type DocumentObject = DocumentNewObject & {
  createdAt: Date;
  id: string;
  updatedAt: Date;
  version: number;
};

export { type DocumentObject };
