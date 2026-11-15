import { type z } from "zod";
import {
  type documentListResponse,
  type documentSnippet,
  type documentSummary,
} from "../validation-schemas/document-list-response.validation-schema";

type DocumentListResponseDto = z.infer<typeof documentListResponse>;

type DocumentSummaryDto = z.infer<typeof documentSummary>;

type DocumentSnippetDto = z.infer<typeof documentSnippet>;

export {
  type DocumentListResponseDto,
  type DocumentSnippetDto,
  type DocumentSummaryDto,
};
