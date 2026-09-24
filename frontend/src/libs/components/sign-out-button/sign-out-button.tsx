"use client";
import { type ComponentProps, type FC } from "react";
import { useFormStatus } from "react-dom";
import { Button, Spinner } from "~/libs/components/ui/ui";

type Properties = Omit<
  ComponentProps<typeof Button>,
  "type" | "disabled" | "children"
>;

// The submit button of the sign-out form. A client leaf only for the pending
// state: the form and its server action stay in the server component, so
// signing out works before hydration too. Other props pass through to the
// button, so a menu can render it as its own item (`asChild` hands it the
// role, the handlers and the ref).
const SignOutButton: FC<Properties> = ({
  variant = "outline",
  ...properties
}) => {
  const { pending } = useFormStatus();

  return (
    <Button
      {...properties}
      type="submit"
      variant={variant}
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
