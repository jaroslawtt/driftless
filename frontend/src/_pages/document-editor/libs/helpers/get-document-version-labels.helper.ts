import {
  DocumentVersionKind,
  type DocumentVersionMetadataDto,
} from "@shared/index";

const KIND_TITLES = {
  [DocumentVersionKind.BASELINE]: "Starting version",
  [DocumentVersionKind.AUTOMATIC]: "Automatic version",
  [DocumentVersionKind.NAMED]: "Checkpoint",
  [DocumentVersionKind.BEFORE_RESTORE]: "Before restore",
} as const satisfies Record<DocumentVersionMetadataDto["kind"], string>;

/**
 * The line that names a version in the timeline: a checkpoint's own name,
 * else what kind of point it is.
 */
const getDocumentVersionTitle = (
  version: Pick<DocumentVersionMetadataDto, "kind" | "name">,
): string => {
  return version.name ?? KIND_TITLES[version.kind];
};

/**
 * Who made a version (ADR-0017). Only a named checkpoint records its
 * creator (`checkpointCreatorId`); the others are the editor's own saves
 * and say "Automatic". A name is known only for the owner, who reads the
 * members from the sharing route; anyone else is "Another collaborator".
 * A creator who left the document is "Former collaborator".
 */
const getDocumentVersionAuthor = (
  version: Pick<DocumentVersionMetadataDto, "checkpointCreatorId" | "kind">,
  userId: string,
  memberEmails: ReadonlyMap<string, string>,
): string => {
  const isPersonal =
    version.kind === DocumentVersionKind.NAMED ||
    version.kind === DocumentVersionKind.BEFORE_RESTORE;

  if (!isPersonal) {
    return "Automatic";
  }

  if (version.checkpointCreatorId === null) {
    return version.kind === DocumentVersionKind.NAMED
      ? "Former collaborator"
      : "Automatic";
  }

  return version.checkpointCreatorId === userId
    ? "You"
    : (memberEmails.get(version.checkpointCreatorId) ?? "Another collaborator");
};

// A named checkpoint and a before-restore safeguard are kept until the
// owner deletes them; the rest are pruned by the server.
const isDocumentVersionProtected = (
  version: Pick<DocumentVersionMetadataDto, "kind">,
): boolean => {
  return (
    version.kind === DocumentVersionKind.NAMED ||
    version.kind === DocumentVersionKind.BEFORE_RESTORE
  );
};

const formatDocumentVersionDate = (iso: string, timeZone?: string): string => {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(new Date(iso));
};

const formatDocumentVersionBytes = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export {
  formatDocumentVersionBytes,
  formatDocumentVersionDate,
  getDocumentVersionAuthor,
  getDocumentVersionTitle,
  isDocumentVersionProtected,
};
