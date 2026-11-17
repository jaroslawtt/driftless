import nodemailer, { type Transporter } from "nodemailer";
import { type MailKind } from "./libs/constants/mail-kind.constant";
import { type IMailer, type MailMessage } from "./libs/types/types";

type SmtpSettings = { host: string; port: number };

// Hands the message to an SMTP server (Mailpit in development). It never
// logs: nodemailer's errors carry the address, so the caller's
// `notifyDetached` logs `toSafeLogEntry` of the failure, which has the name only.
class SmtpMailer implements IMailer {
  private readonly from: string;
  private readonly transport: Transporter;

  public constructor(settings: SmtpSettings, from: string) {
    this.from = from;
    this.transport = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: false,
    });
  }

  public async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      subject: message.subject,
      text: message.text,
      to: message.to,
    });
  }
}

// Without SMTP_HOST: nothing is sent, and the log gets the kind of the mail
// alone, never the address, the subject (it may hold a link) or the text.
class NoSendMailer implements IMailer {
  public send(message: MailMessage): Promise<void> {
    console.warn("mail not sent: SMTP_HOST is not set", { kind: message.kind });

    return Promise.resolve();
  }
}

// For `bun test`: keeps what was sent so a test can read it. Logs nothing.
class InMemoryMailer implements IMailer {
  public readonly sent: MailMessage[] = [];

  public send(message: MailMessage): Promise<void> {
    this.sent.push(message);

    return Promise.resolve();
  }

  public clear(): void {
    this.sent.length = 0;
  }

  public findByKind(kind: MailKind): MailMessage[] {
    return this.sent.filter((message) => message.kind === kind);
  }
}

type MailerSelection = {
  from: string;
  isTest: boolean;
  smtp: SmtpSettings | null;
};

// `bun test` always gets the in-memory mailer, whatever backend/.env says.
const selectMailer = (selection: MailerSelection): IMailer => {
  if (selection.isTest) {
    return new InMemoryMailer();
  }

  if (selection.smtp === null) {
    return new NoSendMailer();
  }

  return new SmtpMailer(selection.smtp, selection.from);
};

export {
  InMemoryMailer,
  NoSendMailer,
  selectMailer,
  SmtpMailer,
  type SmtpSettings,
};
