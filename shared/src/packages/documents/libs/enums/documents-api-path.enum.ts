const DocumentsApiPath = {
  ROOT: "/",
  $ID: "/:id",
  // Owner only (ADR-0008, decision 1): the share link and the members.
  $ID_SHARING: "/:id/sharing",
  $ID_SHARE_LINK: "/:id/share-link",
  $ID_SHARE_LINK_REGENERATE: "/:id/share-link/regenerate",
  $ID_MEMBERS_$USER_ID: "/:id/members/:userId",
} as const;

export { DocumentsApiPath };
