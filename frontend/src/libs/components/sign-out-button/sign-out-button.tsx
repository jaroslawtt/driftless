"use client";
import { type ComponentProps, type FC } from "react";
import { useFormStatus } from "react-dom";
import { Button, Spinner } from "~/libs/components/ui/ui";

type Properties = Omit<
  ComponentProps<typeof Button>,
  "type" | "disabled" | "children"
>;

// The submit button of the sign-out form. A client leaf only for the pending
// state. On the error page the form sits in plain markup, so signing out
// there works before hydration; on the Documents screen it is inside the user
// menu, which needs JavaScript to open. Other props pass through to the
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
