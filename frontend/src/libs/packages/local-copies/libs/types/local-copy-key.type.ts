import { type LocalCopyHead } from "./local-copy-head.type";

// A record's key: the signed-in user, the document (or draft) and the page
// that writes it, a random id for the page's life. Two tabs of one document
// write two records and never overwrite each other's.
type LocalCopyKey = Pick<LocalCopyHead, "documentKey" | "pageId" | "userId">;

export { type LocalCopyKey };
