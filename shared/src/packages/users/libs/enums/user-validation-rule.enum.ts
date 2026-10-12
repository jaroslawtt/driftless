const UserValidationRule = {
  FULL_NAME_MIN_LENGTH: 2,
  // Presence sends the name in every message of a document's room
  // (ADR-0010, decision 14), so it has an upper bound.
  FULL_NAME_MAX_LENGTH: 100,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_NUMBER_REGEX: /\d/,
} as const;

export { UserValidationRule };
