// The kinds of mail ADR-0024 (decision 3) allows, the four of it and the ones
// ADR-0026 (decision 4) adds: `google-linked` (ticket google-sign-in/03),
// `google-unlinked` and `password-setup` (ticket google-sign-in/04). A
// kind is all that ever reaches a log: never the address, the link or the
// text.
const MAIL_KINDS = [
  "password-reset",
  "password-changed",
  "email-changed",
  "account-deleted",
  "google-linked",
  "google-unlinked",
  "password-setup",
] as const;

type MailKind = (typeof MAIL_KINDS)[number];

export { MAIL_KINDS, type MailKind };
