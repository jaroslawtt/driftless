import Link from "next/link";
import { type FC } from "react";
import { GoogleButton, SignUpForm } from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";
import { getGoogleEnabled } from "~/packages/google-sign-in/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `?next=` is where to return once the account exists (ADR-0008, decision 2),
// checked here, passed to the form and carried back to sign-in.
const SignUpPage: FC<Properties> = async ({ searchParams }) => {
  const next = getSafeNextPath((await searchParams)["next"]);
  const isGoogleEnabled = await getGoogleEnabled();

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Create your account
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Free for one workspace. No card required.
      </p>
      {isGoogleEnabled ? <GoogleButton next={next} /> : null}
      <SignUpForm next={next} />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={getPathWithNext(AppRoute.SIGN_IN, next)}
          className="underline-wipe font-medium text-foreground"
        >
          Sign in
        </Link>
      </p>
    </>
  );
};

export { SignUpPage };
