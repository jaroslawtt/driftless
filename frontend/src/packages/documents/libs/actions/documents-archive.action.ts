"use server";
import { DocumentsApiPath } from "@shared/index";
import { requestDocumentLifecycle } from "../helpers/helpers";
import { type DocumentLifecycleActionResult } from "../types/types";

// Archive: hides the documents from the owner's lists and members' Shared with
// me; they stay editable. A document in Trash is a conflict (409) (ADR-0011,
// decision 5; requestDocumentLifecycle). `next` is the page the call comes
// from, where a rejected session returns after sign-in.
const documentsArchiveAction = async (
  ids: string[],
  next?: string,
): Promise<DocumentLifecycleActionResult> => {
  return await requestDocumentLifecycle({
    path: DocumentsApiPath.ARCHIVE,
    ids,
    next,
  });
};

export { documentsArchiveAction };
