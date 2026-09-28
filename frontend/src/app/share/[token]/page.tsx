import { type Metadata } from "next";
import { SharePage } from "~/_pages/share/share";

// Shown only when the link no longer works: a working one redirects to the
// document before anything renders.
const metadata = {
  title: "Shared link · Syncpad",
} satisfies Metadata;

export { metadata };
export default SharePage;
