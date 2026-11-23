import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { SharePage } from "~/_pages/share/share";

// Shown only when the link no longer works: a working one redirects to the
// document before anything renders.
const metadata = {
  title: `Shared link · ${PRODUCT_NAME}`,
} satisfies Metadata;

export { metadata };
export default SharePage;
