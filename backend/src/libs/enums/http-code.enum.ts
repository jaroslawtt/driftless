const HttpCode = {
  OK: 200,
  CREATED: 201,
  // A password reset request: the same answer whatever the address.
  ACCEPTED: 202,
  NO_CONTENT: 204,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  // An upload with no Content-Length (ADR-0022, decision 2).
  LENGTH_REQUIRED: 411,
  CONTENT_TOO_LARGE: 413,
  UNPROCESSABLE_ENTITY: 422,
  TOO_MANY_REQUESTS: 429,
  // A plain GET to the websocket endpoint, without the upgrade headers.
  UPGRADE_REQUIRED: 426,
  INTERNAL_SERVER_ERROR: 500,
  // An identity provider that cannot be reached (ADR-0026, decision 5).
  BAD_GATEWAY: 502,
  // The process is stopping and takes no new websocket connection.
  SERVICE_UNAVAILABLE: 503,
} as const;

export { HttpCode };
