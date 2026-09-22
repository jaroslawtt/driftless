import { type Metadata } from "next";
import { SignUpPage } from "~/_pages/(auth)/sign-up/sign-up";

const metadata = {
  title: "Create account | Syncpad",
  description: "Create your Syncpad account.",
} satisfies Metadata;

export { metadata };
export default SignUpPage;
