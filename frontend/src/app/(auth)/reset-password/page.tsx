import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { ResetPasswordPage } from "~/_pages/(auth)/reset-password/reset-password";

const metadata = {
  title: `Choose a new password | ${PRODUCT_NAME}`,
  description: `Choose a new password for your ${PRODUCT_NAME} account.`,
  // The header of next.config.ts says the same; this holds if it is lost.
  referrer: "no-referrer",
} satisfies Metadata;

export { metadata };
export default ResetPasswordPage;
