// A member's role in a document, and the role a share link grants
// (ADR-0008, decision 1): a viewer reads, an editor reads and saves.
// `editor` ranks above `viewer`: joining by a link never lowers a role.
const DocumentRole = {
  VIEWER: "viewer",
  EDITOR: "editor",
} as const;

export { DocumentRole };
