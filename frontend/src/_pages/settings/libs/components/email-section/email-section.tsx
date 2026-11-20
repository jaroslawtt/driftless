"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AccountMessage,
  type AccountUserResponseDto,
  UserValidationMessage,
  userEmailValidationSchema,
} from "@shared/index";
import { type FC, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PASSWORD_SECTION_ID } from "../../constants/constants";
import { PasswordInput } from "~/libs/components/components";
import {
  Button,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Spinner,
} from "~/libs/components/ui/ui";
import { GENERIC_ERROR_MESSAGE } from "~/libs/packages/api/api";
import {
  type AccountFailure,
  accountEmailChangeAction,
} from "~/packages/users/users";

const formSchema = z.object({
  email: userEmailValidationSchema,
  password: z.string().min(1, UserValidationMessage.PASSWORD_REQUIRED),
});

type FormValues = z.infer<typeof formSchema>;

// The rule the backend's repository applies (ADR-0005).
const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const getRefusalMessage = (reason: AccountFailure): string => {
  switch (reason) {
    case "wrong-password": {
      return AccountMessage.WRONG_PASSWORD;
    }
    case "email-taken": {
      return UserValidationMessage.EMAIL_TAKEN;
    }
    case "same-email": {
      return AccountMessage.SAME_EMAIL;
    }
    case "rate-limited": {
      return AccountMessage.RATE_LIMITED;
    }
    case "unreachable": {
      return "Couldn't reach the server, so your email may not have changed. Check your connection and try again.";
    }
    case "already-linked":
    case "identity-taken":
    case "link-expired":
    case "not-linked":
    case "password-already-set":
    case "password-required":
    case "current-session":
    case "error":
    case "invalid":
    case "not-found": {
      return GENERIC_ERROR_MESSAGE;
    }
    default: {
      const exhaustive: never = reason;

      return exhaustive;
    }
  }
};

type Properties = {
  // The address as the server holds it now.
  email: string;
  // False for an account with no password: the change needs one (ADR-0026,
  // decision 5), so the section points to "Set a password" instead.
  hasPassword?: boolean;
  // Called with the server's answer after the email changed.
  onChanged: (user: AccountUserResponseDto["user"]) => void;
};

// The Email section of /settings (ADR-0024, decisions 3, 5 and 8): a new
// address and the current password. The previous address gets a notice with
// the new one masked; nothing is sent to the new one, and no session ends.
// One request at a time; what shows comes only from the server's answer: the
// new address in a polite status line (the fields cleared), a refusal in an
// alert with the typed text kept and focus on the field it is about.
const EmailSection: FC<Properties> = ({
  email,
  hasPassword = true,
  onChanged,
}) => {
  const headingId = useId();
  const isPendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [refusal, setRefusal] = useState<null | string>(null);
  const [notice, setNotice] = useState("");
  // Also set when the server answers 409 `password-required` (the password
  // was removed in another tab).
  const [isPasswordMissing, setIsPasswordMissing] = useState(!hasPassword);
  const {
    formState: { errors },
    handleSubmit,
    register,
    reset,
    setError,
    setFocus,
  } = useForm<FormValues>({
    defaultValues: { email: "", password: "" },
    mode: "onTouched",
    resolver: zodResolver(formSchema),
  });

  const change = async (values: FormValues): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    setRefusal(null);
    setNotice("");

    // The backend would answer 422 `same-email`; no request is needed.
    if (normalizeEmail(values.email) === normalizeEmail(email)) {
      setError(
        "email",
        { message: AccountMessage.SAME_EMAIL },
        { shouldFocus: true },
      );

      return;
    }

    isPendingRef.current = true;
    setIsPending(true);

    try {
      const result = await accountEmailChangeAction(values);

      if (result.status === "success") {
        reset();
        setNotice(
          `Email changed to ${result.data.user.email}. A notice went to your previous address.`,
        );
        onChanged(result.data.user);

        return;
      }

      if (result.reason === "password-required") {
        setIsPasswordMissing(true);

        return;
      }

      setRefusal(getRefusalMessage(result.reason));

      if (result.reason === "wrong-password") {
        setFocus("password");
      }

      if (result.reason === "email-taken" || result.reason === "same-email") {
        setFocus("email");
      }
    } catch {
      setRefusal(GENERIC_ERROR_MESSAGE);
    } finally {
      isPendingRef.current = false;
      setIsPending(false);
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-[15px] font-semibold">
          Email
        </h2>
        <p className="text-[13px] text-foreground-600">
          You sign in with <span className="text-foreground">{email}</span>.
          After a change your previous address gets a notice, and you stay
          signed in everywhere.
        </p>
      </div>
      {isPasswordMissing ? (
        <p role="status" className="text-sm">
          Set a password first to change your email.{" "}
          <a
            href={`#${PASSWORD_SECTION_ID}`}
            className="underline underline-offset-4"
          >
            Go to Password
          </a>
        </p>
      ) : (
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
            <Field data-invalid={Boolean(errors.email)}>
              <FieldLabel htmlFor="email-new">New email</FieldLabel>
              <Input
                {...register("email")}
                id="email-new"
                type="email"
                autoComplete="email"
                readOnly={isPending}
                aria-invalid={Boolean(errors.email)}
              />
              {errors.email && <FieldError errors={[errors.email]} />}
            </Field>
            <Field data-invalid={Boolean(errors.password)}>
              <FieldLabel htmlFor="email-current-password">
                Current password
              </FieldLabel>
              <PasswordInput
                {...register("password")}
                id="email-current-password"
                autoComplete="current-password"
                readOnly={isPending}
                aria-invalid={Boolean(errors.password)}
              />
              {errors.password && <FieldError errors={[errors.password]} />}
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
                "Change email"
              )}
            </Button>
          </FieldGroup>
        </form>
      )}
    </section>
  );
};

export { EmailSection };
