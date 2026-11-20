"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AccountMessage,
  UserValidationMessage,
  userNewPasswordValidationSchema,
} from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PASSWORD_SECTION_ID } from "../../constants/constants";
import { PasswordInput } from "~/libs/components/components";
import {
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Spinner,
} from "~/libs/components/ui/ui";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  type AccountFailure,
  accountPasswordChangeAction,
} from "~/packages/users/users";

const formSchema = z.object({
  currentPassword: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
  newPassword: userNewPasswordValidationSchema,
});

type FormValues = z.infer<typeof formSchema>;

const CHANGED_MESSAGE =
  "Password changed. Your other sessions were signed out.";

// What each refusal says; the backend's own message only where it is meant
// for people (a wrong password, too many attempts).
const getRefusalMessage = (reason: AccountFailure): string => {
  switch (reason) {
    case "wrong-password": {
      return AccountMessage.WRONG_PASSWORD;
    }
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "unreachable": {
      return "Couldn't reach the server, so your password may not have changed. Check your connection and try again.";
    }
    case "already-linked":
    case "identity-taken":
    case "link-expired":
    case "not-linked":
    case "password-already-set":
    case "password-required":
    case "current-session":
    case "email-taken":
    case "error":
    case "invalid":
    case "not-found":
    case "same-email": {
      return GENERIC_ERROR_MESSAGE;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

type Properties = {
  // Called after the server changed the password: every other session ended,
  // so the list of sessions is read again.
  onPasswordChanged: () => void;
};

// The Password section of /settings (ADR-0024, decisions 5 and 8): the
// current password and a new one by the sign-up rules. One request at a
// time: while it is out the button is aria-disabled and a second submit does
// nothing. What shows comes only from the server's answer: success in a
// polite status line (the fields are cleared), a refusal in an alert, the
// typed text kept. A wrong current password signs nobody out.
const PasswordSection: FC<Properties> = ({ onPasswordChanged }) => {
  const headingId = useId();
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  const {
    formState: { errors },
    handleSubmit,
    register,
    reset,
    setFocus,
  } = useForm<FormValues>({
    defaultValues: { currentPassword: "", newPassword: "" },
    mode: "onTouched",
    resolver: zodResolver(formSchema),
  });

  const change = async (values: FormValues): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    isPendingRef.current = true;
    setIsPending(true);
    setRefusal(null);
    setNotice("");

    try {
      const result = await accountPasswordChangeAction(values);

      if (result.status === "success") {
        reset();
        setNotice(CHANGED_MESSAGE);
        onPasswordChanged();

        return;
      }

      setRefusal(getRefusalMessage(result.reason));

      if (result.reason === "wrong-password") {
        setFocus("currentPassword");
      }
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);
    }
  };

  return (
    <section
      id={PASSWORD_SECTION_ID}
      aria-labelledby={headingId}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-[15px] font-semibold">
          Password
        </h2>
        <p className="text-[13px] text-foreground-600">
          Changing it signs you out everywhere else. This device stays signed
          in.
        </p>
      </div>
      <form
        noValidate
        aria-busy={isPending}
        onSubmit={(event) => {
          // Built on submit, not in render: `change` reads a ref.
          void handleSubmit(change)(event);
        }}
        className="max-w-[360px]"
      >
        <FieldGroup className="gap-4">
          <Field data-invalid={Boolean(errors.currentPassword)}>
            <FieldLabel htmlFor="current-password">Current password</FieldLabel>
            <PasswordInput
              {...register("currentPassword")}
              id="current-password"
              autoComplete="current-password"
              readOnly={isPending}
              aria-invalid={Boolean(errors.currentPassword)}
            />
            {errors.currentPassword && (
              <FieldError errors={[errors.currentPassword]} />
            )}
          </Field>
          <Field data-invalid={Boolean(errors.newPassword)}>
            <FieldLabel htmlFor="new-password">New password</FieldLabel>
            <PasswordInput
              {...register("newPassword")}
              id="new-password"
              autoComplete="new-password"
              readOnly={isPending}
              aria-invalid={Boolean(errors.newPassword)}
            />
            {errors.newPassword ? (
              <FieldError errors={[errors.newPassword]} />
            ) : (
              <FieldDescription>
                At least 8 characters, one number.
              </FieldDescription>
            )}
          </Field>
          <p role="alert" className="text-sm text-destructive empty:hidden">
            {refusal}
          </p>
          <p role="status" className="text-sm empty:hidden">
            {notice}
          </p>
          <Button
            type="submit"
            aria-disabled={isPending}
            aria-busy={isPending}
            className="w-fit"
          >
            {isPending ? (
              <>
                <Spinner />
                Changing…
              </>
            ) : (
              "Change password"
            )}
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
};

export { PasswordSection };
