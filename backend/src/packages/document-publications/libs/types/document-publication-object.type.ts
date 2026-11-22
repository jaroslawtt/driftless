import { type AttachmentKindValue, type DocumentContent } from "@shared/index";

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

// What the guest routes read: no token, no owner, no document facts beyond
// the id the service needs to look the attachment up.
type GuestPublicationObject = Pick<
  DocumentPublicationObject,
  "content" | "documentId" | "publishedAt" | "title" | "updatedAt"
>;

type GuestAttachmentObject = {
  contentType: string;
  kind: AttachmentKindValue;
  name: string;
  sha256: string;
  sizeBytes: number;
  storageKey: string;
};

export {
  type GuestAttachmentObject,
  type GuestPublicationObject,
  type DocumentPublicationObject,
  type OwnedPublicationObject,
  type PublishableDocument,
};
