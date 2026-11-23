import { PRODUCT_NAME } from "@shared/index";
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
    subject: `Reset your ${PRODUCT_NAME} password`,
    text: [
      `Someone asked to reset the password of the ${PRODUCT_NAME} account with this email address.`,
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

// The text of ADR-0026, decision 4, for an account that has no password: the
// same link, lifetime and token table as the reset, another wording.
const getPasswordSetupMail = ({
  link,
  to,
}: {
  link: string;
  to: string;
}): MailMessage => {
  return {
    kind: "password-setup",
    subject: `Set a password for your ${PRODUCT_NAME} account`,
    text: [
      `Someone asked to set a password for the ${PRODUCT_NAME} account with this email address. The account signs in with Google today. A password lets you also change the email address or delete the account.`,
      "",
      "To choose a password, open this link within an hour. It works once:",
      "",
      link,
      "",
      "When you set it, every device signed in to the account is signed out. Sign in again with your password or with Google.",
      "",
      "If you didn't ask for this, ignore this email: nothing changes.",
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
      `The password of your ${PRODUCT_NAME} account was changed, and ${devices}.`,
      "",
      "If you didn't do this, reset your password from the sign-in page now.",
    ].join("\n"),
    to,
  };
};

export { getPasswordChangedMail, getPasswordResetMail, getPasswordSetupMail };
