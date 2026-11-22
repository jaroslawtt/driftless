import {
  DocumentNodeType,
  normalizeAttachmentName,
  normalizeAttachmentSize,
} from "@shared/index";
import { Node } from "@tiptap/core";
import { type DOMOutputSpec } from "@tiptap/pm/model";
import {
  getAttachmentUrl,
  resolveAttachmentSource,
} from "../helpers/get-attachment-url.helper";
import { formatDocumentVersionBytes } from "../helpers/get-document-version-labels.helper";
import { isAttachmentId } from "../helpers/is-attachment-id.helper";
import { mergeDiffAttributes } from "../helpers/merge-diff-attributes.helper";
import { type AttachmentSource } from "../types/types";

// See DocumentImage.
type DocumentIdStorage = { documentId: null | string };

type Options = {
  // See DocumentImage: the page's attachment source, never an attribute of
  // the node.
  source: AttachmentSource | null;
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

// What the card offers beside the name and size: a download link on the
// page's document, nothing to download on a published page (ADR-0029,
// decision 5: a guest gets the pictures the snapshot names, never a file),
// "File unavailable" with no source.
const getFileAction = (
  source: AttachmentSource | null,
  attachmentId: string,
  name: string,
): DOMOutputSpec => {
  if (source === null) {
    return ["span", { class: "document-file-unavailable" }, "File unavailable"];
  }

  switch (source.kind) {
    case "document": {
      return [
        "a",
        {
          class: "document-file-download",
          href: getAttachmentUrl(source, attachmentId),
          download: name,
          rel: "noopener",
        },
        "Download",
      ];
    }
    case "publication": {
      return [
        "span",
        { class: "document-file-unavailable" },
        "Download isn't available on the published page",
      ];
    }
    default: {
      const exhaustive: never = source;

      return exhaustive;
    }
  }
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
    return { source: null };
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
    const source = resolveAttachmentSource(
      this.storage.documentId,
      this.options.source,
    );
    const action = getFileAction(source, attachmentId, name);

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
