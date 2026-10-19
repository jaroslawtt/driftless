const DocumentsApiPath = {
  ROOT: "/",
  $ID: "/:id",
  // Owner only, on an array of ids (ADR-0011, decision 5): one route for
  // one document and for a selection of rows.
  ARCHIVE: "/archive",
  UNARCHIVE: "/unarchive",
  TRASH: "/trash",
  RESTORE: "/restore",
  // Delete forever: only documents already in Trash (ADR-0011, decision 5).
  PURGE: "/purge",
  // Owner only (ADR-0008, decision 1): the share link and the members.
  $ID_SHARING: "/:id/sharing",
  $ID_SHARE_LINK: "/:id/share-link",
  $ID_SHARE_LINK_REGENERATE: "/:id/share-link/regenerate",
  $ID_MEMBERS_$USER_ID: "/:id/members/:userId",
  // A single-use pass to the document's websocket room (ADR-0010,
  // decision 3), for its owner and members.
  $ID_COLLABORATION_TICKET: "/:id/collaboration-ticket",
} as const;

export { DocumentsApiPath };
