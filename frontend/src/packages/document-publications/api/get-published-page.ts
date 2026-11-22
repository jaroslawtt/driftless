import {
  type PublishedDocumentDto,
  publishedDocumentValidationSchema,
} from "@shared/index";
import { headers } from "next/headers";
import { cache } from "react";
import { getPublishedApiPath, isPublishedToken } from "../libs/helpers/helpers";
import { GENERIC_ERROR_MESSAGE, requestApi } from "~/libs/packages/api/api";

const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;
const CLIENT_ADDRESS_HEADER = "X-Driftless-Client-Address";

type PublishedPageResult =
  | { status: "found"; page: PublishedDocumentDto }
  | { status: "not-found" }
  | { status: "rate-limited" };

// The client's address, the key of the backend's per-address limit
// (ADR-0029, decision 8) and nothing else: no user agent, no cookie.
const getClientAddressHeaders = async (): Promise<Record<string, string>> => {
  const address =
    (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";

  return address === "" ? {} : { [CLIENT_ADDRESS_HEADER]: address };
};

// A published page by its token, from GET /published/:token (ADR-0029,
// decisions 4 and 5). For server components only. The page is the same for
// every reader, so the request is anonymous on purpose: `requestApi`, never
// `requestApiWithSession`, so no Authorization header and no cookie leave
// for the backend. A token of the wrong shape is "not-found" with no request;
// the backend's one 404 (an unknown or withdrawn page, a document in Trash, a
// disabled switch) is "not-found" too; its 429 is "rate-limited". Any other
// failure (the backend down, an answer off the shared schema) throws to
// `app/error.tsx`. cache() dedupes the call within one request: the page and
// its metadata both read the page.
const getPublishedPage = cache(
  async (token: string): Promise<PublishedPageResult> => {
    if (!isPublishedToken(token)) {
      return { status: "not-found" };
    }

    const result = await requestApi(getPublishedApiPath(token), {
      method: "GET",
      headers: await getClientAddressHeaders(),
    });

    if (result.status === "error") {
      if (result.statusCode === HTTP_NOT_FOUND) {
        return { status: "not-found" };
      }

      if (result.statusCode === HTTP_TOO_MANY_REQUESTS) {
        return { status: "rate-limited" };
      }

      throw new Error(result.message);
    }

    const page = publishedDocumentValidationSchema.safeParse(result.data);

    if (!page.success) {
      throw new Error(GENERIC_ERROR_MESSAGE);
    }

    return { status: "found", page: page.data };
  },
);

export { getPublishedPage, type PublishedPageResult };
