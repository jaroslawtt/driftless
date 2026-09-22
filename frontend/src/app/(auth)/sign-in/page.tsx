import { type Metadata } from "next";
import { SignInPage } from "~/_pages/(auth)/sign-in/sign-in";

const metadata = {
  title: "Sign in | Syncpad",
  description: "Sign in to your Syncpad account.",
} satisfies Metadata;

export { metadata };
export default SignInPage;
