const DocumentsApiPath = {
  ROOT: "/",
  $ID: "/:id",
  // Owner only, on an array of ids (ADR-0011, decision 5): one route for
  // one document and for a selection of rows.
  ARCHIVE: "/archive",
  UNARCHIVE: "/unarchive",
  TRASH: "/trash",
  RESTORE: "/restore",
  // Owner only (ADR-0020, decisions 3 and 6): puts a selection into a space
  // or a folder of it, or takes it out; all or nothing.
  MOVE: "/move",
  // Delete forever: only documents already in Trash (ADR-0011, decision 5).
  PURGE: "/purge",
  // Owner only (ADR-0008, decision 1): the share link and the members.
  $ID_SHARING: "/:id/sharing",
  $ID_SHARE_LINK: "/:id/share-link",
  $ID_SHARE_LINK_REGENERATE: "/:id/share-link/regenerate",
  $ID_MEMBERS_$USER_ID: "/:id/members/:userId",
  // Any reader of the document, a viewer too (ADR-0025, decisions 8 and 9):
  // one file or a zip, or with `preflight=1` a 204 after the same checks.
  // A set of documents as one zip (ADR-0025, decision 8). Registered before
  // `$ID`, or `export` would be read as an id.
  EXPORT: "/export",
  $ID_EXPORT: "/:id/export",
  // A single-use pass to the document's websocket room (ADR-0010,
  // decision 3), for its owner and members.
  $ID_COLLABORATION_TICKET: "/:id/collaboration-ticket",
} as const;

export { DocumentsApiPath };
