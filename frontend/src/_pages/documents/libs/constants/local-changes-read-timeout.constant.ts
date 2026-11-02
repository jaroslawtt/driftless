import { LocalCopyRule } from "~/libs/packages/local-copies/local-copies";

// How long the Documents screen waits for IndexedDB's list of the user's
// documents with local copies (ADR-0014, decision 9), in milliseconds: the
// cap of every read of the store, `LocalCopyRule.READ_TIMEOUT`. A read that
// takes longer shows no mark, and the next one does not wait for it.
const LOCAL_CHANGES_READ_TIMEOUT = LocalCopyRule.READ_TIMEOUT;

export { LOCAL_CHANGES_READ_TIMEOUT };
