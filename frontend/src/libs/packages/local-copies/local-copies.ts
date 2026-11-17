export { LOCAL_COPY_ORIGIN, LocalCopyRule } from "./libs/constants/constants";
export {
  isLocalCopyStorageAvailable,
  readLocalCopies,
} from "./libs/packages/local-copy-store/local-copy-store";
export {
  type LocalCopy,
  type LocalCopyCollection,
  type LocalCopyDocumentKey,
  type LocalCopyKey,
  type LocalCopyState,
  type LocalCopyWriter,
} from "./libs/types/types";
export {
  countLocalCopiesOfUser,
  createLocalCopyWriter,
  deleteLastUser,
  deleteLocalCopiesOfUser,
  listenForLocalCopyChanges,
  readDocumentIdsWithLocalCopies,
  readLastUser,
  readPendingDrafts,
  refreshLastUser,
  writeLastUser,
} from "./local-copies.package";
