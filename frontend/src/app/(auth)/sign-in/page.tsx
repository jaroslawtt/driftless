import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { SignInPage } from "~/_pages/(auth)/sign-in/sign-in";

const metadata = {
  title: `Sign in | ${PRODUCT_NAME}`,
  description: `Sign in to your ${PRODUCT_NAME} account.`,
} satisfies Metadata;

export { metadata };
export default SignInPage;
