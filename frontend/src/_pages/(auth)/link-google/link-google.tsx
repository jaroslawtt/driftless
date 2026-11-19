import { redirect } from "next/navigation";
import { type FC } from "react";
import { LinkGoogleForm } from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";
import { getGoogleLink } from "~/packages/google-sign-in/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `/sign-in/link-google` (ADR-0026, decision 11): the Google address belongs
// to an account that has a password, so the password connects Google to it.
// The address comes from the `google-link` cookie the callback set (Google
// verified it, so it may be shown); no cookie, or a broken one, is back to
// sign-in.
const LinkGooglePage: FC<Properties> = async ({ searchParams }) => {
  const next = getSafeNextPath((await searchParams)["next"]);
  const link = await getGoogleLink();

  if (link === null) {
    redirect(getPathWithNext(AppRoute.SIGN_IN, next));
  }

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Connect Google to your account
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        An account with <span className="font-medium">{link.email}</span>{" "}
        already exists. Enter its password to connect Google.
      </p>
      <LinkGoogleForm next={next} />
    </>
  );
};

export { LinkGooglePage };
