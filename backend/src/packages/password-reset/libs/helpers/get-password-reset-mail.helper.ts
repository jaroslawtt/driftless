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

// After a reset every session ends; after a change in the settings every
// session but the one that changed it (ADR-0024, decision 8).
const getPasswordChangedMail = (
  to: string,
  signedOut: "all" | "others" = "all",
): MailMessage => {
  const devices =
    signedOut === "all"
      ? "every device that was signed in to it was signed out"
      : "every other device that was signed in to it was signed out";

  return {
    kind: "password-changed",
    subject: "Your password was changed",
    text: [
      `The password of your Driftless account was changed, and ${devices}.`,
      "",
      "If you didn't do this, reset your password from the sign-in page now.",
    ].join("\n"),
    to,
  };
};

export { getPasswordChangedMail, getPasswordResetMail };
