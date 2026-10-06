import { ApiPath, DocumentsApiPath } from "@shared/index";

// POST /documents/:id/collaboration-ticket. The id is encoded, as in
// getDocumentApiPath: it always stays one path segment.
const getDocumentCollaborationTicketApiPath = (id: string): string => {
  return `${ApiPath.DOCUMENTS}${DocumentsApiPath.$ID_COLLABORATION_TICKET.replace(
    ":id",
    encodeURIComponent(id),
  )}`;
};

export { getDocumentCollaborationTicketApiPath };
