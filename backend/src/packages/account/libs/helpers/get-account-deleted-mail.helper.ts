import { PRODUCT_NAME } from "@shared/index";
import { type MailMessage } from "~/libs/packages/mailer/mailer";

// The fourth text of ADR-0024, decision 3: to the address read in the
// deletion's transaction. No name and nothing of the documents (decision 3).
const getAccountDeletedMail = (to: string): MailMessage => {
  return {
    kind: "account-deleted",
    subject: `Your ${PRODUCT_NAME} account was deleted`,
    text: [
      `Your ${PRODUCT_NAME} account was deleted, with its documents, spaces and files.`,
      "Every device that was signed in to it was signed out. This can't be undone.",
      "",
      "If you didn't do this, someone else knew your password. The account can't be brought back; you can sign up again with this address.",
    ].join("\n"),
    to,
  };
};

export { getAccountDeletedMail };
