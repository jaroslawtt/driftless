import Link from "next/link";
import { type FC } from "react";
import {
  AuthLayout,
  SignUpAside,
  SignUpForm,
} from "../libs/components/components";
import { AppRoute } from "~/libs/enums/enums";

const SignUpPage: FC = () => {
  return (
    <AuthLayout aside={<SignUpAside />} asideLabel="Why Syncpad">
      <h1 className="text-2xl font-semibold tracking-tight">
        Create your account
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Free for one workspace. No card required.
      </p>
      <SignUpForm />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={AppRoute.SIGN_IN}
          className="underline-wipe font-medium text-foreground"
        >
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};

export { SignUpPage };
