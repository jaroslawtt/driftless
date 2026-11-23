import { type Slice } from "@tiptap/pm/model";
import { type Editor } from "@tiptap/react";

type AttachmentPickKind = "file" | "image";

// What the editor's attachment handlers call (ADR-0022, decision 9). Set by
// the page's uploader (createAttachmentUploader) while it is mounted; null in
// an editor nobody uploads from, which makes the Image and File entries
// inapplicable.
type AttachmentUploadController = {
  // Opens the browser's file picker; the files go in at the caret.
  pick: (kind: AttachmentPickKind) => void;
  // Files dropped or pasted. `position` is where they were dropped, null
  // for a paste (the caret). Always handled: the browser never gets to open
  // a dropped file.
  addFiles: (files: readonly File[], position: null | number) => void;
  // A pasted or dropped slice that may carry image or file nodes of another
  // document. true when it was taken over (the nodes are copied first).
  handleSlice: (slice: Slice, position: null | number) => boolean;
  // Forgets an id a cut took out of the text: its file was deleted, so a
  // paste of the cut block is a foreign one (its copy fails and the name is
  // pasted) instead of a silent "File unavailable".
  forgetCutId: (attachmentId: string) => void;
};

type AttachmentUploadStorage = {
  controller: AttachmentUploadController | null;
};

const isStorage = (value: unknown): value is AttachmentUploadStorage => {
  return typeof value === "object" && value !== null && "controller" in value;
};

// The extension's storage, or null for an editor without it (a viewer's, a
// static one) and a destroyed one. This file holds only types and the
// accessor, so DOCUMENT_INSERT_ITEMS can ask without loading the extension.
const getAttachmentUploadStorage = (
  editor: Editor | null,
): AttachmentUploadStorage | null => {
  const storage: unknown = editor?.storage;

  if (typeof storage !== "object" || storage === null) {
    return null;
  }

  const held: unknown = Reflect.get(storage, "attachmentUpload");

  return isStorage(held) ? held : null;
};

export {
  type AttachmentPickKind,
  type AttachmentUploadController,
  type AttachmentUploadStorage,
  getAttachmentUploadStorage,
};
