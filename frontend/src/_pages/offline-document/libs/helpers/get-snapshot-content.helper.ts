import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentValidationSchema,
  type DocumentContent,
  repairDocumentContent,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { applyUpdate, Doc } from "yjs";

// The snapshot's text as the document JSON the workspace draws before its
// editor exists (the static HTML and the summary), read from a Y.Doc of its
// own: the page's one is bound to the editor. null when the state does not
// pass the content schema (the page then says the copy cannot be opened).
const getSnapshotContent = (state: Uint8Array): DocumentContent | null => {
  const trial = new Doc();

  try {
    applyUpdate(trial, state);

    const parsed = documentContentValidationSchema.safeParse(
      repairDocumentContent(
        yXmlFragmentToDocumentContent(
          trial.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
        ),
      ),
    );

    return parsed.success ? sanitizeDocumentContent(parsed.data) : null;
  } catch {
    return null;
  } finally {
    trial.destroy();
  }
};

export { getSnapshotContent };
