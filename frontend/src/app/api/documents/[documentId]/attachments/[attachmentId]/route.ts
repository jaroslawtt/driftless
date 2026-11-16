import { type NextRequest } from "next/server";
import { getAttachmentResponse } from "~/packages/attachments/api/api";

export const GET = async (
  request: NextRequest,
  context: { params: Promise<{ documentId: string; attachmentId: string }> },
): Promise<Response> => {
  const { documentId, attachmentId } = await context.params;

  return await getAttachmentResponse(request, documentId, attachmentId);
};
