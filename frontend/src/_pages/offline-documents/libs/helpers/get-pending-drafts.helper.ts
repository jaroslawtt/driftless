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
import { type NewDocumentPlace } from "~/libs/types/types";

type PendingDraft = {
  draftId: string;
  title: string;
  updatedAt: number;
  // The space (and folder) the draft is created in, as its copy keeps it
  // (ADR-0020); null for none and for a copy made before it.
  place: NewDocumentPlace | null;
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
      place: copy.draft?.place ?? null,
    }))
    .toSorted((first, second) => second.updatedAt - first.updatedAt);
};

export { getPendingDrafts, type PendingDraft };
