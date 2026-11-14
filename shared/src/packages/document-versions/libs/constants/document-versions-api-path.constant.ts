const DocumentVersionsApiPath = {
  ROOT: "/:id/versions",
  $VERSION_ID: "/:id/versions/:versionId",
  RESTORE_PREPARATION: "/:id/versions/restore-preparation",
  $VERSION_ID_RESTORE: "/:id/versions/:versionId/restore",
} as const;
export { DocumentVersionsApiPath };
