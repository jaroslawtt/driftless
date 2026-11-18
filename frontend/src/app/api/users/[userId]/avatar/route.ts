import { type NextRequest } from "next/server";
import { getAvatarResponse } from "~/packages/users/api/api";

export const GET = async (
  request: NextRequest,
  context: { params: Promise<{ userId: string }> },
): Promise<Response> => {
  const { userId } = await context.params;

  return await getAvatarResponse(request, userId);
};
