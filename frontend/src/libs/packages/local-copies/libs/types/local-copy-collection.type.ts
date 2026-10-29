import { type LocalCopy } from "./local-copy.type";

// What a page's writer finds for "Save as a copy" (collect): the records to
// build the copy from; none — another tab took them or they are gone, and
// the page has no copy to offer any more; or the store did not answer, and
// the records may well still be there.
type LocalCopyCollection =
  | { status: "found"; copies: LocalCopy[] }
  | { status: "none" }
  | { status: "unavailable" };

export { type LocalCopyCollection };
