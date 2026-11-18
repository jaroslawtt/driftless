import { type DeliveryOutcome } from "~/_pages/document-editor/libs/helpers/deliver-document-changes.helper";

type DeliveryFailureReason = Extract<
  DeliveryOutcome,
  { status: "failed" }
>["reason"];

// Why the replacement of the placeholders did not reach the room, as the
// summary's line says it (ADR-0025, decision 5).
const getDeliveryFailureMessage = (reason: DeliveryFailureReason): string => {
  switch (reason) {
    case "timeout": {
      return "the server didn't confirm the change in time";
    }
    case "generation-changed": {
      return "the document was restored in the meantime";
    }
    case "trashed": {
      return "the document was moved to Trash";
    }
    case "deleted": {
      return "the document was deleted";
    }
    case "access-revoked":
    case "access-changed":
    case "cannot-open":
    case "unavailable": {
      return "you no longer have access to the document";
    }
    case "session-changed":
    case "signed-out": {
      return "you're signed in as another user now";
    }
    case "reloaded-elsewhere": {
      return "the document was changed elsewhere in the meantime";
    }
    case "rate-limited": {
      return "the server asked to slow down";
    }
    case "content-error":
    case "invalid-change":
    case "protocol-conflict":
    case "schema-mismatch":
    case "too-large":
    case "update-required": {
      return "the server refused the change";
    }
    case "closed": {
      return "the connection to the document closed";
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

export { getDeliveryFailureMessage };
