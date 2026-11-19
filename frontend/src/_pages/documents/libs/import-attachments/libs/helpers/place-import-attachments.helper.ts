import { type AttachmentDto, DocumentNodeType } from "@shared/index";
import * as Y from "yjs";
import { type ImportAttachment } from "../../../import-document/libs/types/types";

// What became of one placeholder: replaced by the node, deleted by someone
// meanwhile (nothing to replace), or standing where the node cannot go.
type Placement = "gone" | "not-allowed" | "placed";

type PlaceImportAttachmentsEntry = {
  attachment: ImportAttachment;
  uploaded: AttachmentDto;
};

const ALT_MAX_LENGTH = 200;
// A picture or file node may stand in the document's root and in a quote or
// a list item, but not first in a list item (its first child is a
// paragraph), and not in a callout, a checklist item or a table cell.
const CONTAINERS: readonly string[] = [
  DocumentNodeType.BLOCKQUOTE,
  DocumentNodeType.LIST_ITEM,
];

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/g;

const getAlt = (attachment: ImportAttachment): string => {
  const base = attachment.name.replace(/\.[^.]*$/, "");
  const text = (attachment.alt.trim() === "" ? base : attachment.alt)
    .replace(CONTROL_CHARACTERS, " ")
    .normalize("NFC");

  return [...text].slice(0, ALT_MAX_LENGTH).join("");
};

const createNode = ({
  attachment,
  uploaded,
}: PlaceImportAttachmentsEntry): Y.XmlElement => {
  // The server found the type by the file's first bytes: its answer, not
  // the parser's guess from the source, says whether this is a picture.
  const isImage = uploaded.kind === "image";
  const element = new Y.XmlElement(
    isImage ? DocumentNodeType.IMAGE : DocumentNodeType.FILE,
  );

  // Y.XmlElement types its attributes as strings; Yjs stores any value, and
  // y-tiptap writes numbers there too.
  const attributes = element as Y.XmlElement<Record<string, number | string>>;

  // Only what the upload's answer holds reaches the document: the id of the
  // new attachment, never one the imported file carried (ADR-0025,
  // decision 5).
  attributes.setAttribute("attachmentId", uploaded.id);

  if (isImage) {
    attributes.setAttribute("alt", getAlt(attachment));
  } else {
    attributes.setAttribute("name", uploaded.name);
    attributes.setAttribute("size", uploaded.size);
  }

  return element;
};

// Replaces each placeholder paragraph with the node of its uploaded file,
// by editing the Y.XmlFragment directly (no editor, no ProseMirror). The
// placeholder is found by the identity of its Y.XmlElement (its parent and
// its index in it now), not by its text, so edits made in the room
// meanwhile do not disturb the search; one that was deleted is skipped. All
// replacements are one transaction, so they leave as one update.
const placeImportAttachments = (
  entries: readonly PlaceImportAttachmentsEntry[],
): Placement[] => {
  const outcomes: Placement[] = entries.map(() => "gone");
  const [first] = entries;
  const document = first?.attachment.placeholder.doc ?? null;

  if (document === null) {
    return outcomes;
  }

  document.transact(() => {
    for (const [position, entry] of entries.entries()) {
      const { placeholder } = entry.attachment;
      const { parent } = placeholder;

      if (!(parent instanceof Y.XmlFragment)) {
        continue;
      }

      const index = parent.toArray().indexOf(placeholder);

      if (index === -1) {
        continue;
      }

      const isContainer =
        parent instanceof Y.XmlElement && CONTAINERS.includes(parent.nodeName);
      const isRoot = !(parent instanceof Y.XmlElement);
      const isAllowed =
        isRoot ||
        (isContainer &&
          !(parent.nodeName === DocumentNodeType.LIST_ITEM && index === 0));

      if (!isAllowed) {
        outcomes[position] = "not-allowed";

        continue;
      }

      parent.delete(index, 1);
      parent.insert(index, [createNode(entry)]);
      outcomes[position] = "placed";
    }
  });

  return outcomes;
};

export {
  placeImportAttachments,
  type PlaceImportAttachmentsEntry,
  type Placement,
};
