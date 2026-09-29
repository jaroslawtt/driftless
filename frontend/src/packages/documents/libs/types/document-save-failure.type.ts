// A save that did not go through. error: it may pass on the next try (the
// backend down, a 5xx); too-large (413) and invalid (422): the backend
// refuses this document as it is, and the same request fails again;
// forbidden (403 or 404): the user may no longer save this document at all
// — the owner made them a viewer, removed them or deleted it (ADR-0008).
type DocumentSaveFailure =
  | { status: "error"; message: string }
  | { status: "forbidden" }
  | { status: "invalid" }
  | { status: "too-large" };

export { type DocumentSaveFailure };
