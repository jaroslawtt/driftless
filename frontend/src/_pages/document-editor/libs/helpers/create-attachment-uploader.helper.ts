import {
  ATTACHMENT_IMAGE_TYPES,
  type AttachmentDto,
  AttachmentKind,
  normalizeAttachmentAlt,
  normalizeAttachmentName,
} from "@shared/index";
import { type Node, type Slice } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { type Editor } from "@tiptap/react";
import {
  getUploadPlacePosition,
  withoutUploadPlace,
  withUploadPlace,
} from "../extensions/attachment-upload.extension";
import { createUploadPlaceholder } from "./create-upload-placeholder.helper";
import { getAttachmentInsertPosition } from "./get-attachment-insert-position.helper";
import {
  AttachmentMessage,
  getAttachmentMessage,
  getFileRefusal,
} from "./get-attachment-message.helper";
import {
  type AttachmentPickKind,
  getAttachmentUploadStorage,
} from "./get-attachment-upload-storage.helper";
import {
  getForeignAttachmentIds,
  replaceForeignAttachments,
} from "./replace-foreign-attachments.helper";
import {
  type AttachmentsActionResult,
  type UploadAttachmentResult,
} from "~/packages/attachments/libs/types/types";

const PROGRESS_STEP = 25;

type UploaderContext = {
  // The stored document the files belong to; null on a draft nothing has
  // created yet.
  documentId: null | string;
  // Why nothing can be sent now (offline), null when it can.
  blockedReason: null | string;
};

type UploadFunction = (options: {
  documentId: string;
  file: File;
  onProgress: (progress: { loaded: number; total: number }) => void;
  signal: AbortSignal;
}) => Promise<UploadAttachmentResult>;

type CopyFunction = (
  documentId: string,
  sourceAttachmentId: string,
) => Promise<AttachmentsActionResult<AttachmentDto>>;

type Options = {
  editor: Editor;
  getContext: () => UploaderContext;
  // A line for the polite status region.
  announce: (text: string) => void;
  // A refusal, for the alert region.
  alert: (text: string) => void;
  // The bridge answered 401: the session is gone.
  onUnauthorized: () => void;
  upload: UploadFunction;
  copy: CopyFunction;
};

type Job = {
  id: string;
  file: File;
  replacesEmpty: boolean;
  placeholder: ReturnType<typeof createUploadPlaceholder>;
  controller: AbortController | null;
};

type Uploader = { destroy: () => void };

const IMAGE_TYPES: readonly string[] = ATTACHMENT_IMAGE_TYPES;

const getNameStem = (name: string): string => {
  const dot = name.lastIndexOf(".");

  return dot > 0 ? name.slice(0, dot) : name;
};

// The node an uploaded attachment becomes. Its `alt` starts as the file
// name without the extension (a picture needs some alternative text; the
// user can improve it).
const createAttachmentNode = (
  editor: Editor,
  attachment: AttachmentDto,
): Node | null => {
  const { nodes } = editor.schema;

  if (attachment.kind === AttachmentKind.IMAGE) {
    return (
      nodes["image"]?.create({
        attachmentId: attachment.id,
        alt: normalizeAttachmentAlt(getNameStem(attachment.name)),
      }) ?? null
    );
  }

  return (
    nodes["file"]?.create({
      attachmentId: attachment.id,
      name: normalizeAttachmentName(attachment.name),
      size: attachment.size,
    }) ?? null
  );
};

const isFocusFree = (editor: Editor): boolean => {
  const { activeElement } = document;

  return (
    activeElement === null ||
    activeElement === document.body ||
    editor.view.dom.contains(activeElement)
  );
};

// The page's uploader (ADR-0022, decisions 4 and 9). It takes files from the
// menus, a drop and a paste, shows a placeholder where each will go, sends
// them one at a time through `upload` and inserts the node only from the
// server's `created` answer, in one transaction at the placeholder's
// position as it is by then (a co-author's edit has moved it). Every refusal
// leaves the document as it was. A pasted node of another document's
// attachment is copied first (`copy`); a copy that fails becomes a line with
// the file's name. Nothing is queued while the page is offline or the
// document is not created: it says so (ADR-0014).
const createAttachmentUploader = ({
  editor,
  getContext,
  announce,
  alert,
  onUnauthorized,
  upload,
  copy,
}: Options): Uploader => {
  const queue: Job[] = [];
  const running = new Set<Job>();
  // Places of pastes that are still copying files, and ids a cut took out of
  // the text (a paste back into this document moves the block: same file).
  const copying = new Set<string>();
  const cutIds = new Set<string>();
  let isDestroyed = false;
  let isDraining = false;

  const getBlock = (): null | string => {
    const { blockedReason, documentId } = getContext();

    if (!editor.isEditable) {
      return AttachmentMessage.VIEW_ONLY;
    }

    if (blockedReason !== null) {
      return blockedReason;
    }

    return documentId === null ? AttachmentMessage.DRAFT : null;
  };

  const removePlace = (id: string): void => {
    if (!editor.isDestroyed) {
      editor.view.dispatch(withoutUploadPlace(editor.state.tr, id));
    }
  };

  const insertNode = (job: Job, node: Node): boolean => {
    const { state, view } = editor;
    const found = getUploadPlacePosition(state, job.id);
    let position = found ?? state.doc.content.size;
    const { tr } = state;
    let end = position;

    if (job.replacesEmpty && found !== null) {
      const next = state.doc.nodeAt(position);

      if (
        next !== null &&
        next.type.name === "paragraph" &&
        next.content.size === 0
      ) {
        end = position + next.nodeSize;
      }
    }

    const $position = state.doc.resolve(position);

    if (
      !$position.parent.canReplaceWith(
        $position.index(),
        $position.index(),
        node.type,
      )
    ) {
      position = state.doc.content.size;
      end = position;
    }

    tr.replaceWith(position, end, node);
    withoutUploadPlace(tr, job.id);

    // The files still waiting at this position go after the new block, in
    // their order. Mapping would also push them past the empty paragraph the
    // editor adds under a last atom; a negative side keeps them in front of
    // it.
    queue.forEach((waiting, index) => {
      if (
        found !== null &&
        getUploadPlacePosition(state, waiting.id) === found
      ) {
        withUploadPlace(tr, {
          id: waiting.id,
          pos: position + node.nodeSize,
          side: index - queue.length - 1,
          element: waiting.placeholder.element,
        });
      }
    });
    tr.setSelection(NodeSelection.create(tr.doc, position)).scrollIntoView();
    view.dispatch(tr);

    if (isFocusFree(editor)) {
      view.focus();
    }

    return found !== null;
  };

  const finish = (job: Job, result: UploadAttachmentResult): void => {
    const { name } = job.file;

    if (isDestroyed || editor.isDestroyed) {
      return;
    }

    if (result.status === "aborted") {
      removePlace(job.id);
      announce(`Upload of ${name} canceled.`);

      return;
    }

    if (result.status === "error") {
      removePlace(job.id);

      if (result.reason === "unauthorized") {
        onUnauthorized();

        return;
      }

      alert(`${name}: ${getAttachmentMessage(result.reason, result.code)}`);

      return;
    }

    const node = createAttachmentNode(editor, result.attachment);

    if (node === null || !editor.isEditable) {
      removePlace(job.id);
      alert(`${name}: ${AttachmentMessage.VIEW_ONLY}`);

      return;
    }

    const isInPlace = insertNode(job, node);

    announce(
      isInPlace
        ? `${name} added.`
        : `${name} added at the end of the document: its place is gone.`,
    );
  };

  const run = async (job: Job): Promise<void> => {
    const { documentId } = getContext();
    const reason = getBlock();

    if (reason !== null || documentId === null) {
      removePlace(job.id);
      alert(`${job.file.name}: ${reason ?? AttachmentMessage.DRAFT}`);

      return;
    }

    const controller = new AbortController();
    let announced = 0;

    job.controller = controller;
    running.add(job);
    job.placeholder.setProgress(0);
    announce(`Uploading ${job.file.name}.`);

    const result = await upload({
      documentId,
      file: job.file,
      signal: controller.signal,
      onProgress: ({ loaded, total }) => {
        const percent = total === 0 ? 0 : (loaded / total) * 100;
        const step = Math.floor(percent / PROGRESS_STEP) * PROGRESS_STEP;

        job.placeholder.setProgress(percent);

        if (step > announced && step < 100) {
          announced = step;
          announce(`Uploading ${job.file.name}, ${step}%.`);
        }
      },
    });

    running.delete(job);
    finish(job, result);
  };

  const drain = async (): Promise<void> => {
    if (isDraining) {
      return;
    }

    isDraining = true;

    try {
      for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
        if (isDestroyed) {
          return;
        }

        await run(job);
      }
    } finally {
      isDraining = false;
    }
  };

  const cancel = (job: Job): void => {
    if (job.controller !== null) {
      job.controller.abort();

      return;
    }

    const index = queue.indexOf(job);

    if (index !== -1) {
      queue.splice(index, 1);
      removePlace(job.id);
      announce(`Upload of ${job.file.name} canceled.`);
    }
  };

  const addFiles = (files: readonly File[], requested: null | number): void => {
    const reason = getBlock();

    if (reason !== null) {
      alert(reason);

      return;
    }

    const target = getAttachmentInsertPosition(
      editor.state.doc,
      requested ?? editor.state.selection.from,
    );
    let index = 0;

    for (const file of files) {
      const refusal = getFileRefusal(file);

      if (refusal !== null) {
        alert(`${file.name}: ${refusal}`);

        continue;
      }

      const job: Job = {
        id: crypto.randomUUID(),
        file,
        replacesEmpty: target.replacesEmpty && index === 0,
        // The button is wired below, once the job exists.
        placeholder: createUploadPlaceholder({
          name: file.name,
          onCancel: () => {
            cancel(job);
          },
        }),
        controller: null,
      };

      editor.view.dispatch(
        withUploadPlace(editor.state.tr, {
          id: job.id,
          pos: target.position,
          side: index,
          element: job.placeholder.element,
        }),
      );
      queue.push(job);
      index += 1;
    }

    void drain();
  };

  const pick = (kind: AttachmentPickKind): void => {
    const reason = getBlock();

    if (reason !== null) {
      alert(reason);

      return;
    }

    const input = document.createElement("input");

    input.type = "file";
    input.multiple = true;

    if (kind === "image") {
      input.accept = IMAGE_TYPES.join(",");
    }

    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []);

      if (files.length > 0) {
        addFiles(files, null);
      }
    });
    input.click();
  };

  // The ids of image and file nodes the slice carries that a cut took out.
  const getUsedCutIds = (slice: Slice): string[] => {
    const used = new Set<string>();

    slice.content.descendants((node) => {
      const attachmentId: unknown = node.attrs["attachmentId"];

      if (typeof attachmentId === "string" && cutIds.has(attachmentId)) {
        used.add(attachmentId);
      }
    });

    return [...used];
  };

  const forgetCutIds = (ids: readonly string[]): void => {
    for (const attachmentId of ids) {
      cutIds.delete(attachmentId);
    }
  };

  const applySlice = (
    slice: Slice,
    id: string,
    copies: ReadonlyMap<string, AttachmentDto>,
  ): void => {
    if (isDestroyed || editor.isDestroyed) {
      return;
    }

    const { state, view } = editor;
    const used = getUsedCutIds(slice);
    const position = getUploadPlacePosition(state, id) ?? state.selection.to;
    const tr = state.tr.replaceRange(
      position,
      position,
      replaceForeignAttachments(state.doc, slice, copies, cutIds),
    );

    view.dispatch(withoutUploadPlace(tr, id));
    // The block was moved: the id is in the text again.
    forgetCutIds(used);
  };

  const handleSlice = (slice: Slice, requested: null | number): boolean => {
    const ids = getForeignAttachmentIds(editor.state.doc, slice, cutIds);

    if (ids.length === 0) {
      // Pasted back where it was cut: the block moves, and the id is in the
      // text again, so it is no longer remembered as cut.
      forgetCutIds(getUsedCutIds(slice));

      return false;
    }

    const { documentId } = getContext();
    const reason = getBlock();
    const id = crypto.randomUUID();
    let { tr } = editor.state;

    if (requested === null) {
      tr = tr.deleteSelection();
    }

    const position = requested ?? tr.selection.from;
    const placeholder = createUploadPlaceholder({
      name: ids.length === 1 ? "an attachment" : `${ids.length} attachments`,
      verb: "Copying",
    });

    editor.view.dispatch(
      withUploadPlace(tr, {
        id,
        pos: position,
        side: 0,
        element: placeholder.element,
      }),
    );

    if (reason !== null || documentId === null) {
      // Nothing can be copied: the names go in instead of the files.
      applySlice(slice, id, new Map());
      alert(
        `The attachments weren't copied, their names were pasted instead. ${reason ?? AttachmentMessage.DRAFT}`,
      );

      return true;
    }

    announce("Copying attachments.");
    copying.add(id);
    void Promise.all(
      ids.map(async (source) => {
        const result = await copy(documentId, source);

        return [source, result] as const;
      }),
    ).then((results) => {
      copying.delete(id);

      if (isDestroyed) {
        return;
      }

      const copies = new Map<string, AttachmentDto>();

      for (const [source, result] of results) {
        if (result.status === "success") {
          copies.set(source, result.data);
        }
      }

      applySlice(slice, id, copies);

      if (copies.size === ids.length) {
        announce("Attachments pasted.");
      } else {
        alert(
          "Some attachments couldn't be copied, so their names were pasted instead.",
        );
      }
    });

    return true;
  };

  // Capturing, so it reads the selection before ProseMirror's own cut
  // handler deletes it.
  const onCut = (): void => {
    editor.state.selection.content().content.descendants((node) => {
      const attachmentId: unknown = node.attrs["attachmentId"];

      if (typeof attachmentId === "string") {
        cutIds.add(attachmentId);
      }
    });
  };

  if (!editor.isDestroyed) {
    editor.view.dom.addEventListener("cut", onCut, true);
  }

  const storage = getAttachmentUploadStorage(editor);

  if (storage !== null) {
    storage.controller = {
      pick,
      addFiles,
      handleSlice,
      forgetCutId: (attachmentId) => {
        cutIds.delete(attachmentId);
      },
    };
  }

  return {
    destroy: () => {
      isDestroyed = true;

      if (storage !== null) {
        storage.controller = null;
      }

      for (const job of [...queue, ...running]) {
        job.controller?.abort();
        removePlace(job.id);
      }

      queue.length = 0;

      // A paste's copies cannot be aborted (a server action), but their
      // placeholders go and their answers are dropped.
      for (const id of copying) {
        removePlace(id);
      }

      copying.clear();

      if (!editor.isDestroyed) {
        editor.view.dom.removeEventListener("cut", onCut, true);
      }
    },
  };
};

export {
  createAttachmentNode,
  createAttachmentUploader,
  type UploaderContext,
  type Uploader,
};
