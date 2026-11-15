// Paths under ApiPath.SPACES. The owner's own spaces only (ADR-0020).
const SpacesApiPath = {
  ROOT: "/",
  $ID: "/:id",
  $ID_FOLDERS: "/:id/folders",
  $ID_FOLDERS_$FOLDER_ID: "/:id/folders/:folderId",
} as const;

export { SpacesApiPath };
