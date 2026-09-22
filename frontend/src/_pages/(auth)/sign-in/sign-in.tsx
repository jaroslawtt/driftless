import Link from "next/link";
import { type FC } from "react";
import {
  AuthLayout,
  SignInAside,
  SignInForm,
} from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";

const SignInPage: FC = () => {
  return (
    <AuthLayout aside={<SignInAside />} asideLabel="Why write things down">
      <h1 className="text-2xl font-semibold tracking-tight">
        Sign in to your account
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Enter your email below to continue.
      </p>
      <SignInForm />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Don&apos;t have an account?{" "}
        <Link
          href={AppRoute.SIGN_UP}
          className="underline-wipe font-medium text-foreground"
        >
          Sign up
        </Link>
      </p>
    </AuthLayout>
  );
};

export { SignInPage };
