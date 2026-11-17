import { selectMailer } from "./mailer.package";
import { config } from "~/libs/packages/config/config";

// Selected once from the environment (ADR-0024, decision 2): in-memory under
// `bun test`, nothing sent without SMTP_HOST, SMTP otherwise.
const mailer = selectMailer({
  from: config.mail.from,
  isTest: Bun.env["NODE_ENV"] === "test",
  smtp: config.mail.smtp,
});

export { MAIL_KINDS, type MailKind } from "./libs/constants/mail-kind.constant";
export { type IMailer, type MailMessage } from "./libs/types/types";
export {
  InMemoryMailer,
  NoSendMailer,
  selectMailer,
  SmtpMailer,
} from "./mailer.package";
export { mailer };
