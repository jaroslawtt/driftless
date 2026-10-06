// Bodies of the upgrade route's refusals. A browser never reads them (a
// refused upgrade reaches WebSocket as a bare 1006), so they stay in the
// backend; the client learns the reason from its next ticket request
// (ADR-0010, decision 3).
const CollaborationErrorMessage = {
  FORBIDDEN_ORIGIN: "Origin not allowed",
  INVALID_TICKET: "Invalid or expired ticket",
  SHUTTING_DOWN: "The server is restarting",
  UPGRADE_REQUIRED: "Websocket upgrade required",
} as const;

export { CollaborationErrorMessage };
