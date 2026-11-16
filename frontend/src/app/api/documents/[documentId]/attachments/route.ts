import { type NextRequest } from "next/server";
import { postAttachmentResponse } from "~/packages/attachments/api/api";

// ADR-0022, decision 2. `proxy.ts` must not match this path: its body
// cloning cuts an upload at 10 MB.
export const POST = async (
  request: NextRequest,
  context: { params: Promise<{ documentId: string }> },
): Promise<Response> => {
  const { documentId } = await context.params;

  return await postAttachmentResponse(request, documentId);
};
