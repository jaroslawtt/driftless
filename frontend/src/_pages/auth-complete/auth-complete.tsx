import { type FC } from "react";
import { AuthCompleteClient } from "./libs/components/components";
import { getSafeNextPath } from "~/libs/helpers/helpers";
import { getCurrentUser } from "~/packages/users/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `/auth/complete` (ADR-0026, decision 11): where the callback sends a browser
// it has just signed in. The user is asked of the backend with the cookie the
// callback set (`getCurrentUser`: no session is back to sign-in, a rejected
// one to /session-expired), so neither id nor address travels in the URL; only
// `next` does, checked here and again by the client.
const AuthCompletePage: FC<Properties> = async ({ searchParams }) => {
  const next = getSafeNextPath((await searchParams)["next"]);
  const user = await getCurrentUser();

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <AuthCompleteClient userId={user.id} email={user.email} next={next} />
    </main>
  );
};

export { AuthCompletePage };
