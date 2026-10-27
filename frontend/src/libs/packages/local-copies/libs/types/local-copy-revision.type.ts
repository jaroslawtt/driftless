import { type LocalCopyKey } from "./local-copy-key.type";
import { type LocalCopy } from "./local-copy.type";

// What a conditional delete compares.
type LocalCopyRevision = Pick<LocalCopy, keyof LocalCopyKey | "revision">;

export { type LocalCopyRevision };
