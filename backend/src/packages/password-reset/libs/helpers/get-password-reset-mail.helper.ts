import { type MailMessage } from "~/libs/packages/mailer/mailer";

// The texts of ADR-0024, decision 3: plain text, in English, to the
// account's own address. None names the person: at sign-up anyone may have
// typed someone else's address and chosen the name.
const getPasswordResetMail = ({
  link,
  to,
}: {
  link: string;
  to: string;
}): MailMessage => {
  return {
    kind: "password-reset",
    subject: "Reset your Driftless password",
    text: [
      "Someone asked to reset the password of the Driftless account with this email address.",
      "",
      "To choose a new password, open this link within an hour. It works once:",
      "",
      link,
      "",
      "If you didn't ask for this, ignore this email: your password stays as it is.",
    ].join("\n"),
    to,
  };
};

const getPasswordChangedMail = (to: string): MailMessage => {
  return {
    kind: "password-changed",
    subject: "Your password was changed",
    text: [
      "The password of your Driftless account was changed, and every device that was signed in to it was signed out.",
      "",
      "If you didn't do this, reset your password from the sign-in page now.",
    ].join("\n"),
    to,
  };
};

export { getPasswordChangedMail, getPasswordResetMail };
