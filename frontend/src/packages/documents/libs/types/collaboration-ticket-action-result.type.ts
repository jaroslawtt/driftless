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
  // The document's generation when the ticket was issued (ADR-0017,
  // decision 6): the page's Y.Doc belongs to it, and every later ticket of
  // the page names it as `expectedGeneration`.
  generation: string;
};

// The ticket action's answer: a ticket, not-found — the document is gone
// or the caller has no access to it (404, ADR-0008) —, generation-changed
// (409: the document was restored since the page's Y.Doc was made, and
// none of it may reach the new generation), update-required (426: the
// server runs the strict protocol and this client is too old) or any other
// failure (the backend down, an answer off the schema), which a later
// attempt may get past.
type CollaborationTicketActionResult =
  | { status: "error"; message: string }
  | { status: "generation-changed" }
  | { status: "not-found" }
  | { status: "update-required" }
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
