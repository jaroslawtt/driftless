import Link from "next/link";
import { type FC } from "react";
import { SignInForm } from "../libs/components/components";
import {
  SIGN_IN_STATUS_MESSAGES,
  SIGN_IN_STATUS_PARAMETER,
  SignInStatus,
} from "../libs/constants/constants";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `?next=` is where to return after sign-in (ADR-0008, decision 2): the proxy
// sets it for a page behind sign-in. Checked here, passed to the form and
// carried over to sign-up, so an account created on the way returns there too.
// `?status=password-changed` comes from a done password reset (ADR-0024,
// decision 4), `?status=account-deleted` from a deleted account (decision
// 12): the page says so in a status line.
const SignInPage: FC<Properties> = async ({ searchParams }) => {
  const parameters = await searchParams;
  const next = getSafeNextPath(parameters["next"]);
  const status = Object.values(SignInStatus).find(
    (value) => value === parameters[SIGN_IN_STATUS_PARAMETER],
  );

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Sign in to your account
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Enter your email below to continue.
      </p>
      {status === undefined ? null : (
        <p role="status" className="mb-6 rounded-md border px-3 py-2.5 text-sm">
          {SIGN_IN_STATUS_MESSAGES[status]}
        </p>
      )}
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
