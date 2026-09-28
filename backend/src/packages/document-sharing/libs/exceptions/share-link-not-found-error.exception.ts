// No share link has this token: it never existed, was deleted or replaced
// by regenerate (ADR-0008, decisions 3 and 5); or the owner asked to
// regenerate a link the document does not have. The controller maps it
// to 404.
class ShareLinkNotFoundError extends Error {
  public constructor() {
    super("Share link not found.");
    this.name = "ShareLinkNotFoundError";
  }
}

export { ShareLinkNotFoundError };
