import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { SignUpPage } from "~/_pages/(auth)/sign-up/sign-up";

const metadata = {
  title: `Create account | ${PRODUCT_NAME}`,
  description: `Create your ${PRODUCT_NAME} account.`,
} satisfies Metadata;

export { metadata };
export default SignUpPage;
