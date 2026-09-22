const UserValidationRule = {
  FULL_NAME_MIN_LENGTH: 2,
  PASSWORD_MIN_LENGTH: 8,
  PASSWORD_NUMBER_REGEX: /\d/,
} as const;

export { UserValidationRule };
