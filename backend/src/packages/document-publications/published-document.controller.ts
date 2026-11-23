import { DocumentPublicationMessage, PublishedApiPath } from "@shared/index";
import { Hono } from "hono";
import { type PublishedDocumentService } from "./published-document.service";
import { HttpCode } from "~/libs/enums/enums";
import { getContentDisposition } from "~/libs/helpers/helpers";
import { RateLimitedError } from "~/libs/packages/rate-limiter/rate-limiter";
import { getClientAddress } from "~/packages/auth/libs/helpers/get-client-address.helper";

type Constructor = {
  // Web publishing is on (ADR-0029, decision 15). Off: both routes answer
  // the one 404.
  isEnabled?: boolean;
  publishedDocumentService: Pick<
    PublishedDocumentService,
    "getAttachment" | "getPage" | "read"
  >;
};

// What a guest's response never carries for search engines and referrers
// (ADR-0029, decision 7): on every answer, errors included.
const GUEST_HEADERS = {
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
} as const;

const PAGE_HEADERS = {
  ...GUEST_HEADERS,
  "Cache-Control": "no-store",
} as const;

const PICTURE_HEADERS = {
  ...GUEST_HEADERS,
  "Cache-Control": "private, no-cache",
  "Content-Security-Policy":
    "default-src 'none'; sandbox; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
} as const;

// The one answer of every "no": the same body and the same headers whatever
// the reason (the switch, the token's shape, an unknown or withdrawn page, a
// document in Trash or gone, a foreign or non-picture attachment).
const notFound = (): Response =>
  Response.json(
    { message: DocumentPublicationMessage.PAGE_NOT_FOUND },
    { headers: PAGE_HEADERS, status: HttpCode.NOT_FOUND },
  );

const rateLimited = (error: RateLimitedError): Response =>
  Response.json(
    { message: DocumentPublicationMessage.RATE_LIMITED },
    {
      headers: {
        ...PAGE_HEADERS,
        "Retry-After": String(error.retryAfterSeconds),
      },
      status: HttpCode.TOO_MANY_REQUESTS,
    },
  );

// The ETag is the content hash in quotes; `If-None-Match` may list several,
// weak or not, or `*`.
const matchesEtag = (header: string | undefined, etag: string): boolean =>
  header !== undefined &&
  header
    .split(",")
    .map((part) => part.trim().replace(/^W\//, ""))
    .some((part) => part === "*" || part === etag);

// The guest routes of a web publication (ADR-0029, decisions 4-8, 10 and
// 15), under ApiPath.PUBLISHED, with no sessionPlugin. Order: the switch
// (404), the token's shape (404, no query), the client address's bucket
// (429), the token and process buckets (a warning only), the lookup (404).
// The module imports no comments, history, rooms, sessions or avatars.
class PublishedDocumentController {
  public routes = new Hono();

  public constructor({
    isEnabled = false,
    publishedDocumentService: service,
  }: Constructor) {
    if (!isEnabled) {
      this.routes.get(PublishedApiPath.$TOKEN, notFound);
      this.routes.get(PublishedApiPath.$TOKEN_ATTACHMENT, notFound);

      return;
    }

    this.routes.get(PublishedApiPath.$TOKEN, async (context) => {
      const clientAddress = getClientAddress(
        context.req.header("x-driftless-client-address"),
      );

      try {
        const page = await service.getPage({
          clientAddress,
          token: context.req.param("token"),
        });

        return page === null
          ? notFound()
          : context.json(page, HttpCode.OK, PAGE_HEADERS);
      } catch (error) {
        if (error instanceof RateLimitedError) return rateLimited(error);

        throw error;
      }
    });

    this.routes.get(PublishedApiPath.$TOKEN_ATTACHMENT, async (context) => {
      const clientAddress = getClientAddress(
        context.req.header("x-driftless-client-address"),
      );

      try {
        const row = await service.getAttachment({
          attachmentId: context.req.param("attachmentId"),
          clientAddress,
          token: context.req.param("token"),
        });

        if (row === null) return notFound();

        const etag = `"${row.sha256}"`;

        // After every check above: a withdrawn page never answers 304.
        if (matchesEtag(context.req.header("if-none-match"), etag)) {
          return new Response(null, {
            headers: { ...PICTURE_HEADERS, ETag: etag },
            status: 304,
          });
        }

        const stream = await service.read(row);

        if (stream === null) return notFound();

        return new Response(stream, {
          headers: {
            ...PICTURE_HEADERS,
            "Content-Disposition": getContentDisposition({
              isInline: true,
              name: row.name,
            }),
            "Content-Length": String(row.sizeBytes),
            "Content-Type": row.contentType,
            ETag: etag,
          },
          status: HttpCode.OK,
        });
      } catch (error) {
        if (error instanceof RateLimitedError) return rateLimited(error);

        throw error;
      }
    });
  }
}

export { PublishedDocumentController };
