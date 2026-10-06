// The websocket endpoint, under ApiPath.COLLABORATION (ADR-0010, decision 2):
// `/collaboration/<protocol>/<documentId>?ticket=…`.
const CollaborationApiPath = {
  $PROTOCOL_$DOCUMENT_ID: "/:protocol/:documentId",
} as const;

export { CollaborationApiPath };
