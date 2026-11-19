import { type Metadata } from "next";
import { LinkGooglePage } from "~/_pages/(auth)/link-google/link-google";

const metadata = {
  title: "Connect Google | Syncpad",
  description: "Connect Google to your existing Syncpad account.",
} satisfies Metadata;

export { metadata };
export default LinkGooglePage;
