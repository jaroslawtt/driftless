import { type MailMessage } from "./mail-message.type";

interface IMailer {
  // Rejects when the message could not be handed over. Callers send through
  // `notifyDetached`, so a failure is logged by kind and changes no answer.
  send(message: MailMessage): Promise<void>;
}

export { type IMailer };
