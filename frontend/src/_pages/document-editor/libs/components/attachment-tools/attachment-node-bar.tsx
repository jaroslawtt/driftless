"use client";
import { DocumentNodeType, normalizeAttachmentAlt } from "@shared/index";
import { NodeSelection } from "@tiptap/pm/state";
import { type Editor, useEditorState } from "@tiptap/react";
import { type FC, useId, useLayoutEffect, useRef, useState } from "react";
import { getAttachmentUploadStorage } from "../../helpers/get-attachment-upload-storage.helper";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Input,
} from "~/libs/components/ui/ui";
import { attachmentDeleteAction } from "~/packages/attachments/attachments";

type Selected = {
  position: number;
  type: "file" | "image";
  attachmentId: string;
  alt: string;
  name: string;
};

type Properties = {
  editor: Editor;
  documentId: null | string;
  canDelete: boolean;
  announce: (text: string) => void;
};

const getSelected = (editor: Editor): Selected | null => {
  const { selection } = editor.state;

  if (!(selection instanceof NodeSelection)) {
    return null;
  }

  const { node } = selection;
  const { type } = node;
  const attachmentId: unknown = node.attrs["attachmentId"];
  const alt: unknown = node.attrs["alt"];
  const name: unknown = node.attrs["name"];

  if (
    (type.name !== DocumentNodeType.IMAGE &&
      type.name !== DocumentNodeType.FILE) ||
    typeof attachmentId !== "string"
  ) {
    return null;
  }

  return {
    position: selection.from,
    type: type.name === DocumentNodeType.IMAGE ? "image" : "file",
    attachmentId,
    alt: typeof alt === "string" ? alt : "",
    name: typeof name === "string" ? name : "",
  };
};

type AltFieldProperties = {
  editor: Editor;
  selected: Selected;
};

// The picture's alternative text (ADR-0022, decision 9): a name defaults
// from the file, and the field says what it is for. Committed when the
// field loses focus or on Enter, as one change of the node.
const AltField: FC<AltFieldProperties> = ({ editor, selected }) => {
  const [value, setValue] = useState(selected.alt);
  const fieldId = useId();
  const hintId = useId();

  const commit = (): void => {
    const alt = normalizeAttachmentAlt(value.trim());

    if (alt === selected.alt || editor.isDestroyed) {
      return;
    }

    const node = editor.state.doc.nodeAt(selected.position);

    if (node?.attrs["attachmentId"] === selected.attachmentId) {
      editor.view.dispatch(
        editor.state.tr.setNodeAttribute(selected.position, "alt", alt),
      );
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor={fieldId} className="text-[12px] text-foreground-700">
        Alt text
      </label>
      <Input
        id={fieldId}
        value={value}
        maxLength={300}
        placeholder="Describe the picture"
        aria-describedby={hintId}
        className="h-7 w-52 text-[12.5px]"
        onChange={(event) => {
          setValue(event.target.value);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
            editor.view.focus();
          }
        }}
      />
      <span id={hintId} className="sr-only">
        Describe the picture for people who can&apos;t see it.
      </span>
    </div>
  );
};

// The bar over the image or file that is selected (ADR-0022, decision 9):
// the picture's alt text for whoever may edit, and for the owner "Delete
// attachment" behind an AlertDialog. Backspace and Delete on the selected
// block only take it out of the text: the file stays until the sweeper
// collects it. Deleting here is for good: the server deletes first and the
// block leaves the text only after its answer.
const AttachmentNodeBar: FC<Properties> = ({
  editor,
  documentId,
  canDelete,
  announce,
}) => {
  const selected = useEditorState({
    editor,
    selector: ({ editor: current }) => getSelected(current),
  });
  const barReference = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<{ top: number } | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<null | string>(null);
  const position = selected?.position;
  const isEditable = editor.isEditable;
  const hasContent =
    selected !== null &&
    isEditable &&
    (selected.type === "image" || (canDelete && documentId !== null));

  useLayoutEffect(() => {
    const bar = barReference.current;
    const parent = bar?.offsetParent;

    if (
      position === undefined ||
      bar === null ||
      bar === undefined ||
      !(parent instanceof HTMLElement)
    ) {
      setOffset(null);

      return;
    }

    const node = editor.view.nodeDOM(position);

    if (node instanceof HTMLElement) {
      setOffset({
        // Under the block, so it never covers the line above.
        top:
          node.getBoundingClientRect().bottom -
          parent.getBoundingClientRect().top +
          4,
      });
    }
  }, [editor, position, hasContent]);

  const remove = async (): Promise<void> => {
    if (selected === null || documentId === null || isPending) {
      return;
    }

    setIsPending(true);
    setError(null);

    const result = await attachmentDeleteAction(
      documentId,
      selected.attachmentId,
    );

    setIsPending(false);

    if (result.status === "error") {
      setError(
        result.reason === "forbidden"
          ? "Only the owner of the document can delete attachments."
          : "Couldn't delete the attachment. Try again.",
      );

      return;
    }

    setIsOpen(false);
    // The file is gone: a cut block of it pasted later must go the way of a
    // foreign attachment (a failed copy, the name), not come back broken.
    getAttachmentUploadStorage(editor)?.controller?.forgetCutId(
      selected.attachmentId,
    );

    let removed = 0;

    if (!editor.isDestroyed) {
      // The block may have moved while the request was out (a co-author's
      // edit): look for it by id in the document as it is now, and take out
      // every block of that file in one transaction.
      const { state } = editor;
      const { tr } = state;
      const found: { from: number; to: number }[] = [];

      state.doc.descendants((node, position) => {
        if (node.attrs["attachmentId"] === selected.attachmentId) {
          found.push({ from: position, to: position + node.nodeSize });
        }
      });

      for (const { from, to } of found.reverse()) {
        tr.delete(from, to);
        removed += 1;
      }

      if (removed > 0) {
        editor.view.dispatch(tr);
      }

      editor.view.focus();
    }

    const label = selected.type === "image" ? "Image" : selected.name;

    announce(
      removed > 0
        ? `${label} deleted from the document and the server.`
        : `${label} deleted from the server. It was no longer in the text.`,
    );
  };

  if (!hasContent) {
    return null;
  }

  return (
    <>
      <div
        ref={barReference}
        role="group"
        aria-label={
          selected.type === "image" ? "Image options" : "File options"
        }
        style={{ top: offset?.top ?? 0 }}
        className={
          offset === null
            ? "invisible absolute right-0 z-10 flex items-center gap-3 rounded-md border bg-background px-2 py-1 shadow-sm"
            : "absolute right-0 z-10 flex items-center gap-3 rounded-md border bg-background px-2 py-1 shadow-sm"
        }
      >
        {selected.type === "image" && (
          <AltField
            key={`${selected.attachmentId}:${selected.position}`}
            editor={editor}
            selected={selected}
          />
        )}
        {canDelete && documentId !== null && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[12.5px] text-destructive"
            onClick={() => {
              setError(null);
              setIsOpen(true);
            }}
          >
            Delete attachment
          </Button>
        )}
      </div>
      <AlertDialog
        open={isOpen}
        onOpenChange={(next) => {
          if (!isPending) {
            setIsOpen(next);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this attachment forever?</AlertDialogTitle>
            <AlertDialogDescription>
              The file is deleted from the server and can&apos;t be brought
              back. Wherever it appears in this document it will show as
              unavailable, in earlier versions too. To only take it out of the
              text, select it and press Backspace instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <p role="alert" className="min-h-4 text-[12.5px] text-destructive">
            {error}
          </p>
          <AlertDialogFooter>
            <AlertDialogCancel aria-disabled={isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              aria-disabled={isPending}
              onClick={(event) => {
                // Radix closes an AlertDialog on any action: stay open until
                // the server has answered.
                event.preventDefault();
                void remove();
              }}
            >
              {isPending ? "Deleting…" : "Delete attachment"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export { AttachmentNodeBar };
