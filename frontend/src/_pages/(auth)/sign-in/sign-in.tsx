import Link from "next/link";
import { type FC } from "react";
import { SignInForm } from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `?next=` is where to return after sign-in (ADR-0008, decision 2): the proxy
// sets it for a page behind sign-in. Checked here, passed to the form and
// carried over to sign-up, so an account created on the way returns there too.
const SignInPage: FC<Properties> = async ({ searchParams }) => {
  const next = getSafeNextPath((await searchParams)["next"]);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Sign in to your account
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Enter your email below to continue.
      </p>
      <SignInForm next={next} />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link
          href={getPathWithNext(AppRoute.SIGN_UP, next)}
          className="underline-wipe font-medium text-foreground"
        >
          Sign up
        </Link>
      </p>
    </>
  );
};

export { SignInPage };
