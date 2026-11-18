import { ExportLimit } from "@shared/index";
import { DocumentExportController } from "./document-export.controller";
import { DocumentExportRepository } from "./document-export.repository";
import { DocumentExportService } from "./document-export.service";
import { database } from "~/libs/packages/database/database";
import { RateLimiter } from "~/libs/packages/rate-limiter/rate-limiter";
import { sessionPlugin } from "~/packages/auth/auth";
import { attachmentStorage } from "~/packages/document-attachments/document-attachments";
import { documentService } from "~/packages/documents/documents";

const documentExportService = new DocumentExportService({
  documentService,
  // 60 exports a minute per user (ADR-0025, decision 7), in this process.
  limiter: new RateLimiter({
    limit: ExportLimit.DOCUMENT_PER_MINUTE,
    windowMs: 60_000,
  }),
  repository: new DocumentExportRepository(database.client),
  storage: attachmentStorage,
});
// Mounted under ApiPath.DOCUMENTS, next to the documents controller.
const documentExportController = new DocumentExportController({
  documentExportService,
  sessionPlugin,
});

export { documentExportController, documentExportService };
