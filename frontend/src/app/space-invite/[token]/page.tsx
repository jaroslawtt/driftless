import { PRODUCT_NAME } from "@shared/index";
import { type Metadata } from "next";
import { SpaceInvitePage } from "~/_pages/space-invite/space-invite";

// Shown only when the link no longer works or asks for a press: a working
// link redirects to the space before anything renders.
const metadata = {
  title: `Space link · ${PRODUCT_NAME}`,
} satisfies Metadata;

export { metadata };
export default SpaceInvitePage;
