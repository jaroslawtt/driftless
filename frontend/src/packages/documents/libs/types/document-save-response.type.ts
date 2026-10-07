import { type DocumentResponseDto } from "@shared/index";

// What a create hands back to the browser: enough to connect to the new
// document's room (its id) and to label it. The content is not sent back;
// the editor already has it.
type DocumentSaveResponse = Pick<
  DocumentResponseDto,
  "createdAt" | "id" | "updatedAt" | "version"
>;

export { type DocumentSaveResponse };
