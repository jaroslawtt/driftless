import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentValidationSchema,
  repairDocumentContent,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { type Doc } from "yjs";

type CurrentDocumentContent = ReturnType<
  typeof documentContentValidationSchema.parse
>;

// The page's document as the history panel compares it (ADR-0027, decision
// 7 (b)): the Y.Doc's content as it is now, this tab's unsent changes
// included. Read the way `buildDocumentCopy` reads a Y.Doc — repaired as a
// room would, checked by the shared content schema, sanitized as the backend
// stores it — and null when it does not pass, so no comparison is built from
// a document the schema refuses. The Y.Doc is only read.
const getCurrentDocumentContent = (
  document: Doc,
): CurrentDocumentContent | null => {
  try {
    const parsed = documentContentValidationSchema.safeParse(
      repairDocumentContent(
        yXmlFragmentToDocumentContent(
          document.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
        ),
      ),
    );

    if (!parsed.success) {
      return null;
    }

    const sanitized = documentContentValidationSchema.safeParse(
      sanitizeDocumentContent(parsed.data),
    );

    return sanitized.success ? sanitized.data : null;
  } catch {
    return null;
  }
};

export { type CurrentDocumentContent, getCurrentDocumentContent };
