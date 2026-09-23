"use server";
import { redirect } from "next/navigation";
import { AppRoute } from "~/libs/enums/enums";
import { endSession } from "~/libs/packages/session/session";

// Bound to the sign-out form's `action`. Revokes the session in the backend,
// deletes the cookie and redirects to sign-in, whatever the backend answered
// (see endSession). Anyone may call it: without a cookie it only redirects.
const userSignOutAction = async (): Promise<void> => {
  await endSession();

  redirect(AppRoute.SIGN_IN);
};

export { userSignOutAction };
