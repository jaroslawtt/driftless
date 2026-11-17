import Link from "next/link";
import { type FC } from "react";
import { ForgotPasswordForm } from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";

// `/forgot-password` (ADR-0024, decision 5): the sign-in form's "Forgot
// password?" leads here.
const ForgotPasswordPage: FC = () => {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Reset your password
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Enter the email of your account and we&apos;ll send you a link to choose
        a new password.
      </p>
      <ForgotPasswordForm />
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
