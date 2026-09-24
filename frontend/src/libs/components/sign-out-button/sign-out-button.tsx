"use client";
import { type FC } from "react";
import { useFormStatus } from "react-dom";
import { Button, Spinner } from "~/libs/components/ui/ui";

// The submit button of the sign-out form. A client leaf only for the pending
// state: the form and its server action stay in the server component, so
// signing out works before hydration too.
const SignOutButton: FC = () => {
  const { pending } = useFormStatus();

  return (
    <Button
      type="submit"
      variant="outline"
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? (
        <>
          <Spinner />
          Signing out…
        </>
      ) : (
        "Sign out"
      )}
    </Button>
  );
};

export { SignOutButton };
