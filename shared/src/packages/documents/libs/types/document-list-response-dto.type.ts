import { type z } from "zod";
import {
  type documentListResponse,
  type documentSharedListResponse,
  type documentSharedSummary,
  type documentSummary,
} from "../validation-schemas/document-list-response.validation-schema";

type DocumentListResponseDto = z.infer<typeof documentListResponse>;

type DocumentSummaryDto = z.infer<typeof documentSummary>;

type DocumentSharedListResponseDto = z.infer<typeof documentSharedListResponse>;

type DocumentSharedSummaryDto = z.infer<typeof documentSharedSummary>;

export {
  type DocumentListResponseDto,
  type DocumentSharedListResponseDto,
  type DocumentSharedSummaryDto,
  type DocumentSummaryDto,
};
