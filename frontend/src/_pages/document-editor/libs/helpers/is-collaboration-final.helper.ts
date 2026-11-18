import {
  type CollaborationFinalStatus,
  type CollaborationStatus,
} from "../types/types";

// Whether a collaborative document stopped syncing for good: the page shows
// why, with Reload, and the editor turns read-only.
const isCollaborationFinal = (
  status: CollaborationStatus,
): status is CollaborationFinalStatus => {
  switch (status) {
    case "connecting":
    case "offline":
    case "saved":
    case "saving": {
      return false;
    }
    case "access-changed":
    case "access-revoked":
    case "cannot-open":
    case "closed":
    case "content-error":
    case "deleted":
    case "generation-changed":
    case "invalid-change":
    case "protocol-conflict":
    case "rate-limited":
    case "reloaded-elsewhere":
    case "schema-mismatch":
    case "session-changed":
    case "signed-out":
    case "too-large":
    case "trashed":
    case "unavailable":
    case "update-required": {
      return true;
    }
    default: {
      const exhaustive: never = status;

      return exhaustive;
    }
  }
};

export { isCollaborationFinal };
