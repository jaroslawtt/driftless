import { PRODUCT_NAME } from "@shared/index";
import { type MailMessage } from "~/libs/packages/mailer/mailer";
import { maskEmail } from "~/packages/account/libs/helpers/helpers";

// The `google-unlinked` text of ADR-0026, decision 4: to the account's own
// address, the Google address masked. No name.
const getGoogleUnlinkedMail = ({
  googleEmail,
  to,
}: {
  googleEmail: string;
  to: string;
}): MailMessage => {
  return {
    kind: "google-unlinked",
    subject: `Google was disconnected from your ${PRODUCT_NAME} account`,
    text: [
      `The Google account ${maskEmail(googleEmail)} was disconnected from your ${PRODUCT_NAME} account, and every other device that was signed in to it was signed out. Signing in with Google no longer works for this account; sign in with your password.`,
      "",
      "If you didn't do this, reset your password from the sign-in page now.",
    ].join("\n"),
    to,
  };
};

export { getGoogleUnlinkedMail };
