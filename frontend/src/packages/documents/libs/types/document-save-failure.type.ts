// A save that did not go through. error: it may pass on the next try (the
// backend down, a 5xx); too-large (413) and invalid (422): the backend
// refuses this document as it is, and the same request fails again.
type DocumentSaveFailure =
  | { status: "error"; message: string }
  | { status: "invalid" }
  | { status: "too-large" };

export { type DocumentSaveFailure };
