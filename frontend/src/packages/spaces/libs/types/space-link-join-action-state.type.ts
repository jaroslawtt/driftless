// The state of the space invitation's form: before "Open space", or after a
// join the backend refused with a 404 (the link was turned off or replaced).
type SpaceLinkJoinActionState = { status: "idle" } | { status: "unavailable" };

export { type SpaceLinkJoinActionState };
