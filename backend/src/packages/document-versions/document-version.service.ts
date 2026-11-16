import { createHash } from "node:crypto";
import {
  DocumentAccess,
  type DocumentVersionCreateRequestDto,
  type DocumentVersionDeleteRequestDto,
  type DocumentContent,
  type DocumentVersionRestorePreparationResponseDto,
  type DocumentVersionRestoreRequestDto,
  type DocumentVersionRestoreResponseDto,
  documentVersionRestorePreparationValidationSchema,
  documentVersionRestoreResultValidationSchema,
  documentVersionRestoreValidationSchema,
  DEFAULT_DOCUMENT_TITLE,
  getDocumentExcerpt,
  getDocumentTitle,
  type DocumentVersionDetailResponseDto,
  DocumentVersionKind,
  DocumentVersionLimit,
  type DocumentVersionListQueryDto,
  type DocumentVersionListResponseDto,
  documentVersionCreateValidationSchema,
  documentVersionDeleteValidationSchema,
  documentVersionDetailValidationSchema,
  documentVersionListValidationSchema,
  isDocumentSchemaVersionAccepted,
} from "@shared/index";
import { getDocumentSearchFields } from "../documents/libs/helpers/get-document-search-fields/get-document-search-fields.helper";
import { type DocumentVersionRepository } from "./document-version.repository";
import { DocumentVersionError } from "./libs/exceptions/exceptions";
import {
  buildRestoredState,
  prepareDocumentSnapshot,
} from "./libs/helpers/helpers";
import {
  type IDocumentRestoreListener,
  type IRestoreCoordinator,
  RestoreStateChangedError,
} from "./libs/interfaces/interfaces";
import { RestoreTokenStore } from "./libs/packages/packages";
import { type LockedDocument } from "./libs/types/types";
import { notifyDetached } from "~/libs/helpers/helpers";
import { token } from "~/libs/packages/token/token";
import { type ILiveDocumentSource } from "~/packages/documents/documents";

type Accessed = { documentId: string; userId: string };
type Constructor = {
  now?: () => Date;
  // Strict mode (ADR-0017, decision 6): the restore endpoints work and the
  // list says so. Off, they answer "disabled" whatever else is true.
  restoreEnabled?: boolean;
  restoreTokens?: RestoreTokenStore;
};

// Runs a restore without a room registry (a service used alone, tests that
// need none): nothing to hold, the commit is the whole operation.
const NO_RESTORE_COORDINATOR: IRestoreCoordinator = {
  exclusive: async (_id, work) =>
    await work({
      state: () => ({ acceptedChanges: 0, instanceId: null }),
      replace: async (_expected, commit) => (await commit()).value,
    }),
};

const NO_RESTORE_LISTENER: IDocumentRestoreListener = {
  onDocumentRestored: () => {},
};

class DocumentVersionService {
  private readonly now: () => Date;
  private readonly repository: DocumentVersionRepository;
  private readonly restoreEnabled: boolean;
  private restoreCoordinator: IRestoreCoordinator = NO_RESTORE_COORDINATOR;
  private restoreListener: IDocumentRestoreListener = NO_RESTORE_LISTENER;
  private readonly restoreTokens: RestoreTokenStore;
  private liveDocuments: Pick<ILiveDocumentSource, "withCurrentSnapshot"> = {
    withCurrentSnapshot: async (_id, callback) => await callback(() => null),
  };
  public constructor(
    repository: DocumentVersionRepository,
    {
      now = () => new Date(),
      restoreEnabled = false,
      restoreTokens = new RestoreTokenStore({
        lifetime: DocumentVersionLimit.RESTORE_TOKEN_TTL_MS,
        token,
      }),
    }: Constructor = {},
  ) {
    this.now = now;
    this.repository = repository;
    this.restoreEnabled = restoreEnabled;
    this.restoreTokens = restoreTokens;
  }
  public setRestoreCoordinator(coordinator: IRestoreCoordinator): void {
    this.restoreCoordinator = coordinator;
  }
  // Called once, by the notifications barrel (ADR-0021, decision 3.4).
  public setRestoreListener(listener: IDocumentRestoreListener): void {
    this.restoreListener = listener;
  }
  public setLiveDocumentSource(
    source: Pick<ILiveDocumentSource, "withCurrentSnapshot">,
  ): void {
    this.liveDocuments = source;
  }

  // Automatic point of the persisted content (ADR-0017, decision 3). The
  // caller has flushed the room, so the row holds every accepted change it
  // wants covered. Capture, dedupe against the newest point and retention
  // share one transaction under the document row lock; a failure rolls all
  // of it back and is thrown, never reported as a point.
  public async captureAutomatic(
    documentId: string,
    { now = new Date(), reason = "changed" } = {},
  ): Promise<"baseline" | "created" | "missing" | "unchanged"> {
    if (
      reason === "opened" &&
      !(await this.repository.hasUnrecordedChanges(documentId))
    )
      return "unchanged";
    const outcome = await this.repository.withLockedDocument(
      documentId,
      async (document, repository) => {
        const snapshot = prepareDocumentSnapshot(document.content);
        let result: "baseline" | "created" | "unchanged" = "unchanged";
        if (document.lastHistorySequence === 0) {
          await this.ensureBaseline({
            document: { ...document },
            repository,
            content: snapshot.content,
          });
          result = "baseline";
        } else {
          const latest = await repository.latest(document.id);
          if (latest?.contentHash !== snapshot.contentHash) {
            await repository.create({
              ...snapshot,
              documentId: document.id,
              sourceGeneration: document.generation,
              historySequence: await repository.nextSequence(document.id),
              kind: DocumentVersionKind.AUTOMATIC,
            });
            result = "created";
          }
        }
        await repository.pruneAutomatic({
          documentId: document.id,
          limits: {
            count: DocumentVersionLimit.AUTOMATIC_COUNT,
            maxAgeMs: DocumentVersionLimit.AUTOMATIC_MAX_AGE_MS,
            maxBytes: DocumentVersionLimit.AUTOMATIC_BYTES,
          },
          now,
        });
        return result;
      },
    );
    return outcome ?? "missing";
  }

  public async list(
    accessed: Accessed & DocumentVersionListQueryDto,
  ): Promise<DocumentVersionListResponseDto> {
    // Never wait for room opening/closing while holding a database lock:
    // close flush may itself be waiting to update that document.
    return await this.withSnapshot(
      accessed,
      async (live, document, repository) => {
        await this.ensureBaseline({
          document,
          repository,
          content: live ?? document.content,
        });
        const rows = await repository.list({
          ...accessed,
          historyFloor: document.historyFloor,
          before: accessed.before,
          pageSize: accessed.pageSize,
        });
        const items = rows
          .slice(0, accessed.pageSize)
          .map(({ createdAt, ...item }) => ({
            ...item,
            createdAt: createdAt.toISOString(),
          }));
        return documentVersionListValidationSchema.parse({
          items,
          nextCursor:
            rows.length > accessed.pageSize
              ? String(items.at(-1)?.historySequence)
              : null,
          restoreEnabled: this.restoreEnabled,
        });
      },
    );
  }

  public async find(
    accessed: Accessed & { versionId: string },
  ): Promise<DocumentVersionDetailResponseDto> {
    return await this.repository.withDocument(
      accessed,
      async (document, repository) => {
        const entity = await repository.find({
          ...accessed,
          historyFloor: document.historyFloor,
        });
        if (entity === null) throw new DocumentVersionError("not-found");
        const { content, schemaVersion, contentHash, contentBytes } =
          entity.toObject();
        const version = entity.toMetadata();
        if (!isDocumentSchemaVersionAccepted(schemaVersion))
          return documentVersionDetailValidationSchema.parse({
            version,
            compatible: false,
            reason: "unsupported-schema",
          });
        const snapshot = prepareDocumentSnapshot(content);
        if (
          snapshot.contentHash !== contentHash ||
          snapshot.contentBytes !== contentBytes
        )
          throw new DocumentVersionError("invalid-snapshot");
        return documentVersionDetailValidationSchema.parse({
          version,
          compatible: true,
          content: snapshot.content,
        });
      },
    );
  }

  public async create(
    accessed: Accessed & { payload: DocumentVersionCreateRequestDto },
  ) {
    const parsed = documentVersionCreateValidationSchema.safeParse(
      accessed.payload,
    );
    if (!parsed.success) throw new DocumentVersionError("invalid-snapshot");
    return await this.withSnapshot(
      accessed,
      async (live, document, repository) => {
        this.checkWritable(document);
        if (document.access === DocumentAccess.VIEWER)
          throw new DocumentVersionError("forbidden");
        const snapshot = prepareDocumentSnapshot(live ?? document.content);
        const usage = await repository.protectedUsage(document.id);
        const namedCount =
          usage.find(({ kind }) => kind === DocumentVersionKind.NAMED)?.count ??
          0;
        const bytes = usage.reduce(
          (total, group) => total + Number(group.bytes ?? 0),
          0,
        );
        if (
          namedCount >= DocumentVersionLimit.NAMED_COUNT ||
          bytes + snapshot.contentBytes > DocumentVersionLimit.PROTECTED_BYTES
        ) {
          throw new DocumentVersionError("limit");
        }
        await this.ensureBaseline({
          document,
          repository,
          content: live ?? document.content,
        });
        const entity = await repository.create({
          ...snapshot,
          documentId: document.id,
          sourceGeneration: document.generation,
          historySequence: await repository.nextSequence(document.id),
          kind: DocumentVersionKind.NAMED,
          name: parsed.data.name,
          checkpointCreatorId: accessed.userId,
        });
        return documentVersionDetailValidationSchema.parse({
          version: entity.toMetadata(),
          compatible: true,
          content: snapshot.content,
        });
      },
    );
  }

  public async delete(
    accessed: Accessed & {
      versionId: string;
      payload: DocumentVersionDeleteRequestDto;
    },
  ): Promise<void> {
    if (
      !documentVersionDeleteValidationSchema.safeParse(accessed.payload).success
    )
      throw new DocumentVersionError("invalid-snapshot");
    await this.repository.withDocument(
      accessed,
      async (document, repository) => {
        this.checkWritable(document);
        if (document.access !== DocumentAccess.OWNER)
          throw new DocumentVersionError("forbidden");
        const version = await repository.find({ ...accessed, historyFloor: 0 });
        if (version === null) throw new DocumentVersionError("not-found");
        if (
          version.toObject().kind !== DocumentVersionKind.NAMED &&
          version.toObject().kind !== DocumentVersionKind.BEFORE_RESTORE
        ) {
          throw new DocumentVersionError("forbidden");
        }
        await repository.deleteProtected(accessed);
      },
    );
  }

  // ADR-0017, decision 5, step 1: the owner is shown the current state,
  // already in the row, and gets a token that the confirmation must present.
  // Any accepted change after this makes the token stale.
  public async prepareRestore(
    accessed: Accessed,
  ): Promise<DocumentVersionRestorePreparationResponseDto> {
    this.requireRestoreEnabled();
    // Authorize before waiting for the room; recheck under the lock.
    await this.repository.withDocument(accessed, async (document) => {
      this.checkRestorable(document);
    });
    return await this.restoreCoordinator.exclusive(
      accessed.documentId,
      async (room) => {
        // A change accepted while the row is read would make the shown
        // content older than the counter the token binds: the room is held
        // for the read, and the attempt repeats if it moved first.
        for (let attempt = 1; ; attempt += 1) {
          const expected = room.state();
          try {
            return await room.replace(expected, async () => ({
              replaced: false,
              value: await this.repository.withDocument(
                accessed,
                async (document) => {
                  this.checkRestorable(document);
                  const snapshot = prepareDocumentSnapshot(document.content);
                  const issued = this.restoreTokens.issue({
                    ...expected,
                    documentId: document.id,
                    generation: document.generation,
                    rowVersion: document.version,
                    userId: accessed.userId,
                  });
                  return documentVersionRestorePreparationValidationSchema.parse(
                    {
                      token: issued.token,
                      expiresAt: issued.expiresAt.toISOString(),
                      generation: document.generation,
                      content: snapshot.content,
                    },
                  );
                },
              ),
            }));
          } catch (error: unknown) {
            if (!(error instanceof RestoreStateChangedError) || attempt >= 3)
              throw error instanceof RestoreStateChangedError
                ? new DocumentVersionError("stale")
                : error;
          }
        }
      },
    );
  }

  // ADR-0017, decision 5, steps 2–6. Order: current rights, the stored
  // result of this operation id, the token against the room, then, with the
  // room held and under the document row lock, the single transaction.
  public async restore(
    accessed: Accessed & {
      versionId: string;
      payload: DocumentVersionRestoreRequestDto;
    },
  ): Promise<DocumentVersionRestoreResponseDto> {
    this.requireRestoreEnabled();
    const payload = documentVersionRestoreValidationSchema.safeParse(
      accessed.payload,
    );
    if (!payload.success) throw new DocumentVersionError("invalid-snapshot");
    const { operationId, token: restoreToken } = payload.data;
    const payloadHash = createHash("sha256")
      .update(
        accessed.versionId +
          "\n" +
          createHash("sha256").update(restoreToken).digest("hex"),
      )
      .digest("hex");
    await this.repository.withDocument(accessed, async (document) => {
      this.checkRestorable(document);
    });
    // Set by the commit callback once its transaction has committed with
    // `replaced: true`: this call replaced the document. The answer does not
    // tell: the stored retry of an operation answers `restored` too.
    let hasReplaced = false;
    const response = await this.restoreCoordinator.exclusive(
      accessed.documentId,
      async (room) => {
        const retention = (): Date =>
          new Date(
            this.now().getTime() -
              DocumentVersionLimit.RESTORE_RESULT_RETENTION_MS,
          );
        const done = await this.repository.findOperation({
          documentId: accessed.documentId,
          operationId,
          since: retention(),
        });
        if (done !== null) {
          if (done.payloadHash !== payloadHash)
            throw new DocumentVersionError("operation-conflict");
          return this.toRestoreResponse(done);
        }
        const binding = this.restoreTokens.find(restoreToken);
        if (
          binding === null ||
          binding.documentId !== accessed.documentId ||
          binding.userId !== accessed.userId
        )
          throw new DocumentVersionError("stale");
        try {
          const response = await room.replace(
            {
              acceptedChanges: binding.acceptedChanges,
              instanceId: binding.instanceId,
            },
            async () => {
              const outcome = await this.repository.withDocument(
                accessed,
                async (document, repository) => {
                  this.checkRestorable(document);
                  if (
                    document.generation !== binding.generation ||
                    document.version !== binding.rowVersion
                  )
                    throw new DocumentVersionError("stale");
                  const entity = await repository.findForUpdate(accessed);
                  if (entity === null)
                    throw new DocumentVersionError("not-found");
                  const version = entity.toObject();
                  if (!isDocumentSchemaVersionAccepted(version.schemaVersion))
                    throw new DocumentVersionError("incompatible");
                  const target = prepareDocumentSnapshot(version.content);
                  if (
                    target.contentHash !== version.contentHash ||
                    target.contentBytes !== version.contentBytes
                  )
                    throw new DocumentVersionError("invalid-snapshot");
                  const current = prepareDocumentSnapshot(document.content);
                  const restoredAt = this.now();
                  const store = async (
                    outcome: "already-current" | "restored",
                    generation: string,
                    beforeRestoreVersionId: null | string,
                  ) =>
                    await repository.insertOperation(
                      {
                        documentId: document.id,
                        operationId,
                        initiatorId: accessed.userId,
                        payloadHash,
                        outcome,
                        versionId: version.id,
                        beforeRestoreVersionId,
                        generation,
                        createdAt: restoredAt,
                      },
                      retention(),
                    );
                  if (current.contentHash === target.contentHash) {
                    const row = await store(
                      "already-current",
                      document.generation,
                      null,
                    );
                    return {
                      replaced: false,
                      value: this.toRestoreResponse(row),
                    };
                  }
                  const restored = buildRestoredState(target.content);
                  if (restored === null)
                    throw new DocumentVersionError("invalid-snapshot");
                  const usage = await repository.protectedUsage(document.id);
                  const beforeRestoreCount =
                    usage.find(
                      ({ kind }) => kind === DocumentVersionKind.BEFORE_RESTORE,
                    )?.count ?? 0;
                  const bytes = usage.reduce(
                    (total, group) => total + Number(group.bytes ?? 0),
                    0,
                  );
                  if (
                    beforeRestoreCount >=
                      DocumentVersionLimit.BEFORE_RESTORE_COUNT ||
                    bytes + current.contentBytes >
                      DocumentVersionLimit.PROTECTED_BYTES
                  )
                    throw new DocumentVersionError("limit");
                  const before = await repository.create({
                    ...current,
                    documentId: document.id,
                    sourceGeneration: document.generation,
                    historySequence: await repository.nextSequence(document.id),
                    kind: DocumentVersionKind.BEFORE_RESTORE,
                    checkpointCreatorId: accessed.userId,
                  });
                  const restoredTitle = getDocumentTitle({
                    content: restored.content,
                    fallback: DEFAULT_DOCUMENT_TITLE,
                  });
                  const generation = await repository.replaceState({
                    content: restored.content,
                    documentId: document.id,
                    excerpt: getDocumentExcerpt(restored.content),
                    generation: document.generation,
                    ...getDocumentSearchFields({
                      content: restored.content,
                      title: restoredTitle,
                    }),
                    state: restored.state,
                    title: restoredTitle,
                    updatedAt: restoredAt,
                  });
                  const row = await store(
                    "restored",
                    generation,
                    before.toObject().id,
                  );
                  return { replaced: true, value: this.toRestoreResponse(row) };
                },
              );

              hasReplaced = outcome.replaced;

              return outcome;
            },
          );
          this.restoreTokens.consume(restoreToken);
          return response;
        } catch (error: unknown) {
          throw error instanceof RestoreStateChangedError
            ? new DocumentVersionError("stale")
            : error;
        }
      },
    );

    // After the room is released, so writing the notifications never holds
    // it, and not awaited (ADR-0021, decision 2).
    if (hasReplaced) {
      notifyDetached("Telling a document restore failed", () =>
        this.restoreListener.onDocumentRestored({
          actorId: accessed.userId,
          documentId: accessed.documentId,
        }),
      );
    }

    return response;
  }

  private toRestoreResponse(
    row: NonNullable<
      Awaited<ReturnType<DocumentVersionRepository["findOperation"]>>
    >,
  ): DocumentVersionRestoreResponseDto {
    return documentVersionRestoreResultValidationSchema.parse({
      outcome: row.outcome,
      operationId: row.operationId,
      versionId: row.versionId,
      beforeRestoreVersionId: row.beforeRestoreVersionId,
      generation: row.generation,
      restoredAt: row.createdAt.toISOString(),
    });
  }

  private requireRestoreEnabled(): void {
    if (!this.restoreEnabled) throw new DocumentVersionError("disabled");
  }

  // Only the current owner restores, and only an active document.
  private checkRestorable(document: LockedDocument): void {
    if (document.access !== DocumentAccess.OWNER)
      throw new DocumentVersionError("forbidden");
    this.checkWritable(document);
  }

  private checkWritable(document: LockedDocument): void {
    if (document.archivedAt !== null)
      throw new DocumentVersionError("inactive");
  }

  private async withSnapshot<T>(
    accessed: Accessed,
    callback: (
      content: DocumentContent | null,
      document: LockedDocument,
      repository: DocumentVersionRepository,
    ) => Promise<T>,
  ): Promise<T> {
    // Authorize before touching the room; recheck under locks after waiting.
    // A revoke/rejoin must not relabel a pre-membership snapshot as new history.
    const before = await this.repository.withDocument(
      accessed,
      async (document) => ({
        generation: document.generation,
        historyFloor: document.historyFloor,
        membershipCreatedAt: document.membershipCreatedAt,
      }),
    );
    return await this.liveDocuments.withCurrentSnapshot(
      accessed.documentId,
      async (readContent) =>
        await this.repository.withDocument(
          accessed,
          async (document, repository) => {
            if (
              before.generation !== document.generation ||
              before.historyFloor !== document.historyFloor ||
              before.membershipCreatedAt !== document.membershipCreatedAt
            )
              throw new DocumentVersionError("not-found");
            return await callback(readContent(), document, repository);
          },
        ),
    );
  }

  private async ensureBaseline({
    document,
    repository,
    content,
  }: {
    document: Pick<LockedDocument, "generation" | "id" | "lastHistorySequence">;
    repository: DocumentVersionRepository;
    content: unknown;
  }): Promise<void> {
    if (document.lastHistorySequence !== 0) return;
    const snapshot = prepareDocumentSnapshot(content);
    await repository.create({
      ...snapshot,
      documentId: document.id,
      historySequence: await repository.nextSequence(document.id),
      sourceGeneration: document.generation,
      kind: DocumentVersionKind.BASELINE,
    });
  }
}
export { DocumentVersionService };
