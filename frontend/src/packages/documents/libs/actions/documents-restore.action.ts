"use server";
import { DocumentsApiPath } from "@shared/index";
import { requestDocumentLifecycle } from "../helpers/helpers";
import { type DocumentLifecycleActionResult } from "../types/types";

// Restore from Trash: back where it was, in the archive if it was archived;
// members get their access back (ADR-0011, decision 5;
// requestDocumentLifecycle). `next` is the page the call comes from, where a
// rejected session returns after sign-in.
const documentsRestoreAction = async (
  ids: string[],
  next?: string,
): Promise<DocumentLifecycleActionResult> => {
  return await requestDocumentLifecycle({
    path: DocumentsApiPath.RESTORE,
    ids,
    next,
  });
};

export { documentsRestoreAction };
