import Link from "next/link";
import { type FC } from "react";
import { GoogleButton, SignInForm } from "../libs/components/components";
import {
  SIGN_IN_STATUS_MESSAGES,
  SIGN_IN_STATUS_PARAMETER,
  SignInStatus,
} from "../libs/constants/constants";
import { AppRoute } from "~/libs/enums/enums";
import { getPathWithNext, getSafeNextPath } from "~/libs/helpers/helpers";
import { getGoogleEnabled } from "~/packages/google-sign-in/api/api";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `?next=` is where to return after sign-in (ADR-0008, decision 2): the proxy
// sets it for a page behind sign-in. Checked here, passed to the form and
// carried over to sign-up, so an account created on the way returns there too.
// `?status=password-changed` comes from a done password reset (ADR-0024,
// decision 4), `?status=account-deleted` from a deleted account (decision
// 12), and a `google-*` one from a Google sign-in that did not end in a
// session (ADR-0026, decision 11): the page says so in a status line. The
// "Continue with Google" link is drawn only when the backend has Google on.
const SignInPage: FC<Properties> = async ({ searchParams }) => {
  const parameters = await searchParams;
  const next = getSafeNextPath(parameters["next"]);
  const status = Object.values(SignInStatus).find(
    (value) => value === parameters[SIGN_IN_STATUS_PARAMETER],
  );

  const isGoogleEnabled = await getGoogleEnabled();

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
      {isGoogleEnabled ? <GoogleButton next={next} /> : null}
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
