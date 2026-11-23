import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { LinkGooglePage } from "~/_pages/(auth)/link-google/link-google";

const metadata = {
  title: `Connect Google | ${PRODUCT_NAME}`,
  description: `Connect Google to your existing ${PRODUCT_NAME} account.`,
} satisfies Metadata;

export { metadata };
export default LinkGooglePage;
