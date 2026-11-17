// The four kinds of mail ADR-0024 (decision 3) allows. A kind is all that
// ever reaches a log: never the address, the link or the text.
const MAIL_KINDS = [
  "password-reset",
  "password-changed",
  "email-changed",
  "account-deleted",
] as const;

type MailKind = (typeof MAIL_KINDS)[number];

export { MAIL_KINDS, type MailKind };
