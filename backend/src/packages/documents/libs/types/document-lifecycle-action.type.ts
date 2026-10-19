// What POST /documents/{archive,unarchive,trash,restore} does to its
// documents (ADR-0011, decision 5): sets or clears `archived_at` or
// `trashed_at`.
type DocumentLifecycleAction = "archive" | "restore" | "trash" | "unarchive";

export { type DocumentLifecycleAction };
