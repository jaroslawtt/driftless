"use server";
import { DocumentsApiPath } from "@shared/index";
import { requestDocumentLifecycle } from "../helpers/helpers";
import { type DocumentLifecycleActionResult } from "../types/types";

// Move to Trash: the backend closes every open connection with 4410 after
// writing the rooms, then answers. Restored within
// DOCUMENT_TRASH_RETENTION_DAYS, else purged (ADR-0011, decision 5;
// requestDocumentLifecycle). `next` is the page the call comes from, where a
// rejected session returns after sign-in.
const documentsTrashAction = async (
  ids: string[],
  next?: string,
): Promise<DocumentLifecycleActionResult> => {
  return await requestDocumentLifecycle({
    path: DocumentsApiPath.TRASH,
    ids,
    next,
  });
};

export { documentsTrashAction };
