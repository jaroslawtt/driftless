const DocumentVersionLimit = {
  NAME_MAX_CHARACTERS: 120,
  NAMED_COUNT: 50,
  BEFORE_RESTORE_COUNT: 50,
  PROTECTED_BYTES: 100 * 1024 * 1024,
  PAGE_SIZE: 20,
  PAGE_SIZE_MAX: 50,
} as const;
export { DocumentVersionLimit };
