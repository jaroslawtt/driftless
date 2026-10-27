import { type z } from "zod";
import {
  type documentListResponse,
  type documentSummary,
} from "../validation-schemas/document-list-response.validation-schema";

type DocumentListResponseDto = z.infer<typeof documentListResponse>;

type DocumentSummaryDto = z.infer<typeof documentSummary>;

export { type DocumentListResponseDto, type DocumentSummaryDto };
