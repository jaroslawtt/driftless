import { DocumentPublicationRule } from "@shared/index";
import { DocumentPublicationController } from "./document-publication.controller";
import { DocumentPublicationRepository } from "./document-publication.repository";
import { DocumentPublicationService } from "./document-publication.service";
import { config } from "~/libs/packages/config/config";
import { database } from "~/libs/packages/database/database";
import { RateLimiter } from "~/libs/packages/rate-limiter/rate-limiter";
import { token } from "~/libs/packages/token/token";
import { sessionPlugin } from "~/packages/auth/auth";
import { documentService } from "~/packages/documents/documents";

const documentPublicationService = new DocumentPublicationService({
  database,
  documentPublicationRepository: new DocumentPublicationRepository(),
  documentService,
  // 30 PUT and DELETE a minute per user (ADR-0029, decision 8), in this process.
  limiter: new RateLimiter({
    limit: DocumentPublicationRule.WRITES_PER_MINUTE,
    windowMs: 60_000,
  }),
  token,
});
// Mounted under ApiPath.DOCUMENTS, next to the documents controller.
const documentPublicationController = new DocumentPublicationController({
  documentPublicationService,
  isEnabled: config.webPublishing.enabled,
  sessionPlugin,
});

export {
  type DocumentPublicationService,
  documentPublicationController,
  documentPublicationService,
};
