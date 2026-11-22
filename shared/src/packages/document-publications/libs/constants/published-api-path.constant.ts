// Under ApiPath.PUBLISHED: what a guest reads by the page's token (ADR-0029,
// decisions 4 and 5). No session.
const PublishedApiPath = {
  $TOKEN: "/:token",
  $TOKEN_ATTACHMENT: "/:token/attachments/:attachmentId",
} as const;

export { PublishedApiPath };
