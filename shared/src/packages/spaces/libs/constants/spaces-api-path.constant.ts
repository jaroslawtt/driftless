// Paths under ApiPath.SPACES (ADR-0020).
const SpacesApiPath = {
  ROOT: "/",
  $ID: "/:id",
  $ID_FOLDERS: "/:id/folders",
  $ID_FOLDERS_$FOLDER_ID: "/:id/folders/:folderId",
  $ID_SHARING: "/:id/sharing",
  $ID_SHARE_LINK: "/:id/share-link",
  $ID_SHARE_LINK_REGENERATE: "/:id/share-link/regenerate",
  $ID_MEMBERS_$USER_ID: "/:id/members/:userId",
} as const;

// Routes under ApiPath.SPACE_LINKS.
const SpaceLinksApiPath = {
  $TOKEN_JOIN: "/:token/join",
} as const;

export { SpaceLinksApiPath, SpacesApiPath };
