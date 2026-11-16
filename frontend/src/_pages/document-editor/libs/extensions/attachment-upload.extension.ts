import { isChangeOrigin } from "@tiptap/extension-collaboration";
import {
  type EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Extension } from "@tiptap/react";
import { type AttachmentUploadStorage } from "../helpers/get-attachment-upload-storage.helper";
import { getChangeMap } from "../helpers/get-change-map.helper";

const HTML_TABLE = /<table[\s>]/i;

// One file on its way, as the uploader sees it (ADR-0022, decision 9): a
// widget at a position of the document, not a node of it.
type UploadPlace = {
  id: string;
  pos: number;
  // Places at one position keep the order of their `side`.
  side: number;
  element: HTMLElement;
};

type PlaceOperation =
  | { type: "add"; place: UploadPlace }
  | { type: "remove"; id: string };

const pluginKey = new PluginKey<ReadonlyMap<string, UploadPlace>>(
  "attachmentUpload",
);

const getOperations = (transaction: Transaction): readonly PlaceOperation[] => {
  const meta: unknown = transaction.getMeta(pluginKey);

  return Array.isArray(meta) ? (meta as PlaceOperation[]) : [];
};

const withOperation = (
  transaction: Transaction,
  operation: PlaceOperation,
): Transaction => {
  return transaction.setMeta(pluginKey, [
    ...getOperations(transaction),
    operation,
  ]);
};

// Shows a placeholder at `place.pos` (a position of the transaction's
// resulting document). Without a document change the transaction is kept
// out of Undo.
const withUploadPlace = (
  transaction: Transaction,
  place: UploadPlace,
): Transaction => {
  return withOperation(transaction, { type: "add", place }).setMeta(
    "addToHistory",
    transaction.docChanged,
  );
};

const withoutUploadPlace = (
  transaction: Transaction,
  id: string,
): Transaction => {
  return withOperation(transaction, { type: "remove", id });
};

// Where the placeholder is now, after every edit since it was put: a local
// one maps it, a change from the Y.Doc (which replaces the whole document in
// one step) moves it by the difference of the two documents. null once it is
// gone.
const getUploadPlacePosition = (
  state: EditorState,
  id: string,
): null | number => {
  return pluginKey.getState(state)?.get(id)?.pos ?? null;
};

const clamp = (position: number, size: number): number => {
  return Math.max(0, Math.min(position, size));
};

const mapPlaces = (
  places: ReadonlyMap<string, UploadPlace>,
  transaction: Transaction,
  before: EditorState,
  after: EditorState,
): ReadonlyMap<string, UploadPlace> => {
  const mapper = isChangeOrigin(transaction)
    ? getChangeMap(before.doc, after.doc)
    : transaction.mapping;

  if (mapper === null) {
    return places;
  }

  const next = new Map<string, UploadPlace>();

  for (const [id, place] of places) {
    next.set(id, {
      ...place,
      pos: clamp(
        mapper.map(place.pos, place.side >= 0 ? 1 : -1),
        after.doc.content.size,
      ),
    });
  }

  return next;
};

const getFiles = (list: FileList | null | undefined): File[] => {
  return list === null || list === undefined ? [] : Array.from(list);
};

// Image and file blocks go in only after the server has the file
// (ADR-0022, decisions 4 and 9). Until then the uploader sees a local
// placeholder, a widget decoration kept here (it follows the text through
// the co-authors' edits and is never part of the Y.Doc), and this extension
// takes the files dropped on the text and pasted into it. What to do with
// them is the page's uploader's (the controller in the storage; null: the
// editor lets the browser and ProseMirror do as they would).
//
// A file on the clipboard is taken unless the clipboard also holds an HTML
// table: a range copied from a spreadsheet brings a picture of itself beside
// the table, and the table is what the user meant. A pasted <img src> is
// never read as a picture: only the file is.
const AttachmentUpload = Extension.create<
  Record<string, never>,
  AttachmentUploadStorage
>({
  name: "attachmentUpload",

  addStorage() {
    return { controller: null };
  },

  addProseMirrorPlugins() {
    const { storage } = this;

    return [
      new Plugin<ReadonlyMap<string, UploadPlace>>({
        key: pluginKey,
        state: {
          init: () => new Map<string, UploadPlace>(),
          apply: (transaction, value, oldState, newState) => {
            let places =
              transaction.docChanged && value.size > 0
                ? mapPlaces(value, transaction, oldState, newState)
                : value;

            for (const operation of getOperations(transaction)) {
              const next = new Map(places);

              if (operation.type === "add") {
                next.set(operation.place.id, {
                  ...operation.place,
                  pos: clamp(operation.place.pos, newState.doc.content.size),
                });
              } else {
                next.delete(operation.id);
              }

              places = next;
            }

            return places;
          },
        },
        props: {
          decorations: (state) => {
            const places = pluginKey.getState(state);

            if (places === undefined || places.size === 0) {
              return null;
            }

            return DecorationSet.create(
              state.doc,
              [...places.values()].map((place) =>
                Decoration.widget(place.pos, () => place.element, {
                  key: place.id,
                  side: place.side,
                  ignoreSelection: true,
                  stopEvent: () => true,
                }),
              ),
            );
          },
          handleDrop: (view, event, slice, moved) => {
            const { controller } = storage;

            if (controller === null || moved) {
              return false;
            }

            const files = getFiles(event.dataTransfer?.files);
            const position =
              view.posAtCoords({ left: event.clientX, top: event.clientY })
                ?.pos ?? null;

            if (files.length > 0) {
              event.preventDefault();
              controller.addFiles(files, position);

              return true;
            }

            return controller.handleSlice(slice, position);
          },
          handlePaste: (_view, event, slice) => {
            const { controller } = storage;

            if (controller === null) {
              return false;
            }

            const files = getFiles(event.clipboardData?.files);
            const html = event.clipboardData?.getData("text/html") ?? "";

            if (files.length > 0 && !HTML_TABLE.test(html)) {
              event.preventDefault();
              controller.addFiles(files, null);

              return true;
            }

            return controller.handleSlice(slice, null);
          },
        },
      }),
    ];
  },
});

export {
  AttachmentUpload,
  getUploadPlacePosition,
  type UploadPlace,
  withoutUploadPlace,
  withUploadPlace,
};
