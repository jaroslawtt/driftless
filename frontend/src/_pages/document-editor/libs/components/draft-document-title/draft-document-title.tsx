"use client";
import { type FC } from "react";
import { NEW_DOCUMENT } from "../../constants/constants";
import { useDraftDocument } from "../draft-document-provider/draft-document-provider";

// The new document's name as it is typed, "Untitled" until the title has
// text. Text only: the caller gives it its place and style.
const DraftDocumentTitle: FC = () => {
  const { heading } = useDraftDocument();

  return heading ?? NEW_DOCUMENT.title;
};

export { DraftDocumentTitle };
