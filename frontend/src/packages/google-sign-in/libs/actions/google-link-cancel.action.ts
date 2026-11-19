"use server";
import { cookies } from "next/headers";
import { deleteGoogleLinkCookie } from "../helpers/helpers";

// "Cancel" on the link screen: the pending link is dropped (the backend's
// entry simply expires).
const googleLinkCancelAction = async (): Promise<void> => {
  deleteGoogleLinkCookie(await cookies());
};

export { googleLinkCancelAction };
