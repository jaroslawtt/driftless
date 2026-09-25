import { type DocumentResponseDto } from "@shared/index";

// What a save hands back to the browser: enough to send the next save
// (the id and the new version) and to label the document. The content is
// not sent back; the editor already has it.
type DocumentSaveResponse = Pick<
  DocumentResponseDto,
  "createdAt" | "id" | "updatedAt" | "version"
>;

export { type DocumentSaveResponse };
