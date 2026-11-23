import { PRODUCT_NAME } from "@shared/index";
import { maskEmail } from "./mask-email.helper";
import { type MailMessage } from "~/libs/packages/mailer/mailer";

// The third text of ADR-0024, decision 3: to the account's previous
// address, the new one masked. Nothing goes to the new address (it is
// unconfirmed, and someone else may have typed it). No name: at sign-up
// anyone may have chosen it. Every session stays signed in (decision 8), so
// the text points the owner to a device that still is.
const getEmailChangedMail = ({
  newEmail,
  to,
}: {
  newEmail: string;
  to: string;
}): MailMessage => {
  return {
    kind: "email-changed",
    subject: `The email of your ${PRODUCT_NAME} account was changed`,
    text: [
      `The email of your ${PRODUCT_NAME} account was changed to ${maskEmail(newEmail)}.`,
      "This address no longer signs in to the account and gets no more mail about it.",
      "",
      `If you didn't do this, someone else may know your password. Open ${PRODUCT_NAME} on a device that is still signed in, change your password and set your email back in Settings.`,
    ].join("\n"),
    to,
  };
};

export { getEmailChangedMail };
