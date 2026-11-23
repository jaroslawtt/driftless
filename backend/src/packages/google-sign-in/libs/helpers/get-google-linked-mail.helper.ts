import { PRODUCT_NAME } from "@shared/index";
import { type MailMessage } from "~/libs/packages/mailer/mailer";
import { maskEmail } from "~/packages/account/libs/helpers/helpers";

// The `google-linked` text of ADR-0026, decision 4: to the account's own
// address, the Google address masked (it may differ from the account's, and
// the full one is needed for nothing). No name.
const getGoogleLinkedMail = ({
  googleEmail,
  to,
}: {
  googleEmail: string;
  to: string;
}): MailMessage => {
  return {
    kind: "google-linked",
    subject: `Google was connected to your ${PRODUCT_NAME} account`,
    text: [
      `The Google account ${maskEmail(googleEmail)} was connected to your ${PRODUCT_NAME} account. You can now sign in with Google as well as with your password.`,
      "",
      `If you didn't do this, open ${PRODUCT_NAME} on a device that is still signed in, disconnect Google in Settings and change your password. If you can't sign in, reset your password from the sign-in page.`,
    ].join("\n"),
    to,
  };
};

export { getGoogleLinkedMail };
