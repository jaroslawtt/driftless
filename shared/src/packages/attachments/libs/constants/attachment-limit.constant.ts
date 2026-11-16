const MIB = 1024 * 1024;

// ADR-0022, decision 8. Bytes unless the name says otherwise.
const AttachmentLimit = {
  FILE_MAX_BYTES: 25 * MIB,
  IMAGE_MAX_BYTES: 10 * MIB,
  IMAGE_MAX_PIXELS: 40_000_000,
  IMAGE_MAX_SIDE: 16_384,
  PER_DOCUMENT_COUNT: 100,
  PER_DOCUMENT_BYTES: 200 * MIB,
  PER_OWNER_BYTES: 2 * 1024 * MIB,
  NAME_MAX_BYTES: 255,
  WRITES_PER_MINUTE: 30,
} as const;

export { AttachmentLimit };
