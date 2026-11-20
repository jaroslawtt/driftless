import {
  DocumentNodeType,
  normalizeAttachmentName,
  normalizeAttachmentSize,
} from "@shared/index";
import { type DOMOutputSpec } from "@tiptap/pm/model";
import { Node } from "@tiptap/react";
import { getAttachmentUrl } from "../helpers/get-attachment-url.helper";
import { formatDocumentVersionBytes } from "../helpers/get-document-version-labels.helper";
import { isAttachmentId } from "../helpers/is-attachment-id.helper";
import { mergeDiffAttributes } from "../helpers/merge-diff-attributes.helper";

// See DocumentImage.
type DocumentIdStorage = { documentId: null | string };

type Options = {
  // See DocumentImage: the page's document, never an attribute of the node.
  documentId: null | string;
};

const getAttributes = (
  attributes: Record<string, unknown>,
): { attachmentId: string; name: string; size: number } => {
  const { attachmentId, name, size } = attributes;

  return {
    attachmentId: typeof attachmentId === "string" ? attachmentId : "",
    name: typeof name === "string" ? name : "",
    size: typeof size === "number" ? size : 0,
  };
};

// A file block of the document (ADR-0022): an atom drawn as a card with the
// name and size the node remembers as hints (the attachment's row is the
// truth) and a "Download" link on the page's document. Like the image it
// reads HTML only through its own data-* attributes.
const DocumentFile = Node.create<Options, DocumentIdStorage>({
  name: DocumentNodeType.FILE,
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { documentId: null };
  },

  addStorage() {
    return { documentId: null };
  },

  addAttributes() {
    return {
      attachmentId: { default: null, rendered: false },
      name: { default: "", rendered: false },
      size: { default: 0, rendered: false },
    };
  },

  parseHTML() {
    return [
      {
        tag: `div[data-type="${DocumentNodeType.FILE}"][data-attachment-id]`,
        getAttrs: (element) => {
          const attachmentId = element.getAttribute("data-attachment-id");
          const size = Number(element.getAttribute("data-size"));

          return isAttachmentId(attachmentId)
            ? {
                attachmentId,
                name: normalizeAttachmentName(
                  element.getAttribute("data-name") ?? "",
                ),
                size: normalizeAttachmentSize(size),
              }
            : false;
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { attachmentId, name, size } = getAttributes(node.attrs);
    const documentId = this.storage.documentId ?? this.options.documentId;
    const action: DOMOutputSpec =
      documentId === null
        ? ["span", { class: "document-file-unavailable" }, "File unavailable"]
        : [
            "a",
            {
              class: "document-file-download",
              href: getAttachmentUrl(documentId, attachmentId),
              download: name,
              rel: "noopener",
            },
            "Download",
          ];

    return mergeDiffAttributes(
      [
        "div",
        {
          class: "document-file",
          "data-type": DocumentNodeType.FILE,
          "data-attachment-id": attachmentId,
          "data-name": name,
          "data-size": String(size),
        },
        ["span", { class: "document-file-name" }, name],
        [
          "span",
          { class: "document-file-size" },
          formatDocumentVersionBytes(size),
        ],
        action,
      ],
      HTMLAttributes,
    );
  },
});

export { DocumentFile };
