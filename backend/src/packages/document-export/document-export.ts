import { ExportLimit } from "@shared/index";
import { DocumentExportController } from "./document-export.controller";
import { DocumentExportRepository } from "./document-export.repository";
import { DocumentExportService } from "./document-export.service";
import { ConcurrencyLimiter } from "~/libs/packages/concurrency-limiter/concurrency-limiter";
import { database } from "~/libs/packages/database/database";
import { RateLimiter } from "~/libs/packages/rate-limiter/rate-limiter";
import { sessionPlugin } from "~/packages/auth/auth";
import { attachmentStorage } from "~/packages/document-attachments/document-attachments";
import { documentService } from "~/packages/documents/documents";
import { spaceRepository } from "~/packages/spaces/spaces";

const documentExportService = new DocumentExportService({
  // Set exports running at once: 1 per user, 4 per process (decision 7).
  concurrency: new ConcurrencyLimiter({
    perKey: ExportLimit.SET_PER_USER,
    perProcess: ExportLimit.SET_PER_PROCESS,
  }),
  documentService,
  // 60 exports a minute per user (ADR-0025, decision 7), in this process.
  limiter: new RateLimiter({
    limit: ExportLimit.DOCUMENT_PER_MINUTE,
    windowMs: 60_000,
  }),
  repository: new DocumentExportRepository(database.client),
  // 10 set exports an hour per user.
  setLimiter: new RateLimiter({
    limit: ExportLimit.SET_PER_HOUR,
    windowMs: 60 * 60_000,
  }),
  spaceRepository,
  storage: attachmentStorage,
});
// Mounted under ApiPath.DOCUMENTS, next to the documents controller.
const documentExportController = new DocumentExportController({
  documentExportService,
  sessionPlugin,
});

export { documentExportController, documentExportService };
