import { type NextRequest } from "next/server";
import { getDocumentExportResponse } from "~/packages/documents/api/api";

export const GET = async (
  request: NextRequest,
  context: { params: Promise<{ documentId: string }> },
): Promise<Response> => {
  const { documentId } = await context.params;

  return await getDocumentExportResponse(request, documentId);
};
