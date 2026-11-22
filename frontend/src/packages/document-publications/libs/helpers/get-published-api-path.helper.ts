import { ApiPath, PublishedApiPath } from "@shared/index";

// The backend path of a published page, GET /published/:token, or of one of
// its pictures. Both ids come from the browser and are encoded, so each stays
// one path segment.
const getPublishedApiPath = (token: string, attachmentId?: string): string => {
  const path =
    attachmentId === undefined
      ? PublishedApiPath.$TOKEN
      : PublishedApiPath.$TOKEN_ATTACHMENT.replace(
          ":attachmentId",
          encodeURIComponent(attachmentId),
        );

  return `${ApiPath.PUBLISHED}${path.replace(":token", encodeURIComponent(token))}`;
};

export { getPublishedApiPath };
