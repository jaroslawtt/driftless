// The share link invitation's state (useActionState). "idle" until the
// visitor presses "Open document"; "unavailable" when the link no longer
// works. A join that succeeds redirects to the document instead.
type ShareLinkJoinActionState = { status: "idle" } | { status: "unavailable" };

export { type ShareLinkJoinActionState };
