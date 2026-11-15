import { type z } from "zod";
import { type documentSpace } from "../validation-schemas/document-space.validation-schema";

type DocumentSpaceDto = z.infer<typeof documentSpace>;

export { type DocumentSpaceDto };
