"use server";
import { DocumentsApiPath } from "@shared/index";
import { requestDocumentLifecycle } from "../helpers/helpers";
import { type DocumentLifecycleActionResult } from "../types/types";

// Unarchive: back to the lists. A document in Trash is a conflict (409)
// (ADR-0011, decision 5; requestDocumentLifecycle). `next` is the page the
// call comes from, where a rejected session returns after sign-in.
const documentsUnarchiveAction = async (
  ids: string[],
  next?: string,
): Promise<DocumentLifecycleActionResult> => {
  return await requestDocumentLifecycle({
    path: DocumentsApiPath.UNARCHIVE,
    ids,
    next,
  });
};

export { documentsUnarchiveAction };
