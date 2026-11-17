import { type Metadata } from "next";
import { ForgotPasswordPage } from "~/_pages/(auth)/forgot-password/forgot-password";

const metadata = {
  title: "Reset your password | Syncpad",
  description: "Get a link to choose a new password for your Syncpad account.",
} satisfies Metadata;

export { metadata };
export default ForgotPasswordPage;
