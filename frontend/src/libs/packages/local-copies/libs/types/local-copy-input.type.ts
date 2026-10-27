import { type LocalCopy } from "./local-copy.type";

// A record made anew: the store gives it its revision and time.
type LocalCopyInput = Omit<LocalCopy, "revision" | "updatedAt" | "updates">;

export { type LocalCopyInput };
