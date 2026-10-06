const ApiPath = {
  AUTH: "/auth",
  // The websocket endpoint of real-time editing (ADR-0010).
  COLLABORATION: "/collaboration",
  DOCUMENTS: "/documents",
  SHARE_LINKS: "/share-links",
} as const;

export { ApiPath };
