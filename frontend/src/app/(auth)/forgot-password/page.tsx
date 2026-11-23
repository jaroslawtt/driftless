import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { ForgotPasswordPage } from "~/_pages/(auth)/forgot-password/forgot-password";

const metadata = {
  title: `Reset your password | ${PRODUCT_NAME}`,
  description: `Get a link to choose a new password for your ${PRODUCT_NAME} account.`,
} satisfies Metadata;

export { metadata };
export default ForgotPasswordPage;
