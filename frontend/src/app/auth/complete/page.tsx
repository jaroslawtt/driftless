import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { AuthCompletePage } from "~/_pages/auth-complete/auth-complete";

const metadata = {
  title: `Signing in | ${PRODUCT_NAME}`,
} satisfies Metadata;

export { metadata };
export default AuthCompletePage;
