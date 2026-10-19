import { type z } from "zod";
import { type documentBulk } from "../validation-schemas/document-bulk.validation-schema";

type DocumentBulkRequestDto = z.output<typeof documentBulk>;

export { type DocumentBulkRequestDto };
