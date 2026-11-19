import Link from "next/link";
import { type FC } from "react";
import { ForgotPasswordForm } from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";
import { getGoogleLink } from "~/packages/google-sign-in/api/api";
import {
  FORGOT_PASSWORD_SOURCE_PARAMETER,
  GOOGLE_LINK_SOURCE,
} from "~/packages/google-sign-in/google-sign-in";

type Properties = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// `/forgot-password` (ADR-0024, decision 5): the sign-in form's "Forgot
// password?" leads here. From the Google link screen it comes with
// `?source=google-link` (a flag, never the address): the server then reads the
// `google-link` cookie and hands the form its address as the field's default,
// still editable (ADR-0026, decision 11). Without the flag, or with a broken
// cookie, the field starts empty.
const ForgotPasswordPage: FC<Properties> = async ({ searchParams }) => {
  const source = (await searchParams)[FORGOT_PASSWORD_SOURCE_PARAMETER];
  const defaultEmail =
    source === GOOGLE_LINK_SOURCE ? ((await getGoogleLink())?.email ?? "") : "";

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Reset your password
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Enter the email of your account and we&apos;ll send you a link to choose
        a new password.
      </p>
      <ForgotPasswordForm defaultEmail={defaultEmail} />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Remembered it?{" "}
        <Link
          href={AppRoute.SIGN_IN}
          className="underline-wipe font-medium text-foreground"
        >
          Sign in
        </Link>
      </p>
    </>
  );
};

export { ForgotPasswordPage };
