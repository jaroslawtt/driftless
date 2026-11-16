import { type AttachmentDto, DocumentNodeType } from "@shared/index";
import { Fragment, type Node, Slice } from "@tiptap/pm/model";

const isAttachmentNode = (node: Node): boolean => {
  return (
    node.type.name === DocumentNodeType.IMAGE ||
    node.type.name === DocumentNodeType.FILE
  );
};

const getAttachmentId = (node: Node): null | string => {
  const id: unknown = node.attrs["attachmentId"];

  return typeof id === "string" ? id : null;
};

const collectIds = (fragment: Fragment, ids: Set<string>): void => {
  fragment.descendants((node) => {
    if (isAttachmentNode(node)) {
      const id = getAttachmentId(node);

      if (id !== null) {
        ids.add(id);
      }
    }
  });
};

// The attachment ids of image and file nodes in the slice that the document
// does not hold: pasted or dropped from another document (ADR-0022,
// decision 4). Ids the document already has stay as they are (a node copied
// inside the document shares its file). `held` names ids the document held a
// moment ago and no longer does, the ones a cut took out: pasting them back
// moves the block, it does not make a foreign one.
const getForeignAttachmentIds = (
  document: Node,
  slice: Slice,
  held: ReadonlySet<string> = new Set(),
): string[] => {
  const inSlice = new Set<string>();
  const inDocument = new Set<string>();

  collectIds(slice.content, inSlice);

  if (inSlice.size === 0) {
    return [];
  }

  collectIds(document.content, inDocument);

  return [...inSlice].filter((id) => !inDocument.has(id) && !held.has(id));
};

// What a node that could not be copied becomes: a line with its name, or
// its alt text.
const getAttachmentLabel = (node: Node): string => {
  const name: unknown = node.attrs["name"];
  const alt: unknown = node.attrs["alt"];
  const label = typeof name === "string" ? name : alt;

  return typeof label === "string" && label.trim() !== ""
    ? label
    : "Attachment";
};

const mapFragment = (
  fragment: Fragment,
  map: (node: Node) => Node | undefined,
): Fragment => {
  const nodes: Node[] = [];

  fragment.forEach((node) => {
    const mapped = isAttachmentNode(node) ? map(node) : undefined;

    nodes.push(mapped ?? node.copy(mapFragment(node.content, map)));
  });

  return Fragment.fromArray(nodes);
};

// The slice with every foreign image and file node swapped for its copy
// (`copies`: old id to the new attachment) or, with no copy, for a paragraph
// with its name. Nodes of ids the document holds are left alone.
const replaceForeignAttachments = (
  document: Node,
  slice: Slice,
  copies: ReadonlyMap<string, AttachmentDto>,
  held: ReadonlySet<string> = new Set(),
): Slice => {
  const foreign = new Set(getForeignAttachmentIds(document, slice, held));

  const content = mapFragment(slice.content, (node) => {
    const id = getAttachmentId(node);

    if (id === null || !foreign.has(id)) {
      return undefined;
    }

    const copy = copies.get(id);

    if (copy === undefined) {
      const { schema } = node.type;

      return schema.nodes["paragraph"]?.create(
        null,
        schema.text(getAttachmentLabel(node)),
      );
    }

    return node.type.name === DocumentNodeType.IMAGE
      ? node.type.create({ ...node.attrs, attachmentId: copy.id })
      : node.type.create({
          attachmentId: copy.id,
          name: copy.name,
          size: copy.size,
        });
  });

  return new Slice(content, slice.openStart, slice.openEnd);
};

export { getForeignAttachmentIds, replaceForeignAttachments };
