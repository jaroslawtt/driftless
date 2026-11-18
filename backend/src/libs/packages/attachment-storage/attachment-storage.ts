export { AttachmentStorageError } from "./attachment-storage-error.exception";
export {
  type IAttachmentStorage,
  type IStagedAttachment,
  type IStoredAttachmentInfo,
} from "./attachment-storage.interface";
export { LocalDiskAttachmentStorage } from "./local-disk-attachment-storage.package";
export {
  detectAttachmentType,
  type DetectedType,
  SNIFF_BYTES,
} from "./detect-attachment-type.helper";
export {
  type Dimensions,
  readImageDimensions,
} from "./read-image-dimensions.helper";
