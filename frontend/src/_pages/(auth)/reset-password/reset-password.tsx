import { type FC } from "react";
import { ResetPasswordForm } from "../libs/components/components";

// `/reset-password#token=…`, the page of a reset link (ADR-0024, decision 4).
// Its answer carries `Referrer-Policy: no-referrer` (next.config.ts).
const ResetPasswordPage: FC = () => {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">
        Choose a new password
      </h1>
      <p className="mt-1.5 mb-6 text-sm text-muted-foreground">
        Every device signed in to your account will be signed out.
      </p>
      <ResetPasswordForm />
    </>
  );
};

export { ResetPasswordPage };
