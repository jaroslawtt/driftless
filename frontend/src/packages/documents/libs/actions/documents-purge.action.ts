"use server";
import { DocumentsApiPath } from "@shared/index";
import { requestDocumentLifecycle } from "../helpers/helpers";
import { type DocumentLifecycleActionResult } from "../types/types";

// Delete forever: only documents already in Trash (409 otherwise) (ADR-0011,
// decision 5; requestDocumentLifecycle). `next` is the page the call comes
// from, where a rejected session returns after sign-in.
const documentsPurgeAction = async (
  ids: string[],
  next?: string,
): Promise<DocumentLifecycleActionResult> => {
  return await requestDocumentLifecycle({
    path: DocumentsApiPath.PURGE,
    ids,
    next,
  });
};

export { documentsPurgeAction };
