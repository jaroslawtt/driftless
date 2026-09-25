import { type z } from "zod";
import { type documentListQuery } from "../validation-schemas/document-list-query.validation-schema";

// The query after parsing: both numbers, defaults filled in.
type DocumentListQueryDto = z.output<typeof documentListQuery>;

export { type DocumentListQueryDto };
