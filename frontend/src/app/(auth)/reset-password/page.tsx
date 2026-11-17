import { type Metadata } from "next";
import { ResetPasswordPage } from "~/_pages/(auth)/reset-password/reset-password";

const metadata = {
  title: "Choose a new password | Syncpad",
  description: "Choose a new password for your Syncpad account.",
  // The header of next.config.ts says the same; this holds if it is lost.
  referrer: "no-referrer",
} satisfies Metadata;

export { metadata };
export default ResetPasswordPage;
