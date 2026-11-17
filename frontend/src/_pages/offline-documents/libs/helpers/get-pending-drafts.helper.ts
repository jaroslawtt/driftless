import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentValidationSchema,
  getDocumentTitle,
  repairDocumentContent,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { Doc, applyUpdate } from "yjs";
import { type LocalCopy } from "~/libs/packages/local-copies/local-copies";

type PendingDraft = {
  draftId: string;
  title: string;
  updatedAt: number;
};

// The title a draft record's text gives, "Untitled" when the record cannot
// be read or has no heading.
const getDraftTitle = (copy: LocalCopy): string => {
  try {
    const document = new Doc();

    applyUpdate(document, copy.base);

    for (const update of copy.updates) {
      applyUpdate(document, update);
    }

    const parsed = documentContentValidationSchema.safeParse(
      repairDocumentContent(
        yXmlFragmentToDocumentContent(
          document.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
        ),
      ),
    );

    return parsed.success
      ? getDocumentTitle({
          content: sanitizeDocumentContent(parsed.data),
          fallback: "Untitled",
        })
      : "Untitled";
  } catch {
    return "Untitled";
  }
};

// The drafts waiting for the network, newest edit first, for the offline
// list's "Not created yet" tiles (ADR-0023, decision 9).
const getPendingDrafts = (
  drafts: readonly { draftId: string; copy: LocalCopy }[],
): PendingDraft[] => {
  return drafts
    .map(({ draftId, copy }) => ({
      draftId,
      title: getDraftTitle(copy),
      updatedAt: copy.updatedAt,
    }))
    .toSorted((first, second) => second.updatedAt - first.updatedAt);
};

export { getPendingDrafts, type PendingDraft };
