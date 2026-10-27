import { type DocumentAccessValue } from "@shared/index";

// What the browser needs to open the collaboration websocket (ADR-0010,
// decision 3): the single-use ticket, the endpoint to open it at and the
// caller's role as the backend read it when issuing the ticket, and the id
// of the user the ticket was issued to (the cookie's session, which may
// have changed hands since the page was drawn).
type CollaborationTicket = {
  ticket: string;
  url: string;
  access: DocumentAccessValue;
  userId: string;
};

// The ticket action's answer: a ticket, not-found — the document is gone
// or the caller has no access to it (404, ADR-0008) — or any other failure
// (the backend down, an answer off the schema), which a later attempt may
// get past.
type CollaborationTicketActionResult =
  | { status: "error"; message: string }
  | { status: "not-found" }
  | { status: "success"; data: CollaborationTicket };

// The ticket for the connection that sends a left page's last changes
// (collaborationTicketAfterLeavingAction): the same answers, and
// `unauthorized` — no session cookie, or a 401 — where the other action
// redirects.
type CollaborationTicketAfterLeavingActionResult =
  | CollaborationTicketActionResult
  | { status: "unauthorized" };

export {
  type CollaborationTicket,
  type CollaborationTicketActionResult,
  type CollaborationTicketAfterLeavingActionResult,
};
