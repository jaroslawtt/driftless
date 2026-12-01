import { documentCreateValidationSchema } from "@shared/index";
import { type NewDocumentPlace } from "~/libs/types/types";

const { folderId: folderIdSchema, spaceId: spaceIdSchema } =
  documentCreateValidationSchema.shape;

// The place in the draft's address (`?space=&folder=`, getNewDocumentPath)
// the new document is created in (ADR-0020). Read with the create's own
// schema: a `space` that is no UUID means no place, a `folder` that is no
// UUID means the space's root. Whether the place is the user's own is the
// backend's check.
const getDraftPlace = ({
  space,
  folder,
}: {
  space: unknown;
  folder: unknown;
}): NewDocumentPlace | null => {
  const spaceId = spaceIdSchema.safeParse(space).data;

  if (spaceId === undefined) {
    return null;
  }

  return { spaceId, folderId: folderIdSchema.safeParse(folder).data ?? null };
};

export { getDraftPlace };
