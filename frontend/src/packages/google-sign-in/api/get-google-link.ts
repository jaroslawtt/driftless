import { cookies } from "next/headers";
import { type GoogleLink, readGoogleLinkCookie } from "../libs/helpers/helpers";

// The pending Google link of this browser, or null (no cookie, a broken one).
// For server components; deleting is the actions' and handlers' job.
const getGoogleLink = async (): Promise<GoogleLink | null> => {
  return readGoogleLinkCookie(await cookies());
};

export { getGoogleLink };
