import { type NextRequest } from "next/server";
import { getPublishedAttachmentResponse } from "~/packages/document-publications/api/api";

export const GET = async (
  request: NextRequest,
  context: { params: Promise<{ token: string; attachmentId: string }> },
): Promise<Response> => {
  const { token, attachmentId } = await context.params;

  return await getPublishedAttachmentResponse(request, token, attachmentId);
};
