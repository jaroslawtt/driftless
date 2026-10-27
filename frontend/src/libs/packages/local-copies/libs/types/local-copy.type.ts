import { type LocalCopyHead } from "./local-copy-head.type";

// A record as the page reads it: its head and its updates.
type LocalCopy = Omit<LocalCopyHead, "entries" | "nextSequence"> & {
  // Y.encodeStateAsUpdate of the page's whole Y.Doc when the record was
  // made (or when its updates were last merged into it).
  base: Uint8Array;
  // Every Y.Doc update since, the tab's own and the room's, in order.
  updates: Uint8Array[];
};

export { type LocalCopy };
