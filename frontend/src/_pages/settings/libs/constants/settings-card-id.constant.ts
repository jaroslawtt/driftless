// The anchors of the cards of /settings, in page order: the table of contents
// beside the cards links to them.
const SettingsCardId = {
  PROFILE: "settings-profile",
  SIGN_IN: "settings-sign-in",
  SESSIONS: "settings-sessions",
  PUBLISHED_PAGES: "settings-published-pages",
  APPEARANCE: "settings-appearance",
  OFFLINE: "settings-offline",
  DATA: "settings-data",
  DANGER_ZONE: "settings-danger-zone",
} as const;

export { SettingsCardId };
