import { DocumentNodeType, normalizeAttachmentAlt } from "@shared/index";
import { Node } from "@tiptap/core";
import { type DOMOutputSpec, DOMSerializer } from "@tiptap/pm/model";
import {
  getAttachmentUrl,
  resolveAttachmentSource,
} from "../helpers/get-attachment-url.helper";
import { isAttachmentId } from "../helpers/is-attachment-id.helper";
import { mergeDiffAttributes } from "../helpers/merge-diff-attributes.helper";
import { type AttachmentSource } from "../types/types";

const UNAVAILABLE_TEXT = "File unavailable";

// Set by setAttachmentDocumentId once a new document's id is known; read
// when a node is drawn, before the option.
type DocumentIdStorage = { documentId: null | string };

type Options = {
  // Where the page's attachments are served from (ADR-0022, decision 3;
  // ADR-0029, decision 5): never an attribute of the node, so a copy of the
  // node in another document carries no id of this one. Without it (a version
  // preview) the image is "unavailable".
  source: AttachmentSource | null;
  // The picture loads at once instead of when it nears the screen: the print
  // page prints after every picture has loaded (ADR-0025, decision 3), and
  // a lazy one far down the page would never start.
  isEager: boolean;
};

const getUnavailableSpec = (
  attachmentId: string,
  alt: string,
): DOMOutputSpec => {
  return [
    "div",
    {
      class: "document-image",
      "data-type": DocumentNodeType.IMAGE,
      "data-attachment-id": attachmentId,
      "data-alt": alt,
      "data-unavailable": "true",
      role: "img",
      "aria-label":
        alt === "" ? UNAVAILABLE_TEXT : `${alt} (${UNAVAILABLE_TEXT})`,
    },
    ["span", { class: "document-image-unavailable" }, UNAVAILABLE_TEXT],
  ];
};

const getImageSpec = (
  source: AttachmentSource | null,
  attachmentId: string,
  alt: string,
  isEager: boolean,
): DOMOutputSpec => {
  if (source === null) {
    return getUnavailableSpec(attachmentId, alt);
  }

  return [
    "div",
    {
      class: "document-image",
      "data-type": DocumentNodeType.IMAGE,
      "data-attachment-id": attachmentId,
      "data-alt": alt,
    },
    [
      "img",
      {
        src: getAttachmentUrl(source, attachmentId),
        alt,
        loading: isEager ? "eager" : "lazy",
        draggable: "false",
      },
    ],
  ];
};

const getAttribute = (
  attributes: Record<string, unknown>,
): [string, string] => {
  const { attachmentId, alt } = attributes;

  return [
    typeof attachmentId === "string" ? attachmentId : "",
    typeof alt === "string" ? alt : "",
  ];
};

// An image block of the document (ADR-0022): an atom that stores only the
// attachment's id and the alt text. It reads HTML only through its own
// data-* attributes, so a pasted <img src="https://…"> makes no node and
// never links to an outside resource; the address is built from the page's
// attachment source option.
const DocumentImage = Node.create<Options, DocumentIdStorage>({
  name: DocumentNodeType.IMAGE,
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { source: null, isEager: false };
  },

  addStorage() {
    return { documentId: null };
  },

  addAttributes() {
    return {
      attachmentId: { default: null, rendered: false },
      alt: { default: "", rendered: false },
    };
  },

  parseHTML() {
    return [
      {
        tag: `div[data-type="${DocumentNodeType.IMAGE}"][data-attachment-id]`,
        getAttrs: (element) => {
          const attachmentId = element.getAttribute("data-attachment-id");

          return isAttachmentId(attachmentId)
            ? {
                attachmentId,
                alt: normalizeAttachmentAlt(
                  element.getAttribute("data-alt") ?? "",
                ),
              }
            : false;
        },
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const [attachmentId, alt] = getAttribute(node.attrs);

    return mergeDiffAttributes(
      getImageSpec(
        resolveAttachmentSource(this.storage.documentId, this.options.source),
        attachmentId,
        alt,
        this.options.isEager,
      ),
      HTMLAttributes,
    );
  },

  addNodeView() {
    const { options, storage } = this;

    return ({ node }) => {
      const source = resolveAttachmentSource(
        storage.documentId,
        options.source,
      );
      const [attachmentId, alt] = getAttribute(node.attrs);
      const { dom } = DOMSerializer.renderSpec(
        document,
        getImageSpec(source, attachmentId, alt, options.isEager),
      );
      const image = dom.querySelector("img");

      // A file that cannot be loaded (deleted, no access, the bridge not
      // there yet) is drawn as the same "unavailable" block.
      image?.addEventListener("error", () => {
        const { dom: replacement } = DOMSerializer.renderSpec(
          document,
          getUnavailableSpec(attachmentId, alt),
        );

        if (dom instanceof HTMLElement && replacement instanceof HTMLElement) {
          dom.replaceChildren(...replacement.childNodes);
          dom.dataset["unavailable"] = "true";
          dom.setAttribute("role", "img");
          dom.setAttribute(
            "aria-label",
            replacement.getAttribute("aria-label") ?? UNAVAILABLE_TEXT,
          );
        }
      });

      return {
        dom,
        // The error handler rewrites the DOM itself.
        ignoreMutation: () => true,
      };
    };
  },
});

export { DocumentImage };
