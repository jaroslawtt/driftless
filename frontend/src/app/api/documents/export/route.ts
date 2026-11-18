import { type NextRequest } from "next/server";
import { getDocumentsExportResponse } from "~/packages/documents/api/api";

export const GET = async (request: NextRequest): Promise<Response> => {
  return await getDocumentsExportResponse(request);
};
