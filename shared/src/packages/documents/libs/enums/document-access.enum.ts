// What the caller may do with a document: its owner, or a member with the
// member's role (ADR-0008). Document answers carry it as `access`.
const DocumentAccess = {
  OWNER: "owner",
  EDITOR: "editor",
  VIEWER: "viewer",
} as const;

export { DocumentAccess };
