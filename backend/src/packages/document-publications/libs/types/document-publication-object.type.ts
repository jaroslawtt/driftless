import { type DocumentContent } from "@shared/index";

type DocumentPublicationObject = {
  content: DocumentContent;
  contentHash: string;
  documentId: string;
  publishedAt: Date;
  title: string;
  token: string;
  updatedAt: Date;
};

// The document as the publish and read routes see it: who the caller is
// towards it, whether it is in Trash, and the stored content to snapshot.
type PublishableDocument = {
  content: DocumentContent;
  isMember: boolean;
  isOwner: boolean;
  title: string;
  trashedAt: Date | null;
};

// One row of the caller's own publications (GET /account/publications).
type OwnedPublicationObject = Pick<
  DocumentPublicationObject,
  "documentId" | "publishedAt" | "title" | "token" | "updatedAt"
>;

export {
  type DocumentPublicationObject,
  type OwnedPublicationObject,
  type PublishableDocument,
};
