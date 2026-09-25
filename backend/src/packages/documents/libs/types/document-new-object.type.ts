import { type DocumentContent } from "@shared/index";

// What the repository writes for a new document; the database fills in the
// id, version 1 and the timestamps.
type DocumentNewObject = {
  content: DocumentContent;
  excerpt: string;
  ownerId: string;
  title: string;
};

export { type DocumentNewObject };
