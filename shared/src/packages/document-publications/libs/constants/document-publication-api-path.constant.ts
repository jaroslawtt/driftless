// Under ApiPath.DOCUMENTS: the owner's publication of one document (ADR-0029,
// decisions 1 and 2). GET reads it, PUT creates it or refreshes its snapshot,
// DELETE unpublishes.
const DocumentPublicationApiPath = {
  $ID_PUBLICATION: "/:id/publication",
} as const;

export { DocumentPublicationApiPath };
