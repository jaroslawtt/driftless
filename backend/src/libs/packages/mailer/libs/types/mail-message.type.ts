import { type MailKind } from "../constants/mail-kind.constant";

// Plain text only (ADR-0024, decision 2): no HTML, no images, no tracking.
type MailMessage = {
  kind: MailKind;
  subject: string;
  text: string;
  to: string;
};

export { type MailMessage };
