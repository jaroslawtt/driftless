import { type DocumentContent } from "@shared/index";

// A document as its open collaboration room holds it, newer than the row
// until the room writes it (ADR-0010, decision 7). `updatedAt` is the time
// of the room's last accepted change.
type LiveDocumentObject = {
  content: DocumentContent;
  title: string;
  updatedAt: Date;
};

export { type LiveDocumentObject };
