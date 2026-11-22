import {
  ATTACHMENT_IMAGE_TYPES,
  AttachmentKind,
  DocumentPublicationRule,
  getDocumentAttachmentIds,
  type PublishedDocumentDto,
} from "@shared/index";
import { type DocumentPublicationRepository } from "./document-publication.repository";
import { type GuestAttachmentObject } from "./libs/types/types";
import {
  AttachmentStorageError,
  type IAttachmentStorage,
} from "~/libs/packages/attachment-storage/attachment-storage";
import { type Database } from "~/libs/packages/database/database";
import {
  ProcessRateLimiter,
  RateLimitedError,
  RateLimiter,
} from "~/libs/packages/rate-limiter/rate-limiter";

// The shape token.generate() gives: 32 bytes in base64url. Anything else
// names no page and never reaches the database.
const TOKEN_PATTERN = /^[\w-]{43}$/;
const ATTACHMENT_ID_PATTERN =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

const WINDOW_MS = 60_000;

type Constructor = {
  database: Pick<Database, "client">;
  documentPublicationRepository: Pick<
    DocumentPublicationRepository,
    "findAttachment" | "findLiveByToken"
  >;
  now?: () => number;
  storage: Pick<IAttachmentStorage, "read">;
};

type GuestAttachment = Pick<
  GuestAttachmentObject,
  "contentType" | "name" | "sha256" | "sizeBytes" | "storageKey"
>;

const isImageType = (value: string): boolean =>
  (ATTACHMENT_IMAGE_TYPES as readonly string[]).includes(value);

// The guest's reads of a web publication (ADR-0029, decisions 4-8 and 10).
// No session and no user: every "no" is `null`, and the controller answers
// all of them with one 404. Only the client-address bucket refuses
// (`RateLimitedError`); the token and process buckets write one fixed
// warning a window and let the request go on, so a script that forges
// addresses cannot switch a published page off. The service logs nothing
// else: no token, document id or address ever reaches a log.
class PublishedDocumentService {
  private readonly database: Pick<Database, "client">;

  private readonly pageAddressLimiter: RateLimiter;

  private readonly pictureAddressLimiter: RateLimiter;

  private readonly processLimiter: ProcessRateLimiter;

  private readonly repository: Constructor["documentPublicationRepository"];

  private readonly storage: Constructor["storage"];

  private readonly now: () => number;

  private tokenLimiter: RateLimiter;

  private tokenWarnedAt: null | number = null;

  public constructor({
    database,
    documentPublicationRepository,
    now = Date.now,
    storage,
  }: Constructor) {
    this.database = database;
    this.repository = documentPublicationRepository;
    this.storage = storage;
    this.now = now;
    this.pageAddressLimiter = new RateLimiter({
      limit: DocumentPublicationRule.PAGES_PER_ADDRESS_PER_MINUTE,
      now,
      windowMs: WINDOW_MS,
    });
    this.pictureAddressLimiter = new RateLimiter({
      limit: DocumentPublicationRule.PICTURES_PER_ADDRESS_PER_MINUTE,
      now,
      windowMs: WINDOW_MS,
    });
    this.tokenLimiter = new RateLimiter({
      limit: DocumentPublicationRule.PAGES_PER_TOKEN_PER_MINUTE,
      now,
      windowMs: WINDOW_MS,
    });
    this.processLimiter = new ProcessRateLimiter({
      label: "Published pages: the process bucket is empty",
      limit: DocumentPublicationRule.PAGES_PER_PROCESS_PER_MINUTE,
      now,
      windowMs: WINDOW_MS,
    });
  }

  public async getPage({
    clientAddress,
    token,
  }: {
    clientAddress: string;
    token: string;
  }): Promise<null | PublishedDocumentDto> {
    if (!TOKEN_PATTERN.test(token)) return null;

    this.spend(this.pageAddressLimiter, clientAddress, token);

    const publication = await this.repository.findLiveByToken(
      token,
      this.database.client,
    );

    if (publication === null) return null;

    return {
      content: publication.content,
      publishedAt: publication.publishedAt.toISOString(),
      title: publication.title,
      updatedAt: publication.updatedAt.toISOString(),
    };
  }

  // The picture only when it belongs to the page's document, the snapshot
  // names it and it is a picture of the list (decision 6).
  public async getAttachment({
    attachmentId,
    clientAddress,
    token,
  }: {
    attachmentId: string;
    clientAddress: string;
    token: string;
  }): Promise<GuestAttachment | null> {
    if (
      !TOKEN_PATTERN.test(token) ||
      !ATTACHMENT_ID_PATTERN.test(attachmentId)
    ) {
      return null;
    }

    this.spend(this.pictureAddressLimiter, clientAddress, token);

    const publication = await this.repository.findLiveByToken(
      token,
      this.database.client,
    );

    if (
      publication === null ||
      !getDocumentAttachmentIds(publication.content).includes(
        attachmentId.toLowerCase(),
      )
    ) {
      return null;
    }

    const row = await this.repository.findAttachment(
      {
        attachmentId: attachmentId.toLowerCase(),
        documentId: publication.documentId,
      },
      this.database.client,
    );

    if (
      row === null ||
      row.kind !== AttachmentKind.IMAGE ||
      !isImageType(row.contentType)
    ) {
      return null;
    }

    return row;
  }

  // A file gone from the disk is a missing page like any other "no".
  public async read(
    row: Pick<GuestAttachment, "storageKey">,
  ): Promise<null | ReadableStream<Uint8Array>> {
    try {
      return await this.storage.read(row.storageKey);
    } catch (error) {
      if (
        error instanceof AttachmentStorageError &&
        error.kind === "not-found"
      ) {
        return null;
      }

      throw error;
    }
  }

  // The address bucket refuses; the token and process ones only warn.
  private spend(
    addressLimiter: RateLimiter,
    clientAddress: string,
    token: string,
  ): void {
    if (!addressLimiter.take(clientAddress)) {
      throw new RateLimitedError(addressLimiter.retryAfterSeconds);
    }

    this.processLimiter.take();

    if (!this.tokenLimiter.take(token)) {
      const now = this.now();

      if (
        this.tokenWarnedAt === null ||
        now - this.tokenWarnedAt >= WINDOW_MS
      ) {
        this.tokenWarnedAt = now;
        console.warn("Published pages: a page's token bucket is empty");
      }
    }
  }
}

export { PublishedDocumentService };
