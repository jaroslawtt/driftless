const ApiPath = {
  AUTH: "/auth",
  // The websocket endpoint of real-time editing (ADR-0010).
  COLLABORATION: "/collaboration",
  DOCUMENTS: "/documents",
  SHARE_LINKS: "/share-links",
  // The join route of a space's share link (ADR-0020, decision 4).
  SPACE_LINKS: "/space-links",
  // The owner's spaces and their folders (ADR-0020).
  SPACES: "/spaces",
} as const;

export { ApiPath };
