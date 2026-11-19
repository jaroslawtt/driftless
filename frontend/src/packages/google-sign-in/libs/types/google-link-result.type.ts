// What the link screen's action answers. `error`: stay, the pending link is
// still good. `redirect`: the link was spent or is gone, the cookie is
// deleted, go to `path` (a `/sign-in` address).
type GoogleLinkResult =
  | { status: "success" }
  | { status: "error"; message: string }
  | { status: "redirect"; path: string };

export { type GoogleLinkResult };
