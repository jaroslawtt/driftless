const HttpCode = {
  OK: 200,
  CREATED: 201,
  NO_CONTENT: 204,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  CONTENT_TOO_LARGE: 413,
  UNPROCESSABLE_ENTITY: 422,
  // A plain GET to the websocket endpoint, without the upgrade headers.
  UPGRADE_REQUIRED: 426,
  INTERNAL_SERVER_ERROR: 500,
} as const;

export { HttpCode };
